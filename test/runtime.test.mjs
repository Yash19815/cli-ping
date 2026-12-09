import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import {
  agentIdFor,
  buildMessage,
  buildPayload,
  formatDuration,
  normalizeConfig,
  parseCliArgs,
  pruneState,
  resolveEndpoint,
  safeJsonParse,
  sanitizeAgentName,
  extractDetail,
  extractSessionId,
  notifyEvent,
} from "../src/notify-runtime.mjs";

test("normalizeConfig reports every invalid field and falls back to defaults", () => {
  const { config, errors, fatal } = normalizeConfig({
    version: 99,
    endpoint: "https://ntfy.sh/t",
    minSeconds: -1,
    privacy: "loud",
    includeProject: "yes",
    project: "x".repeat(65),
    dedupSeconds: 1e9,
    timeoutMs: 10,
    retries: 5,
    titleTemplate: "",
    events: { done: "no" },
    priorities: { input: "max" },
    quietHours: { enabled: 1, start: "24:00", end: "7:00", allowUrgent: null },
    history: { enabled: "on", maxEntries: 0 },
    perAgent: { codex: { enabled: "no", minSeconds: -5, events: { done: 1 } }, bad: 3 },
    authToken: 42,
  });
  assert.equal(fatal, false);
  for (const k of ["version", "minSeconds", "privacy", "includeProject", "project", "dedupSeconds", "timeoutMs", "retries", "titleTemplate", "events.done", "priorities.input", "quietHours.enabled", "quietHours.start", "quietHours.end", "quietHours.allowUrgent", "history.enabled", "history.maxEntries", "perAgent.codex.enabled", "perAgent.codex.minSeconds", "perAgent.codex.events.done", "perAgent.bad", "authToken"]) {
    assert.ok(errors.some((e) => e.startsWith(k)), `missing error for ${k}`);
  }
  assert.equal(config.privacy, "minimal");
  assert.equal(config.retries, 1);
  assert.equal(config.authToken, undefined);
  assert.equal(normalizeConfig([]).fatal, true);
  assert.equal(normalizeConfig({ perAgent: [] }).errors.includes("perAgent: must be an object"), true);
});

test("resolveEndpoint builds from serverUrl+topic and rejects unsafe URLs", () => {
  assert.equal(resolveEndpoint({ serverUrl: "https://n.example/", topic: "t" }), "https://n.example/t");
  assert.equal(resolveEndpoint({ serverUrl: "https://n.example" }), "");
  assert.equal(resolveEndpoint({ endpoint: "javascript:alert(1)" }), "");
  assert.equal(resolveEndpoint({ endpoint: "not a url" }), "");
});

test("small helpers: ids, names, durations, payload parsing", () => {
  assert.equal(agentIdFor("OpenAI Codex CLI"), "codex");
  assert.equal(agentIdFor("My Tool!!"), "my-tool");
  assert.equal(agentIdFor(""), "agent");
  assert.equal(sanitizeAgentName("a\u0007\nb   c"), "a b c");
  assert.equal(sanitizeAgentName(""), "AI Agent");
  assert.equal(sanitizeAgentName("x".repeat(100)).length, 64);
  assert.equal(formatDuration(5_000), "5s");
  assert.equal(formatDuration(3_725_000), "1h 2m");
  assert.deepEqual(safeJsonParse('﻿ {"a":1} '), { a: 1 });
  assert.equal(safeJsonParse("   "), null);
  assert.equal(safeJsonParse(42), null);
  assert.equal(extractSessionId({ "thread-id": 7 }), "7");
  assert.equal(extractSessionId({ session_id: "   " }), "");
  assert.equal(extractDetail({ error: { message: "boom" } }), "boom");
  assert.equal(extractDetail({ message: 5 }), "");
});

test("parseCliArgs/buildPayload: flags, Codex positional payload and overrides", () => {
  const a = parseCliArgs(["--agent", "Codex CLI", "--event", "Done", "--json-stdout", '{"type":"agent-turn-complete","thread-id":"t1"}']);
  assert.equal(a.agent, "Codex CLI");
  assert.equal(a.jsonStdout, true);
  assert.deepEqual(buildPayload(a, ""), { type: "agent-turn-complete", "thread-id": "t1" });
  const b = parseCliArgs(["--agent", "X", "--session", "s1", "--message", "hi", "--payload", "[1]"]);
  assert.deepEqual(buildPayload(b, ""), { session_id: "s1", message: "hi" });
  assert.deepEqual(buildPayload(parseCliArgs(["--agent"]), '{"a":1}'), { a: 1 });
});

test("titleTemplate placeholders and project label", () => {
  const { config } = normalizeConfig({ endpoint: "https://n/t", titleTemplate: "{agent} · {event} · {project}", project: "api" });
  const { title, body } = buildMessage({ config, agent: "Pi", kind: "error", subtype: "", data: {} });
  assert.equal(title, "Pi · Stopped with an error · api");
  assert.equal(body, "Stopped with an error in api");
});

test("pruneState removes stale files and caps the count, keeping status and history", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-prune-"));
  try {
    const now = Date.now();
    for (const name of ["status.json", "history.jsonl", "old.timer"]) fs.writeFileSync(path.join(dir, name), "x");
    const old = new Date(now - 48 * 3600 * 1000);
    for (const name of ["status.json", "history.jsonl", "old.timer"]) fs.utimesSync(path.join(dir, name), old, old);
    for (let i = 0; i < 505; i += 1) fs.writeFileSync(path.join(dir, `k${i}.sent`), "1");
    const removed = pruneState(dir, now);
    assert.equal(removed, 6);
    assert.ok(fs.existsSync(path.join(dir, "status.json")));
    assert.ok(fs.existsSync(path.join(dir, "history.jsonl")));
    assert.ok(!fs.existsSync(path.join(dir, "old.timer")));
    assert.equal(pruneState(path.join(dir, "missing"), now), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("start with preserve_existing keeps the first timestamp (retried turns)", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-pres-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify({ endpoint: "https://n/t", privacy: "standard", minSeconds: 0 }));
  try {
    const calls = [];
    const fetchImpl = async (u, init) => (calls.push(init), { ok: true, status: 200 });
    const ev = (event, payload, nowMs) => notifyEvent({ agent: "Pi Coding Agent", event, payload, homeDir: home, fetchImpl, nowMs });
    await ev("Start", { session_id: "p" }, 0);
    await ev("Start", { session_id: "p", preserve_existing: true }, 30_000);
    await ev("Done", '{"session_id":"p"}', 60_000);
    assert.equal(calls[0].body, "Task finished after 1m 0s");
    assert.equal((await ev("Done", null, 1)).sent, true, "string/null payloads are accepted");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("CLI_PING_DEBUG prints only the reason word to stderr", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-dbg-"));
  try {
    const r = spawnSync(process.execPath, [path.resolve("src/notify-runtime.mjs"), "--agent", "X", "--event", "done", "--payload", "{}"], {
      env: { ...process.env, ...homeEnv(home), CLI_PING_DEBUG: "1" },
      encoding: "utf8",
    });
    assert.equal(r.status, 0);
    assert.equal(r.stderr.trim(), "cli-ping: missing_config");
    assert.equal(r.stdout, "");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
