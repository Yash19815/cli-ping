#!/usr/bin/env node
// Live Claude Code qualification against a local, deterministic stub of the
// Messages API (no account, no tokens, no remote model). Runs the real
// `claude` binary in print mode with a throwaway HOME and CLAUDE_CONFIG_DIR,
// an environment allowlist, the scratch settings only and an empty strict MCP
// config (the real ancestors' .mcp.json, settings and hooks never load),
// installs the cli-ping candidate from this checkout, records every raw hook
// payload, and checks the alerts at a local ntfy sink: how many, when (after
// the last Stop, never while finite work runs) and with which duration.
//
//   cd <cli-ping checkout> && node scripts/qualify/claude-live.mjs <claude-binary> <scenario>
//   scenarios: plain | single | long | sequential | parallel | persistent
//   add `legacy` as a third argument for waitForBackgroundTasks: false (v2.0.0 behaviour, reproduces #10)
//
// Prints one JSON report on stdout. Exit 0 = every check passed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const [exe, scenario = "single"] = process.argv.slice(2);
const SCENARIOS = ["plain", "single", "long", "sequential", "parallel", "persistent"];
if (!exe || !SCENARIOS.includes(scenario)) {
  console.error(`usage: node scripts/qualify/claude-live.mjs <claude-binary> <${SCENARIOS.join("|")}>`);
  process.exit(2);
}
const repo = process.cwd();
assert.ok(fs.existsSync(path.join(repo, "bin", "cli-ping.mjs")), "run from the cli-ping checkout");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-cc-")));
const home = path.join(root, "home");
const work = path.join(root, "work");
fs.mkdirSync(home);
fs.mkdirSync(work);
const capture = path.join(root, "hook-payloads.jsonl");
const MARK = `cli-ping-live-${crypto.randomBytes(6).toString("hex")}`;
const legacy = process.argv[4] === "legacy";

// --- isolation: nothing may point at the real home or Claude config ----------
// An allowlist, not a denylist: no credential or tool variable of the caller reaches the child.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|LANG|TERM)$/i.test(k))
);
Object.assign(env, {
  TEMP: root,
  TMP: root,
  TMPDIR: root,
  HOME: home,
  USERPROFILE: home,
  APPDATA: path.join(home, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(home, "AppData", "Local"),
  CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
  CLI_PING_HOME: home,
  DISABLE_AUTOUPDATER: "1",
  DISABLE_TELEMETRY: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  NO_COLOR: "1",
});
for (const k of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "CLAUDE_CONFIG_DIR", "CLI_PING_HOME"]) {
  assert.ok(path.resolve(env[k]).startsWith(root), `${k} escapes the scratch folder`);
}

// --- ntfy sink ---------------------------------------------------------------
const alerts = [];
const sink = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => (alerts.push({ at: Date.now(), title: req.headers.title, body }), res.end("{}")));
});
await new Promise((r) => sink.listen(0, "127.0.0.1", r));

