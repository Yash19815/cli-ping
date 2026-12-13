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
import { writeFileAtomic } from "../src/fsutil.mjs";
import { currentUserSid, isPrivateDacl, parseDacl, readDacl, runSystemTool } from "../src/winacl.mjs";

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

// Round 2 (N5): restoring must never weaken a file's protection, and verify must check it.
function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-qbs-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...homeEnv(home), CLI_PING_HOME: home };
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8", cwd: repo });
  const config = path.join(home, ".cli-ping", "config.json");
  const settings = path.join(home, ".claude", "settings.json");
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ model: "x" }));
  return { home, run, config, settings, dir: path.join(home, "qual-backup") };
}

test("qualification backup (Windows): a private token file stays private through restore; verify checks the DACL", { skip: process.platform !== "win32" }, (t) => {
  const h = scratch(t);
  const users = "*S-1-5-32-545"; // BUILTIN\Users
  assert.equal(runSystemTool("icacls.exe", [h.home, "/grant", `${users}:(OI)(CI)RX`, "/Q"]).status, 0);
  writeFileAtomic(h.config, JSON.stringify({ endpoint: "https://ntfy.invalid/t", authToken: "tk_fake_test_only" }), { mode: 0o600 });
  fs.writeFileSync(h.settings, JSON.stringify({ model: "y" })); // inherits the folder's ACL
  const before = { config: readDacl(h.config), settings: readDacl(h.settings) };
  const sid = currentUserSid();
  assert.ok(isPrivateDacl(before.config, sid) && !isPrivateDacl(before.settings, sid));

  assert.equal(h.run("backup", h.dir).status, 0);
  for (const f of [...fs.readdirSync(path.join(h.dir, "files")).map((n) => path.join(h.dir, "files", n)), path.join(h.dir, "manifest.json")]) {
    assert.ok(isPrivateDacl(readDacl(f), sid), `backup copy ${path.basename(f)} is owner-only`);
  }
  // Restore over the existing files (the reviewer's reproduction): nothing deleted first.
  const r = h.run("restore", h.dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readDacl(h.config), before.config, "the private DACL is restored exactly");
  assert.equal(readDacl(h.settings), before.settings, "an inherited DACL is restored exactly");
  assert.doesNotMatch(readDacl(h.config), /;BU\)|S-1-5-32-545/);

  assert.equal(runSystemTool("icacls.exe", [h.config, "/grant", `${users}:R`, "/Q"]).status, 0);
  const v = h.run("verify", h.dir);
  assert.equal(v.status, 1, "a weakened ACL is a difference even with identical content");
  assert.match(v.stdout, /config\.json: permissions differ/);
  assert.equal(h.run("restore", h.dir).status, 0);
  assert.equal(readDacl(h.config), before.config);
});

