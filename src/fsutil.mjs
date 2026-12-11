import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { protectPrivateFile } from "./winacl.mjs";

export const BACKUP_SUFFIX = ".cli-ping.bak";

/**
 * Resolve the file that should actually be written. Symlinks are followed so
 * dotfile managers (stow, chezmoi) keep their links; anything that exists but
 * is not a regular file is refused.
 */
export function resolveWriteTarget(filePath) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    if (err.code === "ENOENT") return filePath;
    throw err;
  }
  if (st.isSymbolicLink()) {
    const real = fs.realpathSync(filePath);
    if (!fs.statSync(real).isFile()) throw new Error(`${filePath} links to something that is not a regular file`);
    return real;
  }
  if (!st.isFile()) throw new Error(`${filePath} exists but is not a regular file`);
  return filePath;
}

/** Read a text file; returns null when it does not exist. */
export function readTextOrNull(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

/** On Windows a private mode is enforced with an owner-only DACL; POSIX uses the mode bits. */
export const PLATFORM_ACL = process.platform === "win32" ? { protect: (file) => protectPrivateFile(file) } : null;

/** A mode without group/other bits (e.g. 0o600) marks a file that may hold secrets. */
export const isPrivateMode = (mode) => mode !== undefined && (mode & 0o077) === 0;

/**
 * Write via temp file + fsync + rename so readers never see a partial file.
 * Private files get their protection on the empty temp file, before any
 * content is written; if protection fails nothing is written. Any failure
 * before the rename removes the temp file, so no stray copy is left behind.
 */
export function writeFileAtomic(filePath, content, { mode, acl = PLATFORM_ACL } = {}) {
  const target = resolveWriteTarget(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  let fileMode = mode;
  if (fileMode === undefined) {
    try {
      fileMode = fs.statSync(target).mode & 0o777;
    } catch {
      fileMode = 0o644;
    }
  }
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  let renamed = false;
  try {
    const fd = fs.openSync(tmp, "wx", fileMode);
    try {
      if (isPrivateMode(mode) && acl) acl.protect(tmp);
      fs.writeFileSync(fd, content, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
    renamed = true;
  } finally {
    if (!renamed) fs.rmSync(tmp, { force: true });
  }
  if (mode !== undefined && process.platform !== "win32") fs.chmodSync(target, mode);
  return target;
}

/**
 * A change an adapter wants to make. `content: null` deletes the file,
 * `content: undefined` (or equal to `before`) means no change.
 * @typedef {{ filePath: string, before: string|null, content: string|null|undefined, mode?: number, label?: string }} FilePlan
 */

export function isNoop(plan) {
  return plan.content === undefined || plan.content === plan.before || (plan.content === null && plan.before === null);
}

/** Write a `.cli-ping.bak` copy; refuses to follow a link or replace a non-file planted at that name. */
function writeBackup(target, content) {
  const backupPath = `${target}${BACKUP_SUFFIX}`;
  let st = null;
  try {
    st = fs.lstatSync(backupPath);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  if (st && !st.isFile()) throw new Error(`${backupPath} exists but is not a regular file; refusing to write a backup through it.`);
  writeFileAtomic(backupPath, content, { mode: 0o600 });
}

function linkTextOrNull(filePath) {
  try {
    return fs.lstatSync(filePath).isSymbolicLink() ? fs.readlinkSync(filePath) : null;
  } catch {
    return null;
  }
}

/**
 * Apply plans as one transaction. Before each write the destination is
 * resolved once (following a dotfile-manager symlink), re-read and compared
 * with the snapshot the plan was computed from, so a concurrent edit aborts
 * instead of being overwritten. On failure, each completed step is undone
 * only if the file still holds exactly what cli-ping wrote (see rollback).
 */
export function applyPlans(plans, { backup = true } = {}) {
  const applied = [];
  try {
    for (const plan of plans) {
      if (isNoop(plan)) continue;
      const target = resolveWriteTarget(plan.filePath);
      const current = readTextOrNull(target);
      if (current !== plan.before) {
        throw new Error(`${plan.filePath} changed while cli-ping was running; nothing was overwritten. Re-run the command.`);
      }
      if (backup && plan.before !== null && !plan.skipBackup) writeBackup(target, plan.before);
      const linkText = linkTextOrNull(plan.filePath);
      if (plan.content === null) {
        fs.rmSync(plan.filePath, { force: true });
      } else {
        if (resolveWriteTarget(plan.filePath) !== target) {
          throw new Error(`${plan.filePath} was relinked while cli-ping was running; nothing was overwritten. Re-run the command.`);
        }
        writeFileAtomic(target, plan.content, plan.mode !== undefined ? { mode: plan.mode } : {});
      }
      applied.push({ ...plan, target, linkText });
    }
  } catch (err) {
    const rollbackErrors = rollback(applied);
    if (rollbackErrors.length) err.message += ` (rollback incomplete: ${rollbackErrors.join("; ")})`;
    err.rolledBack = applied.map((p) => p.filePath);
    err.rollbackErrors = rollbackErrors;
    throw err;
  }
  return applied;
}

/** Save the pre-change copy next to a file whose newer content must be kept. */
function saveRecoveryCopy(target, content) {
  const recovery = `${target}.cli-ping-recovery-${Date.now()}`;
  writeFileAtomic(recovery, content, { mode: 0o600 });
  return recovery;
}

/**
 * Undo applied steps in reverse order. A step is undone only when the file
 * still holds exactly what cli-ping wrote (or is still absent after a
 * delete). If another program changed it in the meantime, its version is kept
 * and cli-ping's pre-change content is saved to a `.cli-ping-recovery-*`
 * file; the step is reported as an error so the caller can tell the user.
 * Returns the list of problems (empty when everything was restored).
 */
export function rollback(applied) {
  const errors = [];
  for (const plan of [...applied].reverse()) {
    const target = plan.target || plan.filePath;
    const mode = plan.mode !== undefined ? { mode: plan.mode } : {};
    try {
      if (plan.content === null) {
        if (fs.existsSync(plan.filePath) || linkTextOrNull(plan.filePath) !== null) {
          const recovery = saveRecoveryCopy(target, plan.before);
          errors.push(`${plan.filePath} was recreated by another program; it was kept and the original was saved to ${recovery}`);
        } else if (plan.linkText) {
          fs.symlinkSync(plan.linkText, plan.filePath);
        } else {
          writeFileAtomic(plan.filePath, plan.before, mode);
        }
        continue;
      }
      const current = readTextOrNull(target);
      if (current !== plan.content) {
        if (plan.before === null) {
          errors.push(`${target} was changed by another program after cli-ping created it; it was kept`);
        } else {
          const recovery = saveRecoveryCopy(target, plan.before);
          errors.push(`${target} was changed by another program after cli-ping wrote it; that version was kept and the original was saved to ${recovery}`);
        }
        continue;
      }
      if (plan.before === null) fs.rmSync(target, { force: true });
      else writeFileAtomic(target, plan.before, mode);
    } catch (err) {
      errors.push(`${target}: ${err.message}`);
    }
  }
  return errors;
}

/**
 * Exclusive lock so two setup/uninstall runs cannot interleave. Locks older
 * than `staleMs` (crashed run) are taken over.
 */
export function acquireLock(lockPath, { staleMs = 10 * 60 * 1000, now = Date.now } = {}) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fs.writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
      return () => fs.rmSync(lockPath, { force: true });
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      let age = 0;
      try {
        age = now() - fs.statSync(lockPath).mtimeMs;
      } catch {
        continue;
      }
      if (age < staleMs) {
        throw new Error(`Another cli-ping setup or uninstall is running (lock: ${lockPath}). If it crashed, delete the lock file.`);
      }
      fs.rmSync(lockPath, { force: true });
    }
  }
  throw new Error(`Could not acquire lock ${lockPath}`);
}
