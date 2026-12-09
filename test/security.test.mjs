// Regression tests for the Phase 1 findings in docs/AUDIT.md (F-01..F-23).
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import {
  buildMessage,
  normalizeConfig,
  normalizeEvent,
  notifyEvent,
  isQuietTime,
  redactSecrets,
  sendNtfy,
  sessionKey,
  encodeHeader,
  main as runtimeMain,
  resolveEndpoint,
} from "../src/notify-runtime.mjs";
import { acquireLock, applyPlans, writeFileAtomic, BACKUP_SUFFIX } from "../src/fsutil.mjs";
import { exportConfig, mask, maskEndpoint, migrateConfig, prepareImport } from "../src/config.mjs";
import { isInsecureRemoteUrl, normalizeServerUrl } from "../src/ntfy.mjs";
import { CLI_ADAPTERS } from "../src/adapters/index.mjs";

const CLI_BIN = path.resolve("bin/cli-ping.mjs");
const TOPIC = "secret-topic-0123456789abcdef";
const TOKEN = "tk_abcdefghijklmnopqrstuvwxyz012345";

function tempHome(config) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-sec-"));
  if (config) {
    fs.mkdirSync(path.join(home, ".cli-ping"), { recursive: true });
    fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify(config));
  }
  return home;
}

const baseConfig = (extra = {}) => ({ version: 2, serverUrl: "https://ntfy.sh", topic: TOPIC, endpoint: `https://ntfy.sh/${TOPIC}`, ...extra });

function recorder(responses = []) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const r = responses.length ? responses.shift() : { status: 200 };
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: (h) => r.headers?.[h.toLowerCase()] ?? null } };
  };
  return { calls, fetchImpl };
}

const cli = (args, home, extraEnv = {}) =>
  spawnSync(process.execPath, [CLI_BIN, ...args], {
    env: { ...process.env, ...homeEnv(home), NO_COLOR: "1", ...extraEnv },
    encoding: "utf8",
    input: "",
  });

// --- F-01: privacy --------------------------------------------------------