test("qualification backup (Windows): a folder without inheritable entries (as on CI runners) restores exactly; custom entries are never weakened", { skip: process.platform !== "win32" }, (t) => {
  const h = scratch(t);
  const sid = currentUserSid();
  const dir = path.dirname(h.settings);
  fs.rmSync(h.settings); // recreated below, after the folder stops passing entries down
  // No (OI)(CI): new files get the process's default DACL, explicit and unprotected.
  assert.equal(runSystemTool("icacls.exe", [dir, "/inheritance:r", "/grant:r", `*${sid}:F`, "/Q"]).status, 0);
  fs.writeFileSync(h.settings, JSON.stringify({ model: "y" }));
  const plain = readDacl(h.settings);
  const parsed = parseDacl(plain);
  // Locally this gives explicit entries only; an elevated CI account may still get inherited ones. Both must restore exactly.
  assert.ok(!parsed.protected && parsed.aces.length, `precondition: an unprotected DACL (${plain})`);

  assert.equal(h.run("backup", h.dir).status, 0);
  let r = h.run("restore", h.dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(readDacl(h.settings), plain, "the default DACL is reproduced exactly");

  // An explicit entry added by hand cannot be replayed without privilege: owner-only, reported.
  const users = "*S-1-5-32-545";
  assert.equal(runSystemTool("icacls.exe", [h.settings, "/grant", `${users}:R`, "/Q"]).status, 0);
  assert.equal(h.run("backup", h.dir + "-2").status, 0);
  r = h.run("restore", h.dir + "-2");
  assert.equal(r.status, 1, "restore reports what it could not reproduce");
  assert.match(r.stdout + r.stderr, /settings\.json/);
  assert.ok(isPrivateDacl(readDacl(h.settings), sid), "left owner-only, never weaker than the original");
  assert.equal(h.run("verify", h.dir + "-2").status, 1);
});

test("qualification backup (POSIX): modes are restored and checked", { skip: process.platform === "win32" }, (t) => {
  const h = scratch(t);
  writeFileAtomic(h.config, "{}", { mode: 0o600 });
  fs.chmodSync(h.settings, 0o640);
  assert.equal(h.run("backup", h.dir).status, 0);
  assert.equal(fs.statSync(h.dir).mode & 0o777, 0o700);
  for (const n of fs.readdirSync(path.join(h.dir, "files"))) assert.equal(fs.statSync(path.join(h.dir, "files", n)).mode & 0o777, 0o600);
  fs.chmodSync(h.config, 0o644);
  fs.chmodSync(h.settings, 0o600);
  const v = h.run("verify", h.dir);
  assert.equal(v.status, 1);
  assert.match(v.stdout, /config\.json: permissions differ/);
  assert.equal(h.run("restore", h.dir).status, 0);
  assert.equal(fs.statSync(h.config).mode & 0o777, 0o600);
  assert.equal(fs.statSync(h.settings).mode & 0o777, 0o640);
});

test("qualification backup: an interrupted backup (no manifest) is refused and changes nothing", (t) => {
  const h = scratch(t);
  fs.mkdirSync(path.join(h.dir, "files"), { recursive: true });
  fs.writeFileSync(path.join(h.dir, "files", "0"), "partial");
  const before = fs.readFileSync(h.settings, "utf8");
  for (const cmd of ["restore", "verify"]) {
    const r = h.run(cmd, h.dir);
    assert.notEqual(r.status, 0, cmd);
    assert.match(r.stderr, /incomplete backup/i, cmd);
  }
  assert.equal(fs.readFileSync(h.settings, "utf8"), before);
});

test("qualification backup: a failed or tampered file is reported, the rest is still restored", (t) => {
  const h = scratch(t);
  writeFileAtomic(h.config, '{"a":1}', { mode: 0o600 });
  const extra = path.join(h.home, ".cli-ping", "extra.txt");
  fs.writeFileSync(extra, "x");
  const other = path.join(h.home, ".gemini", "settings.json");
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, '{"g":1}');
  assert.equal(h.run("backup", h.dir).status, 0);
  const m = JSON.parse(fs.readFileSync(path.join(h.dir, "manifest.json"), "utf8"));
  const copyOf = (f) => path.join(h.dir, "files", m.entries.find((e) => e.file === path.resolve(f)).copy);
  fs.writeFileSync(copyOf(other), '{"tampered":true}'); // the copy no longer matches its recorded hash
  fs.writeFileSync(h.config, "changed");
  fs.rmSync(extra);
  fs.mkdirSync(extra); // a folder where the file was: its restore must fail
  fs.writeFileSync(path.join(extra, "keep"), "");
  const r = h.run("restore", h.dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /extra\.txt: could not restore/);
  assert.match(r.stdout, /\.gemini[\\/]settings\.json: backup copy is damaged/);
  assert.equal(fs.readFileSync(other, "utf8"), '{"g":1}', "a damaged copy is never written");
  assert.equal(fs.readFileSync(h.config, "utf8"), '{"a":1}', "the other files are restored");
});
