#!/usr/bin/env node
// Back up, restore and verify every file cli-ping setup or uninstall could
// touch, before a manual qualification run in a real profile.
//
//   node scripts/qualify/agent-config-backup.mjs backup  <dir> [--agents claude,codex]
//   node scripts/qualify/agent-config-backup.mjs restore <dir>
//   node scripts/qualify/agent-config-backup.mjs verify  <dir>
//
// The file list comes from cli-ping's own install and uninstall plans, so
// config-dir overrides (CLAUDE_CONFIG_DIR, CODEX_HOME, XDG_CONFIG_HOME, ...),
// the OpenCode plugin and the Pi extension are included. Each file's absence is
// recorded too: restore deletes what did not exist before (including setup's
// *.cli-ping.bak copies). ~/.cli-ping is covered except its live state/ folder.
// The backup can hold your ntfy token: it is written owner-only; delete it after restoring.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CLI_ADAPTERS } from "../../src/adapters/index.mjs";
import { BACKUP_SUFFIX, writeFileAtomic } from "../../src/fsutil.mjs";
import { planUninstall } from "../../src/commands.mjs";
import { planSetup } from "../../src/setup.mjs";

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const asArray = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** Every file setup/uninstall may write for these agents, plus cli-ping's own files (not state/). */
export function trackedFiles(home, agents, cliPingDir) {
  const files = new Set();
  const setup = planSetup(home, { version: 2, agents, endpoint: "https://ntfy.invalid/x" });
  const uninstall = planUninstall(home);
  // An adapter that cannot plan would leave its files out of the backup: refuse instead.
  const errors = [...setup.errors, ...uninstall.errors];
  if (errors.length) throw new Error(`cannot list files for: ${errors.map((e) => `${e.adapter.name} (${e.message})`).join("; ")}`);
  for (const p of [...setup.plans, ...uninstall.plans]) {
    if (!p.filePath) continue;
    files.add(path.resolve(p.filePath));
    files.add(path.resolve(p.filePath + BACKUP_SUFFIX));
  }
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && !(dir === cliPingDir && e.name === "state")) walk(full);
      else if (e.isFile()) files.add(path.resolve(full));
    }
  };
  walk(cliPingDir);
  return [...files].sort();
}

export function backup(dir, { home = os.homedir(), agents = CLI_ADAPTERS.map((a) => a.id), cliPingDir = path.join(process.env.CLI_PING_HOME || home, ".cli-ping") } = {}) {
  if (fs.existsSync(dir)) throw new Error(`${dir} already exists; choose a new folder`);
  fs.mkdirSync(path.join(dir, "files"), { recursive: true, mode: 0o700 });
  const entries = trackedFiles(home, agents, cliPingDir).map((file, i) => {
    if (!fs.existsSync(file)) return { file, existed: false };
    const data = fs.readFileSync(file);
    writeFileAtomic(path.join(dir, "files", String(i)), data, { mode: 0o600 });
    return { file, existed: true, copy: String(i), sha256: sha(data) };
  });
  const manifest = { created: new Date().toISOString(), agents, cliPingDir, entries };
  writeFileAtomic(path.join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  return manifest;
}

const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));

/** Differences between the live files and the backup; empty means restored. */
export function verify(dir, { home = os.homedir() } = {}) {
  const m = readManifest(dir);
  const problems = [];
  for (const e of m.entries) {
    const exists = fs.existsSync(e.file);
    if (!e.existed && exists) problems.push(`${e.file}: did not exist before`);
    else if (e.existed && !exists) problems.push(`${e.file}: missing`);
    else if (e.existed && sha(fs.readFileSync(e.file)) !== e.sha256) problems.push(`${e.file}: content differs`);
  }
  // Files cli-ping created that the backup did not know about (for example a new runner name).
  const known = new Set(m.entries.map((e) => e.file));
  for (const f of trackedFiles(home, m.agents, m.cliPingDir)) if (!known.has(f) && fs.existsSync(f)) problems.push(`${f}: did not exist before`);
  return problems;
}

export function restore(dir, { home = os.homedir() } = {}) {
  const m = readManifest(dir);
  const known = new Set(m.entries.map((e) => e.file));
  for (const f of trackedFiles(home, m.agents, m.cliPingDir)) if (!known.has(f)) fs.rmSync(f, { force: true });
  for (const e of m.entries) {
    if (!e.existed) fs.rmSync(e.file, { force: true });
    else writeFileAtomic(e.file, fs.readFileSync(path.join(dir, "files", e.copy)));
  }
  return verify(dir, { home });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [cmd, dir, flag, list] = process.argv.slice(2);
  if (!["backup", "restore", "verify"].includes(cmd) || !dir) {
    console.error("usage: agent-config-backup.mjs backup|restore|verify <dir> [--agents a,b]");
    process.exit(2);
  }
  if (cmd === "backup") {
    const agents = flag === "--agents" && list ? list.split(",") : undefined;
    const m = backup(path.resolve(dir), agents ? { agents } : {});
    for (const e of m.entries) console.log(`${e.existed ? "saved " : "absent"}  ${e.file}`);
    console.log(`\nBackup in ${path.resolve(dir)} (owner-only; may contain your ntfy token). Restore with: restore ${dir}`);
  } else {
    const problems = cmd === "restore" ? restore(path.resolve(dir)) : verify(path.resolve(dir));
    for (const p of problems) console.log(`differs  ${p}`);
    console.log(problems.length ? `\n${problems.length} difference(s).` : "All tracked files match the backup.");
    process.exit(problems.length ? 1 : 0);
  }
}
