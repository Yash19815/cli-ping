#!/usr/bin/env node
// Release gates for .github/workflows/release.yml. Kept here (not inline YAML)
// so test/release.test.mjs can exercise them. No dependencies.
//
//   verify <tag>                    tag/version/changelog agree; writes outputs
//   notes <tag> <file>              release notes from CHANGELOG.md
//   pack-outputs <pack.json> <dir>  tarball name, sha256 and integrity outputs
//   state <name@version> <integrity> absent | same | different (npm registry)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// SemVer 2.0.0 core + optional pre-release; no build metadata, no leading zeros.
const ID = "(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)";
const TAG = new RegExp(`^v(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${ID}(?:\\.${ID})*))?$`);

/** A release tag: version, whether it is a pre-release, and its npm dist-tag. */
export function parseReleaseTag(tag) {
  const m = TAG.exec(String(tag ?? ""));
  if (!m) throw new Error(`Tag ${JSON.stringify(tag)} is not vMAJOR.MINOR.PATCH or vMAJOR.MINOR.PATCH-prerelease`);
  const prerelease = m[4] !== undefined;
  return { version: String(tag).slice(1), prerelease, distTag: prerelease ? "next" : "latest" };
}

/** The CHANGELOG.md section body for `version`; refuses a missing, empty or still-unreleased section. */
export function releaseNotes(changelog, version) {
  const section = String(changelog).split(/^## /m).slice(1).find((s) => s.startsWith(`[${version}]`));
  if (!section) throw new Error(`CHANGELOG.md has no "## [${version}]" section`);
  const [heading, ...body] = section.split(/\r?\n/);
  if (/unreleased/i.test(heading)) throw new Error(`CHANGELOG.md still marks ${version} as unreleased; set its release date first`);
  const notes = body.join("\n").trim();
  if (!notes) throw new Error(`CHANGELOG.md section for ${version} is empty`);
  return `${notes}\n`;
}

/** Compare the registry's published integrity with the verified tarball's. */
export function publishState(publishedIntegrity, integrity) {
  const published = Array.isArray(publishedIntegrity) ? publishedIntegrity[0] : publishedIntegrity; // npm 12 wraps it in an array
  if (!published) return "absent";
  return published === integrity ? "same" : "different";
}

/** All gates for one tag against package.json and CHANGELOG.md. */
export function verifyRelease(tag, pkg, changelog) {
  const info = parseReleaseTag(tag);
  if (pkg.version !== info.version) throw new Error(`Tag ${tag} does not match package.json version ${pkg.version}`);
  releaseNotes(changelog, info.version);
  return info;
}

function output(values) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}

/** A failed command is unavailable evidence, never an absent tag or package. */
export function requireSuccess(result, label) {
  if (result.error || result.signal || result.status !== 0) {
    throw new Error(`${label} failed (${result.error?.code || result.signal || result.status}): ${String(result.stderr || result.stdout || result.error?.message || "no diagnostic").trim().slice(0, 500)}`);
  }
  return result.stdout;
}

/** Git ls-remote emits SHA<TAB>ref lines; prefer the peeled annotated tag. */
export function remoteTag(tag, cwd, remote = "origin", spawn = spawnSync) {
  parseReleaseTag(tag);
  const ref = `refs/tags/${tag}`;
  const out = requireSuccess(spawn("git", ["ls-remote", remote, ref, `${ref}^{}`], { cwd, encoding: "utf8", timeout: 30000 }), "git ls-remote");
  const refs = new Map();
  for (const line of out.trim().split(/\r?\n/).filter(Boolean)) {
    const match = /^([0-9a-f]{40}|[0-9a-f]{64})\t(.+)$/.exec(line);
    if (!match || ![ref, `${ref}^{}`].includes(match[2]) || refs.has(match[2])) throw new Error("Invalid git ls-remote output");
    refs.set(match[2], match[1]);
  }
  if (refs.has(`${ref}^{}`) && !refs.has(ref)) throw new Error("Peeled tag has no tag ref");
  return refs.get(`${ref}^{}`) || refs.get(ref) || "";
}

/** npm <=11 array, npm 12 keyed object, or a single pack entry. */
export function packEntry(value) {
  const entries = Array.isArray(value) ? value : value?.filename ? [value] : Object.values(value || {});
  const entry = entries[0];
  if (entries.length !== 1 || !entry || typeof entry.filename !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$/.test(entry.filename) || typeof entry.integrity !== "string" || !entry.integrity.startsWith("sha512-")) {
    throw new Error("npm pack must return exactly one entry with a safe .tgz filename and sha512 integrity");
  }
  return entry;
}

function registryIntegrity(spec) {
  try {
    return JSON.parse(execFileSync("npm", ["view", spec, "dist.integrity", "--json"], { encoding: "utf8", shell: process.platform === "win32" }) || "null");
  } catch (err) {
    if (/E404|404 Not Found|is not in this registry/.test(`${err.stdout || ""}${err.stderr || ""}`)) return null;
    throw new Error(`Could not read ${spec} from the npm registry; refusing to guess whether it is published.`);
  }
}

function main([cmd, ...args]) {
  const read = (f) => fs.readFileSync(f, "utf8");
  switch (cmd) {
    case "verify": {
      const info = verifyRelease(args[0], JSON.parse(read("package.json")), read("CHANGELOG.md"));
      output({ version: info.version, dist_tag: info.distTag, prerelease: info.prerelease });
      return;
    }
    case "notes":
      fs.writeFileSync(args[1], releaseNotes(read("CHANGELOG.md"), parseReleaseTag(args[0]).version));
      return;
    case "pack-outputs": {
      const packed = JSON.parse(read(args[0]));
      const entry = packEntry(packed);
      const file = path.join(args[1], entry.filename);
      const sha256 = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
      output({ tarball: entry.filename, sha256, integrity: entry.integrity });
      return;
    }
    case "state":
      console.log(publishState(registryIntegrity(args[0]), args[1]));
      return;
    default:
      throw new Error("usage: release-check.mjs verify|notes|pack-outputs|state ...");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}
