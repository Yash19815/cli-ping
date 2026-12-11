// Non-publishing rehearsal of .github/workflows/release.yml with disposable fixtures.
// Never tags, pushes or publishes; the only network use is read-only `npm view`.
// Usage (from the repo root): node scripts/qualify/release-rehearsal.mjs > report.json
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { packEntry, remoteTag, requireSuccess } from "../release-check.mjs";

const repo = process.cwd();
const script = path.join(repo, "scripts", "release-check.mjs");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-release-"));
const report = { startedAt: new Date().toISOString(), node: process.version, npm: "", checks: {} };
const check = (name, ok, detail = "") => (report.checks[name] = { ok: !!ok, detail: String(detail).slice(0, 400) });
const win = process.platform === "win32";
// npm's own entry point, run by this Node: no shell, so paths are never parsed as commands.
const npmCli = path.join(path.dirname(process.execPath), win ? "." : "../lib", "node_modules", "npm", "bin", "npm-cli.js");
const cacheEnv = { ...process.env, npm_config_cache: path.join(root, "npm-cache"), NPM_CONFIG_CACHE: path.join(root, "npm-cache") };
const run = (cmd, args, opts = {}) => spawnSync(...(cmd === "npm" ? [process.execPath, [npmCli, ...args]] : [cmd, args]), { encoding: "utf8", timeout: 120000, env: cacheEnv, ...opts });
const rc = (args, cwd = repo, env = cacheEnv) => run(process.execPath, [script, ...args], { cwd, env });
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

