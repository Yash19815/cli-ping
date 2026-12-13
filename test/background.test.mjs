// Issue #10: Claude Code ends its turn while background tasks run, then starts
// a new turn on its own when they finish. One logical task must produce one
// "Done", with its full duration, and only on affirmative evidence: a Stop that
// reports nothing in flight (or carries no metadata in a session that never held, as older versions).
// Elapsed time, unchanged task ids and repeated wake-ups prove nothing.
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOCK_BUSY, LOCK_UNAVAILABLE, backgroundPending, normalizeConfig, notifyEvent, parseCliArgs, sessionKey, withSessionLock } from "../src/notify-runtime.mjs";

const CLAUDE = "Claude Code";
const S = 1000;
const M = 60 * S;
const RUNTIME = fileURLToPath(new URL("../src/notify-runtime.mjs", import.meta.url));
const shell = (id, status = "running") => ({ id, type: "shell", status, description: `secret-desc-${id}`, command: `secret-cmd-${id}` });

function harness(t, cfg = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-bg-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  const configFile = path.join(home, ".cli-ping", "config.json");
  let config = { endpoint: "https://n.example/t", privacy: "standard", minSeconds: 0, ...cfg };
  const save = (extra) => fs.writeFileSync(configFile, JSON.stringify((config = { ...config, ...extra })));
  save({});
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sent = [];
  const fetchImpl = async (url, init) => (sent.push({ title: init.headers.Title, body: init.body }), { ok: true, status: 200 });
  const ev = (event, payload, nowMs, agent = CLAUDE) => notifyEvent({ agent, event, payload, homeDir: home, fetchImpl, nowMs });
  const stop = (sid, tasks, nowMs, extra = {}) =>
    ev("Done", { session_id: sid, hook_event_name: "Stop", background_tasks: tasks, session_crons: [], ...extra }, nowMs);
  const start = (sid, nowMs) => ev("Start", { session_id: sid, hook_event_name: "UserPromptSubmit", prompt: "x" }, nowMs);
  const end = (sid, nowMs, reason = "other") => ev("End", { session_id: sid, hook_event_name: "SessionEnd", reason }, nowMs);
  const stateDir = path.join(home, ".cli-ping", "state");
  const stateFile = (sid, ext) => path.join(stateDir, `${sessionKey("claude", sid)}.${ext}`);
  const bodies = () => sent.map((s) => s.body);
  return { home, sent, save, ev, stop, start, end, stateDir, stateFile, bodies };
}

test("#10 single background command: one Done with the full duration (original failure)", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  const paused = await h.stop("s", [shell("a")], 60 * S);
  assert.equal(paused.sent, false);
  assert.equal(paused.reason, "background_wait");
  await h.start("s", 120 * S); // Claude resumes on its own when the command ends
  assert.equal((await h.stop("s", [], 180 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 3m 0s"]);
});

for (const minutes of [5, 10, 30, 60]) {
  test(`#10 a ${minutes}-minute finite build sends only the final Done, with the total duration`, async (t) => {
    const h = harness(t, { minSeconds: 10 }); // the default filter must apply to the whole task
    await h.start("s", 0);
    await h.stop("s", [shell("build")], 1 * S);
    await h.start("s", minutes * M); // the build ends; Claude wakes
    await h.stop("s", [], minutes * M + 2 * S);
    const expected = minutes < 60 ? `Task finished after ${minutes}m 2s` : "Task finished after 1h 0m";
    assert.deepEqual(h.bodies(), [expected]);
  });
}

test("#10 no Done is ever caused by elapsed time: a six-hour wait still ends with one genuine Done", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("build")], 12 * S);
  // Nothing else happens for six hours: there is no timer, no sender, no alert.
  assert.deepEqual(h.bodies(), []);
  await h.start("s", 6 * 60 * M);
  await h.stop("s", [], 6 * 60 * M + 30 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 6h 0m"]);
});

test("#10 a finite task with unchanged ids after a status prompt is still held, not called persistent", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("build")], 12 * S);
  await h.start("s", 60 * S); // the user asks how the build is going
  assert.equal((await h.stop("s", [shell("build")], 72 * S)).reason, "background_wait");
  await h.start("s", 61 * S); // a wake-up that did not finish anything
  assert.equal((await h.stop("s", [shell("build")], 75 * S)).reason, "background_wait");
  assert.deepEqual(h.bodies(), []);
  await h.start("s", 20 * M); // the build finishes
  await h.stop("s", [], 20 * M + 5 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 20m 5s"]);
});

