// Remediation tests for the independent review (IR-02, IR-03, IR-16): secret
// file protection, failure-safe atomic writes and conflict-safe rollback.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { applyPlans, writeFileAtomic, BACKUP_SUFFIX } from "../src/fsutil.mjs";
import { isPrivateDacl, parseDacl, protectPrivateFile, PrivateFileError, readDacl, systemRoot } from "../src/winacl.mjs";
import { saveConfig, getConfigPath } from "../src/config.mjs";
import { CLI_ADAPTERS } from "../src/adapters/index.mjs";

const SID = "S-1-5-21-1-2-3-1001";
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-int-"));
const leftovers = (dir) => fs.readdirSync(dir).filter((n) => n.endsWith(".tmp") || n.endsWith(".acl"));

// --- IR-02: DACL evaluation ----------------------------------------------

test("IR-02: only a protected DACL limited to user, SYSTEM and Administrators is private", () => {
  assert.equal(isPrivateDacl(`D:PAI(A;;FA;;;${SID})(A;;FA;;;SY)(A;;FA;;;BA)`, SID), true);
  // inherited broad read (the default under many custom directories)
  assert.equal(isPrivateDacl(`D:AI(A;ID;FA;;;${SID})(A;ID;0x1200a9;;;BU)`, SID), false);
  // protected but with an explicit broad grant
  assert.equal(isPrivateDacl(`D:PAI(A;;FA;;;${SID})(A;;0x1200a9;;;S-1-1-0)`, SID), false);
  // another user's SID
  assert.equal(isPrivateDacl(`D:P(A;;FA;;;${SID})(A;;FA;;;S-1-5-21-9-9-9-1002)`, SID), false);
  // user lacks full control
  assert.equal(isPrivateDacl(`D:P(A;;0x1200a9;;;${SID})(A;;FA;;;SY)`, SID), false);
  // deny entries only narrow access; RID 500 appears as LA
  assert.equal(isPrivateDacl("D:P(D;;FA;;;WD)(A;;FA;;;LA)(A;;FA;;;SY)", "S-1-5-21-1-2-3-500"), true);
  assert.equal(isPrivateDacl("", SID), false);
  assert.equal(parseDacl("O:BAG:SYD:PAI(A;;FA;;;SY)").protected, true);
});

function fakeTools({ whoami = 0, set = 0, sddl = `D:PAI(A;;FA;;;${SID})(A;;FA;;;SY)(A;;FA;;;BA)` } = {}) {
  const calls = [];
  const run = (exe, args) => {
    calls.push([exe, ...args]);
    if (exe === "whoami.exe") return { status: whoami, stdout: whoami ? "" : `"host\\me","${SID}"\r\n` };
    if (args.includes("/save")) {
      fs.writeFileSync(args[args.indexOf("/save") + 1], `x\r\n${sddl}\r\n`, "utf16le");
      return { status: 0 };
    }
    return { status: set };
  };
  return { run, calls };
}

test("IR-02: protection grants the current SID, SYSTEM and Administrators by SID, not by name", () => {
  const dir = tmpDir();
  const f = path.join(dir, "x");
  fs.writeFileSync(f, "");
  const { run, calls } = fakeTools();
  protectPrivateFile(f, { run });
  const grant = calls.find((c) => c[0] === "icacls.exe" && c.includes("/grant:r"));
  assert.ok(grant.includes("/inheritance:r"));
  assert.ok(grant.includes(`*${SID}:F`) && grant.includes("*S-1-5-18:F") && grant.includes("*S-1-5-32-544:F"));
  assert.deepEqual(leftovers(dir), []);
});

