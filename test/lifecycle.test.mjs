// Claude Code session lifecycle (v2.0.1 acceptance round 2). The model:
//   session  = session_id (state is keyed by it)
//   turn     = prompt_id: new for every turn, automatic wakes included; shared by
//              that turn's UserPromptSubmit, Stop, Interrupt and SessionEnd
//   task     = one or more turns linked by a hold (no upstream id exists)
// States: IDLE, RUNNING (timer), HELD (hold), ENDED (tombstone), HELD+RUNNING.
// Completion needs affirmative evidence (an empty background_tasks list);
// unknown metadata never completes a hold; Interrupt and StopFailure end only
// their turn (background shells keep running: live, round 3); SessionEnd ends
// the session; a terminal event changes only state it can be attributed to.
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LOCK_BUSY, LOCK_UNAVAILABLE, notifyEvent, pruneState, sessionKey, withSessionLock } from "../src/notify-runtime.mjs";

const S = 1000;
const RUNTIME = fileURLToPath(new URL("../src/notify-runtime.mjs", import.meta.url));
const run = (id) => ({ id, type: "shell", status: "running", description: "d", command: "c" });

function harness(t, cfg = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-life-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify({ endpoint: "https://n.example/t", privacy: "standard", minSeconds: 0, ...cfg }));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const sent = [];
  const fetchImpl = async (_url, init) => (sent.push(init.body), { ok: true, status: 200 });
  const ev = (event, payload, sec) => notifyEvent({ agent: "Claude Code", event, payload, homeDir: home, fetchImpl, nowMs: sec * S });
  const file = (ext, sid = "s") => path.join(home, ".cli-ping", "state", `${sessionKey("claude", sid)}.${ext}`);
  return { home, sent, ev, file };
}

// Step language for the transition matrix. `p` is the prompt_id (omitted = legacy payload without one).
//   ["start", sec, p]           UserPromptSubmit
//   ["stop", sec, tasks, p]     Stop; tasks: array, or "absent" | null | a string | an object (unknown metadata)
//   ["end", sec, p]             SessionEnd
//   ["interrupt", sec, p]       Interrupt
//   ["fail", sec, p]            StopFailure
//   ["ask", sec]                Notification (permission prompt)
async function play(h, steps, sid = "s") {
  const results = [];
  for (const [kind, sec, a, b] of steps) {
    const ids = (p) => ({ session_id: sid, ...(p ? { prompt_id: p } : {}) });
    let r;
    if (kind === "start") r = await h.ev("Start", { ...ids(a), hook_event_name: "UserPromptSubmit", prompt: "x" }, sec);
    if (kind === "stop") {
      const meta = Array.isArray(a) ? { background_tasks: a.map(run), session_crons: [] } : a === "absent" ? {} : { background_tasks: a };
      r = await h.ev("Done", { ...ids(b), hook_event_name: "Stop", ...meta }, sec);
    }
    if (kind === "end") r = await h.ev("End", { ...ids(a), hook_event_name: "SessionEnd", reason: "other" }, sec);
    if (kind === "interrupt") r = await h.ev("Cancel", { ...ids(a), hook_event_name: "Interrupt", source: "user", reason: "stop" }, sec);
    if (kind === "fail") r = await h.ev("Error", { ...ids(a), hook_event_name: "StopFailure", error: "server_error" }, sec);
    if (kind === "ask") r = await h.ev("Input", { ...ids(a), notification_type: "permission_prompt", message: "Claude needs your permission" }, sec);
    results.push(r);
  }
  return results;
}

const DONE = (d) => `Task finished${d ? ` after ${d}` : ""}`;