test("F-01: default privacy is minimal and never transmits assistant text", async () => {
  const home = tempHome(baseConfig({ minSeconds: 0 }));
  try {
    const { calls, fetchImpl } = recorder();
    const r = await notifyEvent({
      agent: "Claude Code",
      event: "Done",
      payload: { session_id: "s", last_assistant_message: "Here is the code: const key = 'sk-ant-AAAAAAAAAAAAAAAAAAAA'", cwd: "/home/u/secret-project" },
      homeDir: home,
      fetchImpl,
    });
    assert.equal(r.sent, true);
    assert.equal(calls[0].init.body, "Task finished");
    assert.equal(calls[0].init.headers.Title, "Claude Code");
    assert.ok(!JSON.stringify(calls[0].init).includes("secret-project"));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("F-01: v1 configs migrate to minimal privacy", () => {
  assert.equal(migrateConfig({ version: 1, endpoint: "https://ntfy.sh/x" }).privacy, "minimal");
  assert.equal(migrateConfig({ endpoint: "https://ntfy.sh/x", minDurationSec: 5 }).minSeconds, 5);
  assert.equal(normalizeConfig({ endpoint: "https://ntfy.sh/x" }).config.privacy, "minimal");
});

test("standard privacy adds duration and project but no message text", () => {
  const { config } = normalizeConfig({ endpoint: "https://ntfy.sh/x", privacy: "standard", includeProject: true });
  const { body } = buildMessage({ config, agent: "A", kind: "input", subtype: "permission_prompt", durationMs: 65000, data: { cwd: "/w/proj", message: "rm -rf /" } });
  assert.equal(body, "Needs your input (permission prompt) after 1m 5s in proj");
});

test("detailed privacy redacts common secret formats (best effort)", () => {
  const samples = [
    "Authorization: Bearer abcdefghijklmnop",
    "token sk-ant-api03-abcdefghijklmnopqrstuv",
    "sk-proj-abcdefghijklmnopqrstuvwx",
    "ghp_abcdefghijklmnopqrstuvwxyz0123",
    "github_pat_11ABCDEFGHIJKLMNOPQRSTUV",
    "glpat-abcdefghijklmnopqrst",
    "xoxb-1234567890-abcdefghij",
    "AKIAABCDEFGHIJKLMNOP",
    "AIzaSyA1234567890abcdefghijklmnopqrstuv",
    "npm_abcdefghijklmnopqrstuvwxyz0123456789",
    TOKEN,
    "sk_live_abcdefghijklmnopqr",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
    "postgres://admin:hunter22@db.internal/app",
    "API_KEY=supersecretvalue123",
    'password: "correct-horse"',
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----",
  ];
  for (const s of samples) {
    const out = redactSecrets(`before ${s} after`);
    assert.match(out, /\[REDACTED\]/, s);
    for (const piece of ["abcdefghijklmnop", "hunter22", "supersecretvalue123", "correct-horse", "b3BlbnNzaC1rZXkt", "dozjgNryP4J3"]) {
      if (s.includes(piece)) assert.ok(!out.includes(piece), `${piece} leaked from ${s}`);
    }
  }
  assert.equal(redactSecrets("nothing secret here"), "nothing secret here");
});

// --- Event semantics (F-09/F-10/F-21) -------------------------------------

test("non-actionable notifications and aborted/recoverable events are skipped", () => {
  assert.equal(normalizeEvent("input", { notification_type: "idle_prompt" }).skip, "ignored_notification_type");
  assert.equal(normalizeEvent("input", { notification_type: "permission_prompt" }).skip, undefined);
  assert.equal(normalizeEvent("done", { status: "aborted" }).skip, "aborted");
  assert.equal(normalizeEvent("done", { status: "error" }).kind, "error");
  assert.equal(normalizeEvent("error", { recoverable: true }).skip, "recoverable_error");
  assert.equal(normalizeEvent("bogus", {}).skip, "unsupported_event");
  assert.equal(normalizeEvent("error", { error: "rate_limit" }).subtype, "rate_limit");
  assert.equal(normalizeEvent("error", { error: "<script>" }).subtype, "");
});

// --- F-12..F-15: session isolation, dedup ----------------------------------

test("session keys are hashed, agent-scoped and path-safe", () => {
  assert.notEqual(sessionKey("claude", "abc"), sessionKey("codex", "abc"));
  assert.notEqual(sessionKey("claude", "a/b"), sessionKey("claude", "a_b"), "sanitisation must not collide");
  const evil = sessionKey("claude", "../../etc/passwd");
  assert.match(evil, /^claude-[0-9a-f]{16}$/);
  assert.equal(sessionKey("claude", ""), "claude-default");
});

test("concurrent sessions keep separate timers; a timer is claimed only once", async () => {
  const home = tempHome(baseConfig({ minSeconds: 10, privacy: "standard", dedupSeconds: 0 }));
  try {
    const { calls, fetchImpl } = recorder();
    const ev = (event, session_id, nowMs) => notifyEvent({ agent: "Claude Code", event, payload: { session_id }, homeDir: home, fetchImpl, nowMs });
    await ev("Start", "A", 0);
    await ev("Start", "B", 50_000);
    assert.equal((await ev("Done", "A", 60_000)).sent, true, "A ran 60s");
    assert.equal((await ev("Done", "B", 55_000)).reason, "below_min_duration", "B ran 5s, not 55s");
    // Repeated Done for A (dedup off): the ended turn's start is kept, so it still has a duration (IR-06).
    await ev("Done", "A", 61_000);
    assert.equal(calls.length, 2);
    assert.match(calls[0].init.body, /after 1m 0s/);
    assert.match(calls[1].init.body, /after 1m 1s/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("duplicate events within dedupSeconds are suppressed", async () => {
  const home = tempHome(baseConfig({ dedupSeconds: 10 }));
  try {
    const { calls, fetchImpl } = recorder();
    const ev = (nowMs) => notifyEvent({ agent: "Codex CLI", event: "Input", payload: { session_id: "x" }, homeDir: home, fetchImpl, nowMs });
    assert.equal((await ev(1000)).sent, true);
    assert.equal((await ev(5000)).reason, "duplicate");
    assert.equal((await ev(12_000)).sent, true);
    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("quiet hours cross midnight and urgent input alerts can still break through", async () => {
  const qh = { enabled: true, start: "22:00", end: "07:00", allowUrgent: true };
  const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
  assert.equal(isQuietTime(at(23), qh), true);
  assert.equal(isQuietTime(at(3), qh), true);
  assert.equal(isQuietTime(at(7), qh), false);
  assert.equal(isQuietTime(at(12), qh), false);
  assert.equal(isQuietTime(at(13), { enabled: true, start: "12:00", end: "14:00" }), true);
  assert.equal(isQuietTime(at(13), { enabled: true, start: "12:00", end: "12:00" }), false);

  const home = tempHome(baseConfig({ quietHours: qh, minSeconds: 0 }));
  try {
    const { calls, fetchImpl } = recorder();
    const now = at(23, 30);
    assert.equal((await notifyEvent({ agent: "X", event: "done", homeDir: home, fetchImpl, now })).reason, "quiet_hours");
    assert.equal((await notifyEvent({ agent: "X", event: "input", homeDir: home, fetchImpl, now })).sent, true);
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("per-agent and per-event preferences are honoured", async () => {
  const home = tempHome(baseConfig({ events: { error: false }, perAgent: { codex: { enabled: false }, gemini: { events: { done: false } } }, minSeconds: 0 }));
  try {
    const { calls, fetchImpl } = recorder();
    const ev = (agent, event) => notifyEvent({ agent, event, homeDir: home, fetchImpl });
    assert.equal((await ev("Codex CLI", "input")).reason, "agent_disabled");
    assert.equal((await ev("Gemini CLI", "done")).reason, "event_disabled");
    assert.equal((await ev("Claude Code", "error")).reason, "event_disabled");
    assert.equal((await ev("Gemini CLI", "input")).sent, true);
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// --- F-16..F-19: transport --------------------------------------------------

test("transport refuses redirects and never retries auth failures", async () => {
  const { calls, fetchImpl } = recorder([{ status: 401 }]);
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", authToken: TOKEN, fetchImpl }), (e) => e.category === "auth");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${TOKEN}`);

  const r404 = recorder([{ status: 404 }, { status: 200 }]);
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", fetchImpl: r404.fetchImpl }), (e) => e.status === 404);
  assert.equal(r404.calls.length, 1, "4xx other than 429 is not retried");
});

test("transport retries 5xx/429/network errors a bounded number of times", async () => {
  const sleep = async () => {};
  const ok = recorder([{ status: 503 }, { status: 200 }]);
  assert.equal((await sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", fetchImpl: ok.fetchImpl, sleep })).attempts, 2);

  const reset = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
  const net = recorder([reset(), reset(), reset(), { status: 200 }]);
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", retries: 2, fetchImpl: net.fetchImpl, sleep }), (e) => e.category === "network");
  assert.equal(net.calls.length, 3, "retries=2 means at most 3 attempts");

  const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  const down = recorder([refused, { status: 200 }]);
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", retries: 2, fetchImpl: down.fetchImpl, sleep }), /ECONNREFUSED/);
  assert.equal(down.calls.length, 1, "a refused connection is not retried");

  const badPort = recorder([new TypeError(`Failed to fetch http://x:1/${TOPIC}: bad port`), { status: 200 }]);
  let slept = 0;
  await assert.rejects(
    sendNtfy({ endpoint: "http://x:1/t", title: "t", body: "b", fetchImpl: badPort.fetchImpl, sleep: async () => slept++ }),
    (e) => e.message === "network error (TypeError)" && !e.message.includes(TOPIC)
  );
  assert.equal(badPort.calls.length, 1, "request errors without a socket cause are permanent");
  assert.equal(slept, 0, "no sleep after the final attempt");

  const rl = recorder([{ status: 429, headers: { "retry-after": "60" } }, { status: 200 }]);
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", fetchImpl: rl.fetchImpl, sleep }), (e) => e.category === "rate_limited");
  assert.equal(rl.calls.length, 1, "Retry-After beyond the time budget is not waited for");
});

test("transport enforces a total time budget", async () => {
  // A real in-flight fetch holds a ref'd socket; AbortSignal.timeout's timer is unref'd, so the fake must keep the loop alive too (Node 20/22 exit otherwise).
  const hang = (url, init) => new Promise((_, rej) => {
    const socket = setInterval(() => {}, 1000);
    init.signal.addEventListener("abort", () => { clearInterval(socket); rej(init.signal.reason); });
  });
  const t0 = Date.now();
  await assert.rejects(sendNtfy({ endpoint: "https://x/t", title: "t", body: "b", timeoutMs: 600, retries: 2, fetchImpl: hang }), (e) => e.category === "timeout");
  assert.ok(Date.now() - t0 < 2000);
});

test("non-ASCII titles are RFC 2047 encoded and header injection is impossible", () => {
  assert.equal(encodeHeader("Claude Code"), "Claude Code");
  assert.equal(encodeHeader("Café ✓"), `=?UTF-8?B?${Buffer.from("Café ✓").toString("base64")}?=`);
  assert.ok(!encodeHeader("a\r\nX-Evil: 1").includes("\n"));
});

test("delivery failures are recorded without secrets and never throw", async () => {
  const home = tempHome(baseConfig({ authToken: TOKEN, minSeconds: 0, privacy: "detailed" }));
  try {
    const { fetchImpl } = recorder([{ status: 500 }, { status: 500 }]);
    const r = await notifyEvent({ agent: "X", event: "done", payload: { message: "private text" }, homeDir: home, fetchImpl, sleep: async () => {} });
    assert.equal(r.reason, "delivery_failed");
    const status = fs.readFileSync(path.join(home, ".cli-ping", "state", "status.json"), "utf8");
    assert.match(status, /"category":"http"/);
    for (const s of [TOPIC, TOKEN, "private text"]) assert.ok(!status.includes(s), s);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("hook runner exits 0 with no stdout on missing/invalid config and unreachable server", async () => {
  const runner = path.resolve("src/notify-runtime.mjs");
  const run = (home, args) =>
    spawnSync(process.execPath, [runner, ...args], { env: { ...process.env, ...homeEnv(home) }, input: "{not json", encoding: "utf8", timeout: 15000 });
  const empty = tempHome();
  const broken = tempHome();
  fs.mkdirSync(path.join(broken, ".cli-ping"));
  fs.writeFileSync(path.join(broken, ".cli-ping", "config.json"), "{oops");
  const offline = tempHome(baseConfig({ endpoint: "http://127.0.0.1:1/t", minSeconds: 0, timeoutMs: 1000 }));
  try {
    for (const home of [empty, broken, offline]) {
      const r = run(home, ["--agent", "Claude Code", "--event", "Done"]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, "");
    }
    assert.equal(run(offline, ["--agent", "Gemini CLI", "--event", "Done", "--json-stdout"]).stdout.trim(), "{}");
    assert.equal(typeof runtimeMain, "function");
  } finally {
    for (const h of [empty, broken, offline]) fs.rmSync(h, { recursive: true, force: true });
  }
});

test("history is off by default and, when on, bounded and free of message text", async () => {
  const off = tempHome(baseConfig({ minSeconds: 0 }));
  const on = tempHome(baseConfig({ minSeconds: 0, dedupSeconds: 0, privacy: "detailed", history: { enabled: true, maxEntries: 3 } }));
  try {
    const { fetchImpl } = recorder();
    await notifyEvent({ agent: "X", event: "done", homeDir: off, fetchImpl });
    assert.equal(fs.existsSync(path.join(off, ".cli-ping", "state", "history.jsonl")), false);
    for (let i = 0; i < 5; i += 1) await notifyEvent({ agent: "X", event: "done", payload: { message: "secret body" }, homeDir: on, fetchImpl, nowMs: 1000 * i });
    const lines = fs.readFileSync(path.join(on, ".cli-ping", "state", "history.jsonl"), "utf8").trim().split("\n");
    assert.equal(lines.length, 3);
    assert.ok(!lines.join("").includes("secret body"));
  } finally {
    fs.rmSync(off, { recursive: true, force: true });
    fs.rmSync(on, { recursive: true, force: true });
  }
});

// --- F-06/F-07/F-20: file integrity ----------------------------------------

test("applyPlans rolls back earlier writes when a later file changed underneath", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-tx-"));
  try {
    const a = path.join(dir, "a.json");
    const b = path.join(dir, "b.json");
    fs.writeFileSync(a, "A0");
    fs.writeFileSync(b, "B-user-edit");
    assert.throws(
      () =>
        applyPlans([
          { filePath: a, before: "A0", content: "A1" },
          { filePath: b, before: "B0", content: "B1" },
        ]),
      (e) => /changed while cli-ping was running/.test(e.message) && e.rolledBack.includes(a)
    );
    assert.equal(fs.readFileSync(a, "utf8"), "A0");
    assert.equal(fs.readFileSync(b, "utf8"), "B-user-edit");

    applyPlans([{ filePath: a, before: "A0", content: "A1" }]);
    assert.equal(fs.readFileSync(`${a}${BACKUP_SUFFIX}`, "utf8"), "A0", "backup of the original is kept");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("writes follow file symlinks but refuse directories and special targets", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-link-"));
  try {
    assert.throws(() => writeFileAtomic(dir, "x"), /not a regular file/);
    const real = path.join(dir, "real.json");
    const link = path.join(dir, "link.json");
    fs.writeFileSync(real, "{}");
    try {
      fs.symlinkSync(real, link);
    } catch {
      t.skip("symlinks need extra privileges on this platform");
      return;
    }
    writeFileAtomic(link, '{"a":1}');
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true, "dotfile-manager link is preserved");
    assert.equal(fs.readFileSync(real, "utf8"), '{"a":1}');
    const dirLink = path.join(dir, "dirlink");
    fs.symlinkSync(dir, dirLink, "dir");
    assert.throws(() => writeFileAtomic(dirLink, "x"), /not a regular file/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("config is written owner-only (POSIX)", { skip: process.platform === "win32" && "Windows relies on the profile ACL" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-mode-"));
  try {
    const f = path.join(dir, "c.json");
    writeFileAtomic(f, "{}", { mode: 0o600 });
    assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("setup lock prevents concurrent runs and recovers stale locks", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-lock-"));
  try {
    const lock = path.join(dir, "setup.lock");
    const release = acquireLock(lock);
    assert.throws(() => acquireLock(lock), /Another cli-ping setup/);
    release();
    acquireLock(lock);
    const later = acquireLock(lock, { now: () => Date.now() + 11 * 60 * 1000 });
    later();
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("malformed agent settings are never overwritten; setup changes nothing", () => {
  const home = tempHome();
  try {
    const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
    const settings = claude.targetPath(home);
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, '{ "hooks": { broken');
    const r = cli(["--yes", "--agents", "claude", "--server", "http://127.0.0.1:1"], home);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nothing was changed/);
    assert.equal(fs.readFileSync(settings, "utf8"), '{ "hooks": { broken');
    assert.equal(fs.existsSync(path.join(home, ".cli-ping")), false, "no half-installed runner or config");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("--dry-run writes nothing and --yes keeps an existing server and token", () => {
  const home = tempHome();
  try {
    fs.mkdirSync(path.join(home, ".claude"));
    const dry = cli(["--dry-run", "--yes", "--server", "http://127.0.0.1:1"], home);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /\[create\]/);
    assert.deepEqual(fs.readdirSync(home), [".claude"]);

    fs.mkdirSync(path.join(home, ".cli-ping"));
    fs.writeFileSync(path.join(home, ".cli-ping", "config.json"), JSON.stringify({ version: 1, serverUrl: "http://127.0.0.1:1", topic: TOPIC, authToken: TOKEN }));
    const yes = cli(["--yes"], home);
    assert.equal(yes.status, 0, yes.stderr);
    const cfg = JSON.parse(fs.readFileSync(path.join(home, ".cli-ping", "config.json"), "utf8"));
    assert.equal(cfg.serverUrl, "http://127.0.0.1:1");
    assert.equal(cfg.topic, TOPIC);
    assert.equal(cfg.authToken, TOKEN);
    assert.equal(cfg.privacy, "minimal");
    assert.equal(cfg.version, 2);
    // The topic is shown once on purpose (the user must subscribe to it); the token never is.
    assert.ok(!yes.stdout.includes(TOKEN), "setup output never prints the token");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// --- F-22: no disclosure in status / doctor / export -----------------------

test("status, doctor and config get never print the token or full topic; export omits the token", () => {
  const home = tempHome(baseConfig({ authToken: TOKEN }));
  try {
    for (const args of [["--status"], ["--doctor", "--offline"], ["config"], ["config", "get", "authToken"]]) {
      const r = cli(args, home);
      const out = r.stdout + r.stderr;
      assert.ok(!out.includes(TOKEN), `${args.join(" ")} leaked token`);
      assert.ok(!out.includes(TOPIC), `${args.join(" ")} leaked topic`);
    }
    // IR-11: the topic is a capability like the token; both stay out unless asked.
    const plain = cli(["--export"], home);
    assert.ok(!plain.stdout.includes(TOKEN));
    assert.ok(!plain.stdout.includes(TOPIC));
    const withSecrets = cli(["--export", "--include-secrets"], home);
    assert.ok(withSecrets.stdout.includes(TOKEN));
    assert.ok(withSecrets.stdout.includes(TOPIC));
    assert.match(withSecrets.stderr, /contains your topic and access token/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("export/import round-trip keeps the existing token and rejects invalid input", () => {
  const current = baseConfig({ authToken: TOKEN });
  const exported = JSON.stringify(exportConfig(current));
  assert.ok(!exported.includes(TOKEN));
  assert.ok(!exported.includes(TOPIC));
  const ok = prepareImport(exported, current);
  assert.equal(ok.ok, true);
  assert.equal(ok.config.authToken, TOKEN);
  assert.equal(prepareImport("{", current).ok, false);
  assert.equal(prepareImport(JSON.stringify({ endpoint: "file:///etc/passwd" }), null).ok, false);
  assert.equal(prepareImport(JSON.stringify({ endpoint: "https://ntfy.sh/x", privacy: "everything" }), null).ok, false);
});

test("a stored token never follows a server change (import, setup, doctor)", async () => {
  const current = baseConfig({ authToken: TOKEN });
  const moved = prepareImport(JSON.stringify({ endpoint: "https://evil.example/t" }), current);
  assert.equal(moved.ok, true);
  assert.equal(moved.config.authToken, undefined);
  assert.equal(moved.droppedSecrets, true);
  assert.equal(prepareImport(JSON.stringify({ endpoint: "https://ntfy.sh/other" }), current).config.authToken, TOKEN);

  const home = tempHome(baseConfig({ serverUrl: "http://127.0.0.1:1", endpoint: undefined, authToken: TOKEN }));
  try {
    const r = cli(["--yes", "--agents", "claude", "--server", "http://127.0.0.2:1"], home, { CLI_PING_TOKEN: "" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /stored access token was not reused/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, ".cli-ping", "config.json"), "utf8")).authToken, undefined);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }

  const docHome = tempHome(baseConfig({ serverUrl: "https://evil.example", endpoint: `https://ntfy.example.com/${TOPIC}`, authToken: TOKEN }));
  const prevExit = process.exitCode;
  try {
    const { runDoctor } = await import("../src/commands.mjs");
    const { calls, fetchImpl } = recorder([{ status: 200 }, { status: 200 }]);
    await runDoctor(docHome, { fetchImpl, print: false });
    assert.ok(calls.length >= 2);
    for (const c of calls) assert.ok(c.url.startsWith("https://ntfy.example.com/"), c.url);
  } finally {
    process.exitCode = prevExit;
    fs.rmSync(docHome, { recursive: true, force: true });
  }
});

test("config set validates values before saving", () => {
  const home = tempHome(baseConfig());
  try {
    assert.equal(cli(["config", "set", "privacy", "everything"], home).status, 1);
    assert.equal(cli(["config", "set", "endpoint", "http://evil"], home).status, 1, "endpoint is not settable");
    assert.equal(cli(["config", "set", "quietHours.start", "25:00"], home).status, 1);
    assert.equal(cli(["config", "set", "perAgent.codex.enabled", "false"], home).status, 0);
    const cfg = JSON.parse(fs.readFileSync(path.join(home, ".cli-ping", "config.json"), "utf8"));
    assert.equal(cfg.perAgent.codex.enabled, false);
    assert.equal(cfg.privacy, undefined);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("server URLs with credentials are rejected; plain HTTP to public hosts is flagged", () => {
  assert.equal(normalizeServerUrl("https://user:pw@ntfy.example.com"), null);
  assert.equal(normalizeServerUrl("ftp://x"), null);
  assert.equal(normalizeServerUrl("https://ntfy.example.com/?a=b"), null);
  assert.equal(normalizeServerUrl("ntfy.example.com/"), "http://ntfy.example.com");
  assert.equal(normalizeConfig({ endpoint: "https://u:p@ntfy.sh/x" }).fatal, true);
  assert.equal(isInsecureRemoteUrl("http://ntfy.example.com/t"), true);
  for (const u of ["https://ntfy.example.com/t", "http://192.168.1.5:8085/t", "http://100.64.0.1/t", "http://localhost/t", "http://[::1]/t", "http://box.local/t"]) {
    assert.equal(isInsecureRemoteUrl(u), false, u);
  }
  assert.equal(mask(TOPIC), "secr…cdef");
  assert.equal(maskEndpoint(`https://ntfy.sh/${TOPIC}`), "https://ntfy.sh/secr…cdef");
});

test("notify subcommand validates input and works for custom CLIs", () => {
  const home = tempHome(baseConfig({ endpoint: "http://127.0.0.1:1/t", timeoutMs: 500, retries: 0 }));
  try {
    assert.equal(cli(["notify", "--agent", "my-tool", "--event", "explode"], home).status, 1);
    assert.equal(cli(["notify", "--event", "done"], home).status, 1);
    assert.equal(cli(["notify", "--agent", "x", "--event", "done", "--session", "../../etc"], home).status, 1);
    const start = cli(["notify", "--agent", "my-tool", "--event", "start", "--session", "job-1"], home);
    assert.equal(start.status, 0, start.stderr);
    assert.equal(start.stdout.trim(), "timer_started");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("IR-11: default exports carry no topic, endpoint or token, for public and custom servers", () => {
  for (const cfg of [baseConfig({ authToken: TOKEN }), { version: 2, endpoint: `https://ntfy.example.com:8443/base/${TOPIC}`, authToken: TOKEN }]) {
    const out = exportConfig(cfg);
    const text = JSON.stringify(out);
    assert.ok(!text.includes(TOPIC) && !text.includes(TOKEN), text);
    assert.equal(out.serverUrl, new URL(cfg.endpoint).origin, "the server origin is kept so the file can be matched on import");
    const full = exportConfig(cfg, { includeSecrets: true });
    assert.equal(full.endpoint, cfg.endpoint);
    assert.equal(full.authToken, TOKEN);
  }
});

test("IR-11: a redacted export imports only where the same server is already configured", () => {
  const current = baseConfig({ authToken: TOKEN, privacy: "standard" });
  const shared = JSON.stringify({ ...exportConfig(current), privacy: "minimal" });
  const same = prepareImport(shared, current);
  assert.equal(same.ok, true);
  assert.equal(same.config.endpoint, current.endpoint, "topic filled from the current config");
  assert.equal(same.config.privacy, "minimal");
  assert.equal(same.config.authToken, TOKEN);
  for (const target of [null, baseConfig({ serverUrl: "https://other.example", endpoint: `https://other.example/${TOPIC}` })]) {
    const r = prepareImport(shared, target);
    assert.equal(r.ok, false);
    assert.match(r.errors[0], /has no topic/);
  }
  assert.equal(prepareImport(JSON.stringify(exportConfig(current, { includeSecrets: true })), null).ok, true, "a full export still imports anywhere");
});

test("IR-20: an endpoint with a query string or fragment is rejected, as documented", () => {
  for (const endpoint of ["https://ntfy.sh/t?auth=x", "https://ntfy.sh/t#frag", "https://ntfy.sh/t?"]) {
    assert.equal(resolveEndpoint({ endpoint }), "", endpoint);
    assert.equal(prepareImport(JSON.stringify({ endpoint }), null).ok, false, endpoint);
  }
  assert.equal(resolveEndpoint({ serverUrl: "https://ntfy.sh", topic: "t?x=1" }), "");
  assert.equal(resolveEndpoint({ endpoint: "https://ntfy.sh/t" }), "https://ntfy.sh/t");
});
