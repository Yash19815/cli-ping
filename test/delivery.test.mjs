import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { notifyEvent, sendNtfy, parseRetryAfter, getStateDir } from "../src/notify-runtime.mjs";

const TOPIC = "delivery-test-0123456789abcdef";

function setup(extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-dlv-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  const config = { version: 2, endpoint: `https://ntfy.example/${TOPIC}`, minSeconds: 0, dedupSeconds: 30, retries: 0, ...extra };
  fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify(config));
  const calls = [];
  const statuses = [];
  const fetchImpl = async (url, init) => {
    calls.push(init);
    const status = statuses.length ? statuses.shift() : 200;
    return { ok: status < 300, status, headers: { get: () => null } };
  };
  const ev = (event, payload, nowMs, agent = "Claude Code") => notifyEvent({ agent, event, payload, homeDir: home, fetchImpl, nowMs, sleep: async () => {} });
  return { home, calls, statuses, fetchImpl, ev, done: () => fs.rmSync(home, { recursive: true, force: true }) };
}

// --- IR-05: delivery identity ----------------------------------------------

test("IR-05: distinct approvals in one turn are each delivered; an exact repeat is not", async () => {
  const t = setup();
  try {
    await t.ev("Start", { session_id: "s" }, 0);
    const ask = (cmd) => ({ session_id: "s", notification_type: "permission_prompt", message: "Claude needs your permission", tool_name: "Bash", tool_input: { command: cmd } });
    assert.equal((await t.ev("Input", ask("ls"), 1000)).sent, true);
    assert.equal((await t.ev("Input", ask("rm x"), 2000)).sent, true, "a different request is not a duplicate");
    assert.equal((await t.ev("Input", { session_id: "s", request_id: "r-9" }, 2500)).sent, true, "upstream request id");
    assert.equal((await t.ev("Input", ask("ls"), 3000)).reason, "duplicate", "same request re-sent");
    assert.equal(t.calls.length, 3);
  } finally {
    t.done();
  }
});

test("IR-05: the same prompt in a new turn is delivered again", async () => {
  const t = setup();
  try {
    const input = { session_id: "s", notification_type: "permission_prompt", message: "Allow?" };
    await t.ev("Start", { session_id: "s" }, 0);
    assert.equal((await t.ev("Input", input, 1000)).sent, true);
    assert.equal((await t.ev("Done", { session_id: "s" }, 2000)).sent, true);
    await t.ev("Start", { session_id: "s" }, 3000);
    assert.equal((await t.ev("Input", input, 4000)).sent, true);
    assert.equal((await t.ev("Done", { session_id: "s" }, 5000)).sent, true, "second turn's completion");
    assert.equal((await t.ev("Done", { session_id: "s" }, 5100)).reason, "duplicate", "repeat of the second completion");
  } finally {
    t.done();
  }
});

test("IR-05: a failed delivery does not block the retried event", async () => {
  const t = setup();
  try {
    t.statuses.push(503);
    const input = { session_id: "s", message: "Allow?" };
    assert.equal((await t.ev("Input", input, 1000)).reason, "delivery_failed");
    assert.equal((await t.ev("Input", input, 2000)).sent, true);
    assert.equal((await t.ev("Input", input, 3000)).reason, "duplicate");
    assert.equal(t.calls.length, 2);
  } finally {
    t.done();
  }
});

test("IR-05: concurrent exact duplicates send once", async () => {
  const t = setup();
  try {
    let release;
    const gate = new Promise((r) => (release = r));
    const slowFetch = async (url, init) => (t.calls.push(init), await gate, { ok: true, status: 200, headers: { get: () => null } });
    const fire = () => notifyEvent({ agent: "Codex CLI", event: "Input", payload: { session_id: "s", turn_id: "t1" }, homeDir: t.home, fetchImpl: slowFetch, nowMs: 1000 });
    const a = fire();
    await new Promise((r) => setTimeout(r, 20));
    const b = await fire();
    release();
    assert.equal((await a).sent, true);
    assert.equal(b.reason, "duplicate");
    assert.equal(t.calls.length, 1);
  } finally {
    t.done();
  }
});

test("IR-05: events without a session id are never merged", async () => {
  const t = setup();
  try {
    assert.equal((await t.ev("Input", {}, 1000)).sent, true);
    assert.equal((await t.ev("Input", {}, 1100)).sent, true);
    assert.equal((await t.ev("Done", null, 1200)).sent, true);
    assert.equal((await t.ev("Done", null, 1300)).sent, true);
    assert.equal(t.calls.length, 4);
  } finally {
    t.done();
  }
});