test("#10 sequential background commands keep one timer and send once", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("build")], 10 * S)).reason, "background_wait");
  await h.start("s", 12 * M);
  assert.equal((await h.stop("s", [shell("test")], 12 * M + 10 * S)).reason, "background_wait");
  await h.start("s", 40 * M);
  assert.equal((await h.stop("s", [], 40 * M + 10 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 40m 10s"]);
});

test("#10 parallel background commands: held until the last one is processed", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a"), shell("b")], 10 * S);
  await h.start("s", 10 * M); // a finished
  assert.equal((await h.stop("s", [shell("b")], 10 * M + 5 * S)).reason, "background_wait");
  await h.start("s", 30 * M); // b finished
  await h.stop("s", [], 30 * M + 5 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 30m 5s"]);
});

test("#10 finished, failed or cancelled tasks still listed mean a result is awaiting processing", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  for (const [i, status] of ["completed", "failed", "killed", "something_new"].entries()) {
    assert.equal((await h.stop("s", [shell("a", status)], (10 + i) * S)).reason, "background_wait", status);
  }
  await h.start("s", 20 * S);
  await h.stop("s", [], 30 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
});

test("#10 a one-shot scheduled wakeup holds; a recurring cron does not", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  const once = { id: "c1", schedule: "5 10 13 12 *", recurring: false, prompt: "check the build" };
  assert.equal((await h.stop("s", [], 10 * S, { session_crons: [once] })).reason, "background_wait");
  await h.start("s", 5 * M); // the wakeup fires
  const recurring = { id: "c2", schedule: "0 9 * * 1-5", recurring: true, prompt: "daily" };
  assert.equal((await h.stop("s", [], 5 * M + 10 * S, { session_crons: [recurring] })).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 5m 10s"]);
});

test("#10 a persistent server is never declared finished: no Done while it runs, one when it stops", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("dev")], 20 * S); // `npm run dev` in the background
  await h.start("s", 2 * 60 * M); // the user returns with new work
  assert.equal((await h.stop("s", [shell("dev")], 2 * 60 * M + 30 * S)).reason, "background_wait");
  assert.deepEqual(h.bodies(), [], "metadata cannot tell a server from a long build, so no completion is claimed");
  await h.start("s", 3 * 60 * M); // "stop the dev server"
  await h.stop("s", [], 3 * 60 * M + 5 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 3h 0m"]);
});

test("#10 waitForBackgroundTasks: false restores the v2.0.0 Done on every Stop", async (t) => {
  const h = harness(t, { waitForBackgroundTasks: false });
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("dev")], 20 * S)).sent, true);
  await h.start("s", 60 * S);
  assert.equal((await h.stop("s", [shell("dev")], 90 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 20s", "Task finished after 30s"]);
});

test("#10 turning waitForBackgroundTasks off during a hold closes it at the next Stop", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("dev")], 20 * S);
  h.save({ waitForBackgroundTasks: false });
  await h.start("s", 60 * S);
  await h.stop("s", [shell("dev")], 90 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 1m 30s"]);
  assert.equal(fs.existsSync(h.stateFile("s", "hold")), false);
});

test("#10 concurrent sessions are isolated", async (t) => {
  const h = harness(t);
  await h.start("A", 0);
  await h.start("B", 5 * S);
  await h.stop("A", [shell("same-id")], 10 * S);
  await h.stop("B", [], 20 * S); // B has no background work
  await h.end("B", 25 * S);
  await h.start("A", 60 * S);
  await h.stop("A", [], 70 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 15s", "Task finished after 1m 10s"]);
});

test("#10 SessionEnd discards a held task: nothing is sent, and the next task starts fresh", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("build")], 12 * S);
  const ended = await h.end("s", 30 * S);
  assert.equal(ended.sent, false);
  assert.equal(ended.reason, "session_ended");
  assert.equal(fs.existsSync(h.stateFile("s", "hold")), false);
  assert.equal(fs.existsSync(h.stateFile("s", "timer")), false);
  await h.start("s", 60 * S); // `claude --resume` of the same session
  await h.stop("s", [], 72 * S);
  assert.deepEqual(h.bodies(), ["Task finished after 12s"]);
});

