#!/usr/bin/env node
// Live OpenCode qualification. Runs a real OpenCode binary in a throwaway home
// against a local, deterministic OpenAI-compatible stub model (no AI, no
// tokens, no remote model) and a local ntfy sink, with the cli-ping candidate
// from the current checkout. Every home and config variable points into a
// fresh temp folder; the run aborts before any install if one does not.
//
//   cd <cli-ping checkout> && node scripts/qualify/opencode-live.mjs <opencode-binary> <v1|v2>
//
// Prints one JSON report on stdout. Exit 0 = every check passed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const [exe, api] = process.argv.slice(2);
if (!exe || !["v1", "v2"].includes(api)) {
  console.error("usage: node scripts/qualify/opencode-live.mjs <opencode-binary> <v1|v2>");
  process.exit(2);
}
const repo = process.cwd();
assert.ok(fs.existsSync(path.join(repo, "bin", "cli-ping.mjs")), "run from the cli-ping checkout");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-oc-")));
const home = path.join(root, "home");
const work = path.join(root, "work");
fs.mkdirSync(home);
fs.mkdirSync(work);
const runId = crypto.randomBytes(6).toString("hex"); // fresh per run; nothing below is a fixture
const alnum = (n) => Array.from(crypto.randomBytes(n), (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[b % 62]).join("");

// --- isolation ---------------------------------------------------------------
const DIR_VARS = ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "APPDATA", "LOCALAPPDATA"];
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^(OPENCODE|XDG_|CLI_PING|CLAUDE_CONFIG_DIR$|CODEX_HOME$|GEMINI_CLI_HOME$|COPILOT_HOME$|PI_CODING_AGENT_DIR$|HOME$|USERPROFILE$|APPDATA$|LOCALAPPDATA$)/i.test(k)
  )
);
Object.assign(env, {
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: path.join(home, ".config"),
  XDG_DATA_HOME: path.join(home, ".local", "share"),
  XDG_CACHE_HOME: path.join(home, ".cache"),
  XDG_STATE_HOME: path.join(home, ".local", "state"),
  APPDATA: path.join(home, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(home, "AppData", "Local"),
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  NO_COLOR: "1",
  PWD: work, // OpenCode reads PWD; the inherited one would point at the caller's folder
});
delete env.OLDPWD;
for (const k of DIR_VARS) assert.ok(env[k].startsWith(root + path.sep), `isolation: ${k} must be inside ${root}`);
const pluginFile = path.join(env.XDG_CONFIG_HOME, "opencode", "plugins", "cli-ping.js");
const ocConfig = path.join(env.XDG_CONFIG_HOME, "opencode", "opencode.json");
const eventsFile = path.join(root, "events.jsonl");

// Records what the real agent emits (type, payload shape, process exit) next to cli-ping's plugin.
const RECORDER = {
  v1: `import fs from "node:fs";
const rec = (o) => { try { fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({ t: Date.now(), pid: process.pid, ...o }) + "\\n"); } catch {} };
process.on("exit", () => rec({ type: "<process-exit>" }));
export default async function recorder() {
  rec({ type: "<plugin-loaded>" });
  return { event: async ({ event }) => rec({ type: event?.type, props: JSON.stringify(event?.properties ?? {}).slice(0, 700) }) };
}
`,
  v2: `import fs from "node:fs";
const rec = (o) => { try { fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({ t: Date.now(), pid: process.pid, ...o }) + "\\n"); } catch {} };
process.on("exit", () => rec({ type: "<process-exit>" }));
export default {
  id: "qualification-recorder",
  setup(ctx) {
    rec({ type: "<plugin-loaded>", ctx: Object.keys(ctx || {}).join(",") });
    const controller = new AbortController();
    (async () => {
      try {
        for await (const e of ctx.event.subscribe({ signal: controller.signal })) {
          rec({ type: e?.type, props: /^session\\.|^permission|^message\\.updated/.test(e?.type || "") ? JSON.stringify(e?.data ?? {}).slice(0, 400) : undefined });
        }
      } catch (err) { rec({ type: "<subscribe-error>", props: String(err).slice(0, 300) }); }
    })();
    return () => controller.abort();
  },
};
`,
};
const recorded = () => {
  try {
    return fs.readFileSync(eventsFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

// --- local servers -------------------------------------------------------------
const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => handler(req, res, body));
    });
    s.listen(0, "127.0.0.1", () => resolve(s));
  });