test("IR-05: an input arriving after the completion of its turn is still delivered", async () => {
  const t = setup();
  try {
    await t.ev("Start", { session_id: "s" }, 0);
    assert.equal((await t.ev("Done", { session_id: "s" }, 1000)).sent, true);
    assert.equal((await t.ev("Input", { session_id: "s", message: "late" }, 1100)).sent, true);
  } finally {
    t.done();
  }
});

// --- IR-06: repeated completions and the minimum duration --------------------

test("IR-06: repeated or concurrent short completions stay filtered; the boundary is inclusive", async () => {
  const t = setup({ minSeconds: 10 });
  try {
    await t.ev("Start", { session_id: "a" }, 0);
    assert.equal((await t.ev("Done", { session_id: "a" }, 5000)).reason, "below_min_duration");
    assert.equal((await t.ev("Done", { session_id: "a" }, 6000)).sent, false, "repeat of a filtered completion");
    await t.ev("Start", { session_id: "b" }, 0);
    const both = await Promise.all([t.ev("Done", { session_id: "b" }, 4000), t.ev("Done", { session_id: "b" }, 4000)]);
    assert.ok(both.every((r) => !r.sent));
    await t.ev("Start", { session_id: "c" }, 0);
    assert.equal((await t.ev("Done", { session_id: "c" }, 10_000)).sent, true, "exactly minSeconds");
    await t.ev("Start", { session_id: "d" }, 0);
    assert.equal((await t.ev("Done", { session_id: "d" }, 25_000)).sent, true);
    assert.equal(t.calls.length, 2);
  } finally {
    t.done();
  }
});

test("IR-06: with dedup off, a repeated short completion is still below the minimum", async () => {
  const t = setup({ minSeconds: 10, dedupSeconds: 0 });
  try {
    await t.ev("Start", { session_id: "a" }, 0);
    assert.equal((await t.ev("Done", { session_id: "a" }, 5000)).reason, "below_min_duration");
    assert.equal((await t.ev("Done", { session_id: "a" }, 6000)).reason, "below_min_duration");
    assert.equal(t.calls.length, 0);
  } finally {
    t.done();
  }
});

// --- IR-12: pruning ----------------------------------------------------------

test("IR-12: input-only and completion-only integrations prune state; running timers survive the cap", async () => {
  const t = setup();
  try {
    const dir = getStateDir(t.home);
    fs.mkdirSync(dir, { recursive: true });
    const old = new Date(Date.now() - 48 * 3600 * 1000);
    for (let i = 0; i < 20; i += 1) {
      const f = path.join(dir, `stale${i}.sent`);
      fs.writeFileSync(f, "1");
      fs.utimesSync(f, old, old);
    }
    const timer = path.join(dir, "claude-0000000000000000.timer");
    fs.writeFileSync(timer, String(Date.now()));
    fs.utimesSync(timer, new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000));
    for (let i = 0; i < 520; i += 1) fs.writeFileSync(path.join(dir, `k${i}.sent`), "1");
    await t.ev("Input", { message: "x" }, Date.now());
    const left = fs.readdirSync(dir);
    assert.ok(!left.some((n) => n.startsWith("stale")), "stale markers removed on an Input event");
    assert.ok(left.includes(path.basename(timer)), "the oldest file was a running timer and was kept");
    assert.ok(left.filter((n) => n.endsWith(".sent")).length <= 500);
    for (let i = 0; i < 5; i += 1) {
      const f = path.join(dir, `stale-done${i}.sent`);
      fs.writeFileSync(f, "1");
      fs.utimesSync(f, old, old);
    }
    await t.ev("Done", null, Date.now());
    assert.ok(!fs.readdirSync(dir).some((n) => n.startsWith("stale-done")), "and on a Done event");
  } finally {
    t.done();
  }
});

// --- IR-13 / IR-14: retries --------------------------------------------------

test("IR-13: Retry-After accepts delta-seconds and HTTP-dates", () => {
  const now = Date.parse("Wed, 09 Dec 2026 10:00:00 GMT");
  assert.equal(parseRetryAfter("3", now), 3000);
  assert.equal(parseRetryAfter(" 0 ", now), 0);
  assert.equal(parseRetryAfter("Wed, 09 Dec 2026 10:00:02 GMT", now), 2000);
  assert.equal(parseRetryAfter("Wed, 09 Dec 2026 09:59:00 GMT", now), 0, "a past date (clock skew) means retry now");
  for (const bad of ["", "-1", "1.5", "soon", "12abc", null, undefined]) assert.equal(parseRetryAfter(bad, now), null, String(bad));
});

