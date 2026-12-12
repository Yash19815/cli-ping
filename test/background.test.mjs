// Issue #10: Claude Code ends its turn while background tasks run, then starts
// a new turn on its own when they finish. One logical task must produce one
// "Done" with its full duration, and suppression must stay bounded.
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { normalizeConfig, notifyEvent, parseCliArgs } from "../src/notify-runtime.mjs";

const CLAUDE = "Claude Code";
const S = 1000;
const shell = (id, status = "running") => ({ id, type: "shell", status, description: `cmd ${id}`, command: `run ${id}` });

function harness(t, cfg = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-bg-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(
    path.join(home, ".cli-ping", "config.json"),
    JSON.stringify({ endpoint: "https://n.example/t", privacy: "standard", minSeconds: 0, ...cfg })
  );
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sent = [];
  const releases = [];
  const fetchImpl = async (url, init) => (sent.push({ title: init.headers.Title, body: init.body }), { ok: true, status: 200 });
  const ev = (event, payload, nowMs, extra = {}) =>
    notifyEvent({ agent: CLAUDE, event, payload, homeDir: home, fetchImpl, nowMs, scheduleRelease: (r) => releases.push(r), ...extra });
  const stop = (sid, tasks, nowMs) => ev("Done", { session_id: sid, hook_event_name: "Stop", background_tasks: tasks, session_crons: [] }, nowMs);
  const start = (sid, nowMs) => ev("Start", { session_id: sid, hook_event_name: "UserPromptSubmit", prompt: "x" }, nowMs);
  const release = (sid, token, nowMs, extra = {}) => ev("Done", { session_id: sid }, nowMs, { release: token, ...extra });
  const bodies = () => sent.map((s) => s.body);
  return { home, sent, releases, ev, stop, start, release, bodies };
}

test("#10 single background command: one Done with the full duration (original failure)", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  const paused = await h.stop("s", [shell("a")], 60 * S);
  assert.equal(paused.sent, false);
  assert.equal(paused.reason, "background_wait");
  await h.start("s", 120 * S); // Claude resumes on its own when the command ends
  const final = await h.stop("s", [], 180 * S);
  assert.equal(final.sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 3m 0s"]);
});

test("#10 sequential background commands keep one timer and send once", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("a")], 10 * S)).reason, "background_wait");
  await h.start("s", 20 * S);
  assert.equal((await h.stop("s", [shell("b")], 30 * S)).reason, "background_wait");
  await h.start("s", 40 * S);
  assert.equal((await h.stop("s", [], 50 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 50s"]);
});

test("#10 parallel background commands: waits until the last one is processed", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a"), shell("b")], 10 * S);
  await h.start("s", 20 * S); // a finished
  assert.equal((await h.stop("s", [shell("b")], 25 * S)).reason, "background_wait");
  await h.start("s", 40 * S); // b finished
  await h.stop("s", [], 45 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 45s"]);
});

test("#10 failed, cancelled and finished-but-queued tasks still mean Claude will wake", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  for (const status of ["failed", "killed", "completed", "something_new"]) {
    assert.equal((await h.stop("s", [shell("a", status)], 10 * S)).reason, "background_wait", status);
  }
  await h.start("s", 20 * S);
  await h.stop("s", [], 30 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
});

test("#10 each hold schedules one bounded release for that session", async (t) => {
  const h = harness(t, { backgroundWaitSeconds: 120 });
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  assert.equal(h.releases.length, 1);
  const [r] = h.releases;
  assert.equal(r.agent, CLAUDE);
  assert.equal(r.sessionId, "s");
  assert.equal(r.delayMs, 120 * S);
  assert.match(r.token, /^[0-9a-f]{16,}$/);
  assert.equal(r.home, h.home);
});

test("#10 persistent dev server, user away: released once after the wait limit, then ignored", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("dev")], 10 * S);
  assert.deepEqual(h.bodies(), []);
  const out = await h.release("s", h.releases[0].token, 310 * S);
  assert.equal(out.sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 10s"], "duration ends when Claude stopped, not at release time");
  // The dev server is still running in the next task, but no longer holds it.
  await h.start("s", 400 * S);
  assert.equal((await h.stop("s", [shell("dev")], 460 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 10s", "Task finished after 1m 0s"]);
  // A repeated release of the finished hold does nothing.
  assert.equal((await h.release("s", h.releases[0].token, 500 * S)).reason, "release_superseded");
});

test("#10 persistent dev server, user types a new prompt: unchanged tasks are not waited on", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("dev")], 10 * S);
  await h.start("s", 20 * S); // the user, not a finished task, started this turn
  const out = await h.stop("s", [shell("dev")], 50 * S);
  assert.equal(out.sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
  assert.equal((await h.release("s", h.releases[0].token, 400 * S)).reason, "release_superseded");
  assert.equal(h.sent.length, 1);
});