const pushes = [];
let sinkDelayMs = 0; // simulates a slow ntfy server for one turn
const sink = await listen((req, res, body) => {
  const push = { title: String(req.headers.title || ""), priority: String(req.headers.priority || ""), tags: String(req.headers.tags || ""), body };
  pushes.push(push);
  setTimeout(() => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"id":"qualification"}', () => (push.answeredAt = Date.now()));
  }, sinkDelayMs);
});
const sinkUrl = `http://127.0.0.1:${sink.address().port}`;

let secret = ""; // fake credential placed in the stub's tool call for the redaction check
const modelCalls = [];
const stub = await listen((req, res, raw) => {
  if (req.method !== "POST" || !/\/chat\/completions$/.test(req.url.split("?")[0])) {
    modelCalls.push({ path: req.url.split("?")[0], method: req.method, reply: 404 });
    res.writeHead(404, { "content-type": "application/json" });
    return res.end("{}");
  }
  const body = JSON.parse(raw || "{}");
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const last = msgs.at(-1) || {};
  const lastUser = JSON.stringify(msgs.filter((m) => m.role === "user").at(-1)?.content ?? "");
  if (lastUser.includes("FAILCHECK")) {
    modelCalls.push({ tools: (body.tools || []).length, stream: !!body.stream, reply: 400 });
    res.writeHead(400, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "qualification failure", type: "invalid_request_error", code: "qualification" } }));
  }
  const shell = (body.tools || []).find((t) => /^(bash|shell)$/.test(t?.function?.name || ""));
  let call = null;
  if (shell && last.role !== "tool" && lastUser.includes("PERMCHECK")) {
    const params = shell.function.parameters || {};
    const args = {};
    for (const [k, schema] of Object.entries(params.properties || {})) {
      if (k === "command") args[k] = `echo cli-ping-${runId}${secret ? ` token=${secret}` : ""}`;
      else if ((params.required || []).includes(k)) args[k] = schema?.type === "number" || schema?.type === "integer" ? 10000 : "cli-ping qualification";
    }
    call = { id: `call_${runId}`, type: "function", function: { name: shell.function.name, arguments: JSON.stringify(args) } };
  }
  modelCalls.push({ tools: (body.tools || []).length, stream: !!body.stream, reply: call ? "tool_call" : "text" });
  const base = { id: `chatcmpl-${runId}`, created: Math.floor(Date.now() / 1000), model: body.model || "m" };
  const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
  if (!body.stream) {
    res.writeHead(200, { "content-type": "application/json" });
    const message = call ? { role: "assistant", content: null, tool_calls: [call] } : { role: "assistant", content: `ok ${runId}` };
    return res.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: call ? "tool_calls" : "stop" }], usage }));
  }
  const chunk = (choices, extra = {}) => `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices, ...extra })}\n\n`;
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  if (call) res.write(chunk([{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, ...call }] }, finish_reason: null }]));
  else res.write(chunk([{ index: 0, delta: { role: "assistant", content: `ok ${runId}` }, finish_reason: null }]));
  res.write(chunk([{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }]));
  res.write(chunk([], { usage }));
  res.end("data: [DONE]\n\n");
});
const stubUrl = `http://127.0.0.1:${stub.address().port}/v1`;