test("IR-02: the built-in Administrator's own entry (SDDL LA) is kept; only other trustees are removed", () => {
  // CI runners run as RID 500, which SDDL writes as LA: round 4's first fix removed it as a stranger.
  const dir = tmpDir();
  const f = path.join(dir, "x");
  fs.writeFileSync(f, "");
  const admin = "S-1-5-21-1-2-3-500";
  const calls = [];
  const run = (exe, args) => {
    calls.push([exe, ...args]);
    if (exe === "whoami.exe") return { status: 0, stdout: `"host\\admin","${admin}"\r\n` };
    if (args.includes("/save")) {
      fs.writeFileSync(args[args.indexOf("/save") + 1], "x\r\nD:PAI(A;;FA;;;LA)(A;;FA;;;SY)(A;;FA;;;BA)\r\n", "utf16le");
      return { status: 0 };
    }
    return { status: 0 };
  };
  protectPrivateFile(f, { run });
  assert.deepEqual(calls.filter((c) => c.includes("/remove:g")), []);
});

test("IR-02: SID lookup failure, denied/unsupported ACL update and failed verification all refuse", () => {
  const dir = tmpDir();
  const f = path.join(dir, "x");
  fs.writeFileSync(f, "");
  assert.throws(() => protectPrivateFile(f, fakeTools({ whoami: 1 })), PrivateFileError);
  assert.throws(() => protectPrivateFile(f, fakeTools({ set: 5 })), /no secret was written/);
  assert.throws(() => protectPrivateFile(f, fakeTools({ sddl: `D:AI(A;ID;FA;;;${SID})(A;ID;0x1200a9;;;BU)` })), PrivateFileError);
});

test("IR-02: a private write whose protection fails writes nothing and keeps the destination", () => {
  const dir = tmpDir();
  const f = path.join(dir, "config.json");
  fs.writeFileSync(f, "original");
  const acl = { protect: () => { throw new PrivateFileError("denied"); } };
  assert.throws(() => writeFileAtomic(f, '{"authToken":"tk_secret"}', { mode: 0o600, acl }), /denied/);
  assert.equal(fs.readFileSync(f, "utf8"), "original");
  assert.deepEqual(leftovers(dir), []);
});

test("IR-02: protection is applied to the temp file before any content is written", () => {
  const dir = tmpDir();
  const f = path.join(dir, "config.json");
  let sizeAtProtect = -1;
  writeFileAtomic(f, "secret-content", { mode: 0o600, acl: { protect: (tmp) => (sizeAtProtect = fs.statSync(tmp).size) } });
  assert.equal(sizeAtProtect, 0);
  assert.equal(fs.readFileSync(f, "utf8"), "secret-content");
  // non-private modes never call the ACL hook
  writeFileAtomic(path.join(dir, "plain"), "x", { acl: { protect: () => assert.fail("not private") } });
});

test("IR-02 (Windows NTFS): config, replacement and backups get a private DACL under a broad custom home", { skip: process.platform !== "win32" }, () => {
  const home = tmpDir();
  // Simulate a custom CLI_PING_HOME whose folder grants Users read (inherited by new files).
  const grant = spawnSync(path.join(process.env.SystemRoot, "System32", "icacls.exe"), [home, "/grant", "*S-1-5-32-545:(OI)(CI)RX", "/Q"], { encoding: "utf8" });
  assert.equal(grant.status, 0, grant.stdout + grant.stderr);
  const probe = path.join(home, "probe.txt");
  fs.writeFileSync(probe, "");
  assert.match(readDacl(probe), /S-1-5-32-545|BU/, "fixture really grants Users");

  const whoami = spawnSync(path.join(process.env.SystemRoot, "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" });
  const sid = whoami.stdout.match(/"(S-1-[0-9-]+)"\s*$/m)[1];
  const file = saveConfig(home, { version: 2, endpoint: "https://ntfy.sh/t", authToken: "tk_x" });
  assert.equal(file, getConfigPath(home));
  assert.ok(isPrivateDacl(readDacl(file), sid), `config DACL: ${readDacl(file)}`);
  saveConfig(home, { version: 2, endpoint: "https://ntfy.sh/t2", authToken: "tk_y" });
  assert.ok(isPrivateDacl(readDacl(file), sid), "replacement keeps a private DACL");

  const agentFile = path.join(home, "settings.json");
  fs.writeFileSync(agentFile, '{"env":{"API_KEY":"k"}}');
  applyPlans([{ filePath: agentFile, before: '{"env":{"API_KEY":"k"}}', content: "{}" }]);
  assert.ok(isPrivateDacl(readDacl(`${agentFile}${BACKUP_SUFFIX}`), sid), "backup is private");
  assert.deepEqual(leftovers(path.join(home, ".cli-ping")), []);
});