test("#10 SessionEnd while idle or without state is harmless", async (t) => {
  const h = harness(t);
  assert.equal((await h.end("never-seen", 0)).reason, "session_ended");
  await h.start("s", 0);
  await h.stop("s", [], 30 * S);
  assert.equal((await h.end("s", 31 * S, "prompt_input_exit")).reason, "session_ended");
  assert.deepEqual(h.bodies(), ["Task finished after 30s"]);
});

test("#10 duplicate and out-of-order events", async (t) => {
  const h = harness(t);
  // A Stop with no prior Start and nothing in flight: legacy behaviour, no duration.
  assert.equal((await h.stop("s", [], 1 * S)).sent, true);
  await h.start("s", 10 * S);
  await h.start("s", 11 * S); // repeated Start: the later one wins, as in v2.0.0
  await h.stop("s", [shell("a")], 20 * S);
  assert.equal((await h.stop("s", [shell("a")], 20 * S)).reason, "background_wait", "repeated held Stop");
  await h.start("s", 40 * S);
  assert.equal((await h.stop("s", [], 50 * S)).sent, true);
  assert.equal((await h.stop("s", [], 51 * S)).reason, "duplicate", "repeated final Stop");
  assert.deepEqual(h.bodies(), ["Task finished", "Task finished after 39s"]);
});

test("#10 a Stop with work in flight but no prior Start still holds, without a start", async (t) => {
  const h = harness(t);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 20 * S);
  await h.stop("s", [], 30 * S);
  assert.deepEqual(h.bodies(), ["Task finished"]);
});

test("#10 permission and question alerts are delivered during a wait without ending it", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 30 * S);
  for (const type of ["permission_prompt", "elicitation_dialog"]) {
    const r = await h.ev("Input", { session_id: "s", notification_type: type, message: "Claude needs your permission to use Bash" }, 40 * S);
    assert.equal(r.sent, true, type);
  }
  assert.ok(fs.existsSync(h.stateFile("s", "hold")), "an attention alert does not end the held task");
  await h.stop("s", [], 60 * S);
  assert.equal(h.bodies().at(-1), "Task finished after 1m 0s");
  assert.equal(h.sent.length, 3);
});

// Round 3: a failed turn, like an interrupted one, does not stop background shells. The error reports its own
// turn; the hold keeps the task's start until a Stop reports the work finished (earlier candidates ended the task).
test("#10 StopFailure during a wait reports the failed turn and keeps the task held", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  await h.start("s", 30 * S);
  const r = await h.ev("Error", { session_id: "s", hook_event_name: "StopFailure", error: "rate_limit" }, 72 * S);
  assert.equal(r.sent, true);
  assert.match(h.bodies()[0], /after 42s/);
  assert.equal(fs.existsSync(h.stateFile("s", "hold")), true);
});

for (const [name, fields] of [
  ["absent", { background_tasks: undefined, session_crons: undefined }],
  ["null", { background_tasks: null }],
  ["non-array", { background_tasks: "unavailable" }],
]) {
  // Round 2 (N1): unavailable metadata is not evidence that held work finished.
  test(`#10 ${name} metadata after a hold keeps the hold; an empty list then completes it once`, async (t) => {
    const h = harness(t);
    await h.start("s", 0);
    await h.stop("s", [shell("a")], 12 * S);
    await h.start("s", 90 * S);
    assert.equal((await h.stop("s", undefined, 102 * S, fields)).reason, "background_unknown");
    assert.ok(fs.existsSync(h.stateFile("s", "hold")), "the established hold survives");
    await h.start("s", 150 * S);
    assert.equal((await h.stop("s", [], 160 * S)).sent, true);
    assert.equal((await h.stop("s", [], 161 * S)).reason, "duplicate");
    assert.deepEqual(h.bodies(), ["Task finished after 2m 40s"]);
  });
}