const reply = (status, headers = {}) => ({ ok: status < 300, status, headers: { get: (h) => headers[h.toLowerCase()] ?? null } });

test("IR-13: an HTTP-date Retry-After is honoured, and one past the deadline stops retrying", async () => {
  const waits = [];
  const sleep = async (ms) => void waits.push(ms);
  const soon = new Date(Date.now() + 1500).toUTCString();
  const responses = [reply(429, { "retry-after": soon }), reply(200)];
  const ok = await sendNtfy({ endpoint: "https://n/t", title: "t", body: "b", retries: 1, timeoutMs: 10_000, sleep, fetchImpl: async () => responses.shift() });
  assert.equal(ok.attempts, 2);
  assert.ok(waits[0] > 0 && waits[0] <= 1500, `waited ${waits[0]}ms for the HTTP-date`);

  waits.length = 0;
  const late = new Date(Date.now() + 60_000).toUTCString();
  await assert.rejects(
    sendNtfy({ endpoint: "https://n/t", title: "t", body: "b", retries: 2, timeoutMs: 2000, sleep, fetchImpl: async () => reply(429, { "retry-after": late }) }),
    (e) => e.category === "rate_limited"
  );
  assert.deepEqual(waits, [], "never sleeps past the deadline");
});

test("IR-14: no sleep after the final attempt for 429 or 5xx (retries 0, 1, 2)", async () => {
  for (const status of [429, 503]) {
    for (const retries of [0, 1, 2]) {
      const waits = [];
      let attempts = 0;
      const started = Date.now();
      await assert.rejects(
        sendNtfy({ endpoint: "https://n/t", title: "t", body: "b", retries, timeoutMs: 10_000, sleep: async (ms) => void waits.push(ms), fetchImpl: async () => (attempts++, reply(status)) })
      );
      assert.equal(attempts, retries + 1, `${status} x${retries}`);
      assert.equal(waits.length, retries, `${status} x${retries}: one wait between attempts, none after the last`);
      assert.ok(Date.now() - started < 200);
    }
  }
});

test("--payload-env reads CLI_PING_PAYLOAD, and only with that flag", async () => {
  const { parseCliArgs, buildPayload } = await import("../src/notify-runtime.mjs");
  const saved = process.env.CLI_PING_PAYLOAD;
  process.env.CLI_PING_PAYLOAD = '{"session_id":"from-env-7f3"}';
  try {
    assert.equal(buildPayload(parseCliArgs(["--payload-env"]), "").session_id, "from-env-7f3");
    assert.equal(buildPayload(parseCliArgs([]), "").session_id, undefined);
  } finally {
    if (saved === undefined) delete process.env.CLI_PING_PAYLOAD;
    else process.env.CLI_PING_PAYLOAD = saved;
  }
});

test("a duplicate is suppressed when a concurrent sender started slightly later or has not written its claim yet", async () => {
  const { notifyEvent, sessionKey, eventIdentity, normalizeEvent, getStateDir } = await import("../src/notify-runtime.mjs");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-race-"));
  try {
    fs.mkdirSync(path.join(home, ".cli-ping"), { recursive: true });
    fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify({ version: 2, endpoint: "http://127.0.0.1:9/t", minSeconds: 0 }));
    const state = getStateDir(home);
    fs.mkdirSync(state, { recursive: true });
    const payload = { session_id: "race-41", request_id: "r-9" };
    const nowMs = Date.now();
    const base = `${sessionKey("opencode", payload.session_id)}.${eventIdentity(normalizeEvent("Input", payload), payload, null)}`;
    let sends = 0;
    const run = () => notifyEvent({ agent: "OpenCode", event: "Input", payload, homeDir: home, nowMs, fetchImpl: async () => (sends++, { ok: true, status: 200 }) });
    for (const [suffix, content] of [["inflight", String(nowMs + 40)], ["inflight", ""], ["sent", String(nowMs + 40)]]) {
      const marker = path.join(state, `${base}.${suffix}`);
      fs.writeFileSync(marker, content);
      assert.equal((await run()).reason, "duplicate", `${suffix} marker ${JSON.stringify(content)}`);
      fs.rmSync(marker);
    }
    assert.equal(sends, 0);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
