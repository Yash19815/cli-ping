// The manual-qualification backup must restore an existing installation
// exactly, including cli-ping's own OpenCode plugin and files setup creates.
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MANAGED_MARKER } from "../src/adapters/shared.mjs";

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const script = path.join(repo, "scripts", "qualify", "agent-config-backup.mjs");

test("qualification backup: setup then restore leaves every tracked file as it was", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-qb-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...homeEnv(home), CLI_PING_HOME: home };
  const run = (...args) => spawnSync(process.execPath, args, { env, encoding: "utf8", cwd: repo });

  const claudeSettings = path.join(home, ".claude", "settings.json");
  fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
  const userHooks = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] }, model: "x" }, null, 2);
  fs.writeFileSync(claudeSettings, userHooks);
  const plugin = path.join(home, ".config", "opencode", "plugins", "cli-ping.js");
  fs.mkdirSync(path.dirname(plugin), { recursive: true });
  const pluginText = `// ${MANAGED_MARKER}: an existing v2.0.0 install\n`;
  fs.writeFileSync(plugin, pluginText);
  const state = path.join(home, ".cli-ping", "state", "claude-live.timer");
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.writeFileSync(state, "123");

  const dir = path.join(home, "qual-backup");
  const b = run(script, "backup", dir);
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /saved .*settings\.json/);
  assert.match(b.stdout, /saved .*cli-ping\.js/);
  assert.match(b.stdout, /absent .*extensions[\\/]cli-ping\.js/, "the Pi extension is tracked even though it is absent");
  assert.doesNotMatch(b.stdout, /[\\/]state[\\/]/, "live session state is never captured or restored");

  const s = run(path.join(repo, "bin", "cli-ping.mjs"), "--yes", "--offline", "--agents", "claude,opencode,pi", "--server", "http://127.0.0.1:9", "--topic", "qual");
  assert.equal(s.status, 0, s.stderr || s.stdout);
  assert.equal(run(script, "verify", dir).status, 1, "setup changed tracked files");

  fs.writeFileSync(state, "456"); // a live session keeps running during the qualification
  const r = run(script, "restore", dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(claudeSettings, "utf8"), userHooks);
  assert.equal(fs.readFileSync(plugin, "utf8"), pluginText);
  assert.equal(fs.existsSync(path.join(home, ".pi", "agent", "extensions", "cli-ping.js")), false);
  assert.equal(fs.existsSync(`${claudeSettings}.cli-ping.bak`), false, "setup's own backup copy is removed");
  assert.equal(fs.existsSync(path.join(home, ".cli-ping", "notify.mjs")), false);
  assert.equal(fs.readFileSync(state, "utf8"), "456", "state written meanwhile is left alone");
  assert.equal(run(script, "verify", dir).status, 0);
  assert.notEqual(run(script, "backup", dir).status, 0, "an existing backup is never overwritten");
});