test("#10 older Claude Code without metadata keeps the v2.0.0 behaviour", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  assert.equal((await h.ev("Done", { session_id: "s", hook_event_name: "Stop" }, 12 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 12s"]);
  assert.equal(fs.existsSync(h.stateFile("s", "hold")), false);
});

test("#10 malformed entries still mean work is in flight; huge lists stay bounded", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  assert.equal((await h.stop("s", [null, 7, "x", {}], 10 * S)).reason, "background_wait");
  const many = Array.from({ length: 5000 }, (_, i) => shell(`t${i}`));
  assert.equal((await h.stop("s", many, 20 * S)).reason, "background_wait");
  assert.ok(fs.statSync(h.stateFile("s", "hold")).size < 200, "the hold stores no task details");
  assert.deepEqual([backgroundPending({}), backgroundPending({ background_tasks: [] }), backgroundPending({ background_tasks: [{}] })], [null, false, true]);
  assert.equal(backgroundPending({ background_tasks: [], session_crons: "x" }), false);
});

test("#10 corrupted hold state never breaks delivery", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  fs.writeFileSync(h.stateFile("s", "hold"), "{not json");
  await h.start("s", 20 * S);
  assert.equal((await h.stop("s", [], 30 * S)).sent, true); // unreadable hold: treated as absent
  await h.start("s", 40 * S);
  await h.stop("s", [shell("b")], 50 * S);
  fs.writeFileSync(h.stateFile("s", "hold"), JSON.stringify({ start: "nope", at: 1 }));
  assert.equal((await h.stop("s", [], 60 * S)).sent, true);
  assert.deepEqual(h.bodies(), ["Task finished after 10s", "Task finished"]);
});

test("#10 filters apply to the logical task: minSeconds, quiet hours, Done disabled", async (t) => {
  const h = harness(t, { minSeconds: 10 });
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 2 * S);
  await h.start("s", 4 * S);
  assert.equal((await h.stop("s", [], 6 * S)).reason, "below_min_duration");

  const q = harness(t, { quietHours: { enabled: true, start: "00:00", end: "23:59" } });
  await q.start("s", 0);
  await q.stop("s", [shell("a")], 10 * S);
  assert.equal((await q.stop("s", [], 20 * S)).reason, "quiet_hours");
  assert.equal(fs.existsSync(q.stateFile("s", "hold")), false);

  const d = harness(t, { events: { done: false, input: true, error: true } });
  await d.start("s", 0);
  await d.stop("s", [shell("a")], 10 * S);
  assert.equal((await d.stop("s", [], 20 * S)).reason, "event_disabled");
  assert.equal(h.sent.length + q.sent.length + d.sent.length, 0);
});

test("#10 other agents and session-less payloads are unaffected", async (t) => {
  const h = harness(t);
  await h.ev("Start", { session_id: "s" }, 0, "OpenAI Codex");
  assert.equal((await h.ev("Done", { session_id: "s", background_tasks: [shell("a")] }, 10 * S, "OpenAI Codex")).sent, true);
  await h.ev("Start", {}, 0);
  assert.equal((await h.ev("Done", { background_tasks: [shell("a")] }, 10 * S)).sent, true);
  assert.equal(h.sent.length, 2);
});

test("#10 no command, description or prompt text enters state or alerts", async (t) => {
  const h = harness(t);
  await h.start("s", 0);
  await h.stop("s", [shell("a")], 10 * S);
  const state = fs.readdirSync(h.stateDir).map((f) => fs.readFileSync(path.join(h.stateDir, f), "utf8")).join("\n");
  assert.doesNotMatch(state, /secret-/);
  await h.stop("s", [], 20 * S);
  assert.doesNotMatch(h.bodies().join("\n"), /secret-/);
});

test("#10 a v2.0.0 config, a leftover backgroundWaitSeconds key and the v2.0.0 hook command work unchanged", async (t) => {
  const h = harness(t, { version: 2, dedupSeconds: 10, backgroundWaitSeconds: 300 });
  const { config, errors } = normalizeConfig(JSON.parse(fs.readFileSync(path.join(h.home, ".cli-ping", "config.json"), "utf8")));
  assert.deepEqual(errors, []);
  assert.equal(config.waitForBackgroundTasks, true); // the leftover key is inert: see the source check below
  assert.equal(normalizeConfig({ endpoint: "https://n.example/t", waitForBackgroundTasks: "yes" }).errors.length, 1);
  const a = parseCliArgs(["--agent", CLAUDE, "--event", "Done", "--release-token", "x", "--release-after", "5"]);
  assert.equal(a.event, "Done");
  assert.equal("releaseToken" in a, false, "there is no deferred sender to address");
  await h.start("s", 0);
  assert.equal((await h.stop("s", [shell("a")], 10 * S)).reason, "background_wait");
});

