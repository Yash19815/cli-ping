import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { buildRunnerScript } from "../src/runner.mjs";

function makeTempEnv(minSeconds = 10, privacy = "detailed") {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-notify-"));
  const dir = path.join(home, ".cli-ping");
  fs.mkdirSync(dir, { recursive: true });
  const runnerPath = path.join(dir, "notify.mjs");
  fs.writeFileSync(runnerPath, buildRunnerScript(), "utf8");
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({
      version: 2,
      serverUrl: "https://ntfy.sh",
      topic: "test-1234567890abcdef",
      endpoint: "https://ntfy.sh/test-1234567890abcdef",
      minSeconds,
      privacy,
    }),
    "utf8"
  );
  return { home, runnerPath };
}

test("generated notify.mjs filters short completions under minSeconds and alerts on >= minSeconds", async () => {
  const { home, runnerPath } = makeTempEnv(10);
  const { notifyEvent } = await import(pathToFileURL(runnerPath).href);
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, statusText: "OK" };
  };

  try {
    // 1. Start at t=1000 -> writes a per-session timer under ~/.cli-ping/state
    const rStart = await notifyEvent({
      agent: "Claude Code",
      event: "Start",
      payload: { session_id: "sess-1" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 1000,
    });
    assert.equal(rStart.reason, "timer_started");
    assert.equal(fs.existsSync(path.join(home, ".cli-ping", "state", `${rStart.key}.timer`)), true);

    // Done at t=6000 (5s < 10s) -> skipped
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
    assert.equal(calls[0].init.body, "Needs your input\nApprove bash tool?");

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
    assert.equal(calls[1].init.body, "Task finished after 15s\nRefactored module");

    // 4. Done without prior Start -> fires immediately, no duration
    const rCodex = await notifyEvent({
      agent: "Codex CLI",
      event: "Done",
      payload: { prompt_response: "Tests updated" },
      homeDir: home,
      fetchImpl: mockFetch,
      nowMs: 30000,
    });
    assert.equal(rCodex.sent, true);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].init.body, "Task finished\nTests updated");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("detailed message text is truncated to 240 chars", async () => {
  const { home, runnerPath } = makeTempEnv(10);
  try {
    const { buildMessage, normalizeConfig } = await import(pathToFileURL(runnerPath).href);
    const { config } = normalizeConfig({ endpoint: "https://ntfy.sh/t", privacy: "detailed" });
    const { body } = buildMessage({ config, agent: "A", kind: "done", data: { message: "a".repeat(300) } });
    const msg = body.split("\n")[1];
    assert.equal(msg.length, 240);
    assert.ok(msg.endsWith("..."));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("generated notify.mjs outputs {} on stdout when --json-stdout is set", () => {
  const { home, runnerPath } = makeTempEnv(10);
  try {
    const res = spawnSync(process.execPath, [runnerPath, "--agent", "Gemini CLI", "--event", "Start", "--json-stdout"], {
      input: JSON.stringify({ session_id: "gem-1" }),
      env: { ...process.env, ...homeEnv(home) },
      encoding: "utf8",
    });
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), "{}");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
