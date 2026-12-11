#!/usr/bin/env node
// Validate the npm tarball: contents, zero dependencies, self-contained hook
// runtime, size budget, and that the packed CLI installs and runs.
// Usage: node scripts/check-package.mjs
import { homeEnv } from "./test-env.mjs";
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { packEntry } from "./release-check.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
// npm is a .cmd shim on Windows, so it must go through a shell; every argument here is quoted and comes from this script.
const npm = (args) => execSync(`npm ${args.map((a) => `"${a}"`).join(" ")}`, { cwd: root, encoding: "utf8", env: { ...process.env, npm_config_cache: path.join(tmp, "npm-cache"), NPM_CONFIG_CACHE: path.join(tmp, "npm-cache") } });
const MAX_PACKED_BYTES = 80 * 1024;

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "bundleDependencies"]) {
  assert.ok(!pkg[field] || Object.keys(pkg[field]).length === 0, `${field} must be empty (zero-dependency policy)`);
}
assert.ok(!pkg.scripts?.preinstall && !pkg.scripts?.install && !pkg.scripts?.postinstall, "no install scripts");

const runtime = fs.readFileSync(path.join(root, "src", "notify-runtime.mjs"), "utf8");
const imports = [...runtime.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
assert.ok(imports.length > 0 && imports.every((s) => s.startsWith("node:")), `hook runtime must import only node: built-ins, got ${imports}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-pack-"));
try {
  const out = npm(["pack", "--json", "--pack-destination", tmp]);
  // npm <= 11 prints an array, npm 12 an object keyed by package name.
  const parsed = JSON.parse(out.slice(out.search(/[[{]/)));
  const info = packEntry(parsed);
  const files = info.files.map((f) => f.path.replace(/\\/g, "/"));
  for (const required of ["package.json", "README.md", "LICENSE", "bin/cli-ping.mjs", "src/notify-runtime.mjs", "src/adapters/index.mjs"]) {
    assert.ok(files.includes(required), `missing ${required}`);
  }
  const unexpected = files.filter((f) => !/^(package\.json|README\.md|LICENSE|CHANGELOG\.md|bin\/[^/]+\.mjs|src\/.+\.mjs)$/.test(f));
  assert.deepEqual(unexpected, [], "unexpected files in tarball");
  assert.ok(info.size <= MAX_PACKED_BYTES, `packed size ${info.size} B exceeds ${MAX_PACKED_BYTES} B`);

  const prefix = path.join(tmp, "install");
  fs.mkdirSync(prefix);
  npm(["install", "--prefix", prefix, "--ignore-scripts", "--no-audit", "--no-fund", path.join(tmp, info.filename)]);
  const bin = path.join(prefix, "node_modules", "cli-ping", "bin", "cli-ping.mjs");
  const home = fs.mkdtempSync(path.join(tmp, "home-"));
  const env = { ...process.env, ...homeEnv(home), NO_COLOR: "1" };
  assert.equal(execFileSync(process.execPath, [bin, "--version"], { encoding: "utf8", env }).trim(), pkg.version);
  assert.match(execFileSync(process.execPath, [bin, "--help"], { encoding: "utf8", env }), /cli-ping notify/);
  const dry = execFileSync(process.execPath, [bin, "--dry-run", "--yes", "--server", "http://127.0.0.1:1"], { encoding: "utf8", env });
  assert.match(dry, /Dry run complete/);
  assert.deepEqual(fs.readdirSync(home), [], "dry run from the tarball wrote nothing");

  console.log(`ok: ${files.length} files, ${(info.size / 1024).toFixed(1)} kB packed, ${(info.unpackedSize / 1024).toFixed(1)} kB unpacked, 0 dependencies`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
