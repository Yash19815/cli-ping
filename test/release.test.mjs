import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseReleaseTag, releaseNotes, publishState, verifyRelease, packEntry, remoteTag, requireSuccess } from "../scripts/release-check.mjs";

test("RR-01: remote tags prefer peeled refs and fail closed on unavailable or invalid output", () => {
  const a = "a".repeat(40), b = "b".repeat(40), ref = "refs/tags/v2.0.0";
  const resolve = (stdout, extra = {}) => remoteTag("v2.0.0", ".", "origin", (cmd, args) => {
    assert.equal(cmd, "git");
    assert.deepEqual(args, ["ls-remote", "origin", ref, `${ref}^{}`]);
    return { status: 0, stdout, ...extra };
  });
  assert.equal(resolve(`${a}\t${ref}\r\n`), a);
  assert.equal(resolve(`${b}\t${ref}^{}\n${a}\t${ref}\n`), b);
  assert.notEqual(resolve(`${b}\t${ref}\n`), a, "moved lightweight tag");
  assert.equal(resolve(""), "", "only a successful empty response means deleted");
  for (const extra of [{ status: 128 }, { status: null, error: { code: "ENOENT" } }, { status: null, signal: "SIGTERM" }]) assert.throws(() => resolve("", extra), /failed/);
  assert.throws(() => resolve("A\0c\0c\0e\0s\0s"), /Invalid git/);
  assert.throws(() => resolve(`${b}\t${ref}^{}\n`), /no tag ref/);
  assert.throws(() => resolve(`${a}\t${ref}\n${b}\t${ref}\n`), /Invalid git/);
  assert.throws(() => requireSuccess({ status: 1, stdout: '{"error":"EPERM"}' }, "npm pack"), /npm pack failed.*EPERM/);
});

test("RR-01: npm pack formats validate required fields before path access", () => {
  const entry = { filename: "cli-ping-2.0.0.tgz", integrity: "sha512-x" };
  for (const value of [[entry], { "cli-ping": entry }, entry]) assert.equal(packEntry(value), entry);
  for (const value of [null, [], {}, { error: { code: "EPERM" } }, [entry, entry], [{ ...entry, filename: "../x.tgz" }], [{ ...entry, filename: undefined }], [{ ...entry, integrity: undefined }]]) assert.throws(() => packEntry(value), /exactly one entry/);
});