test("IR-02 (Windows NTFS): explicit entries a process's default DACL adds to a new file are removed, not refused", { skip: process.platform !== "win32" }, () => {
  // Round 4: under some tokens a new file in a folder without inheritable entries gets explicit
  // logon-session and OWNER RIGHTS entries; /grant:r keeps them, so the private write refused.
  const dir = tmpDir();
  const f = path.join(dir, "x");
  fs.writeFileSync(f, "");
  const sys32 = path.join(process.env.SystemRoot, "System32");
  const logon = spawnSync(path.join(sys32, "whoami.exe"), ["/logonid"], { encoding: "utf8" }).stdout.trim();
  assert.match(logon, /^S-1-5-5-/);
  // The reviewer's DACL: logon session full access, OWNER RIGHTS read-control, plus Users read.
  const add = spawnSync(path.join(sys32, "icacls.exe"), [f, "/inheritance:r", "/grant", `*${logon}:F`, "*S-1-3-4:(RC)", "*S-1-5-32-545:R", "/Q"], { encoding: "utf8" });
  assert.equal(add.status, 0, add.stdout + add.stderr);
  assert.match(readDacl(f), /OW\).*BU\)|BU\).*OW\)/, `fixture: ${readDacl(f)}`);
  const whoami = spawnSync(path.join(process.env.SystemRoot, "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" });
  const sid = whoami.stdout.match(/"(S-1-[0-9-]+)"\s*$/m)[1];
  protectPrivateFile(f);
  assert.ok(isPrivateDacl(readDacl(f), sid), `DACL: ${readDacl(f)}`);
});

test("IR-02 (POSIX): private files keep mode 0600", { skip: process.platform === "win32" }, () => {
  const dir = tmpDir();
  const f = path.join(dir, "c.json");
  fs.writeFileSync(f, "x", { mode: 0o644 });
  writeFileAtomic(f, "y", { mode: 0o600 });
  assert.equal(fs.statSync(f).mode & 0o777, 0o600);
});

// --- IR-16: no secret-bearing temp file survives a failed write ----------

for (const step of ["writeFileSync", "fsyncSync", "closeSync", "renameSync"]) {
  test(`IR-16: failure in ${step} removes the temp file and keeps the original`, (t) => {
    const dir = tmpDir();
    const f = path.join(dir, "config.json");
    fs.writeFileSync(f, "original");
    const real = fs[step];
    let failed = false;
    t.mock.method(fs, step, function (...args) {
      if (!failed && (step !== "renameSync" || String(args[0]).endsWith(".tmp")) && (step !== "writeFileSync" || typeof args[0] === "number")) {
        failed = true;
        if (step === "closeSync") real.apply(fs, args); // really close, then report failure
        throw Object.assign(new Error(`simulated ${step} failure`), { code: "EIO" });
      }
      return real.apply(fs, args);
    });
    assert.throws(() => writeFileAtomic(f, '{"authToken":"tk_secret"}', { mode: 0o600, acl: null }), /simulated/);
    t.mock.restoreAll();
    assert.ok(failed);
    assert.equal(fs.readFileSync(f, "utf8"), "original");
    assert.deepEqual(leftovers(dir), []);
  });
}

// --- IR-03: rollback never destroys a newer concurrent edit ---------------

function twoPlanTxn(dir, { onSecond } = {}) {
  const a = path.join(dir, "a.json");
  const b = path.join(dir, "b.json");
  fs.writeFileSync(a, "A0");
  fs.writeFileSync(b, "B0");
  const second = {
    filePath: b,
    content: "B1",
    get before() {
      onSecond?.(a);
      return "stale"; // forces a conflict on the second file, after the first was written
    },
  };
  return { a, b, plans: [{ filePath: a, before: "A0", content: "A1" }, second] };
}

