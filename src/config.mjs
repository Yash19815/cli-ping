import path from "node:path";
import { CONFIG_VERSION, DEFAULTS, getConfigPath, loadConfig, normalizeConfig, resolveEndpoint } from "./notify-runtime.mjs";
import { readTextOrNull, writeFileAtomic } from "./fsutil.mjs";

export { CONFIG_VERSION, DEFAULTS, getConfigPath, loadConfig, normalizeConfig };

/** Keys that hold secrets and are excluded from exports unless asked. */
export const SECRET_KEYS = ["authToken"];
// Anyone who knows the topic (it is part of the endpoint URL) can read and send
// notifications on a server without access control, so it is a capability too.
export const CAPABILITY_KEYS = ["topic", "endpoint"];

/**
 * Upgrade an older config to the current schema. v1 configs never had a
 * privacy setting and sent assistant text; they migrate to "minimal".
 */
export function migrateConfig(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const out = { ...raw };
  if (out.minSeconds === undefined && out.minDurationSec !== undefined) out.minSeconds = out.minDurationSec;
  delete out.minDurationSec;
  if (!out.version || out.version < CONFIG_VERSION) {
    out.privacy = out.privacy || "minimal";
    out.version = CONFIG_VERSION;
  }
  return out;
}

/** Persist config with owner-only permissions (POSIX 0600; on Windows the profile ACL applies). */
export function saveConfig(home, config) {
  const file = getConfigPath(home);
  writeFileAtomic(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return file;
}

/** Show the first and last characters only, e.g. `cli-…cdef`. */
export function mask(value, keep = 4) {
  const s = String(value ?? "");
  if (!s) return "";
  if (s.length <= keep * 2) return "*".repeat(s.length);
  return `${s.slice(0, keep)}…${s.slice(-keep)}`;
}

export function maskEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    const parts = u.pathname.split("/");
    const topic = parts.pop();
    return `${u.origin}${parts.join("/")}/${mask(topic)}`;
  } catch {
    return mask(endpoint);
  }
}

/** Config copy for export: secrets removed unless includeSecrets. */
export function exportConfig(config, { includeSecrets = false } = {}) {
  const out = { ...config };
  if (!includeSecrets) {
    if (!out.serverUrl && out.endpoint) {
      try {
        out.serverUrl = new URL(out.endpoint).origin;
      } catch {
        // Invalid endpoint: nothing to keep.
      }
    }
    for (const k of [...SECRET_KEYS, ...CAPABILITY_KEYS]) delete out[k];
  }
  delete out.updatedAt;
  return out;
}

export function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/**
 * Validate an imported config before applying. Secrets absent from the import
 * are kept from the current config only when the server origin is unchanged,
 * so a secret-free export round-trips but a token never follows a new server.
 */
export function prepareImport(text, current) {
  let parsed;
  try {
    parsed = JSON.parse(String(text).replace(/^﻿/, ""));
  } catch (err) {
    return { ok: false, errors: [`not valid JSON: ${err.message}`] };
  }
  // A default export has no topic: take it from the current config, but only for the same server.
  if (parsed && typeof parsed === "object" && !parsed.topic && !parsed.endpoint) {
    const here = current ? resolveEndpoint(current) : "";
    if (!here || !parsed.serverUrl || !sameOrigin(parsed.serverUrl, here)) {
      return { ok: false, errors: ["the file has no topic (default exports leave it out); import it where cli-ping already uses this server, or export with --include-secrets"] };
    }
    parsed.topic = new URL(here).pathname.split("/").filter(Boolean).pop();
    parsed.endpoint = here;
  }
  const merged = { ...migrateConfig(parsed) };
  const newEndpoint = normalizeConfig(merged).config?.endpoint;
  const keep = current && sameOrigin(newEndpoint, resolveEndpoint(current));
  let droppedSecrets = false;
  for (const k of SECRET_KEYS) {
    if (merged[k] !== undefined || current?.[k] === undefined) continue;
    if (keep) merged[k] = current[k];
    else droppedSecrets = true;
  }
  const { config, errors, fatal } = normalizeConfig(merged);
  if (fatal || errors.length) return { ok: false, errors };
  return { ok: true, config: { ...config, version: CONFIG_VERSION }, droppedSecrets };
}

/** Read and parse config.json without throwing; reports why it is unusable. */
export function readConfigStatus(home) {
  const file = getConfigPath(home);
  const text = readTextOrNull(file);
  if (text === null) return { file, exists: false };
  try {
    const raw = JSON.parse(text.replace(/^﻿/, ""));
    const { config, errors, fatal } = normalizeConfig(migrateConfig(raw));
    return { file, exists: true, raw, config, errors, fatal, outdated: (raw?.version || 1) < CONFIG_VERSION };
  } catch (err) {
    return { file, exists: true, parseError: err.message };
  }
}

/** Parse a CLI value for `config set`: booleans, integers, else string. */
export function parseValue(text) {
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?\d+$/.test(text)) return Number(text);
  return text;
}

const SETTABLE = new Set([
  "privacy",
  "minSeconds",
  "includeProject",
  "project",
  "dedupSeconds",
  "timeoutMs",
  "retries",
  "waitForBackgroundTasks",
  "titleTemplate",
  "events.done",
  "events.input",
  "events.error",
  "priorities.done",
  "priorities.input",
  "priorities.error",
  "quietHours.enabled",
  "quietHours.start",
  "quietHours.end",
  "quietHours.allowUrgent",
  "history.enabled",
  "history.maxEntries",
]);
const PER_AGENT_RE = /^perAgent\.([a-z0-9-]{1,32})\.(enabled|minSeconds|events\.(done|input|error))$/;

export function isSettableKey(key) {
  return SETTABLE.has(key) || PER_AGENT_RE.test(key);
}

export function getPath(obj, key) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
}

/** Return a new config with key set (value undefined unsets); validation is the caller's job. */
export function setPath(obj, key, value) {
  const out = structuredClone(obj);
  const parts = key.split(".");
  let cur = out;
  for (const p of parts.slice(0, -1)) {
    if (!cur[p] || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p];
  }
  if (value === undefined) delete cur[parts.at(-1)];
  else cur[parts.at(-1)] = value;
  return out;
}

export const configDir = (home) => path.dirname(getConfigPath(home));
