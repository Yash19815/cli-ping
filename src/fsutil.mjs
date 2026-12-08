import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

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

/** Write via temp file + fsync + rename so readers never see a partial file. */
export function writeFileAtomic(filePath, content, { mode } = {}) {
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
  const fd = fs.openSync(tmp, "wx", fileMode);
  try {
    fs.writeFileSync(fd, content, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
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

/**
 * Apply plans as one transaction. Before each write the file is re-read and
 * compared with the snapshot the plan was computed from, so a concurrent edit
 * by the user or another tool aborts instead of being overwritten. On any
 * failure every file already written is restored.
 */
export function applyPlans(plans, { backup = true } = {}) {
  const applied = [];
  try {
    for (const plan of plans) {
      if (isNoop(plan)) continue;
      const current = readTextOrNull(plan.filePath);
      if (current !== plan.before) {
        throw new Error(`${plan.filePath} changed while cli-ping was running; nothing was overwritten. Re-run the command.`);
      }
      if (backup && plan.before !== null && !plan.skipBackup) {
        writeFileAtomic(`${resolveWriteTarget(plan.filePath)}${BACKUP_SUFFIX}`, plan.before, { mode: 0o600 });
      }
      if (plan.content === null) {
        fs.rmSync(plan.filePath, { force: true });
      } else {
        writeFileAtomic(plan.filePath, plan.content, plan.mode !== undefined ? { mode: plan.mode } : {});
      }
      applied.push(plan);
    }
  } catch (err) {
    const rollbackErrors = rollback(applied);
    if (rollbackErrors.length) err.message += ` (rollback incomplete: ${rollbackErrors.join("; ")})`;
    err.rolledBack = applied.map((p) => p.filePath);
    throw err;
  }
  return applied;
}

export function rollback(applied) {
  const errors = [];
  for (const plan of [...applied].reverse()) {
    try {
      if (plan.before === null) fs.rmSync(plan.filePath, { force: true });
      else writeFileAtomic(plan.filePath, plan.before);
    } catch (err) {
      errors.push(`${plan.filePath}: ${err.message}`);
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