test("IR-03: uncontended failure restores every written file", () => {
  const dir = tmpDir();
  const { a, b, plans } = twoPlanTxn(dir);
  assert.throws(() => applyPlans(plans, { backup: false }), /changed while cli-ping was running/);
  assert.equal(fs.readFileSync(a, "utf8"), "A0");
  assert.equal(fs.readFileSync(b, "utf8"), "B0");
});

test("IR-03: a user edit made after cli-ping wrote a file survives rollback; the original is saved", () => {
  const dir = tmpDir();
  let edited = false;
  const { a, plans } = twoPlanTxn(dir, {
    onSecond: (file) => {
      if (!edited && fs.readFileSync(file, "utf8") === "A1") {
        fs.writeFileSync(file, "USER-EDIT");
        edited = true;
      }
    },
  });
  let err;
  try {
    applyPlans(plans, { backup: false });
  } catch (e) {
    err = e;
  }
  assert.ok(edited && err, "conflict was injected and reported");
  assert.match(err.message, /rollback incomplete/);
  assert.equal(fs.readFileSync(a, "utf8"), "USER-EDIT");
  const recovery = fs.readdirSync(dir).filter((n) => n.startsWith("a.json.cli-ping-recovery-"));
  assert.equal(recovery.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, recovery[0]), "utf8"), "A0");
});

test("IR-03: a file deleted by someone else after cli-ping wrote it is not resurrected silently", () => {
  const dir = tmpDir();
  let deleted = false;
  const { a, plans } = twoPlanTxn(dir, {
    onSecond: (file) => {
      if (!deleted && fs.existsSync(file) && fs.readFileSync(file, "utf8") === "A1") {
        fs.rmSync(file);
        deleted = true;
      }
    },
  });
  assert.throws(() => applyPlans(plans, { backup: false }), /rollback incomplete/);
  assert.equal(fs.existsSync(a), false);
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("a.json.cli-ping-recovery-")));
});

test("IR-03: a newly created file that someone changed is kept; an untouched one is removed", () => {
  const dir = tmpDir();
  const c = path.join(dir, "new.json");
  const d = path.join(dir, "new2.json");
  const plans = [
    { filePath: c, before: null, content: "C1" },
    { filePath: d, before: null, content: "D1" },
    { filePath: path.join(dir, "x"), content: "X", get before() { fs.writeFileSync(c, "MINE"); return "nope"; } },
  ];
  assert.throws(() => applyPlans(plans, { backup: false }), /rollback incomplete/);
  assert.equal(fs.readFileSync(c, "utf8"), "MINE");
  assert.equal(fs.existsSync(d), false);
});

test("IR-03: a delete is undone (restoring the original) only when nothing replaced the file", () => {
  const dir = tmpDir();
  const a = path.join(dir, "plugin.js");
  fs.writeFileSync(a, "managed");
  const plans = [
    { filePath: a, before: "managed", content: null },
    { filePath: path.join(dir, "y"), content: "Y", before: "nope" },
  ];
  assert.throws(() => applyPlans(plans, { backup: false }));
  assert.equal(fs.readFileSync(a, "utf8"), "managed");
});

test("IR-03: a backup path planted as a directory is refused before anything is written", () => {
  const dir = tmpDir();
  const a = path.join(dir, "settings.json");
  fs.writeFileSync(a, "{}");
  fs.mkdirSync(`${a}${BACKUP_SUFFIX}`);
  assert.throws(() => applyPlans([{ filePath: a, before: "{}", content: '{"hooks":{}}' }]), /not a regular file/);
  assert.equal(fs.readFileSync(a, "utf8"), "{}");
});