test("#10 a release that arrives after Claude resumed is ignored", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 20 * S);
  assert.equal((await h.release("s", h.releases[0].token, 21 * S)).reason, "release_superseded");
  assert.equal((await h.release("s", "0123456789abcdef", 21 * S)).reason, "release_superseded");
  await h.stop("s", [], 30 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
});

test("#10 a lost release does not inflate the next task: a late prompt starts fresh", async (t) => {
  const h = harness(t, { backgroundWaitSeconds: 60 });
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 500 * S); // far past the wait limit
  await h.stop("s", [], 560 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 1m 0s"]);
});

test("#10 concurrent sessions are isolated", async (t) => {
  const h = harness(t);
  await h.start("a", 0);
  await h.start("b", 0);
  await h.stop("a", [shell("x")], 10 * S);
  assert.equal((await h.stop("b", [], 20 * S)).sent, true, "session b finishes normally");
  await h.start("a", 30 * S);
  await h.stop("a", [], 40 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 20s", "Task finished after 40s"]);
  assert.equal((await h.release("b", h.releases[0].token, 400 * S)).reason, "release_superseded", "a token never releases another session");
});

test("#10 missing, malformed and unknown metadata", async (t) => {
  const h = harness(t);
  const cases = [
    [{}, true, "no background_tasks field (older Claude Code)"],
    [{ background_tasks: "busy" }, true, "not an array"],
    [{ background_tasks: [null, 5, "x", {}, { id: "" }, { id: 7 }] }, true, "no well-formed entry"],
    [{ background_tasks: [{ id: "z", type: "brand-new-kind" }] }, false, "unknown task type still counts"],
  ];
  for (const [i, [extra, sends, label]] of cases.entries()) {
    const sid = `m${i}`;
    await h.start(sid, 0);
    const out = await h.ev("Done", { session_id: sid, ...extra }, 10 * S);
    assert.equal(out.sent, sends, label);
  }
  // No session id: state could be shared, so keep the v2.0.0 behaviour.
  await h.ev("Start", {}, 0);
  assert.equal((await h.ev("Done", { background_tasks: [shell("a")] }, 10 * S)).sent, true);
  // Absurdly large arrays are bounded and still handled.
  await h.start("big", 0);
  const many = Array.from({ length: 5000 }, (_, i) => shell(`t${i}`));
  assert.equal((await h.stop("big", many, 10 * S)).reason, "background_wait");
});

test("#10 only Claude Code payloads are held", async (t) => {
  const h = harness(t);
  const other = (event, payload, nowMs) => h.ev(event, payload, nowMs, { agent: "Qoder CLI" });
  await other("Start", { session_id: "q" }, 0);
  assert.equal((await other("Done", { session_id: "q", background_tasks: [shell("a")] }, 10 * S)).sent, true);
});

test("#10 duplicate and out-of-order events", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.stop("s", [shell("a")], 10 * S); // duplicate Stop
  await h.start("s", 20 * S);
  await h.start("s", 20 * S); // duplicate resume
  await h.stop("s", [], 30 * S);
  assert.equal((await h.stop("s", [], 30 * S)).reason, "duplicate");
  for (const r of h.releases) assert.equal((await h.release("s", r.token, 400 * S)).reason, "release_superseded");
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
  // Release for a session without state.
  assert.equal((await h.release("nobody", "deadbeefdeadbeef", 0)).reason, "release_superseded");
});