// [name, steps, expected bodies, expected state after { hold, timer, ended }, config]
const MATRIX = [
  // Valid transitions
  ["IDLE -start-> RUNNING -stop[]-> IDLE", [["start", 0, "P1"], ["stop", 12, [], "P1"]], [DONE("12s")], { hold: false, timer: false }],
  ["RUNNING -stop[a]-> HELD -start-> HELD+RUNNING -stop[]-> IDLE", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["stop", 62, [], "P2"]], [DONE("1m 2s")], { hold: false, timer: false }],
  ["HELD -stop[a] (status wake, same work)-> HELD", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 30, "P2"], ["stop", 31, ["a"], "P2"]], [], { hold: true, timer: false }],
  // A failed turn is reported with its own duration; it says nothing about the background work, which keeps the hold.
  ["HELD -fail-> HELD: the error reports its turn, the hold is kept", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["fail", 70, "P2"]], ["Stopped with an error (server error) after 10s"], { hold: true, timer: false }],
  ["HELD -fail-> HELD -stop[]-> IDLE: the build's completion still reports the whole task", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["fail", 70, "P2"], ["start", 1200, "P3"], ["stop", 1205, [], "P3"]], ["Stopped with an error (server error) after 10s", DONE("20m 5s")], { hold: false }, { minSeconds: 10 }],
  ["HELD -ask-> HELD (attention alert, hold kept)", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["ask", 61]], ["Needs your input (permission prompt)"], { hold: true, timer: true }],
  ["RUNNING -interrupt-> IDLE, silently", [["start", 0, "P1"], ["interrupt", 5, "P1"]], [], { hold: false, timer: false }],
  ["HELD+RUNNING -interrupt-> HELD: the interrupt ends its turn, the background work keeps the hold", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"]], [], { hold: true, timer: false }],
  ["HELD -end-> ENDED, silently", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["end", 60, "P1"]], [], { hold: false, timer: false, ended: true }],
  ["ENDED -start-> RUNNING (resumed session)", [["start", 0, "P1"], ["end", 5, "P1"], ["start", 90, "P2"], ["stop", 102, [], "P2"]], [DONE("12s")], { hold: false, timer: false, ended: false }],
  // Unknown or contradictory metadata (N1)
  ...["absent", null, "unknown", { running: true }].map((meta) => [
    `HELD -stop[${JSON.stringify(meta)}]-> HELD: unknown metadata is not completion`,
    [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["stop", 62, meta, "P2"]],
    [],
    { hold: true, timer: false },
  ]),
  ["HELD -stop[unknown]-> HELD -stop[]-> IDLE: completes on evidence, original start", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["stop", 62, "absent", "P2"], ["start", 90, "P3"], ["stop", 95, [], "P3"]], [DONE("1m 35s")], { hold: false }],
  ["IDLE -stop[absent]-> legacy Done (no hold was ever established)", [["start", 0], ["stop", 12, "absent"]], [DONE("12s")], { hold: false }],
  // Interrupts and held background work (round 3 F1). Live (Claude Code 2.1.346, SDK interrupt): an interrupted
  // turn gets no Stop, and a background shell started earlier keeps running and wakes Claude later.
  ...[10, 0].map((min) => [
    `F1 (H29/H30, minSeconds ${min}): hold, an unrelated turn interrupted, the build's wake reports the whole task`,
    [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 64, "P2"], ["start", 1200, "P3"], ["stop", 1205, [], "P3"]],
    [DONE("20m 5s")],
    { hold: false, timer: false },
    { minSeconds: min },
  ]),
  ["F1: work still running after an interrupt stays held through an unrelated turn, then completes once", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"], ["start", 600, "P3"], ["stop", 612, ["a"], "P3"], ["start", 1200, "P4"], ["stop", 1203, [], "P4"]], [DONE("20m 3s")], { hold: false }, { minSeconds: 10 }],
  ["F1: successive interrupts keep one hold and its start", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"], ["start", 120, "P3"], ["interrupt", 121, "P3"], ["start", 180, "P4"], ["interrupt", 181, "P4"], ["start", 900, "P5"], ["stop", 902, [], "P5"]], [DONE("15m 2s")], { hold: false, timer: false }, { minSeconds: 10 }],
  ["F1: a late Interrupt naming the turn that established the hold changes nothing", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["interrupt", 3, "P1"], ["start", 900, "P2"], ["stop", 905, [], "P2"]], [DONE("15m 5s")], { hold: false }, { minSeconds: 10 }],
  ["F1: a Stop after the Interrupt of the same turn is stale and cannot close the hold", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"], ["stop", 62, [], "P2"], ["start", 1200, "P3"], ["stop", 1201, [], "P3"]], [DONE("20m 1s")], { hold: false }],
  ["F1: SessionEnd after an interrupt (naming the interrupted turn) ends the held task silently", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"], ["end", 62, "P2"]], [], { hold: false, timer: false, ended: true }],
  // Documented limit: the Interrupt input has no background_tasks, so work started by a turn interrupted before its
  // Stop leaves no evidence; its wake is timed from the wake turn (no hold is invented).
  ["limit: interrupted before its Stop, the first turn leaves nothing to hold", [["start", 0, "P1"], ["interrupt", 5, "P1"], ["start", 900, "P2"], ["stop", 905, [], "P2"]], [DONE("5s")], { hold: false, timer: false }],
  // Round 2 fixtures 23 and 24 (reviewer holdout), corrected. Originally: hold, then an unrelated prompt with no
  // Interrupt, expected "12s" (23) and no alert under minSeconds 10 (24). Live, an automatic wake is a new turn
  // with a new prompt_id and no field marking it automatic, so this sequence is indistinguishable from the build
  // finishing and waking Claude; only the prompt text differs (classifying it is out of bounds). The held start is
  // kept: an inflated duration, never a lost or premature Done (V2.0.1_INVESTIGATION.md, N3).
  ["round 2 fixture 23 (corrected): an unannounced cancellation is indistinguishable from a wake; the held start is kept", [["start", 0], ["stop", 2, ["a"]], ["start", 600], ["stop", 612, []]], [DONE("10m 12s")], { hold: false }],
  // Round 3 holdout H12, corrected for the same reason: it expected the Interrupt of P2 to cancel P1's held work
  // and P3's 1 s Stop to stay filtered. P3's empty Stop is the evidence that the held work is over.
  ["round 3 H12 (corrected): after an interrupt, the next empty Stop completes the held task at its start", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 600, "P2"], ["interrupt", 601, "P2"], ["start", 700, "P3"], ["stop", 701, [], "P3"]], [DONE("11m 41s")], { hold: false }, { minSeconds: 10 }],
  ["round 2 fixture 24 (corrected): the same sequence passes minSeconds on the held duration", [["start", 0], ["stop", 2, ["a"]], ["start", 600], ["stop", 601, []]], [DONE("10m 1s")], { hold: false }, { minSeconds: 10 }],
  // Late and out-of-order terminal events (N4)
  ["late Stop after SessionEnd does not claim completion", [["start", 0], ["stop", 2, ["a"]], ["end", 60], ["stop", 61, []]], [], { hold: false, ended: true }],
  // Round 4 G2 (corrected; was "late SessionEnd keeps a newer prompt's clock (no ids)", expecting 12s): without
  // ids nothing shows the End is late, and an accepted End is terminal until a new Start.
  ["SessionEnd without ids ends the running turn too; its Stop is silent", [["start", 0], ["stop", 2, ["a"]], ["start", 90], ["end", 91], ["stop", 102, []]], [], { hold: false, timer: false, ended: true }],
  ["G2 (A14): an accepted SessionEnd with a fresh id ends the running turn; its late Stop is silent, the next turn is timed alone", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["end", 65, "P99"], ["stop", 72, [], "P2"], ["start", 90, "P3"], ["stop", 102, [], "P3"]], [DONE("12s")], { hold: false, timer: false, ended: false }],
  ["G2 (A15): a SessionEnd without prompt_id ends the running turn", [["start", 0, "P1"], ["end", 5], ["stop", 12, [], "P1"]], [], { timer: false, ended: true }],
  ["late SessionEnd of an older turn keeps the newer turn running (ids)", [["start", 0, "P1"], ["stop", 5, [], "P1"], ["start", 90, "P2"], ["end", 91, "P1"], ["stop", 102, [], "P2"]], [DONE("5s"), DONE("12s")], { timer: false }],
  // Round 3 F2: a SessionEnd naming a turn older than the latest started one is stale for every state object.
  ["F2 (H10): late SessionEnd of the holding turn while a newer turn runs keeps the hold and the clock", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 300, "P2"], ["end", 301, "P1"], ["stop", 310, [], "P2"]], [DONE("5m 10s")], { hold: false, ended: false }],
  ["F2 (H11): late SessionEnd of an older turn keeps a newer task's hold", [["start", 0, "P1"], ["stop", 5, [], "P1"], ["start", 60, "P2"], ["stop", 62, ["a"], "P2"], ["end", 100, "P1"], ["start", 260, "P3"], ["stop", 270, [], "P3"]], [DONE("5s"), DONE("3m 30s")], { hold: false, ended: false }],
  // Live (interactive 2.1.346): `/exit` is a local command; its SessionEnd carries a prompt_id that no
  // UserPromptSubmit carried. Unseen is not older (ids are unordered), so it ends the session.
  ["F2/live: SessionEnd with a prompt_id no turn carried (/exit, /clear) ends a held session", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["end", 60, "P9"]], [], { hold: false, timer: false, ended: true }],
  ["F2/live: the same after an interrupted turn", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["interrupt", 61, "P2"], ["end", 70, "P9"], ["stop", 71, [], "P2"]], [], { hold: false, timer: false, ended: true }],
  // Live (interactive 2.1.346, Ctrl+Enter): the turn ends with no Interrupt and no Stop; the queued message
  // submits with the interrupted turn's prompt_id and stops with a new one. Different is not older.
  ["live Ctrl+Enter: the queued message's Stop carries a new id; its Done is sent with its own duration", [["start", 0, "P1"], ["start", 10, "P1"], ["stop", 30, [], "P3"]], [DONE("20s")], { timer: false }],
  ["live Ctrl+Enter during a hold: the queued message's empty Stop completes the task at its start", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 4, "P2"], ["start", 8, "P2"], ["stop", 28, [], "P3"]], [DONE("28s")], { hold: false }],
  ["a late Stop of a known earlier turn cannot close a newer task's hold", [["start", 0, "P1"], ["stop", 5, [], "P1"], ["start", 60, "P2"], ["stop", 62, ["a"], "P2"], ["stop", 63, [], "P1"], ["start", 900, "P3"], ["stop", 905, [], "P3"]], [DONE("5s"), DONE("14m 5s")], { hold: false }],
  ["F2: SessionEnd naming the latest turn still ends a held, idle session", [["start", 0, "P1"], ["stop", 5, [], "P1"], ["start", 60, "P2"], ["stop", 62, ["a"], "P2"], ["end", 100, "P2"], ["stop", 101, [], "P2"]], [DONE("5s")], { hold: false, ended: true }],
  ["SessionEnd of the running turn ends it (ids match)", [["start", 0, "P1"], ["end", 3, "P1"], ["stop", 4, []]], [], { timer: false, ended: true }],
  ["late Interrupt of an older turn leaves the newer turn alone", [["start", 0, "P1"], ["stop", 5, [], "P1"], ["start", 90, "P2"], ["interrupt", 91, "P1"], ["stop", 102, [], "P2"]], [DONE("5s"), DONE("12s")], { timer: false }],
  ["late Stop of an older turn does not end the newer turn", [["start", 0, "P1"], ["start", 90, "P2"], ["stop", 91, [], "P1"], ["stop", 102, [], "P2"]], [DONE("12s")], { timer: false }],
  // Duplicates
  ["duplicate final Stop notifies once", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"], ["stop", 62, [], "P2"], ["stop", 63, [], "P2"]], [DONE("1m 2s")], { hold: false }],
  ["duplicate held Stop keeps one hold at the original start", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["stop", 3, ["a"], "P1"], ["start", 60, "P2"], ["stop", 70, [], "P2"]], [DONE("1m 10s")], { hold: false }],
  ["duplicate SessionEnd and Interrupt are harmless", [["start", 0, "P1"], ["interrupt", 1, "P1"], ["interrupt", 2, "P1"], ["end", 3, "P1"], ["end", 4, "P1"]], [], { hold: false, timer: false, ended: true }],
  ["Interrupt or SessionEnd while idle changes nothing visible", [["interrupt", 1, "P1"], ["end", 2, "P1"]], [], { hold: false, timer: false }],
  // Session restart boundaries
  ["new session id never inherits another session's hold", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]], [], { hold: true }],
];