// ---------------------------------------------------------------------------
// Atomic transitions across hook processes
// ---------------------------------------------------------------------------

test("#10 session lock: a waiting transition runs only after the holder releases", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-lock-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, "k.lock");
  fs.writeFileSync(lock, "other-process");
  const order = [];
  let waits = 0;
  const result = withSessionLock(lock, () => (order.push("ran"), 42), {
    pause: () => {
      order.push("wait");
      if (++waits === 3) fs.rmSync(lock); // the other process finishes
    },
  });
  assert.equal(result, 42);
  assert.deepEqual(order, ["wait", "wait", "wait", "ran"]);
  assert.equal(fs.existsSync(lock), false, "released after use");
});

// Round 2 (N2) reversed the old contract: a lock that cannot be had never runs the callback.
test("#10 session lock: a dead owner's lock is taken over; a stuck live one is never bypassed", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-lock-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, "k.lock");
  fs.writeFileSync(lock, "crashed"); // no readable owner: recovered once older than the backstop
  const old = new Date(Date.now() - 11 * M);
  fs.utimesSync(lock, old, old);
  assert.equal(withSessionLock(lock, () => "took over", { pause: () => assert.fail("must not wait") }), "took over");

  fs.writeFileSync(lock, String(process.pid)); // a live owner (bare pid, as earlier candidates wrote)
  let clock = Date.now();
  const r = withSessionLock(lock, () => assert.fail("must not run unlocked"), { waitMs: 100, now: () => clock, pause: () => (clock += 50) });
  assert.equal(r, LOCK_BUSY);
  assert.ok(fs.existsSync(lock), "someone else's lock is left alone");

  assert.equal(withSessionLock(path.join(dir, "missing", "k.lock"), () => assert.fail("must not run")), LOCK_UNAVAILABLE);
  assert.throws(() => withSessionLock(path.join(dir, "e.lock"), () => { throw new Error("boom"); }), /boom/);
  assert.equal(fs.existsSync(path.join(dir, "e.lock")), false, "released after an exception");
});

// Hook processes as Claude Code runs them: real `node notify-runtime.mjs` children.
function sink(t) {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => (received.push(body), res.end("{}")));
  });
  t.after(() => server.close());
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ received, port: server.address().port })));
}

function hookProcess(home, event, payload, extraArgs = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...extraArgs, RUNTIME, "--agent", CLAUDE, "--event", event], {
      env: { ...homeEnv(home), CLI_PING_HOME: home, CLI_PING_DEBUG: "1" },
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
    });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (status) => resolve({ status, reason: err.trim(), child }));
    child.stdin.end(JSON.stringify(payload));
  });
}

function processHome(t, port) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-bgp-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify({ endpoint: `http://127.0.0.1:${port}/t`, privacy: "standard", minSeconds: 0 }));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test("#10 end to end through real hook processes: held, resumed, one Done", async (t) => {
  const { received, port } = await sink(t);
  const home = processHome(t, port);
  const stop = (tasks) => hookProcess(home, "Done", { session_id: "e2e", hook_event_name: "Stop", background_tasks: tasks, session_crons: [] });
  assert.deepEqual((await hookProcess(home, "Start", { session_id: "e2e" })).reason, "cli-ping: timer_started");
  assert.equal((await stop([shell("build")])).reason, "cli-ping: background_wait");
  assert.equal((await hookProcess(home, "Start", { session_id: "e2e" })).reason, "cli-ping: timer_started");
  assert.equal((await stop([])).reason, "cli-ping: sent");
  assert.equal(received.length, 1);
  assert.match(received[0], /^Task finished after \d+s$/);
  const left = fs.readdirSync(path.join(home, ".cli-ping", "state")).filter((f) => /\.(hold|lock|timer)$/.test(f));
  assert.deepEqual(left, [], "no hold, lock or running timer is left behind");
});