// --- helpers -------------------------------------------------------------------
const cliPing = (...args) => spawnSync(process.execPath, [path.join(repo, "bin", "cli-ping.mjs"), ...args], { cwd: work, env, encoding: "utf8", timeout: 60000 });
const sha = (file) => (fs.existsSync(file) ? crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") : null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const history = () => {
  try {
    return fs.readFileSync(path.join(home, ".cli-ping", "state", "history.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const logTail = () => {
  const dir = path.join(env.XDG_DATA_HOME, "opencode", "log");
  if (!fs.existsSync(dir)) return [];
  const newest = fs.readdirSync(dir).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const lines = newest ? fs.readFileSync(newest, "utf8").trim().split("\n") : [];
  return [...lines.filter((l) => /level=(ERROR|WARN)|cli-ping\.js|compaction/i.test(l)).slice(0, 20), "...", ...lines.slice(-8)].map((l) => l.replaceAll(root, "<tmp>").slice(0, 400));
};
const killTree = (pid) => spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });

function opencode(args, timeoutMs = 90000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(exe, args, { cwd: work, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    let exitedAt = 0;
    child.on("exit", () => (exitedAt = Date.now()));
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === "win32") killTree(child.pid);
      else child.kill("SIGKILL");
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, exitedAt, ms: Date.now() - t0, out: out.slice(-2000), err: err.slice(-2000) });
    });
  });
}

// One agent turn; returns the pushes and history entries it produced.
async function turn(name, prompt, extraArgs = [], timeoutMs = 90000) {
  const p0 = pushes.length;
  const h0 = history().length;
  const e0 = recorded().length;
  const run = await opencode(["run", ...extraArgs, prompt], timeoutMs);
  await sleep(2500 + sinkDelayMs); // detached senders finish after the turn
  const events = recorded().slice(e0);
  const idle = events.find((e) => e.type === "session.idle" || (e.type === "session.status" && /"idle"/.test(e.props || "")));
  const exit = events.find((e) => e.type === "<process-exit>");
  return {
    events: events.map((e) => ({ type: e.type, ...(/permission|error|failed|^session\.(status|idle|execution)/.test(e.type) && e.props ? { props: e.props } : {}) })),
    idleToExitMs: idle && exit ? exit.t - idle.t : null,
    logTail: run.code === 0 ? [] : logTail(),
    name,
    exit: run.code,
    exitedAt: run.exitedAt,
    timedOut: run.timedOut,
    ms: run.ms,
    pushes: pushes.slice(p0),
    history: history().slice(h0).map((h) => ({ event: h.event, sent: h.sent, reason: h.reason })),
    outputTail: run.code === 0 ? "" : `${run.out}\n${run.err}`.slice(-800),
  };
}

function writeOpenCodeConfig() {
  const config =
    api === "v1"
      ? {
          $schema: "https://opencode.ai/config.json",
          autoupdate: false,
          share: "disabled",
          snapshot: false,
          model: "stub/m",
          small_model: "stub/m",
          provider: { stub: { npm: "@ai-sdk/openai-compatible", name: "Stub", options: { baseURL: stubUrl, apiKey: "not-a-key" }, models: { m: { name: "stub" } } } },
          permission: { bash: "ask", edit: "deny", webfetch: "deny" },
        }
      : {
          $schema: "https://opencode.ai/config.json",
          model: "stub/m",
          providers: {
            stub: {
              name: "Stub",
              package: "@opencode/ai/providers/openai-compatible",
              settings: { baseURL: stubUrl, apiKey: "not-a-key" },
              models: { m: { modelID: "m", capabilities: { tools: true, input: ["text"], output: ["text"] }, limit: { context: 1000000, output: 8192 } } },
            },
          },
          permissions: [
            { action: "shell", resource: "*", effect: "ask" },
            { action: "edit", resource: "*", effect: "deny" },
          ],
        };
  fs.mkdirSync(path.dirname(ocConfig), { recursive: true });
  fs.writeFileSync(ocConfig, `${JSON.stringify(config, null, 2)}\n`);
  fs.writeFileSync(path.join(path.dirname(pluginFile), "zz-qualification-recorder.js"), RECORDER[api]);
}