for (const [name, steps, bodies, after, cfg] of MATRIX) {
  test(`lifecycle: ${name}`, async (t) => {
    const h = harness(t, cfg);
    await play(h, steps);
    assert.deepEqual(h.sent, bodies);
    for (const [ext, want] of Object.entries({ hold: "hold", timer: "timer", ended: "ended" })) {
      if (after[ext] !== undefined) assert.equal(fs.existsSync(h.file(want)), after[ext], `${ext} file after: ${name}`);
    }
  });
}

// Round 4 G1 (A13): a turn seen long ago stays known. With a 32-entry history its late events regained authority.
for (const n of [33, 70]) {
  for (const kind of ["stop", "end", "interrupt", "fail"]) {
    test(`lifecycle: G1 a late ${kind} of a turn ${n} turns back changes nothing`, async (t) => {
      const h = harness(t, { minSeconds: 10 });
      const steps = [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]];
      for (let k = 2; k < n + 2; k++) steps.push(["start", k * 3, `P${k}`], ["stop", k * 3 + 1, ["a"], `P${k}`]);
      steps.push(["start", 500, "PN"]);
      await play(h, steps);
      const snap = () => ["hold", "timer", "ended"].map((e) => (fs.existsSync(h.file(e)) ? fs.readFileSync(h.file(e), "utf8") : null));
      const before = snap();
      const step = kind === "stop" ? ["stop", 501, [], "P1"] : [kind, 501, "P1"];
      const [r] = await play(h, [step]);
      assert.equal(r.reason, "stale_event");
      assert.deepEqual(snap(), before);
      await play(h, [["stop", 505, ["a"], "PN"], ["start", 900, "PW"], ["stop", 905, [], "PW"]]);
      assert.deepEqual(h.sent, [DONE("15m 5s")], "the real completion keeps the original start");
    });
  }
}

