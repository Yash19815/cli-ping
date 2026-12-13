import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Windows owner-only file protection. Node's `mode` does not create a Windows
// DACL, so a file holding the ntfy token or topic would otherwise inherit
// whatever its directory grants (for example BUILTIN\Users:RX under a custom
// CLI_PING_HOME). The protected DACL keeps the current user (by SID), SYSTEM
// and Administrators, and nothing inherited. System tools are called by
// absolute path so a `whoami`/`icacls` earlier on PATH is never used.

const SYSTEM_SID = "S-1-5-18";
const ADMINS_SID = "S-1-5-32-544";
const SDDL_ALIASES = { SY: SYSTEM_SID, BA: ADMINS_SID };
// SIDs of other SDDL aliases a default DACL can name, for /remove:g; an unknown alias stays and fails verification.
const TRUSTEE_SIDS = { OW: "S-1-3-4", CO: "S-1-3-0", BU: "S-1-5-32-545", AU: "S-1-5-11", WD: "S-1-1-0", IU: "S-1-5-4", PU: "S-1-5-32-547" };

export class PrivateFileError extends Error {}

// Only an absolute Windows root: a relative SystemRoot/windir would resolve against the working folder.
export function systemRoot(env = process.env) {
  const root = [env.SystemRoot, env.windir].find((v) => typeof v === "string" && path.win32.isAbsolute(v) && /^[A-Za-z]:[\\/]/.test(v));
  return root || "C:\\Windows";
}
const sys32 = () => path.win32.join(systemRoot(), "System32");

export function runSystemTool(exe, args) {
  return spawnSync(path.join(sys32(), exe), args, { encoding: "utf8", windowsHide: true, timeout: 15000 });
}

let cachedSid;

/** SID of the user running this process, e.g. S-1-5-21-...-1001. */
export function currentUserSid({ run = runSystemTool } = {}) {
  const cache = run === runSystemTool;
  if (cache && cachedSid) return cachedSid;
  const res = run("whoami.exe", ["/user", "/fo", "csv", "/nh"]);
  const sid = res?.status === 0 ? (String(res.stdout).match(/"(S-1-[0-9-]+)"\s*$/m) || [])[1] : undefined;
  if (!sid) throw new PrivateFileError("Could not determine the current Windows user SID (whoami /user failed); no secret was written.");
  if (cache) cachedSid = sid;
  return sid;
}

/** Parse the DACL part of an SDDL string into { protected, aces: [{ type, rights, trustee }] }. */
export function parseDacl(sddl) {
  const m = String(sddl ?? "").match(/D:([A-Z]*)((?:\([^)]*\))*)/);
  if (!m) return null;
  const aces = [...m[2].matchAll(/\(([^)]*)\)/g)].map(([, body]) => {
    const f = body.split(";");
    return { type: f[0], flags: f[1], rights: f[2], trustee: SDDL_ALIASES[f[5]] || f[5] };
  });
  return { protected: m[1].includes("P"), aces };
}

/**
 * True only for a protected DACL whose allow entries name nobody but the user,
 * SYSTEM and Administrators, and which gives the user full control.
 */
// SDDL writes the built-in Administrator account (RID 500) as LA.
const isUser = (t, userSid) => t === userSid || (t === "LA" && /-500$/.test(userSid));
const isOwnerTrustee = (t, userSid) => isUser(t, userSid) || t === SYSTEM_SID || t === ADMINS_SID;

export function isPrivateDacl(sddl, userSid) {
  const dacl = parseDacl(sddl);
  if (!dacl || !dacl.protected) return false;
  let userFull = false;
  for (const ace of dacl.aces) {
    if (ace.type === "D") continue; // deny entries only narrow access
    if (ace.type !== "A") return false;
    if (!isOwnerTrustee(ace.trustee, userSid)) return false;
    if (isUser(ace.trustee, userSid) && ace.rights === "FA") userFull = true;
  }
  return userFull;
}

/** Read the DACL of one file as SDDL (icacls /save writes UTF-16LE "name\r\nSDDL"). */
export function readDacl(file, { run = runSystemTool } = {}) {
  const saveFile = `${file}.acl`;
  try {
    const res = run("icacls.exe", [file, "/save", saveFile, "/Q"]);
    if (res?.status !== 0) return null;
    return fs.readFileSync(saveFile, "utf16le").split(/\r?\n/)[1] || null;
  } catch {
    return null;
  } finally {
    fs.rmSync(saveFile, { force: true });
  }
}

/**
 * Give `file` a protected owner-only DACL and verify it. Throws
 * PrivateFileError (the message never contains file contents) when the
 * filesystem has no ACLs, the update is denied, the SID is unknown, or the
 * resulting DACL is not private.
 */
export function protectPrivateFile(file, { run = runSystemTool } = {}) {
  const sid = currentUserSid({ run });
  const hint = `Could not restrict access to ${file}, so no secret was written. The drive may not support permissions (FAT32/exFAT, some network shares) or you may not be allowed to change them. Use a folder on an NTFS drive inside your user profile (for cli-ping's own files: set CLI_PING_HOME) and run the command again.`;
  const set = run("icacls.exe", [file, "/inheritance:r", "/grant:r", `*${sid}:F`, `*${SYSTEM_SID}:F`, `*${ADMINS_SID}:F`, "/Q"]);
  if (set?.status !== 0) throw new PrivateFileError(hint);
  // /grant:r keeps other explicit entries, such as the logon-session and OWNER RIGHTS entries some
  // tokens' default DACL gives a new file: remove them, which only narrows access to this new file.
  let sddl = readDacl(file, { run });
  const extra = (parseDacl(sddl)?.aces ?? []).filter((a) => a.type === "A" && !isOwnerTrustee(a.trustee, sid));
  for (const a of extra) run("icacls.exe", [file, "/remove:g", `*${TRUSTEE_SIDS[a.trustee] || a.trustee}`, "/Q"]);
  if (extra.length) sddl = readDacl(file, { run });
  if (!sddl || !isPrivateDacl(sddl, sid)) throw new PrivateFileError(hint);
}
