#!/usr/bin/env node
// Synthetic qualification of the command-hook integrations (no agent binary,
// no model, no network beyond loopback). For each agent it runs the real
// setup in a throwaway home with a pre-existing user hook, then executes the
// exact hook commands that setup wrote, through a shell, with the agent's
// documented payloads, against a local ntfy sink. It finishes with
// re-install, uninstall and preservation checks.
//
// Evidence level: "Synthetic (installed hook commands)". It is NOT live
// verification: it proves what cli-ping does with documented payloads, not
// what the agent sends.
//
//   cd <cli-ping checkout> && node scripts/qualify/agents-synthetic.mjs [agent ...]
//
// Prints one JSON report. Exit 0 = every check passed.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { homeEnv } from "../test-env.mjs";

function collect(child, input) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const killer = setTimeout(() => child.kill(), 60_000);
    child.on("close", (status) => (clearTimeout(killer), resolve({ status, stdout, stderr })));
    child.stdin.end(input);
  });
}
const runFile = (file, args, env) => collect(spawn(file, args, { env, windowsHide: true }), "");
const runShell = (cmd, env, input) => collect(spawn(cmd, { shell: true, env, windowsHide: true }), input);

const repo = process.cwd();
assert.ok(fs.existsSync(path.join(repo, "bin", "cli-ping.mjs")), "run from the cli-ping checkout");