test("lifecycle: a second session is isolated from the first one's hold, interrupt and end", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "A1"], ["stop", 2, ["a"], "A1"]], "one");
  await play(h, [["start", 10, "B1"], ["interrupt", 11, "B1"], ["end", 12, "B1"], ["start", 20, "B2"], ["stop", 32, [], "B2"]], "two");
  assert.deepEqual(h.sent, [DONE("12s")]);
  assert.ok(fs.existsSync(h.file("hold", "one")), "session one's hold survives session two's events");
  await play(h, [["start", 60, "A2"], ["stop", 70, [], "A2"]], "one");
  assert.deepEqual(h.sent, [DONE("12s"), DONE("1m 10s")]);
});

test("lifecycle: long tasks across many automatic continuations keep one start (simulated hours)", async (t) => {
  const h = harness(t, { minSeconds: 10 });
  const steps = [["start", 0, "P0"], ["stop", 1, ["a", "b"], "P0"]];
  for (let i = 1; i <= 20; i++) steps.push(["start", i * 600, `P${i}`], ["ask", i * 600 + 1], ["stop", i * 600 + 5, i % 5 ? ["a"] : "absent", `P${i}`]);
  steps.push(["start", 3 * 3600, "PF"], ["stop", 3 * 3600 + 9, [], "PF"]);
  await play(h, steps);
  assert.equal(h.sent.filter((b) => b.startsWith("Task finished")).length, 1);
  assert.equal(h.sent.at(-1), DONE("3h 0m"));
});

test("lifecycle: opt-out closes an established hold only on a Stop, never on unknown metadata alone", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]]);
  fs.writeFileSync(path.join(h.home, ".cli-ping", "config.json"), JSON.stringify({ endpoint: "https://n.example/t", privacy: "standard", minSeconds: 0, waitForBackgroundTasks: false }));
  await play(h, [["start", 60, "P2"], ["stop", 65, "absent", "P2"]]);
  assert.deepEqual(h.sent, [DONE("1m 5s")], "the user's opt-out is explicit evidence to stop waiting");
});

// ---------------------------------------------------------------------------
// Lock: no mutation without ownership (N2)
// ---------------------------------------------------------------------------

const tmpDir = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-lock-"));
  t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return d;
};
const lockBody = (pid, at = Date.now()) => JSON.stringify({ pid, token: `t${pid}`, at });

test("lock: a live owner is never overtaken, even past the wait; the contender does not run", (t) => {
  const lock = path.join(tmpDir(t), "k.lock");
  const body = lockBody(process.pid);
  fs.writeFileSync(lock, body);
  let clock = 0;
  const r = withSessionLock(lock, () => assert.fail("must not run"), { waitMs: 100, now: () => clock, pause: () => (clock += 50) });
  assert.equal(r, LOCK_BUSY);
  assert.equal(fs.readFileSync(lock, "utf8"), body, "the owner's lock is untouched");
});

test("lock: a fresh lock whose owner process is gone is recovered at once", (t) => {
  const lock = path.join(tmpDir(t), "k.lock");
  fs.writeFileSync(lock, lockBody(2 ** 22 + 12345));
  const r = withSessionLock(lock, () => "ran", { alive: () => false, pause: () => assert.fail("must not wait") });
  assert.equal(r, "ran");
  assert.equal(fs.existsSync(lock), false, "released after use");
});

