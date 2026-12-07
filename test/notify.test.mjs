import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { extractMessage, notifyEvent } from "../src/notify.mjs";

function makeTempEnv(minDurationSec = 10) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-notify-"));
  const dir = path.join(home, ".cli-ping");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({
      version: 1,
      serverUrl: "https://ntfy.sh",
      topic: "test-1234567890abcdef",
      endpoint: "https://ntfy.sh/test-1234567890abcdef",
      minDurationSec,
    }),
    "utf8"
  );
  return home;
}

test("notifyEvent filters short completions under minDurationSec and alerts on >= minDurationSec", async () => {
  const home = makeTempEnv(10);
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, statusText: "OK" };
  };

  try {
    // 1. Start at t=1000, Done at t=6000 (5s < 10s) -> skipped
    const rStart = await notifyEvent({
      agent: "Claude Code",
      event: "Start",
      payload: { session_id: "sess-1" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 1000,
    });
    assert.equal(rStart.reason, "timer_started");

    const rFast = await notifyEvent({
      agent: "Claude Code",
      event: "Done",
      payload: { session_id: "sess-1", message: "Quick reply" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 6000,
    });
    assert.equal(rFast.sent, false);
    assert.equal(rFast.reason, "below_min_duration");
    assert.equal(calls.length, 0);

    // 2. Start at t=10000, Input at t=11000 (1s) -> MUST fire immediately and NOT clear timer
    await notifyEvent({
      agent: "Claude Code",
      event: "Start",
      payload: { session_id: "sess-2" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 10000,
    });
    const rInput = await notifyEvent({
      agent: "Claude Code",
      event: "Input",
      payload: { session_id: "sess-2", message: "Approve bash tool?" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 11000,
    });
    assert.equal(rInput.sent, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.headers.Priority, "high");
    assert.equal(calls[0].init.headers.Tags, "warning");
    assert.equal(calls[0].init.body, "Approve bash tool?");

    // 3. Done at t=25000 (15s >= 10s) -> fires Done notification
    const rSlow = await notifyEvent({
      agent: "Claude Code",
      event: "Done",
      payload: { session_id: "sess-2", "last-assistant-message": "Refactored module" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 25000,
    });
    assert.equal(rSlow.sent, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].init.headers.Priority, "default");
    assert.equal(calls[1].init.body, "Refactored module");

    // 4. Done without prior Start (e.g. Codex CLI) -> fires immediately
    const rCodex = await notifyEvent({
      agent: "Codex CLI",
      event: "Done",
      payload: { "last-assistant-message": "Tests updated" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 30000,
    });
    assert.equal(rCodex.sent, true);
    assert.equal(calls.length, 3);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("extractMessage truncates long payloads to 240 chars", () => {
  const longText = "a".repeat(300);
  const msg = extractMessage("Done", { message: longText });
  assert.equal(msg.length, 240);
  assert.ok(msg.endsWith("..."));
});

test("notify.mjs outputs {} on stdout when --json-stdout is set", () => {
  const home = makeTempEnv(10);
  try {
    const res = spawnSync(
      process.execPath,
      [
        path.resolve("src/notify.mjs"),
        "--agent",
        "Gemini CLI",
        "--event",
        "Start",
        "--json-stdout",
      ],
      {
        input: JSON.stringify({ session_id: "gem-1" }),
        env: { ...process.env, CLI_PING_HOME: home },
        encoding: "utf8",
      }
    );
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), "{}");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