test("#10 permission requests during background execution are delivered", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 20 * S);
  const perm = await h.ev("Input", { session_id: "s", notification_type: "permission_prompt", message: "Allow Bash?" }, 25 * S);
  assert.equal(perm.sent, true);
  await h.stop("s", [], 40 * S);
  assert.equal(h.sent.length, 2);
  assert.equal(h.bodies()[1], "Task finished after 40s");
});

test("#10 StopFailure during a background wait is delivered and ends the task", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 20 * S);
  const err = await h.ev("Error", { session_id: "s", hook_event_name: "StopFailure", error: "rate_limit" }, 40 * S);
  assert.equal(err.sent, true);
  assert.match(h.bodies()[0], /error/i);
  assert.match(h.bodies()[0], /40s/);
  assert.equal((await h.release("s", h.releases[0].token, 400 * S)).reason, "release_superseded");
  assert.equal(h.sent.length, 1);
});

test("#10 tasks without background work finish immediately", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  assert.equal((await h.stop("s", [], 12 * S)).sent, true);
  assert.equal(h.releases.length, 0);
  assert.deepEqual(h.bodies(), ["Task finished after 12s"]);
});

test("#10 filters still apply to the logical task", async (t) => {
  // minSeconds uses the full duration, not the short tail after the last wake-up.
  const min = harness(t, { minSeconds: 30 });
  await min.start("s", 0);
  await min.stop("s", [shell("a")], 20 * S);
  await min.start("s", 50 * S);
  assert.equal((await min.stop("s", [], 55 * S)).sent, true);
  // A short logical task is still filtered.
  await min.start("t", 0);
  assert.equal((await min.stop("t", [], 5 * S)).reason, "below_min_duration");

  // Quiet hours apply to a release as to any Done.
  const quiet = harness(t, { quietHours: { enabled: true, start: "00:00", end: "23:59" } });
  await quiet.start("s", 0);
  await quiet.stop("s", [shell("dev")], 10 * S);
  assert.equal((await quiet.release("s", quiet.releases[0].token, 400 * S, { now: new Date(2026, 0, 1, 12) })).reason, "quiet_hours");

  // Done disabled for Claude: nothing is held or scheduled.
  const off = harness(t, { perAgent: { claude: { events: { done: false } } } });
  await off.start("s", 0);
  assert.equal((await off.stop("s", [shell("a")], 10 * S)).reason, "event_disabled");
  assert.equal(off.releases.length, 0);
});

test("#10 backgroundWaitSeconds: 0 restores the v2.0.0 behaviour", async (t) => {
  const h = harness(t, { backgroundWaitSeconds: 0 });
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("a")], 60 * S)).sent, true);
  assert.equal(h.releases.length, 0);
});

test("#10 backgroundWaitSeconds is validated", () => {
  assert.equal(normalizeConfig({ endpoint: "https://n/t" }).config.backgroundWaitSeconds, 300);
  assert.equal(normalizeConfig({ endpoint: "https://n/t", backgroundWaitSeconds: 0 }).config.backgroundWaitSeconds, 0);
  for (const bad of [-1, 3601, 1.5, "60", null]) {
    const { config, errors } = normalizeConfig({ endpoint: "https://n/t", backgroundWaitSeconds: bad });
    assert.equal(config.backgroundWaitSeconds, 300);
    assert.ok(errors.some((e) => e.startsWith("backgroundWaitSeconds")), String(bad));
  }
});

