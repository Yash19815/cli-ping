#!/usr/bin/env node
// Live Interrupt qualification (v2.0.1, round 3): the real `claude` binary in
// print mode with `--input-format stream-json`, so an Agent SDK interrupt
// (control_request "interrupt", which fires the Interrupt hook) can be sent
// mid-turn. Local stub model, throwaway HOME and CLAUDE_CONFIG_DIR, local
// ntfy sink. An environment allowlist, the scratch settings only (empty
// `--setting-sources`) and an empty strict MCP config keep the real ancestors'
// .mcp.json, settings and hooks out. No account, no tokens, no change to real configuration.
//
//   cd <cli-ping checkout> && node scripts/qualify/claude-live-interrupt.mjs <claude-binary>
//
// Sequence: TASK-A starts a 25 s background build and ends its turn (held).
// UNRELATED starts a second turn, which is interrupted. The build keeps
// running and wakes Claude; that turn's final Stop must report the whole task
// from TASK-A's prompt. A SHORT prompt afterwards keeps its own duration.
// Prints one JSON report on stdout. Exit 0 = every check passed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const [exe] = process.argv.slice(2);
if (!exe) {
  console.error("usage: node scripts/qualify/claude-live-interrupt.mjs <claude-binary>");
  process.exit(2);
}
const repo = process.cwd();
assert.ok(fs.existsSync(path.join(repo, "bin", "cli-ping.mjs")), "run from the cli-ping checkout");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-int-")));
const home = path.join(root, "home");
const work = path.join(root, "work");
fs.mkdirSync(home);
fs.mkdirSync(work);
const capture = path.join(root, "hook-payloads.jsonl");
const BUILD_SECS = 25;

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
  req.on("end", () => (/^Hooks installed/.test(body) || alerts.push({ at: Date.now(), body }), res.end("{}"))); // not setup's test alert
});
await new Promise((r) => sink.listen(0, "127.0.0.1", r));