test("RR-01: a parent observes a nonzero rehearsal exit on an induced failure", () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-rehearsal-fail-"));
  try {
    const child = spawnSync(process.execPath, [path.resolve("scripts/qualify/release-rehearsal.mjs")], { cwd, encoding: "utf8", timeout: 30000 });
    assert.equal(child.status, 1, child.stderr);
    const report = JSON.parse(child.stdout);
    assert.equal(report.ok, false);
    assert.match(report.error, /package\.json/);
    assert.doesNotMatch(report.error, /ERR_INVALID_ARG_TYPE/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

const CHANGELOG = "# Changelog\n\n## [2.1.0] — 2027-01-02\n\n### Fixed\n\n- A thing.\n\n## [2.0.1-rc.1] — 2027-01-01\n\n- RC notes.\n\n## [2.0.0] — Unreleased (release date set when tagged)\n\n- Draft.\n\n## [1.9.0] — 2026-01-01\n\n";

test("IR-17: release tags are strict SemVer; pre-releases go to the next dist-tag", () => {
  assert.deepEqual(parseReleaseTag("v2.1.0"), { version: "2.1.0", prerelease: false, distTag: "latest" });
  assert.deepEqual(parseReleaseTag("v2.0.1-rc.1"), { version: "2.0.1-rc.1", prerelease: true, distTag: "next" });
  for (const bad of ["2.1.0", "v2.1", "v02.1.0", "v2.1.0-", "v2.1.0+build", "v2.1.0-01", "v2.1.0 ", "v2.1.0;rm -rf", "vX.Y.Z", "", undefined]) {
    assert.throws(() => parseReleaseTag(bad), /is not vMAJOR/, String(bad));
  }
});

test("IR-01/17: release notes are extracted for present sections; missing, unreleased and empty ones are refused", () => {
  assert.equal(releaseNotes(CHANGELOG, "2.1.0"), "### Fixed\n\n- A thing.\n");
  assert.equal(releaseNotes(CHANGELOG, "2.0.1-rc.1"), "- RC notes.\n");
  assert.throws(() => releaseNotes(CHANGELOG, "3.0.0"), /no "## \[3.0.0\]" section/);
  assert.throws(() => releaseNotes(CHANGELOG, "2.0.0"), /still marks 2.0.0 as unreleased/);
  assert.throws(() => releaseNotes(CHANGELOG, "1.9.0"), /is empty/);
  assert.throws(() => releaseNotes(CHANGELOG, "2.1"), /no "## \[2.1\]" section/, "a prefix is not a match");
});

test("IR-17: the tag must match package.json", () => {
  assert.equal(verifyRelease("v2.1.0", { version: "2.1.0" }, CHANGELOG).distTag, "latest");
  assert.throws(() => verifyRelease("v2.1.0", { version: "2.0.0" }, CHANGELOG), /does not match package.json version 2.0.0/);
});

test("IR-17: an already-published version is skipped only if it is the same tarball", () => {
  assert.equal(publishState(null, "sha512-a"), "absent");
  assert.equal(publishState("sha512-a", "sha512-a"), "same");
  assert.equal(publishState("sha512-b", "sha512-a"), "different");
  // npm 12 `npm view <spec> dist.integrity --json` prints ["sha512-…"] (seen live with npm 12.2.1).
  assert.equal(publishState(["sha512-a"], "sha512-a"), "same");
  assert.equal(publishState(["sha512-b"], "sha512-a"), "different");
  assert.equal(publishState([], "sha512-a"), "absent");
});

test("IR-17: the CLI writes step outputs and fails with an annotation", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-rel-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "2.0.1-rc.1" }));
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), CHANGELOG);
    const out = path.join(dir, "out.txt");
    const script = path.resolve("scripts/release-check.mjs");
    const ok = spawnSync(process.execPath, [script, "verify", "v2.0.1-rc.1"], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: out }, encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(fs.readFileSync(out, "utf8"), "version=2.0.1-rc.1\ndist_tag=next\nprerelease=true\n");
    const bad = spawnSync(process.execPath, [script, "verify", "v2.1.0"], { cwd: dir, encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /^::error::Tag v2.1.0 does not match/);
    assert.equal(spawnSync(process.execPath, [script, "notes", "v2.0.1-rc.1", "n.md"], { cwd: dir }).status, 0);
    assert.equal(fs.readFileSync(path.join(dir, "n.md"), "utf8"), "- RC notes.\n");
    fs.mkdirSync(path.join(dir, "dist"));
    fs.writeFileSync(path.join(dir, "dist", "cli-ping-2.0.1-rc.1.tgz"), "tarball");
    fs.writeFileSync(path.join(dir, "pack.json"), JSON.stringify([{ filename: "cli-ping-2.0.1-rc.1.tgz", integrity: "sha512-x" }]));
    const packed = spawnSync(process.execPath, [script, "pack-outputs", "pack.json", "dist"], { cwd: dir, encoding: "utf8" });
    assert.match(packed.stdout, /^tarball=cli-ping-2.0.1-rc.1.tgz\nsha256=[0-9a-f]{64}\nintegrity=sha512-x\n$/);
    // npm 12 prints an object keyed by package name instead of npm 11's array (seen live with npm 12.2.1).
    fs.writeFileSync(path.join(dir, "pack.json"), JSON.stringify({ "cli-ping": { filename: "cli-ping-2.0.1-rc.1.tgz", integrity: "sha512-x" } }));
    const packed12 = spawnSync(process.execPath, [script, "pack-outputs", "pack.json", "dist"], { cwd: dir, encoding: "utf8" });
    assert.equal(packed12.stdout, packed.stdout, packed12.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("IR-01: workflow run commands use block scalars, never a plain scalar with ': '", () => {
  for (const name of fs.readdirSync(".github/workflows")) {
    const lines = fs.readFileSync(path.join(".github/workflows", name), "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      const m = /^\s*(?:-\s+)?run:\s+(.+)$/.exec(line);
      if (!m || /^[|>]/.test(m[1]) || /^["']/.test(m[1])) return;
      assert.ok(!/: |\s#/.test(m[1]), `${name}:${i + 1} plain run scalar contains ': ' or ' #' (YAML would misparse it)`);
    });
  }
});