test("#10 two concurrent final Stop processes deliver exactly one Done", async (t) => {
  const { received, port } = await sink(t);
  const home = processHome(t, port);
  await hookProcess(home, "Start", { session_id: "dup" });
  await hookProcess(home, "Done", { session_id: "dup", background_tasks: [shell("a")], session_crons: [] });
  const final = { session_id: "dup", background_tasks: [], session_crons: [] };
  const results = await Promise.all([hookProcess(home, "Done", final), hookProcess(home, "Done", final)]);
  assert.deepEqual(results.map((r) => r.status), [0, 0]);
  assert.equal(received.length, 1, JSON.stringify(results.map((r) => r.reason)));
});

// Completion/resume race: the closing Stop is paused after it has read the hold
// (a barrier inside its transition); a Start from another process must not
// interleave, or the closing Stop would delete the new turn's timer.
const RACE_WORKER = `
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const [runtime, home, holdFile, barrier, go, out, now] = process.argv.slice(2);
const read = fs.readFileSync;
let paused = false;
fs.readFileSync = function (file, ...rest) {
  const v = read.call(this, file, ...rest);
  if (String(file) === holdFile && !paused) {
    paused = true;
    fs.writeFileSync(barrier, "read");
    const limit = Date.now() + 15000;
    while (!fs.existsSync(go) && Date.now() < limit) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
  return v;
};
const { notifyEvent } = await import(pathToFileURL(runtime));
const bodies = [];
const result = await notifyEvent({ agent: "Claude Code", event: "Done", homeDir: home, nowMs: Number(now),
  payload: { session_id: "race", background_tasks: [], session_crons: [] },
  fetchImpl: async (u, init) => (bodies.push(init.body), { ok: true, status: 200 }) });
fs.writeFileSync(out, JSON.stringify({ result, bodies }));
`;

test("#10 a completion and a new turn from separate processes are serialised (no lost timer)", async (t) => {
  const h = harness(t);
  const t0 = Date.now() - 60 * S;
  await h.start("race", t0);
  await h.stop("race", [shell("a")], t0 + 12 * S);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-race-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [worker, barrier, go, out] = ["worker.mjs", "barrier", "go", "out.json"].map((f) => path.join(dir, f));
  fs.writeFileSync(worker, RACE_WORKER);
  const closing = new Promise((resolve) => {
    const c = spawn(process.execPath, [worker, RUNTIME, h.home, h.stateFile("race", "hold"), barrier, go, out, String(t0 + 30 * S)], { stdio: "ignore", windowsHide: true });
    c.on("close", resolve);
  });
  for (let i = 0; i < 1500 && !fs.existsSync(barrier); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(fs.existsSync(barrier), "the closing Stop reached its barrier");

  // A new prompt arrives from another hook process while the Stop is mid-transition.
  let startDone = false;
  const starting = hookProcess(h.home, "Start", { session_id: "race" }).then((r) => ((startDone = true), r));
  for (let i = 0; i < 100 && !startDone; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(startDone, false, "the Start waits for the session lock");
  fs.writeFileSync(go, "go");
  assert.equal(await closing, 0);
  assert.equal((await starting).status, 0);

  const { result, bodies } = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(result.sent, true);
  assert.deepEqual(bodies, ["Task finished after 30s"], "the original start is kept");
  assert.ok(fs.existsSync(h.stateFile("race", "timer")), "the new turn's timer survived");
  assert.equal(fs.existsSync(h.stateFile("race", "hold")), false);
});

test("#10 the Claude adapter registers SessionEnd, and not Interrupt (older versions warn on unknown events)", async () => {
  const { EVENTS } = await import("../src/adapters/claude.mjs");
  assert.deepEqual(EVENTS.SessionEnd, { event: "End", timeout: 5 });
  assert.equal(EVENTS.Interrupt, undefined);
  assert.deepEqual(Object.keys(EVENTS), ["UserPromptSubmit", "Stop", "StopFailure", "Notification", "SessionEnd"]);
});

test("#10 the runtime still imports only node: modules", () => {
  const src = fs.readFileSync(RUNTIME, "utf8");
  for (const m of src.matchAll(/^import .* from "([^"]+)";$/gm)) assert.match(m[1], /^node:/);
  assert.doesNotMatch(src, /release-token|spawnRelease|backgroundWaitSeconds/, "no deferred sender remains");
  assert.ok(pathToFileURL(RUNTIME));
});
