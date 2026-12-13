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
// Each file's protection is recorded too (POSIX mode and owner, Windows DACL);
// restore writes a private file owner-only before its bytes land, recreates a
// file with an unprotected DACL (inherited, or the process default) afresh once an
// empty probe shows a new file there gets the same DACL,
// and verify compares protection as well as content.
// A backup without its manifest (interrupted) is refused.
// The backup can hold your ntfy token: it is written owner-only; delete it after restoring.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CLI_ADAPTERS } from "../../src/adapters/index.mjs";
import { BACKUP_SUFFIX, writeFileAtomic } from "../../src/fsutil.mjs";
import { currentUserSid, isPrivateDacl, parseDacl, readDacl } from "../../src/winacl.mjs";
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

const WIN = process.platform === "win32";

/** The protection to restore: Windows DACL (SDDL), or POSIX mode and owner. */
function protection(file) {
  if (WIN) return { dacl: readDacl(file) };
  const st = fs.statSync(file);
  return { mode: st.mode & 0o7777, uid: st.uid, gid: st.gid };
}

export function backup(dir, { home = os.homedir(), agents = CLI_ADAPTERS.map((a) => a.id), cliPingDir = path.join(process.env.CLI_PING_HOME || home, ".cli-ping") } = {}) {
  if (fs.existsSync(dir)) throw new Error(`${dir} already exists; choose a new folder`);
  fs.mkdirSync(path.join(dir, "files"), { recursive: true, mode: 0o700 });
  if (!WIN) fs.chmodSync(dir, 0o700);
  const entries = trackedFiles(home, agents, cliPingDir).map((file, i) => {
    if (!fs.existsSync(file)) return { file, existed: false };
    const data = fs.readFileSync(file);
    // Owner-only before any byte is written (fails closed where that is impossible, e.g. FAT32).
    writeFileAtomic(path.join(dir, "files", String(i)), data, { mode: 0o600 });
    return { file, existed: true, copy: String(i), sha256: sha(data), ...protection(file) };
  });
  // Written last: its presence marks a complete backup.
  const manifest = { created: new Date().toISOString(), complete: true, agents, cliPingDir, entries };
  writeFileAtomic(path.join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  return manifest;
}

function readManifest(dir) {
  let m;
  try {
    m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  } catch {
    m = null;
  }
  if (!m?.complete || !Array.isArray(m.entries)) throw new Error(`incomplete backup in ${dir} (no manifest: the backup was interrupted); nothing was changed`);
  return m;
}

/** Whether the live file has the recorded protection. */
function sameProtection(e) {
  if (WIN) return e.dacl == null || readDacl(e.file) === e.dacl;
  const st = fs.statSync(e.file);
  return (st.mode & 0o7777) === e.mode && st.uid === e.uid && st.gid === e.gid;
}

/**
 * Write a file back with its recorded protection, never weaker. Throws when the
 * protection cannot be replayed (the file is then left owner-only, which is stricter).
 */
function restoreFile(e, data) {
  if (!WIN) {
    writeFileAtomic(e.file, data, { mode: 0o600 }); // owner-only before the bytes land
    fs.chmodSync(e.file, e.mode);
    const st = fs.statSync(e.file);
    if (st.uid !== e.uid || st.gid !== e.gid) fs.chownSync(e.file, e.uid, e.gid);
    return;
  }
  const dacl = parseDacl(e.dacl);
  // Unprotected: the DACL came from the folder (inherited) or the process default, and a
  // file created afresh there gets it again. An empty probe checks that before any byte lands.
  if (dacl && !dacl.protected && freshDacl(e.file) === e.dacl) {
    writeFileAtomic(e.file, data);
    return;
  }
  writeFileAtomic(e.file, data, { mode: 0o600 }); // owner-only before the bytes land
  if (!dacl) return; // nothing recorded (no ACL support)
  // shortcut: hand-added or protected entries other than cli-ping's private DACL cannot be replayed without SeRestorePrivilege; the file stays owner-only and verify reports it.
  if (!dacl.protected || !isPrivateDacl(e.dacl, currentUserSid())) throw new Error("custom permissions (left owner-only; restore them by hand)");
}

/** The DACL a new file in the target's folder gets, from an empty probe file. */
function freshDacl(file) {
  const probe = path.join(path.dirname(file), `.cli-ping-probe-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.closeSync(fs.openSync(probe, "wx"));
    return readDacl(probe);
  } catch {
    return null;
  } finally {
    fs.rmSync(probe, { force: true });
  }
}

/** Differences between the live files and the backup; empty means restored. */
export function verify(dir, { home = os.homedir() } = {}) {
  const m = readManifest(dir);
  const problems = [];
  for (const e of m.entries) {
    let exists = fs.existsSync(e.file);
    if (exists && !fs.statSync(e.file).isFile()) {
      problems.push(`${e.file}: not a file`);
      continue;
    }
    if (!e.existed && exists) problems.push(`${e.file}: did not exist before`);
    else if (e.existed && !exists) problems.push(`${e.file}: missing`);
    else if (e.existed && sha(fs.readFileSync(e.file)) !== e.sha256) problems.push(`${e.file}: content differs`);
    else if (e.existed && !sameProtection(e)) problems.push(`${e.file}: permissions differ`);
  }
  // Files cli-ping created that the backup did not know about (for example a new runner name).
  const known = new Set(m.entries.map((e) => e.file));
  for (const f of trackedFiles(home, m.agents, m.cliPingDir)) if (!known.has(f) && fs.existsSync(f)) problems.push(`${f}: did not exist before`);
  return problems;
}

export function restore(dir, { home = os.homedir() } = {}) {
  const m = readManifest(dir);
  const failed = [];
  // One failure never stops the others; every failure is reported.
  const attempt = (file, what, fn) => {
    try {
      fn();
    } catch (err) {
      failed.push(`${file}: ${what} (${err.code || err.message})`);
    }
  };
  const known = new Set(m.entries.map((e) => e.file));
  attempt(m.cliPingDir, "could not list files created since the backup", () => {
    for (const f of trackedFiles(home, m.agents, m.cliPingDir)) if (!known.has(f)) fs.rmSync(f, { force: true });
  });
  for (const e of m.entries) {
    if (!e.existed) {
      attempt(e.file, "could not remove", () => fs.rmSync(e.file, { force: true }));
      continue;
    }
    const data = fs.readFileSync(path.join(dir, "files", e.copy));
    if (sha(data) !== e.sha256) {
      failed.push(`${e.file}: backup copy is damaged; not restored`);
      continue;
    }
    attempt(e.file, "could not restore", () => {
      restoreFile(e, data);
    });
  }
  const problems = verify(dir, { home });
  return [...failed, ...problems.filter((p) => !failed.some((f) => f.startsWith(p.split(": ")[0] + ": ")))];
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
    let problems;
    try {
      problems = cmd === "restore" ? restore(path.resolve(dir)) : verify(path.resolve(dir));
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
    for (const p of problems) console.log(`differs  ${p}`);
    console.log(problems.length ? `\n${problems.length} difference(s).` : "All tracked files match the backup.");
    process.exit(problems.length ? 1 : 0);
  }
}