try {
  report.npm = requireSuccess(run("npm", ["--version"]), "npm --version").trim();
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
  const changelog = fs.readFileSync(path.join(repo, "CHANGELOG.md"), "utf8");

  // 1. Tag, package.json and CHANGELOG.md agree (strict SemVer, dist-tag).
  const real = rc(["verify", `v${pkg.version}`]);
  check("verify: the real tree is refused while CHANGELOG marks the version unreleased", real.status !== 0 && /unreleased/i.test(real.stderr + real.stdout), (real.stderr || real.stdout).trim());
  const fixture = (version, heading) => {
    const dir = fs.mkdtempSync(path.join(root, "fx-"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ ...pkg, version }));
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), `# Changelog\n\n## [${version}]${heading}\n\n- Change.\n`);
    return dir;
  };
  const stable = rc(["verify", "v2.0.0"], fixture("2.0.0", " — 2026-12-10"));
  check("verify: a dated stable release passes with dist-tag latest", stable.status === 0 && /dist_tag=latest/.test(stable.stdout) && /prerelease=false/.test(stable.stdout), stable.stdout.trim());
  const pre = rc(["verify", "v2.1.0-rc.1"], fixture("2.1.0-rc.1", " — 2026-12-10"));
  check("verify: a pre-release passes with dist-tag next", pre.status === 0 && /dist_tag=next/.test(pre.stdout) && /prerelease=true/.test(pre.stdout), pre.stdout.trim());
  const dated = fixture("2.0.0", " — 2026-12-10");
  const badTags = ["2.0.0", "v2.0", "v02.0.0", "v2.0.0+build.1", "v2.0.0-", "v2.0.0-rc.01", "v1.9.9", "v2.0.0 ", "refs/tags/v2.0.0"];
  const refused = badTags.filter((t) => rc(["verify", t], dated).status !== 0);
  check("verify: malformed and mismatched tags are refused", refused.length === badTags.length, `refused ${refused.length}/${badTags.length}: ${badTags.filter((t) => !refused.includes(t)).join(", ") || "all"}`);
  const empty = rc(["verify", "v2.0.0"], (() => { const d = fixture("2.0.0", " — 2026-12-10"); fs.writeFileSync(path.join(d, "CHANGELOG.md"), "## [2.0.0] — 2026-12-10\n\n## [1.0.0] — 2026-01-01\n- x\n"); return d; })());
  check("verify: an empty CHANGELOG section is refused", empty.status !== 0, (empty.stderr || "").trim());
  check("notes: release notes come from the CHANGELOG section", rc(["notes", "v2.0.0", path.join(root, "notes.md")], dated).status === 0 && fs.readFileSync(path.join(root, "notes.md"), "utf8").includes("- Change."));
  check("CHANGELOG: every 2.0.0 heading is the single section", (changelog.match(/^## \[2\.0\.0\]/gm) || []).length === 1);

  // 2. The tagged commit must be on main (the workflow's exact test).
  const g = path.join(root, "git");
  fs.mkdirSync(g);
  git(g, "init", "-q", "-b", "main");
  git(g, "config", "user.email", "qualification@example.invalid");
  git(g, "config", "user.name", "qualification");
  git(g, "commit", "-q", "--allow-empty", "-m", "a");
  const a = git(g, "rev-parse", "HEAD");
  git(g, "checkout", "-q", "-b", "side");
  git(g, "commit", "-q", "--allow-empty", "-m", "b");
  const b = git(g, "rev-parse", "HEAD");
  git(g, "checkout", "-q", "main");
  const anc = (sha) => run("git", ["merge-base", "--is-ancestor", sha, "main"], { cwd: g }).status;
  check("ancestry: a commit on main passes, a side-branch commit is refused", anc(a) === 0 && anc(b) === 1, `main ${anc(a)}, side ${anc(b)}`);

  // 3. Preserve the workflow's tag semantics without a platform-specific shell pipeline.
  const origin = path.join(root, "origin.git");
  git(root, "init", "-q", "--bare", origin);
  git(g, "remote", "add", "origin", origin);
  git(g, "push", "-q", "origin", "main", "side");
  const tagNow = (tag) => remoteTag(tag, g);
  git(g, "tag", "v9.9.9", a);
  git(g, "tag", "-a", "-m", "annotated", "v9.9.8", a);
  git(g, "push", "-q", "origin", "v9.9.9", "v9.9.8");
  const light = tagNow("v9.9.9"), annotated = tagNow("v9.9.8");
  git(g, "tag", "-f", "v9.9.9", b);
  git(g, "push", "-q", "-f", "origin", "v9.9.9");
  const moved = tagNow("v9.9.9");
  check("tag: lightweight and annotated tags resolve to the verified commit", light === a && annotated === a, `light ${light.slice(0, 7)}, annotated ${annotated.slice(0, 7)}, verified ${a.slice(0, 7)}`);
  check("tag: a tag moved after verification is detected", moved === b && moved !== a, `now ${moved.slice(0, 7)} != verified ${a.slice(0, 7)}`);
  check("tag: a deleted tag is detected", (git(g, "push", "-q", "origin", ":refs/tags/v9.9.9"), tagNow("v9.9.9")) === "");

  // 4. One tarball: inventory, size, zero dependencies, sha256 and npm integrity.
  const dist = path.join(root, "dist");
  fs.mkdirSync(dist);
  const packed = run("npm", ["pack", "--json", "--pack-destination", dist], { cwd: repo });
  requireSuccess(packed, "npm pack");
  fs.writeFileSync(path.join(root, "pack.json"), packed.stdout);
  const parsedPack = JSON.parse(packed.stdout);
  const entry = packEntry(parsedPack);
  if (!Array.isArray(entry.files) || entry.files.some((f) => typeof f?.path !== "string") || !Number.isFinite(entry.size) || !Number.isFinite(entry.unpackedSize)) throw new Error("npm pack returned invalid inventory or size fields");
  const outs = Object.fromEntries(requireSuccess(rc(["pack-outputs", path.join(root, "pack.json"), dist]), "pack-outputs").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  const tgz = fs.readFileSync(path.join(dist, entry.filename));
  const sha512 = `sha512-${crypto.createHash("sha512").update(tgz).digest("base64")}`;
  const sha256 = crypto.createHash("sha256").update(tgz).digest("hex");
  report.package = { filename: entry.filename, files: entry.files.length, size: entry.size, unpackedSize: entry.unpackedSize, sha256, integrity: entry.integrity };
  check("pack: sha256 and integrity outputs match the tarball bytes", outs.sha256 === sha256 && outs.integrity === sha512 && outs.tarball === entry.filename);
  const tampered = Buffer.from(tgz);
  tampered[tampered.length - 1] ^= 1;
  check("pack: a changed tarball fails the sha256 check", crypto.createHash("sha256").update(tampered).digest("hex") !== outs.sha256);
  const files = entry.files.map((f) => f.path);
  check("pack: only bin/, src/, README.md, LICENSE, CHANGELOG.md (npm adds it), package.json", files.every((f) => /^(bin|src)\//.test(f) || ["README.md", "LICENSE", "CHANGELOG.md", "package.json"].includes(f)), files.filter((f) => !/^(bin|src)\//.test(f)).join(", "));
  check("pack: no tests, scripts, docs or dot-files", !files.some((f) => /^(test|scripts|docs|independent-review)\/|(^|\/)\./.test(f)));
  check("pack: zero dependencies", !pkg.dependencies && !pkg.optionalDependencies && !pkg.peerDependencies && !pkg.bundleDependencies);
  check("check:package passes", run(process.execPath, [path.join(repo, "scripts", "check-package.mjs")], { cwd: repo }).status === 0);

  // 5. Install the actual tarball into an isolated prefix and run it with an isolated home.
  const prefix = path.join(root, "install");
  const home = path.join(root, "home");
  fs.mkdirSync(home);
  const env = { ...cacheEnv, HOME: home, USERPROFILE: home, APPDATA: path.join(home, "AppData", "Roaming"), LOCALAPPDATA: path.join(home, "AppData", "Local"), XDG_CONFIG_HOME: path.join(home, ".config") };
  for (const k of Object.keys(env)) if (/^(CLI_PING|CLAUDE_CONFIG_DIR|CODEX_HOME|GEMINI|COPILOT|CURSOR|QODER|OPENCODE|PI_)/.test(k)) delete env[k];
  const inst = run("npm", ["install", "--prefix", prefix, "--no-audit", "--no-fund", "--ignore-scripts", path.join(dist, entry.filename)], { env });
  requireSuccess(inst, "npm install tarball");
  const bin = path.join(prefix, "node_modules", "cli-ping", "bin", "cli-ping.mjs");
  const ver = run(process.execPath, [bin, "--version"], { env, cwd: home });
  const help = run(process.execPath, [bin, "--help"], { env, cwd: home });
  const deps = fs.readdirSync(path.join(prefix, "node_modules")).filter((d) => !d.startsWith("."));
  check("install: the tarball installs with nothing else pulled in", inst.status === 0 && deps.join(",") === "cli-ping", `exit ${inst.status}, node_modules: ${deps.join(",")}`);
  check("install: the installed CLI runs (--version, --help)", ver.status === 0 && ver.stdout.includes(pkg.version) && help.status === 0, `${ver.stdout.trim()} | help ${help.status}`);
  check("install: --version and --help wrote nothing to the isolated home", fs.readdirSync(home).filter((n) => n !== "AppData").length === 0, fs.readdirSync(home).join(","));

  // 6. Publish state against the real registry (read-only `npm view`).
  const state = (spec, integrity) => requireSuccess(rc(["state", spec, integrity]), "registry state").trim();
  const published = { versions: JSON.parse(requireSuccess(run("npm", ["view", "cli-ping", "versions", "--json"]), "npm view versions")), "dist-tags": JSON.parse(requireSuccess(run("npm", ["view", "cli-ping", "dist-tags", "--json"]), "npm view dist-tags")) };
  const tags = published["dist-tags"];
  const last = (Array.isArray(tags) ? tags[0] : tags).latest; // npm 12 wraps --json values in an array
  if (typeof last !== "string" || !last) throw new Error("Registry returned no latest version");
  const lastIntegrity = JSON.parse(requireSuccess(run("npm", ["view", `cli-ping@${last}`, "dist.integrity", "--json"]), "npm view integrity"));
  report.registry = { versions: published.versions, distTags: published["dist-tags"] };
  check(`state: cli-ping@${pkg.version} is absent (would publish)`, state(`cli-ping@${pkg.version}`, entry.integrity) === "absent");
  check(`state: an existing version (${last}) with different contents is refused`, state(`cli-ping@${last}`, entry.integrity) === "different");
  check(`state: re-running for the same tarball (${last}) is a no-op`, state(`cli-ping@${last}`, lastIntegrity) === "same");
  const offline = rc(["state", `cli-ping@${pkg.version}`, entry.integrity], repo, { ...cacheEnv, npm_config_registry: "http://127.0.0.1:9/", npm_config_fetch_retries: "0", npm_config_fetch_timeout: "2000" });
  check("state: an unreachable registry fails closed (never assumes absent)", offline.status !== 0, (offline.stderr || "").trim().split("\n").pop());
} catch (err) {
  report.error = err.stack || String(err);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
report.ok = !report.error && Object.values(report.checks).every((c) => c.ok);
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.ok ? 0 : 1;