// --- Messages API stub -------------------------------------------------------
// The main conversation is the request that offers a shell tool. Its reply is
// chosen by how many assistant messages the history already holds.
const isWin = process.platform === "win32";
const bg = (secs, name) => ({ kind: "bg", secs, name });
const say = (text) => ({ kind: "text", text });
const SCRIPTS = {
  plain: [say("No background work needed. Done.")],
  single: [bg(4, "build"), say("Waiting for the build."), say("The build finished. All done.")],
  long: [bg(20, "build"), say("Waiting for the build."), say("The build finished. All done.")],
  sequential: [bg(3, "build"), say("Waiting for the build."), bg(3, "test"), say("Waiting for the tests."), say("Build and tests finished.")],
  parallel: [{ kind: "bg2", a: 3, b: 6 }, say("Waiting for both commands."), say("One finished, waiting for the other."), say("Both finished.")],
  persistent: [bg(3600, "devserver"), say("The dev server is running. Done.")],
};
const requests = [];
let toolSeq = 0;
function shellTool(tools) {
  const names = (tools || []).map((t) => t.name);
  return names.includes("Bash") ? "Bash" : names.includes("PowerShell") ? "PowerShell" : null;
}
function command(tool, secs, name) {
  if (tool === "PowerShell") return `Start-Sleep -Seconds ${secs}; 'cli-ping ${name} finished'`;
  // The marker lets cleanup stop exactly the long-running process this run started.
  return isWin && secs > 600 ? `node -e "setInterval(()=>{},1000)" ${MARK}` : `sleep ${secs} && echo cli-ping ${name} finished`;
}
function reply(body) {
  const tool = shellTool(body.tools);
  if (!tool) return [{ type: "text", text: "ok" }];
  const step = (body.messages || []).filter((m) => m.role === "assistant").length;
  const s = SCRIPTS[scenario][Math.min(step, SCRIPTS[scenario].length - 1)];
  const use = (secs, name) => ({
    type: "tool_use",
    id: `toolu_stub${++toolSeq}`,
    name: tool,
    input: { command: command(tool, secs, name), description: `cli-ping ${name}`, run_in_background: true },
  });
  if (s.kind === "bg") return [use(s.secs, s.name)];
  if (s.kind === "bg2") return [use(s.a, "first"), use(s.b, "second")];
  return [{ type: "text", text: s.text }];
}
function sse(res, content) {
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  send("message_start", { message: { id: `msg_${crypto.randomBytes(6).toString("hex")}`, type: "message", role: "assistant", model: "stub", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  content.forEach((block, index) => {
    if (block.type === "text") {
      send("content_block_start", { index, content_block: { type: "text", text: "" } });
      send("content_block_delta", { index, delta: { type: "text_delta", text: block.text } });
    } else {
      send("content_block_start", { index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } });
      send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
    }
    send("content_block_stop", { index });
  });
  const stop = content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn";
  send("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
  send("message_stop", {});
  res.end();
}
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body = {};
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      // not JSON
    }
    requests.push({ at: Date.now(), url: req.url, main: Boolean(shellTool(body.tools)) });
    if (req.url.startsWith("/v1/messages/count_tokens")) return res.end(JSON.stringify({ input_tokens: 10 }));
    if (!req.url.startsWith("/v1/messages")) return (res.writeHead(404), res.end("{}"));
    const content = reply(body);
    if (body.stream) return sse(res, content);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_stub", type: "message", role: "assistant", model: "stub", content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
  });
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));
env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.address().port}`;
env.ANTHROPIC_API_KEY = `sk-ant-stub-${crypto.randomBytes(8).toString("hex")}`; // fake; accepted only by the stub

// --- install the candidate, plus a raw payload recorder ----------------------
// Setup registers Interrupt only for versions that have it: tell it which one runs here.
const version = spawnSync(exe, ["--version"], { env, encoding: "utf8" }).stdout.trim();
env.CLI_PING_CLAUDE_VERSION = version;
const cli = (...args) => spawnSync(process.execPath, [path.join(repo, "bin", "cli-ping.mjs"), ...args], { env, encoding: "utf8", timeout: 60_000 });
const setup = cli("--yes", "--agents", "claude", "--server", `http://127.0.0.1:${sink.address().port}`, "--topic", "live-claude", "--privacy", "standard", "--min-seconds", "0");
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
const cfgPath = path.join(home, ".cli-ping", "config.json");
if (legacy) fs.writeFileSync(cfgPath, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfgPath, "utf8")), waitForBackgroundTasks: false }, null, 2));
const settingsPath = path.join(env.CLAUDE_CONFIG_DIR, "settings.json");
const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
const recorder = path.join(root, "record.mjs");
fs.writeFileSync(recorder, `import fs from "node:fs"; const t = fs.readFileSync(0, "utf8"); fs.appendFileSync(${JSON.stringify(capture)}, JSON.stringify({ at: Date.now(), payload: JSON.parse(t || "{}") }) + "\\n");\n`);
const interruptRegistered = JSON.stringify(settings.hooks.Interrupt ?? []).includes("--event Cancel");
for (const ev of ["UserPromptSubmit", "Stop", "StopFailure", "Notification", "SessionEnd", ...(interruptRegistered ? ["Interrupt"] : [])]) {
  (settings.hooks[ev] ||= []).push({ hooks: [{ type: "command", command: `node "${recorder.replace(/\\/g, "/")}"`, timeout: 10 }] });
}
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
// Only the scratch settings and no MCP server: the working folder still has the real ancestors, whose
// .mcp.json, settings and hooks must not load (round 4 G5).
const emptyMcp = path.join(root, "empty-mcp.json");
fs.writeFileSync(emptyMcp, JSON.stringify({ mcpServers: {} }));
const ISOLATION = ["--strict-mcp-config", "--mcp-config", emptyMcp, "--settings", settingsPath, "--setting-sources", ""];

// --- run ---------------------------------------------------------------------
const t0 = Date.now();
const run = await new Promise((resolve) => {
  const child = spawn(exe, ["-p", `cli-ping live qualification (${scenario})`, "--permission-mode", "bypassPermissions", "--output-format", "text", ...ISOLATION], { cwd: work, env, windowsHide: true });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const killer = setTimeout(() => child.kill(), 120_000);
  child.on("close", (code) => (clearTimeout(killer), resolve({ code, out: out.slice(-400), err: err.slice(-600), ms: Date.now() - t0 })));
});
// Let the last hook's delivery land.
await new Promise((r) => setTimeout(r, 3000));