// Round 4 G3: age cannot tell a paused owner from a reused pid, so it never overrides a live owner.
test("lock: age alone never recovers a live owner's lock; only an owner-less record has the age backstop", (t) => {
  const lock = path.join(tmpDir(t), "k.lock");
  fs.writeFileSync(lock, lockBody(1234));
  const ancient = (Date.now() - 48 * 3600 * S) / 1000;
  fs.utimesSync(lock, ancient, ancient);
  assert.equal(withSessionLock(lock, () => assert.fail("must not run"), { waitMs: 0, alive: () => true }), LOCK_BUSY);
  fs.writeFileSync(lock, "{garbled");
  fs.utimesSync(lock, ancient, ancient);
  assert.equal(withSessionLock(lock, () => "ran", { waitMs: 0, alive: () => true }), "ran", "no owner to ask: the age backstop applies");
});

test("lock: G3 (A24) a live owner paused past the backstop keeps exclusion; a nested contender does not run", (t) => {
  const lock = path.join(tmpDir(t), "k.lock");
  let nested = false;
  withSessionLock(lock, () => {
    const d = new Date(Date.now() - 601 * S);
    fs.utimesSync(lock, d, d);
    assert.equal(withSessionLock(lock, () => (nested = true), { waitMs: 0 }), LOCK_BUSY);
  });
  assert.equal(nested, false);
});

test("lock: G3 state pruning never removes a live owner's lock, however old", (t) => {
  const dir = tmpDir(t);
  const live = path.join(dir, "a.lock");
  const dead = path.join(dir, "b.lock");
  fs.writeFileSync(live, lockBody(process.pid));
  fs.writeFileSync(dead, lockBody(2 ** 22 + 12345));
  const ancient = (Date.now() - 48 * 3600 * S) / 1000;
  for (const f of [live, dead]) fs.utimesSync(f, ancient, ancient);
  pruneState(dir, Date.now());
  assert.ok(fs.existsSync(live), "kept: its owner is alive");
  assert.equal(fs.existsSync(dead), false, "stale and owner gone: pruned");
});

test("lock: recovery removes only the lock it judged stale, never a newer owner's lock", (t) => {
  const dir = tmpDir(t);
  const lock = path.join(dir, "k.lock");
  fs.writeFileSync(lock, lockBody(111));
  // Contender A sees the stale lock; before it recovers, contender B recovers it and takes a new lock.
  let swapped = false;
  const r = withSessionLock(lock, () => "ran", {
    waitMs: 0,
    alive: (pid) => {
      if (pid === 111 && !swapped) {
        swapped = true;
        fs.writeFileSync(lock, lockBody(process.pid)); // B now owns it (alive)
      }
      return pid !== 111;
    },
  });
  assert.equal(r, LOCK_BUSY, "A must not take B's lock");
  assert.equal(JSON.parse(fs.readFileSync(lock, "utf8")).pid, process.pid);
});

test("lock: a recovery guard blocks a second simultaneous recoverer", (t) => {
  const dir = tmpDir(t);
  const lock = path.join(dir, "k.lock");
  fs.writeFileSync(lock, lockBody(111));
  fs.writeFileSync(`${lock}.recover`, String(process.pid)); // another process is recovering right now
  assert.equal(withSessionLock(lock, () => assert.fail("must not run"), { waitMs: 0, alive: () => false }), LOCK_BUSY);
  assert.ok(fs.existsSync(lock), "the stale lock is left to the recoverer that holds the guard");
});

test("lock: an unusable state folder reports LOCK_UNAVAILABLE without running the callback", (t) => {
  const dir = tmpDir(t);
  assert.equal(withSessionLock(path.join(dir, "missing", "k.lock"), () => assert.fail("must not run")), LOCK_UNAVAILABLE);
});

test("lock: release after an exception, and only of the caller's own lock", (t) => {
  const lock = path.join(tmpDir(t), "k.lock");
  assert.throws(() => withSessionLock(lock, () => { throw new Error("boom"); }), /boom/);
  assert.equal(fs.existsSync(lock), false);
  withSessionLock(lock, () => fs.writeFileSync(lock, lockBody(999))); // someone replaced it (cannot happen while we own it)
  assert.ok(fs.existsSync(lock), "a lock that is no longer ours is not deleted");
});

test("lock: contention skips the transition and changes no state; the event says why", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]]);
  const before = fs.readFileSync(h.file("hold"), "utf8");
  fs.writeFileSync(h.file("lock"), lockBody(process.pid)); // a live owner (this process)
  const t0 = Date.now();
  for (const step of [["end", 60, "P1"], ["interrupt", 60, "P1"], ["stop", 61, [], "P2"], ["start", 62, "P3"]]) {
    const [r] = await play(h, [step]);
    assert.equal(r.reason, "state_busy", step[0]);
  }
  assert.ok(Date.now() - t0 >= 4 * 4500, "each waited for the owner");
  assert.equal(fs.readFileSync(h.file("hold"), "utf8"), before);
  assert.equal(fs.existsSync(h.file("timer")), false);
  assert.deepEqual(h.sent, []);
});