// --- Messages API stub: the reply depends on the newest user content ----------
let seq = 0;
const requests = [];
const toolNames = (tools) => (tools || []).map((t) => t.name);
const shellTool = (tools) => (toolNames(tools).includes("Bash") ? "Bash" : toolNames(tools).includes("PowerShell") ? "PowerShell" : null);
const textOf = (m) => (typeof m?.content === "string" ? m.content : (m?.content || []).map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? `[tool_result] ${JSON.stringify(b.content)}` : "")).join("\n"));
function plan(body) {
  const tool = shellTool(body.tools);
  if (!tool) return { content: [{ type: "text", text: "ok" }] };
  const msgs = body.messages || [];
  // Everything since the last assistant message: Claude adds reminders after the user's text.
  const t = msgs.slice(msgs.map((m) => m.role).lastIndexOf("assistant") + 1).map(textOf).join("\n");
  const build = tool === "PowerShell" ? `Start-Sleep -Seconds ${BUILD_SECS}; 'build finished'` : `sleep ${BUILD_SECS} && echo build finished`;
  if (/TASK-A/.test(t) && !/tool_result/.test(t)) return { content: [{ type: "tool_use", id: `toolu_int${++seq}`, name: tool, input: { command: build, description: "cli-ping build", run_in_background: true } }] };
  if (/\[tool_result\]/.test(t) && !/finished/.test(t)) return { content: [{ type: "text", text: "Waiting for the build." }] };
  if (/UNRELATED/.test(t)) return { delayMs: 20_000, content: [{ type: "text", text: "Unrelated answer." }] }; // slow, so it can be interrupted
  if (/SHORT/.test(t)) return { content: [{ type: "text", text: "Short answer." }] };
  return { content: [{ type: "text", text: "The build finished." }] };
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
  send("message_delta", { delta: { stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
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
    if (req.url.startsWith("/v1/messages/count_tokens")) return res.end(JSON.stringify({ input_tokens: 10 }));
    if (!req.url.startsWith("/v1/messages")) return (res.writeHead(404), res.end("{}"));
    const p = plan(body);
    const rec = { at: Date.now(), main: Boolean(shellTool(body.tools)), reply: p.content.map((b) => (b.type === "text" ? b.text : "tool_use")).join(" | "), aborted: false };
    requests.push(rec);
    res.on("close", () => {
      if (!res.writableFinished) rec.aborted = true;
    });
    setTimeout(() => {
      if (res.destroyed) return;
      if (body.stream) return sse(res, p.content);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_stub", type: "message", role: "assistant", model: "stub", content: p.content, stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    }, p.delayMs || 0);
  });
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));
env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.address().port}`;
env.ANTHROPIC_API_KEY = `sk-ant-stub-${crypto.randomBytes(8).toString("hex")}`; // fake; accepted only by the stub

// --- install the candidate, plus a raw payload recorder ----------------------
const version = spawnSync(exe, ["--version"], { env, encoding: "utf8" }).stdout.trim();
env.CLI_PING_CLAUDE_VERSION = version;
const setup = spawnSync(process.execPath, [path.join(repo, "bin", "cli-ping.mjs"), "--yes", "--agents", "claude", "--server", `http://127.0.0.1:${sink.address().port}`, "--topic", "live-interrupt", "--privacy", "standard", "--min-seconds", "0"], { env, encoding: "utf8", timeout: 60_000 });
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
const settingsPath = path.join(env.CLAUDE_CONFIG_DIR, "settings.json");
const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
const interruptRegistered = JSON.stringify(settings.hooks.Interrupt ?? []).includes("--event Cancel");
const recorder = path.join(root, "record.mjs");
fs.writeFileSync(recorder, `import fs from "node:fs"; const t = fs.readFileSync(0, "utf8"); fs.appendFileSync(${JSON.stringify(capture)}, JSON.stringify({ at: Date.now(), payload: JSON.parse(t || "{}") }) + "\\n");\n`);
for (const ev of ["UserPromptSubmit", "Stop", "StopFailure", "SessionEnd", ...(interruptRegistered ? ["Interrupt"] : [])]) {
  (settings.hooks[ev] ||= []).push({ hooks: [{ type: "command", command: `node "${recorder.replace(/\\/g, "/")}"`, timeout: 10 }] });
}
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
// Only the scratch settings and no MCP server: the working folder still has the real ancestors, whose
// .mcp.json, settings and hooks must not load (round 4 G5).
const emptyMcp = path.join(root, "empty-mcp.json");
fs.writeFileSync(emptyMcp, JSON.stringify({ mcpServers: {} }));
const ISOLATION = ["--strict-mcp-config", "--mcp-config", emptyMcp, "--settings", settingsPath, "--setting-sources", ""];
const stateDir = path.join(home, ".cli-ping", "state");
const stateFiles = () => (fs.existsSync(stateDir) ? fs.readdirSync(stateDir).filter((f) => /\.(hold|timer|ended)$/.test(f)).map((f) => f.replace(/^.*\./, "")).sort() : []);
const hooks = () => (fs.existsSync(capture) ? fs.readFileSync(capture, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const count = (name) => hooks().filter((h) => h.payload.hook_event_name === name).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(pred, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(250);
  }
  return false;
}

// --- run ---------------------------------------------------------------------
const t0 = Date.now();
const timeline = [];
const mark = (what) => timeline.push({ atMs: Date.now() - t0, what, state: stateFiles() });
const child = spawn(exe, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-mode", "bypassPermissions", ...ISOLATION], { cwd: work, env, windowsHide: true });
let err = "";
let sdkOut = "";
child.stdout.on("data", (d) => (sdkOut += d));
child.stderr.on("data", (d) => (err += d));
const exited = new Promise((r) => child.on("close", (code) => r(code)));
const user = (text) => child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`);
const interrupt = () => child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: `int_${crypto.randomBytes(4).toString("hex")}`, request: { subtype: "interrupt" } })}\n`);

user("TASK-A: start the build in the background and wait for it");
mark(`first Stop: ${await until(() => count("Stop") >= 1, 60_000)}`);
await sleep(1500);
mark("held");
const heldState = stateFiles();
user("UNRELATED: a different question");
mark(`second prompt: ${await until(() => count("UserPromptSubmit") >= 2, 30_000)}`);
await sleep(3000);
interrupt();
mark(`Interrupt hook: ${await until(() => count("Interrupt") >= 1, 20_000)}`);
await sleep(2500);
mark("after interrupt");
const afterInterrupt = stateFiles();
mark(`wake Stop: ${await until(() => count("UserPromptSubmit") >= 3 && count("Stop") >= 2, (BUILD_SECS + 30) * 1000)}`);
await sleep(2500);
user("SHORT: unrelated quick task");
mark(`short Stop: ${await until(() => count("Stop") >= 3, 40_000)}`);
await sleep(2500);
child.stdin.end();
const killer = setTimeout(() => child.kill(), 30_000);
const code = await exited;
clearTimeout(killer);
await sleep(3000);
mark("exited");

// --- checks ------------------------------------------------------------------
const ids = new Map();
const tag = (id) => (id ? (ids.has(id) || ids.set(id, `P${ids.size + 1}`), ids.get(id)) : "-");
const seen = hooks().map((h) => ({
  atMs: h.at - t0,
  event: h.payload.hook_event_name,
  prompt: tag(h.payload.prompt_id),
  ...(h.payload.hook_event_name === "Stop" ? { background_tasks: (h.payload.background_tasks || []).map((t) => `${t.type}:${t.status}`) } : {}),
  ...(h.payload.hook_event_name === "Interrupt" ? { source: h.payload.source, reason: h.payload.reason, via: h.payload.via } : {}),
}));
const ups = seen.filter((h) => h.event === "UserPromptSubmit");
const stops = seen.filter((h) => h.event === "Stop");
const int = seen.find((h) => h.event === "Interrupt");
const secs = (body) => {
  const m = /after (?:(\d+)h )?(?:(\d+)m )?(\d+)s/.exec(body || "");
  return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3]) : null;
};
const checks = [];
const check = (name, fn) => {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (e) {
    checks.push({ name, ok: false, error: e.message });
  }
};
check("setup registered Interrupt for this version", () => assert.ok(interruptRegistered));
check("the first Stop lists the running build and is held", () => {
  assert.ok(stops[0]?.background_tasks.length > 0);
  assert.ok(heldState.includes("hold"));
});
check("Interrupt fired for the second turn, with no Stop for it", () => {
  assert.ok(int, "no Interrupt hook");
  assert.equal(int.prompt, ups[1]?.prompt);
  assert.ok(!stops.some((s) => s.prompt === int.prompt));
});
check("the interrupt ended its turn and kept the hold", () => {
  assert.ok(afterInterrupt.includes("hold"));
  assert.ok(!afterInterrupt.includes("timer"));
});
check("the build survived the interrupt and woke Claude in a new turn", () => {
  assert.ok(ups[2] && ups[2].atMs > int.atMs && ![ups[0].prompt, ups[1].prompt].includes(ups[2].prompt));
  assert.deepEqual(stops[1]?.background_tasks, []);
  assert.equal(stops[1].prompt, ups[2].prompt);
});
check("exactly one Done for the build, after its final Stop, timed from the first prompt", () => {
  const first = alerts[0];
  assert.ok(first && first.at - t0 >= stops[1].atMs - 50, "sent after the final Stop");
  const want = (stops[1].atMs - ups[0].atMs) / 1000;
  assert.ok(Math.abs(secs(first.body) - want) <= 2, `"${first.body}" vs ${want.toFixed(1)} s`);
  assert.ok(secs(first.body) > BUILD_SECS, "longer than the wake turn alone");
});
check("the next prompt keeps its own duration", () => {
  assert.equal(alerts.length, 2, JSON.stringify(alerts.map((a) => a.body)));
  assert.ok(secs(alerts[1].body) <= 3, alerts[1].body);
});
check("isolated: no MCP server and no configured plugin in the session's init record", () => {
  const init = sdkOut.split("\n").map((l) => { try { return JSON.parse(l); } catch { return {}; } }).find((x) => x.type === "system" && x.subtype === "init");
  assert.ok(init, "init record");
  assert.deepEqual(init.mcp_servers, []);
  assert.ok((init.plugins || []).every((p) => p.path === "builtin"), "vendor builtins only");
});
check("no hold or running turn is left", () => assert.ok(!stateFiles().includes("hold") && !stateFiles().includes("timer")));

const report = {
  level: "Live (stub model)",
  claude: version,
  os: `${process.platform} ${os.release()}`,
  exit: code,
  checks,
  passed: checks.every((c) => c.ok),
  hooks: seen,
  alerts: alerts.map((a) => ({ atMs: a.at - t0, body: a.body })),
  timeline,
  modelRequests: requests.filter((r) => r.main).map((r) => ({ atMs: r.at - t0, reply: r.reply, aborted: r.aborted })),
  stderrTail: err.slice(-300),
};
console.log(JSON.stringify(report, null, 2));
sink.close();
api.close();
fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(report.passed ? 0 : 1);