const payloads = fs.existsSync(capture) ? fs.readFileSync(capture, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const stops = payloads.filter((p) => p.payload.hook_event_name === "Stop");
const done = alerts.filter((a) => /finished/.test(a.body));
const report = {
  level: "Live (stub model)",
  claude: version,
  os: `${process.platform} ${os.release()}`,
  scenario,
  mode: legacy ? "legacy (waitForBackgroundTasks: false)" : "candidate (default)",
  exit: run.code,
  runMs: run.ms,
  modelRequests: requests.filter((r) => r.main).length,
  events: payloads.map((p) => `${p.payload.hook_event_name}@${p.at - t0}`),
  // Turn identity evidence: which events carry prompt_id, and how it changes between turns.
  promptIds: (() => {
    const ids = new Map();
    return payloads.map((p) => {
      const id = p.payload.prompt_id;
      if (id && !ids.has(id)) ids.set(id, `P${ids.size + 1}`);
      return `${p.payload.hook_event_name}:${id ? ids.get(id) : "-"}`;
    });
  })(),
  stops: stops.map((p) => ({ background_tasks: p.payload.background_tasks, has_field: "background_tasks" in p.payload, session_crons: p.payload.session_crons })),
  alerts: alerts.map((a) => ({ title: a.title, body: a.body, afterMs: a.at - t0 })),
  stderr: run.err,
};
const checks = [];
const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
// `claude -p` waits for running background tasks, so with a never-ending one it only stops when killed.
if (scenario === "persistent") check("claude -p keeps waiting for the persistent task (stopped by the harness)", run.code !== 0 && run.ms >= 119_000);
else check("claude exited 0", run.code === 0);
check("Stop payload carries background_tasks", stops.length > 0 && stops.every((s) => Array.isArray(s.payload.background_tasks)));
const pauses = stops.filter((s) => s.payload.background_tasks?.length > 0);
const seconds = (body) => {
  const m = /after (?:(\d+)h )?(?:(\d+)m ?)?(?:(\d+)s)?$/.exec(body || "");
  return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : null;
};
if (legacy) check("legacy path: one alert per Stop, pauses included (issue #10 reproduced)", pauses.length > 0 && done.length === stops.length);
else if (scenario === "persistent") {
  // Metadata cannot tell a server from a long build: no completion is claimed while it runs.
  check("no Done while the background server runs", done.length === 0);
  check("every Stop was held with the server listed", pauses.length === stops.length);
} else {
  const ups = payloads.find((p) => p.payload.hook_event_name === "UserPromptSubmit");
  const last = stops.at(-1);
  check("exactly one Task finished alert", done.length === 1);
  check("the final Stop reported nothing in flight", last && last.payload.background_tasks.length === 0);
  // The cli-ping hook and the recorder run side by side for the same Stop.
  check("no alert while finite background work was in flight", done.every((a) => pauses.every((p) => a.at > p.at + 500)));
  check("the alert came with the final Stop", done.length === 1 && last && done[0].at >= last.at - 2000);
  const expected = ups && last ? Math.round((last.at - ups.at) / 1000) : null;
  report.durationCheck = { reportedS: seconds(done[0]?.body), firstPromptToFinalStopS: expected };
  check("the duration covers the whole task (first prompt to final Stop, ±2 s)", done.length === 1 && expected !== null && Math.abs(seconds(done[0].body) - expected) <= 2);
  if (scenario !== "plain") check("Claude paused at least once with running background tasks", pauses.length > 0);
}
// Version-aware Interrupt: registered where it exists, and Claude Code accepts the configuration.
const [maj, min, pat] = (version.match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
const hasInterrupt = maj > 2 || (maj === 2 && (min > 1 || (min === 1 && pat >= 335)));
report.interruptRegistered = interruptRegistered;
check(`Interrupt registered only where it exists (${version})`, interruptRegistered === hasInterrupt);
check("Claude Code reported no unknown hook event", !/unknown hook event/i.test(run.err));
// Turn identity: each Stop carries the prompt_id of the UserPromptSubmit that opened its turn.
const turnPairs = stops.map((s) => {
  const opener = payloads.filter((p) => p.payload.hook_event_name === "UserPromptSubmit" && p.at <= s.at).at(-1);
  return Boolean(opener && s.payload.prompt_id && opener.payload.prompt_id === s.payload.prompt_id);
});
check("every Stop has its turn's prompt_id (new for each turn, wakes included)", turnPairs.every(Boolean) && new Set(stops.map((s) => s.payload.prompt_id)).size === stops.length);
const ended = payloads.some((p) => p.payload.hook_event_name === "SessionEnd");
report.sessionEnd = ended;
const stateDir = path.join(home, ".cli-ping", "state");
const holds = fs.existsSync(stateDir) ? fs.readdirSync(stateDir).filter((f) => f.endsWith(".hold")) : [];
report.holdsLeft = holds.length;
if (ended) check("no hold left after SessionEnd", holds.length === 0);
report.checks = checks;
report.ok = checks.every((c) => c.ok);
// Raw Stop payloads as evidence, with local paths redacted.
const redact = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, /path|cwd/i.test(k) ? "<scratch>" : v]));
report.rawStopPayloads = stops.map((s) => redact(s.payload));
api.close();
sink.close();
// Background work Claude left running (the persistent scenario's "dev server").
if (isWin) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${MARK}*' -and $_.Name -eq 'node.exe' } | ForEach-Object { $_.ProcessId; Stop-Process -Id $_.ProcessId -Force }`;
  report.leftoverStopped = spawnSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).stdout.trim().split(/\s+/).filter(Boolean).length;
} else {
  report.leftoverStopped = spawnSync("pkill", ["-f", MARK]).status === 0 ? "some" : 0;
}
console.log(JSON.stringify(report, null, 2));
try {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
} catch (err) {
  console.error(`scratch folder not removed: ${err.code}`);
}
process.exit(report.ok ? 0 : 1);