// --- run -----------------------------------------------------------------------
const report = { api, runId, opencodeVersion: "", node: process.version, platform: `${process.platform}-${process.arch}`, checks: {}, turns: [], modelCalls };
const check = (name, ok, detail = "") => (report.checks[name] = { ok: !!ok, ...(detail ? { detail } : {}) });
try {
  report.opencodeVersion = (spawnSync(exe, ["--version"], { env, encoding: "utf8", timeout: 60000 }).stdout || "").trim();

  const setup = cliPing("--yes", "--agents", "opencode", "--server", sinkUrl, "--min-seconds", "0");
  const installed = sha(pluginFile);
  check("install: setup exits 0 and writes the managed plugin", setup.status === 0 && installed && fs.readFileSync(pluginFile, "utf8").includes("Managed by cli-ping"), `exit ${setup.status}`);
  cliPing("config", "set", "history.enabled", "true");
  writeOpenCodeConfig();
  const configHash = sha(ocConfig);
  const recorderHash = sha(path.join(path.dirname(pluginFile), "zz-qualification-recorder.js"));
  pushes.length = 0; // drop setup's test push

  const done = await turn("done", `cli-ping qualification ${runId}: reply ok`, [], 240000); // first run installs the provider package
  report.turns.push(done);
  const doneMsgs = done.pushes.filter((p) => p.body.startsWith("Task finished"));
  check("completion: exactly one 'Task finished' per turn", done.exit === 0 && doneMsgs.length === 1, `exit ${done.exit}, done pushes ${doneMsgs.length}`);
  check("identification: title names OpenCode", doneMsgs.length > 0 && doneMsgs.every((p) => p.title === "OpenCode"));

  const again = await turn("done-continued", `cli-ping qualification ${runId}: second turn`, ["--continue"]);
  report.turns.push(again);
  check("repeat: a second turn in the same session is delivered", again.exit === 0 && again.pushes.filter((p) => p.body.startsWith("Task finished")).length === 1);

  const perm = await turn("permission", `cli-ping qualification ${runId}: PERMCHECK run the shell tool`);
  report.turns.push(perm);
  const inputMsgs = perm.pushes.filter((p) => p.body.startsWith("Needs your input"));
  check("input: a shell permission request sends 'Needs your input' once", inputMsgs.length === 1, `exit ${perm.exit}, timedOut ${perm.timedOut}, input pushes ${inputMsgs.length}`);
  check("privacy (minimal default): no prompt text or run id in any push", pushes.length > 0 && pushes.every((p) => !`${p.title}\n${p.body}`.includes(runId)));

  cliPing("config", "set", "privacy", "detailed");
  secret = `ghp_${alnum(36)}`;
  const red = await turn("redaction", `cli-ping qualification ${runId}: PERMCHECK detailed`);
  report.turns.push(red);
  const redInput = red.pushes.filter((p) => p.body.startsWith("Needs your input"));
  check(
    "redaction: detailed mode never sends the fake token",
    redInput.length >= 1 && red.pushes.every((p) => !p.body.includes(secret) && !p.title.includes(secret)),
    `input pushes ${redInput.length}, body ${JSON.stringify((redInput[0]?.body ?? "").replace(secret, "<LEAKED>"))}`
  );
  for (const p of red.pushes) p.body = p.body.replace(secret, "<LEAKED>");
  secret = "";
  cliPing("config", "set", "privacy", "minimal");

  const failed = await turn("error", `cli-ping qualification ${runId}: FAILCHECK`);
  report.turns.push(failed);
  const errMsgs = failed.pushes.filter((p) => p.body.startsWith("Stopped with an error"));
  check("error: a failed turn sends 'Stopped with an error' once and no 'Task finished'", errMsgs.length === 1 && !failed.pushes.some((p) => p.body.startsWith("Task finished")), `exit ${failed.exit}, ${failed.pushes.map((p) => p.body).join(" | ")}`);

  cliPing("config", "set", "minSeconds", "30");
  const short = await turn("min-duration", `cli-ping qualification ${runId}: short turn`);
  report.turns.push(short);
  check("min-duration: a turn shorter than minSeconds sends nothing", short.exit === 0 && short.pushes.length === 0 && short.history.some((h) => h.reason === "below_min_duration"), JSON.stringify(short.history.map((h) => h.reason)));
  cliPing("config", "set", "minSeconds", "0");

  sinkDelayMs = 2000;
  const slow = await turn("slow-endpoint", `cli-ping qualification ${runId}: slow endpoint`);
  report.turns.push(slow);
  sinkDelayMs = 0;
  check(
    "slow endpoint (2 s response): the Done send completes after the agent has exited",
    slow.exit === 0 && slow.history.some((h) => h.event === "done" && h.reason === "sent") && slow.pushes.some((p) => p.body.startsWith("Task finished") && p.answeredAt > slow.exitedAt),
    `exit ${slow.exit}, idle->exit ${slow.idleToExitMs} ms, ${JSON.stringify(slow.history)}`
  );

  await new Promise((r) => sink.close(r)); // endpoint unavailable from here on
  const down = await turn("endpoint-down", `cli-ping qualification ${runId}: endpoint down`);
  report.turns.push(down);
  check(
    "failure isolation: the turn completes normally with the endpoint down",
    down.exit === 0 && !down.timedOut && down.ms < 30000,
    `exit ${down.exit}, ${down.ms} ms, ${JSON.stringify(down.history.map((h) => h.reason))}`
  );

  const mark = path.basename(root);
  const left =
    process.platform === "win32"
      ? spawnSync("powershell", ["-NoProfile", "-Command", `@(Get-CimInstance Win32_Process -Filter "name='node.exe'" | Where-Object CommandLine -like '*${mark}*notify.mjs*').Count`], { encoding: "utf8" }).stdout.trim()
      : String(spawnSync("ps", ["-eo", "args"], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.includes(mark) && l.includes("notify.mjs")).length);
  check("no orphans: no notification sender is still running", left === "0", `${left} left`);

  const re = cliPing("--yes", "--agents", "opencode", "--server", sinkUrl, "--min-seconds", "0");
  check("reinstall: idempotent (plugin bytes unchanged)", re.status === 0 && sha(pluginFile) === installed, `exit ${re.status}`);
  const un = cliPing("--uninstall", "--yes");
  const recorderFile = path.join(path.dirname(pluginFile), "zz-qualification-recorder.js");
  check(
    "uninstall: plugin removed, opencode.json and the unrelated plugin untouched",
    un.status === 0 && !fs.existsSync(pluginFile) && sha(ocConfig) === configHash && sha(recorderFile) === recorderHash,
    `exit ${un.status}`
  );
  report.doneHistoryWritten = report.turns.reduce((n, t) => n + t.history.filter((h) => h.event === "done" && h.reason === "sent").length, 0);
  report.donePushes = report.turns.reduce((n, t) => n + t.pushes.filter((p) => p.body.startsWith("Task finished")).length, 0);

  const log = path.join(env.XDG_DATA_HOME, "opencode", "log");
  report.pluginLogLines = fs.existsSync(log)
    ? fs
        .readdirSync(log)
        .flatMap((f) => fs.readFileSync(path.join(log, f), "utf8").split("\n"))
        .filter((l) => /cli-ping|plugin/i.test(l))
        .slice(0, 20)
        .map((l) => l.replaceAll(root, "<tmp>").slice(0, 300))
    : [];
} catch (err) {
  report.error = String(err?.stack || err);
} finally {
  stub.close();
  sink.close();
  report.ok = !report.error && Object.values(report.checks).length > 0 && Object.values(report.checks).every((c) => c.ok);
  for (const t of report.turns) {
    for (const p of t.pushes) p.body = p.body.replaceAll(runId, "<run-id>");
    for (const e of t.events || []) if (e.props) e.props = e.props.replaceAll(runId, "<run-id>").replace(/ghp_[A-Za-z0-9]{36}/g, "<fake-token>");
  }
  const text = JSON.stringify(report, null, 2).replaceAll(root, "<tmp>").replaceAll(root.replaceAll("\\", "\\\\"), "<tmp>");
  process.stdout.write(`${text}\n`);
  try {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // An OpenCode child may still hold a log file on Windows; the folder is temp.
  }
  process.exit(report.ok ? 0 : 1);
}