test("lock: contention still delivers permission and failure alerts, read-only and deduplicated (round 3 F3, H17/H18)", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]]);
  const snap = () => ["hold", "timer", "last", "ended"].map((e) => (fs.existsSync(h.file(e)) ? fs.readFileSync(h.file(e), "utf8") : null));
  const before = snap();
  fs.writeFileSync(h.file("lock"), lockBody(process.pid)); // a live owner (this process)
  const [ask, fail] = await play(h, [["ask", 61], ["fail", 70, "P2"]]);
  assert.equal(ask.sent, true);
  assert.equal(fail.sent, true);
  assert.deepEqual(h.sent, ["Needs your input (permission prompt)", "Stopped with an error (server error) after 10s"]);
  assert.deepEqual(snap(), before, "nothing changed without the lock");
  fs.rmSync(h.file("lock"));
  const [again, askAgain] = await play(h, [["fail", 71, "P2"], ["ask", 62]]);
  assert.equal(again.reason, "duplicate", "the locked redelivery has the identity of the unlocked one");
  assert.equal(askAgain.reason, "duplicate");
  assert.equal(h.sent.length, 2);
  assert.ok(fs.existsSync(h.file("hold")), "the failed turn did not end the background work");
});

test("lock: G4 (A18) a late failure of a known earlier turn is stale under contention too; the genuine failure still goes out", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]]);
  fs.writeFileSync(h.file("lock"), lockBody(process.pid));
  const [stale] = await play(h, [["fail", 65, "P1"]]);
  fs.rmSync(h.file("lock"));
  assert.equal(stale.reason, "stale_event");
  const [genuine] = await play(h, [["fail", 66, "P2"]]);
  assert.equal(genuine.sent, true, "not a duplicate of the stale one");
  assert.deepEqual(h.sent, ["Stopped with an error (server error) after 6s"]);
});

test("lock: G4 failure alerts of different turns never share an identity, even with the same start", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]]);
  fs.writeFileSync(h.file("lock"), lockBody(process.pid));
  const [unseen] = await play(h, [["fail", 65, "PX"]]); // an id no prompt carried: not provably late
  fs.rmSync(h.file("lock"));
  const [genuine] = await play(h, [["fail", 66, "P2"]]);
  assert.equal(unseen.sent, true);
  assert.equal(genuine.sent, true);
  assert.equal(h.sent.length, 2);
});

test("lock: A25 a Start skipped under contention is still remembered, so its late Stop cannot close a newer hold", async (t) => {
  const h = harness(t, { minSeconds: 10 });
  await play(h, [["start", 0, "P1"]]);
  fs.writeFileSync(h.file("lock"), lockBody(process.pid));
  const [busy] = await play(h, [["start", 10, "P2"]]);
  fs.rmSync(h.file("lock"));
  assert.equal(busy.reason, "state_busy");
  await play(h, [["start", 60, "P3"], ["stop", 62, ["a"], "P3"]]);
  const before = fs.readFileSync(h.file("hold"), "utf8");
  const [late] = await play(h, [["stop", 63, [], "P2"]]);
  assert.equal(late.reason, "stale_event");
  assert.equal(fs.readFileSync(h.file("hold"), "utf8"), before);
  await play(h, [["start", 900, "P4"], ["stop", 905, [], "P4"]]);
  assert.deepEqual(h.sent, [DONE("14m 5s")]);
});

test("lock: an unusable state folder still delivers alerts (v2.0.0 behaviour) and writes nothing", async (t) => {
  const h = harness(t);
  fs.writeFileSync(path.join(h.home, ".cli-ping", "state"), "not a folder");
  const [, done, input] = await play(h, [["start", 0, "P1"], ["stop", 5, ["a"], "P1"], ["ask", 6]]);
  assert.equal(done.sent, true, "cannot hold without state: notify, untimed");
  assert.equal(input.sent, true);
  assert.deepEqual(h.sent, [DONE(), "Needs your input (permission prompt)"]);
});

// ---------------------------------------------------------------------------
// Real processes: contention, crash recovery, crash mid-transition
// ---------------------------------------------------------------------------

const OWNER = `
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const [runtime, lock, entered, go] = process.argv.slice(2);
const { withSessionLock } = await import(pathToFileURL(runtime));
withSessionLock(lock, () => {
  fs.writeFileSync(entered, "1");
  while (!fs.existsSync(go)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
});
`;
// Runs one hook event and dies (exit 7) at the Nth state write, simulating a crash mid-transition.
const CRASHER = `
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const [runtime, home, event, payload, nowMs, crashAt] = process.argv.slice(2);
let n = 0;
for (const name of ["renameSync", "rmSync", "writeFileSync"]) {
  const real = fs[name];
  fs[name] = function (...args) {
    if (String(args[0]).includes(".cli-ping") && String(args[0]).includes("state") && !/\\.(lock|recover)$/.test(String(args[0])) && ++n === Number(crashAt)) process.exit(7);
    return real.apply(this, args);
  };
}
const { notifyEvent } = await import(pathToFileURL(runtime));
await notifyEvent({ agent: "Claude Code", event, payload: JSON.parse(payload), homeDir: home, nowMs: Number(nowMs), fetchImpl: async () => ({ ok: true, status: 200 }) });
`;