function canSymlink(dir) {
  try {
    fs.symlinkSync(path.join(dir, "nowhere"), path.join(dir, ".probe-link"));
    fs.rmSync(path.join(dir, ".probe-link"));
    return true;
  } catch {
    return false;
  }
}

test("IR-03: a symlink swapped to another target mid-transaction aborts without writing either target", (t) => {
  const dir = tmpDir();
  if (!canSymlink(dir)) return t.skip("symlinks not permitted here");
  const t1 = path.join(dir, "t1.json");
  const t2 = path.join(dir, "t2.json");
  const link = path.join(dir, "settings.json");
  fs.writeFileSync(t1, "{}");
  fs.writeFileSync(t2, "OTHER");
  fs.symlinkSync(t1, link);
  const plan = {
    filePath: link,
    before: "{}",
    content: "NEW",
    get skipBackup() {
      fs.rmSync(link);
      fs.symlinkSync(t2, link);
      return true;
    },
  };
  assert.throws(() => applyPlans([plan]), /relinked/);
  assert.equal(fs.readFileSync(t1, "utf8"), "{}");
  assert.equal(fs.readFileSync(t2, "utf8"), "OTHER");
});

// IR-18: an unexpected per-event shape is refused, never normalised by deletion.
test("IR-18: malformed event lists are refused on install and uninstall; the file stays byte-identical", () => {
  const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
  const cursor = CLI_ADAPTERS.find((a) => a.id === "cursor");
  const bad = [
    ["claude", { hooks: { Stop: { command: "x" } } }],
    ["claude", { hooks: { Stop: "echo hi" } }],
    ["claude", { hooks: { Stop: null } }],
    ["claude", { hooks: { Stop: ["just a string"] } }],
    ["claude", { hooks: { Stop: [{ hooks: "not-a-list" }] } }],
    ["claude", { hooks: { Stop: [{ hooks: [42] }] } }],
    ["cursor", { version: 1, hooks: { stop: { command: "x" } } }],
    ["cursor", { version: 2, hooks: {} }],
  ];
  for (const [id, cfg] of bad) {
    const adapter = id === "claude" ? claude : cursor;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-ir18-"));
    try {
      const file = adapter.targetPath(home);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const text = `${JSON.stringify(cfg, null, 4)}\n`;
      fs.writeFileSync(file, text);
      assert.throws(() => adapter.install(home, path.join(home, ".cli-ping", "notify.mjs")), /not|version/, JSON.stringify(cfg));
      assert.equal(fs.readFileSync(file, "utf8"), text);
      if (id === "claude" && Array.isArray(cfg.hooks.Stop)) {
        assert.throws(() => adapter.uninstall(home));
        assert.equal(fs.readFileSync(file, "utf8"), text);
      }
      assert.ok(!fs.existsSync(file + BACKUP_SUFFIX), "no backup written for a refused file");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
});

test("IR-18: unknown fields in hook groups and other events survive install and uninstall", () => {
  const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-ir18b-"));
  try {
    const file = claude.targetPath(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const mine = { matcher: "*", futureFlag: { nested: true }, hooks: [{ type: "command", command: "mine", newField: 1 }] };
    fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [mine], FutureEvent: { any: "shape" } }, other: 1 }));
    claude.install(home, path.join(home, ".cli-ping", "notify.mjs"));
    claude.uninstall(home);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { hooks: { Stop: [mine], FutureEvent: { any: "shape" } }, other: 1 });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("IR-02: system tools resolve only from an absolute Windows root, never a relative SystemRoot", () => {
  assert.equal(systemRoot({ SystemRoot: "C:\\WINDOWS" }), "C:\\WINDOWS");
  assert.equal(systemRoot({ SystemRoot: "Windows" }), "C:\\Windows");
  assert.equal(systemRoot({ SystemRoot: "C:Windows", windir: "D:\\Win" }), "D:\\Win");
  assert.equal(systemRoot({ SystemRoot: "\\\\srv\\share" }), "C:\\Windows");
  assert.equal(systemRoot({}), "C:\\Windows");
});