const USER_CMD = "echo user-hook-kept";
// Documented payload per hook event; `expect` is the number of alerts.
const SID = "synthetic-session";
const PLANS = {
  claude: {
    file: ".claude/settings.json",
    seed: { model: "keep-me", hooks: { Stop: [{ hooks: [{ type: "command", command: USER_CMD }] }] } },
    steps: [
      ["UserPromptSubmit", { session_id: SID, hook_event_name: "UserPromptSubmit", prompt: "x" }, 0],
      ["Stop", { session_id: SID, hook_event_name: "Stop", stop_hook_active: false, background_tasks: [], session_crons: [] }, 1],
      ["Notification", { session_id: SID, hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" }, 1],
      ["StopFailure", { session_id: SID, hook_event_name: "StopFailure", error: "rate_limit" }, 1],
    ],
  },
  codex: {
    file: ".codex/hooks.json",
    seed: { hooks: { Stop: [{ hooks: [{ type: "command", command: USER_CMD }] }] } },
    steps: [
      ["UserPromptSubmit", { session_id: SID, turn_id: "t1", hook_event_name: "UserPromptSubmit", prompt: "x" }, 0],
      ["Stop", { session_id: SID, turn_id: "t1", hook_event_name: "Stop" }, 1],
      ["PermissionRequest", { session_id: SID, turn_id: "t2", hook_event_name: "PermissionRequest", tool_name: "shell" }, 1],
    ],
  },
  gemini: {
    file: ".gemini/settings.json",
    seed: { model: "keep-me", hooks: { AfterAgent: [{ hooks: [{ type: "command", command: USER_CMD }] }] } },
    steps: [
      ["BeforeAgent", { session_id: SID, hook_event_name: "BeforeAgent", prompt: "x" }, 0],
      ["AfterAgent", { session_id: SID, hook_event_name: "AfterAgent" }, 1],
      ["Notification", { session_id: SID, hook_event_name: "Notification", notification_type: "ToolPermission", message: "Allow?" }, 1],
    ],
  },
  copilot: {
    file: ".copilot/hooks/cli-ping.json",
    seed: null, // cli-ping owns this file
    steps: [
      ["userPromptSubmitted", { sessionId: SID, prompt: "x" }, 0],
      ["agentStop", { sessionId: SID }, 1],
      ["notification", { sessionId: SID, notification_type: "permission_prompt", message: "Allow?" }, 1],
      ["errorOccurred", { sessionId: SID, error: { name: "ModelError", message: "boom" }, recoverable: false }, 1],
    ],
  },
  cursor: {
    file: ".cursor/hooks.json",
    seed: { version: 1, hooks: { stop: [{ command: USER_CMD }] } },
    steps: [
      ["beforeSubmitPrompt", { conversation_id: SID, generation_id: "g1", hook_event_name: "beforeSubmitPrompt", prompt: "x" }, 0],
      ["stop", { conversation_id: SID, generation_id: "g1", hook_event_name: "stop", status: "completed", loop_count: 0 }, 1],
      ["stop", { conversation_id: SID, generation_id: "g2", hook_event_name: "stop", status: "aborted", loop_count: 0 }, 0],
      ["stop", { conversation_id: SID, generation_id: "g3", hook_event_name: "stop", status: "error", loop_count: 0 }, 1],
    ],
  },
  qoder: {
    file: ".qoder/settings.json",
    seed: { model: "keep-me", hooks: { Stop: [{ hooks: [{ type: "command", command: USER_CMD }] }] } },
    steps: [
      ["UserPromptSubmit", { session_id: SID, hook_event_name: "UserPromptSubmit", prompt: "x" }, 0],
      ["Stop", { session_id: SID, hook_event_name: "Stop" }, 1],
      ["Notification", { session_id: SID, hook_event_name: "Notification", message: "Qoder needs your permission" }, 1],
    ],
  },
};

/** cli-ping's command for `event` in an installed config (nested, flat or Copilot format). */
function installedCommand(cfg, event) {
  for (const entry of cfg.hooks?.[event] || []) {
    const cands = [entry.command, process.platform === "win32" ? entry.powershell : entry.bash, ...(entry.hooks || []).map((h) => h.command)];
    const hit = cands.find((c) => typeof c === "string" && c.includes("notify.mjs"));
    if (hit) return hit;
  }
  return null;
}

async function qualify(id, port) {
  const plan = PLANS[id];
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cli-ping-syn-${id}-`)));
  const env = { ...process.env, ...homeEnv(root), XDG_CONFIG_HOME: "", APPDATA: path.join(root, "AppData"), NO_COLOR: "1" };
  const checks = [];
  const check = (name, ok, detail = "") => checks.push({ name, ok: Boolean(ok), ...(detail ? { detail } : {}) });
  // Async: the ntfy sink runs in this process, so a blocking spawn would starve it.
  const cli = (...args) => runFile(process.execPath, [path.join(repo, "bin", "cli-ping.mjs"), ...args], env);
  const target = path.join(root, plan.file);
  try {
    if (plan.seed) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(plan.seed, null, 2));
    }
    const setup = await cli("--yes", "--agents", id, "--server", `http://127.0.0.1:${port}`, "--topic", `syn-${id}`, "--privacy", "standard", "--min-seconds", "0");
    check("setup exits 0", setup.status === 0, setup.status === 0 ? "" : (setup.stderr || setup.stdout).slice(-300));
    const cfg = JSON.parse(fs.readFileSync(target, "utf8"));
    const installedOnce = fs.readFileSync(target, "utf8");
    if (plan.seed) {
      check("existing settings preserved", plan.seed.model === undefined || cfg.model === plan.seed.model);
      check("existing user hook preserved", JSON.stringify(cfg).includes(USER_CMD));
    }
    for (const [i, [event, payload, expect]] of plan.steps.entries()) {
      const cmd = installedCommand(cfg, event);
      check(`hook registered: ${event}`, cmd);
      if (!cmd) continue;
      const before = sink.length;
      const r = await runShell(cmd, env, JSON.stringify(payload));
      const out = r.stdout.trim();
      check(`step ${i + 1} ${event}: exit 0`, r.status === 0, String(r.status));
      check(`step ${i + 1} ${event}: stdout is empty or exactly {}`, out === "" || out === "{}", out.slice(0, 80));
      const got = sink.slice(before).filter((m) => m.topic === `syn-${id}`);
      check(`step ${i + 1} ${event}: ${expect} alert(s)`, got.length === expect, `got ${got.length}`);
    }
    const again = await cli("--yes", "--agents", id, "--server", `http://127.0.0.1:${port}`, "--topic", `syn-${id}`, "--privacy", "standard", "--min-seconds", "0");
    check("re-install exits 0 and is idempotent", again.status === 0 && fs.readFileSync(target, "utf8") === installedOnce);
    const un = await cli("--uninstall", "--yes");
    check("uninstall exits 0", un.status === 0, un.status === 0 ? "" : (un.stderr || un.stdout).slice(-300));
    const left = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    check("uninstall removes every cli-ping hook", !left.includes("notify.mjs"));
    if (plan.seed) check("uninstall keeps the user hook", left.includes(USER_CMD));
    check("uninstall removes ~/.cli-ping", !fs.existsSync(path.join(root, ".cli-ping")));
  } catch (err) {
    check("no exception", false, String(err?.message || err).slice(0, 300));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  return { agent: id, passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok) };
}

const sink = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    sink.push({ topic: decodeURIComponent(req.url.slice(1)), title: req.headers.title, body });
    res.end("{}");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PLANS);
const results = [];
for (const id of ids) results.push(await qualify(id, server.address().port));
server.close();
const ok = results.every((r) => r.failed.length === 0);
console.log(JSON.stringify({ level: "Synthetic (installed hook commands)", os: `${process.platform} ${os.release()}`, node: process.version, ok, results }, null, 2));
process.exit(ok ? 0 : 1);