function script(t, name, body) {
  const dir = tmpDir(t);
  const f = path.join(dir, name);
  fs.writeFileSync(f, body);
  return f;
}
const node = (args, env = {}) => {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: { ...process.env, ...env } });
  let err = "";
  child.stderr.on("data", (d) => (err += d));
  return { child, exit: new Promise((resolve) => child.on("close", (code) => resolve({ code, err }))) };
};
const until = async (cond) => {
  const end = Date.now() + 15000;
  while (!cond()) {
    if (Date.now() > end) throw new Error("barrier timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("process: a live owner in another process keeps End from deleting the hold (reviewer N2 reproduction)", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]]);
  const dir = tmpDir(t);
  const entered = path.join(dir, "entered");
  const go = path.join(dir, "go");
  const owner = node([script(t, "owner.mjs", OWNER), RUNTIME, h.file("lock"), entered, go]);
  try {
    await until(() => fs.existsSync(entered));
    const [r] = await play(h, [["end", 60, "P1"]]);
    assert.equal(r.reason, "state_busy");
    assert.ok(fs.existsSync(h.file("hold")), "End did not mutate state while another process owns the lock");
  } finally {
    fs.writeFileSync(go, "1");
    assert.equal((await owner.exit).code, 0);
  }
  assert.equal(fs.existsSync(h.file("lock")), false, "the owner released its own lock");
  await play(h, [["end", 70, "P1"]]);
  assert.equal(fs.existsSync(h.file("hold")), false, "the same End succeeds once the lock is free");
});

test("process: a killed owner's lock is recovered immediately, without waiting for any age", async (t) => {
  const h = harness(t);
  await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]]);
  const dir = tmpDir(t);
  const entered = path.join(dir, "entered");
  const owner = node([script(t, "owner.mjs", OWNER), RUNTIME, h.file("lock"), entered, path.join(dir, "never")]);
  await until(() => fs.existsSync(entered));
  owner.child.kill("SIGKILL");
  await owner.exit;
  assert.ok(fs.existsSync(h.file("lock")), "the dead owner left its lock");
  const t0 = Date.now();
  await play(h, [["start", 60, "P2"], ["stop", 62, [], "P2"]]);
  assert.ok(Date.now() - t0 < 4000, "no wait for a dead owner");
  assert.deepEqual(h.sent, [DONE("1m 2s")]);
});

for (const [label, steps, event, payload, nowSec] of [
  ["held Stop", [["start", 0, "P1"]], "Done", { prompt_id: "P1", background_tasks: [run("a")], session_crons: [] }, 2],
  ["final Stop", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]], "Done", { prompt_id: "P2", background_tasks: [], session_crons: [] }, 62],
  ["SessionEnd", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"]], "End", { prompt_id: "P1", reason: "other" }, 60],
  ["Interrupt", [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]], "Cancel", { prompt_id: "P2", source: "user", reason: "stop" }, 61],
]) {
  test(`process: a crash at any step of a ${label} leaves state that a redelivered event completes once`, async (t) => {
    const crasher = script(t, "crash.mjs", CRASHER);
    let crashes = 0;
    for (let crashAt = 1; crashAt <= 4; crashAt++) {
      const h = harness(t);
      await play(h, steps);
      const r = await node([crasher, RUNTIME, h.home, event, JSON.stringify({ session_id: "s", ...payload }), String(nowSec * S), String(crashAt)], homeEnv(h.home)).exit;
      assert.ok(r.code === 7 || r.code === 0, `crashAt ${crashAt}: ${r.err}`);
      if (r.code === 7) crashes += 1;
      assert.equal(fs.existsSync(h.file("lock")), r.code === 7, "a crash leaves the lock for recovery");
      // Redeliver the same event, then finish the task.
      await h.ev(event, { session_id: "s", ...payload }, nowSec + 1);
      await play(h, [["start", 200, "PX"], ["stop", 210, [], "PX"]]);
      const finals = h.sent.filter((b) => b.startsWith("Task finished"));
      assert.ok(finals.length <= 2 && h.sent.every((b) => !/after (?:-|NaN)/.test(b)), `crashAt ${crashAt}: ${JSON.stringify(h.sent)}`);
      assert.equal(fs.existsSync(h.file("hold")), false, `crashAt ${crashAt}: no hold is stranded`);
      assert.equal(fs.existsSync(h.file("lock")), false, `crashAt ${crashAt}: the lock is recovered and released`);
    }
    assert.ok(crashes >= 1, "the transition was interrupted at least once");
  });
}

test("process: concurrent final Stop, SessionEnd and Interrupt processes leave one consistent outcome", async (t) => {
  for (let round = 0; round < 3; round++) {
    const h = harness(t, { endpoint: "http://127.0.0.1:9/t" }); // refused at once: no real network
    await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]]);
    const hook = (event, payload) =>
      node([RUNTIME, "--agent", "Claude Code", "--event", event, "--payload", JSON.stringify({ session_id: "s", prompt_id: "P2", ...payload })], homeEnv(h.home)).exit;
    const codes = await Promise.all([
      hook("Done", { background_tasks: [], session_crons: [] }),
      hook("End", { reason: "other" }),
      hook("Cancel", { source: "user", reason: "stop" }),
    ]);
    assert.ok(codes.every((c) => c.code === 0));
    assert.equal(fs.existsSync(h.file("hold")), false);
    assert.equal(fs.existsSync(h.file("timer")), false);
    assert.equal(fs.existsSync(h.file("lock")), false);
  }
});