test("#10 corrupted hold and persistent-task state never breaks delivery", async (t) => {
  const h = harness(t);
  const state = path.join(h.home, ".cli-ping", "state");
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  const hold = fs.readdirSync(state).find((f) => f.endsWith(".hold"));
  fs.writeFileSync(path.join(state, hold), "{not json");
  fs.writeFileSync(path.join(state, hold.replace(/\.hold$/, ".bg")), JSON.stringify({ ids: "nope" }));
  await h.start("s", 20 * S); // unreadable hold: treated as absent, fresh timer
  assert.equal((await h.stop("s", [], 30 * S)).sent, true);
  assert.equal((await h.release("s", h.releases[0].token, 400 * S)).reason, "release_superseded");
  // A hold whose start is missing still holds and later finishes without a duration.
  fs.writeFileSync(path.join(state, hold), JSON.stringify({ start: null, at: 40 * S, ids: ["b"], token: "", resumed: true }));
  assert.equal((await h.stop("s", [], 50 * S)).sent, true);
  assert.equal(h.bodies().at(-1), "Task finished");
});

test("#10 a v2.0.0 config file and installed hook command work unchanged", async (t) => {
  // v2.0.0 configs have no backgroundWaitSeconds: the default applies and nothing errors.
  const h = harness(t, { version: 2, dedupSeconds: 10 });
  const { errors } = normalizeConfig(JSON.parse(fs.readFileSync(path.join(h.home, ".cli-ping", "config.json"), "utf8")));
  assert.deepEqual(errors, []);
  // v2.0.0 hooks pass `--agent "Claude Code" --event Done` with the payload on stdin.
  const a = parseCliArgs(["--agent", CLAUDE, "--event", "Done"]);
  assert.equal(a.releaseToken, "");
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("a")], 10 * S)).reason, "background_wait");
});

test("#10 long session ids stay isolated and bounded", async (t) => {
  const h = harness(t);
  const long = "x".repeat(5000);
  await h.start(long, 0);
  await h.stop(long, [shell("a")], 10 * S);
  assert.equal(h.releases[0].sessionId.length, 256, "the session id handed to the sender is capped");
  await h.stop(long, [], 20 * S);
  assert.equal(h.sent.length, 1);
});

test("#10 end to end: the hook CLI holds the Stop and its detached sender releases it once", async (t) => {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => (received.push(body), res.end("{}")));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-bg-e2e-"));
  t.after(() => (server.close(), fs.rmSync(home, { recursive: true, force: true })));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(
    path.join(home, ".cli-ping", "config.json"),
    JSON.stringify({ endpoint: `http://127.0.0.1:${server.address().port}/t`, minSeconds: 0, privacy: "standard", backgroundWaitSeconds: 1 })
  );
  const hook = (event, payload) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [path.resolve("src/notify-runtime.mjs"), "--agent", CLAUDE, "--event", event], {
        env: { ...process.env, ...homeEnv(home), CLI_PING_DEBUG: "1" },
      });
      let err = "";
      child.stderr.on("data", (d) => (err += d));
      child.on("close", (status) => resolve({ status, reason: err.trim() }));
      child.stdin.end(JSON.stringify(payload));
    });
  assert.deepEqual(await hook("Start", { session_id: "e2e" }), { status: 0, reason: "cli-ping: timer_started" });
  const stopped = await hook("Done", { session_id: "e2e", background_tasks: [shell("dev")] });
  assert.deepEqual(stopped, { status: 0, reason: "cli-ping: background_wait" });
  assert.equal(received.length, 0, "nothing is sent while held");
  const deadline = Date.now() + 15_000;
  while (received.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
  assert.equal(received.length, 1, "the detached sender released the hold");
  assert.match(received[0], /^Task finished after \d+s$/);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(received.length, 1, "released exactly once");
});

test("#10 release arguments are parsed and bounded", () => {
  const a = parseCliArgs(["--agent", CLAUDE, "--event", "done", "--session", "s", "--release-token", "abc123", "--release-after", "5000"]);
  assert.equal(a.releaseToken, "abc123");
  assert.equal(a.releaseAfterMs, 5000);
  assert.equal(parseCliArgs(["--release-after", "nope"]).releaseAfterMs, 0);
  assert.equal(parseCliArgs(["--release-after", "999999999"]).releaseAfterMs, 3600 * S);
  assert.equal(parseCliArgs([]).releaseToken, "");
});