test("process: concurrent Interrupt, stale SessionEnd and permission alert keep the held task (round 3)", async (t) => {
  for (let round = 0; round < 3; round++) {
    const h = harness(t, { endpoint: "http://127.0.0.1:9/t" }); // refused at once: no real network
    await play(h, [["start", 0, "P1"], ["stop", 2, ["a"], "P1"], ["start", 60, "P2"]]);
    const hold = fs.readFileSync(h.file("hold"), "utf8");
    const hook = (event, payload) => node([RUNTIME, "--agent", "Claude Code", "--event", event, "--payload", JSON.stringify({ session_id: "s", ...payload })], homeEnv(h.home)).exit;
    const codes = await Promise.all([
      hook("Cancel", { prompt_id: "P2", source: "user", reason: "stop" }),
      hook("End", { prompt_id: "P1", reason: "other" }),
      hook("Input", { notification_type: "permission_prompt", message: "Claude needs your permission" }),
    ]);
    assert.ok(codes.every((c) => c.code === 0));
    assert.equal(fs.readFileSync(h.file("hold"), "utf8"), hold, "the hold and its start survive");
    assert.equal(fs.existsSync(h.file("timer")), false, "the interrupted turn ended");
    assert.equal(fs.existsSync(h.file("ended")), false, "the stale SessionEnd ended nothing");
    assert.equal(fs.existsSync(h.file("lock")), false);
    await play(h, [["start", 1200, "P3"], ["stop", 1205, [], "P3"]]);
    assert.deepEqual(h.sent, [DONE("20m 5s")]);
  }
});

// ---------------------------------------------------------------------------
// Interrupt registration follows the installed Claude Code version
// ---------------------------------------------------------------------------

test("adapter: claudeVersion reads the override, an npm shim's package.json, or `claude --version`", async (t) => {
  const { claudeVersion } = await import("../src/adapters/claude.mjs");
  assert.deepEqual(claudeVersion({ env: { CLI_PING_CLAUDE_VERSION: "2.1.346" } }), [2, 1, 346]);
  assert.equal(claudeVersion({ env: { CLI_PING_CLAUDE_VERSION: "" } }), null, "set but empty: unknown, no detection");
  assert.equal(claudeVersion({ env: {}, findBinary: () => null }), null, "not on PATH");
  const ran = [];
  const run = (bin, args, opts) => (ran.push({ bin, args, shell: opts.shell }), { status: 0, stdout: "2.1.335 (Claude Code)\n" });
  assert.deepEqual(claudeVersion({ env: {}, findBinary: () => "/usr/local/bin/claude", run }), [2, 1, 335]);
  assert.deepEqual(ran, [{ bin: "/usr/local/bin/claude", args: ["--version"], shell: undefined }], "no shell");
  assert.equal(claudeVersion({ env: {}, findBinary: () => "/x/claude", run: () => ({ status: 1, stdout: "" }) }), null);
  assert.equal(claudeVersion({ env: {}, findBinary: () => "/x/claude", run: () => ({ status: 0, stdout: "garbage" }) }), null);
  // npm on Windows installs a .cmd shim, which Node will not run without a shell: read the package instead.
  const prefix = tmpDir(t);
  const pkg = path.join(prefix, "node_modules", "@anthropic-ai", "claude-code");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ version: "2.1.300" }));
  assert.deepEqual(claudeVersion({ env: {}, findBinary: () => path.join(prefix, "claude.cmd"), run: () => assert.fail("no shell spawn") }), [2, 1, 300]);
  assert.equal(claudeVersion({ env: {}, findBinary: () => path.join(tmpDir(t), "claude.cmd"), run: () => assert.fail("no shell spawn") }), null);
});

test("adapter: Interrupt is registered from Claude Code 2.1.335, removed below it, user hooks kept", async (t) => {
  const { default: claude, EVENTS } = await import("../src/adapters/claude.mjs");
  const home = tmpDir(t);
  const settings = path.join(home, ".claude", "settings.json");
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ hooks: { Interrupt: [{ hooks: [{ type: "command", command: "echo mine" }] }] } }));
  const saved = process.env.CLI_PING_CLAUDE_VERSION;
  t.after(() => (saved === undefined ? delete process.env.CLI_PING_CLAUDE_VERSION : (process.env.CLI_PING_CLAUDE_VERSION = saved)));
  const plan = (version) => {
    process.env.CLI_PING_CLAUDE_VERSION = version;
    const p = claude.planInstall(home, path.join(home, ".cli-ping", "notify.mjs"));
    return JSON.parse(p.content);
  };
  const cliPing = (cfg) => JSON.stringify(cfg.hooks.Interrupt ?? []).includes("notify.mjs");
  const supported = plan("2.1.335");
  assert.ok(cliPing(supported), "registered on 2.1.335");
  assert.match(JSON.stringify(supported.hooks.Interrupt), /--event Cancel/);
  assert.ok(JSON.stringify(supported.hooks.Interrupt).includes("echo mine"), "the user's own Interrupt hook is kept");
  for (const k of Object.keys(EVENTS)) assert.ok(supported.hooks[k], k);
  fs.writeFileSync(settings, JSON.stringify(supported));
  for (const older of ["2.1.334", "1.9.999", ""]) {
    const cfg = plan(older);
    assert.equal(cliPing(cfg), false, `not registered for ${older || "an unknown version"}; an earlier registration is removed`);
    assert.ok(JSON.stringify(cfg.hooks.Interrupt).includes("echo mine"));
  }
  const un = JSON.parse(claude.planUninstall(home).content);
  assert.equal(cliPing(un), false, "uninstall removes Interrupt too");
  assert.ok(JSON.stringify(un.hooks.Interrupt).includes("echo mine"));
});
