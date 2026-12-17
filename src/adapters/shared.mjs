import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { applyPlans, readTextOrNull } from "../fsutil.mjs";
import { resolveHomeDir } from "../notify-runtime.mjs";

export const MANAGED_MARKER = "Managed by cli-ping";

/** The user's home directory, which holds each agent's default config folder. */
export function getHomeDir(homeDir) {
  return homeDir || os.homedir();
}

/** cli-ping's own runtime; CLI_PING_HOME relocates only this, never an agent's config. */
export function getNotifyScriptPath(homeDir) {
  return path.join(resolveHomeDir(homeDir), ".cli-ping", "notify.mjs");
}

/**
 * An agent's config folder: the agent's own documented override variable when
 * set, otherwise `home/...defaultParts`. `tilde` expands a leading `~` for
 * agents that do so themselves.
 */
export function agentDir(home, envVar, defaultParts = [], { tilde = false } = {}) {
  let override = envVar ? process.env[envVar] : "";
  if (!override) return path.join(home, ...defaultParts);
  if (tilde) override = override.replace(/^~(?=$|[\/])/, () => home);
  return path.resolve(override);
}

/** Parse a JSON object; throws (never returns a default) on invalid content. */
export function parseJsonObject(text, filePath) {
  const raw = (text || "").replace(/^﻿/, "").trim();
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${err.message}. cli-ping will not modify it; fix or remove the file first.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid JSON in ${filePath}: root value must be an object`);
  }
  return parsed;
}

export function readJsonSafe(filePath) {
  return parseJsonObject(readTextOrNull(filePath), filePath);
}

export const toJsonText = (data) => `${JSON.stringify(data, null, 2)}\n`;

export function isCliPingCommand(str) {
  if (typeof str !== "string") return false;
  return (str.includes(".cli-ping") && str.includes("notify.mjs")) || str.startsWith("cli-ping-");
}

export function isCliPingHookItem(item) {
  if (!item || typeof item !== "object") return false;
  if (
    isCliPingCommand(item.command) ||
    isCliPingCommand(item.bash) ||
    isCliPingCommand(item.powershell) ||
    isCliPingCommand(item.name)
  ) {
    return true;
  }
  if (Array.isArray(item.hooks)) return item.hooks.some((sub) => isCliPingHookItem(sub));
  return false;
}

/** Characters that would break out of the double-quoted path in a shell command. */
const UNSAFE_PATH_CHARS = /["`$\r\n]/;

export function buildHookCommand(notifyScriptPath, agentName, event, { jsonStdout = false, posixSlashes = false } = {}) {
  if (UNSAFE_PATH_CHARS.test(notifyScriptPath)) {
    throw new Error(`Unsupported characters in runner path ${JSON.stringify(notifyScriptPath)}; set CLI_PING_HOME to a simpler path.`);
  }
  const script = posixSlashes ? notifyScriptPath.replace(/\\/g, "/") : notifyScriptPath;
  const parts = [`node "${script}"`, `--agent "${agentName}"`, `--event ${event}`];
  if (jsonStdout) parts.push("--json-stdout");
  return parts.join(" ");
}

/** Check if any candidate executable exists on PATH. */
export function findBinaryOnPath(binNames, envPath = process.env.PATH || "") {
  const dirs = envPath.split(path.delimiter).filter(Boolean);
  const isWin = process.platform === "win32";
  const pathExts = isWin
    ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM")
        .split(";")
        .filter(Boolean)
        .map((e) => e.toLowerCase())
    : [""];

  for (const dir of dirs) {
    for (const bin of binNames) {
      for (const ext of pathExts) {
        const candidate = path.join(dir, isWin && !bin.includes(".") ? `${bin}${ext}` : bin);
        try {
          if (fs.statSync(candidate).isFile()) return candidate;
        } catch {
          // Continue searching
        }
      }
    }
  }
  return null;
}

export function detectByBinaryOrDir(binaries, configDirPath, isConfiguredFn, envPath = process.env.PATH || "") {
  if (findBinaryOnPath(binaries, envPath)) return { detected: true, via: "binary" };
  if (fs.existsSync(configDirPath)) return { detected: true, via: "config" };
  if (isConfiguredFn()) return { detected: true, via: "hook" };
  return { detected: false, via: null };
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Refuse (rather than normalise by deletion) an event value cli-ping does not
 * understand: it must be absent or an array of objects, and a nested `hooks`
 * field must itself be an array of objects. Unknown extra fields are fine.
 */
export function assertHookList(filePath, eventName, list) {
  if (list === undefined) return;
  const refuse = (what) => {
    throw new Error(`${filePath}: hooks.${eventName} ${what}; cli-ping does not recognise this format and will not modify the file.`);
  };
  if (!Array.isArray(list)) refuse("is not a list");
  for (const entry of list) {
    if (!isPlainObject(entry)) refuse("contains an entry that is not an object");
    if (entry.hooks !== undefined && (!Array.isArray(entry.hooks) || !entry.hooks.every(isPlainObject))) {
      refuse("contains a group whose `hooks` is not a list of objects");
    }
  }
}

/** Remove cli-ping entries from a `{ hooks: { Event: [...] } }` object in place. */
function stripCliPingEntries(list) {
  const out = [];
  let changed = false;
  for (const entry of Array.isArray(list) ? list : []) {
    if (entry && typeof entry === "object" && Array.isArray(entry.hooks)) {
      const remaining = entry.hooks.filter((sub) => !isCliPingHookItem(sub));
      if (remaining.length !== entry.hooks.length) changed = true;
      if (remaining.length > 0) out.push({ ...entry, hooks: remaining });
    } else if (isCliPingHookItem(entry)) {
      changed = true;
    } else {
      out.push(entry);
    }
  }
  return { out, changed };
}

/**
 * Plan a non-destructive merge into Claude-style settings:
 * { hooks: { EventName: [ { matcher?, hooks: [{ type: "command", command }] } ] } }
 * `events` maps hook event -> { event, matcher?, timeout?, name? }.
 */
export function planNestedSettingsHooks(filePath, events, agentName, notifyScriptPath, { jsonStdout = false, drop = [] } = {}) {
  const before = readTextOrNull(filePath);
  const cfg = parseJsonObject(before, filePath);
  if (cfg.hooks !== undefined && (typeof cfg.hooks !== "object" || cfg.hooks === null || Array.isArray(cfg.hooks))) {
    throw new Error(`${filePath}: "hooks" must be an object; cli-ping will not modify it.`);
  }
  cfg.hooks = cfg.hooks || {};

  for (const hookEvent of [...Object.keys(events), ...drop]) assertHookList(filePath, hookEvent, cfg.hooks[hookEvent]);
  // `drop`: events cli-ping no longer registers here; only its own entries are removed.
  for (const hookEvent of drop) {
    if (cfg.hooks[hookEvent] === undefined) continue;
    const { out } = stripCliPingEntries(cfg.hooks[hookEvent]);
    if (out.length > 0) cfg.hooks[hookEvent] = out;
    else delete cfg.hooks[hookEvent];
  }
  for (const [hookEvent, spec] of Object.entries(events)) {
    const { out } = stripCliPingEntries(cfg.hooks[hookEvent]);
    const leaf = { type: "command", command: buildHookCommand(notifyScriptPath, agentName, spec.event, { jsonStdout }) };
    if (spec.name) leaf.name = spec.name;
    if (spec.timeout) leaf.timeout = spec.timeout;
    out.push(spec.matcher ? { matcher: spec.matcher, hooks: [leaf] } : { hooks: [leaf] });
    cfg.hooks[hookEvent] = out;
  }
  return { filePath, before, content: toJsonText(cfg) };
}

/**
 * Plan a merge into a flat `{ version: 1, hooks: { event: [entry, ...] } }` file
 * (Copilot CLI, Cursor). `buildEntry(spec)` returns the cli-ping entry.
 */
export function planFlatHooks(filePath, events, buildEntry, { cleanupEvents = [] } = {}) {
  const before = readTextOrNull(filePath);
  const cfg = parseJsonObject(before, filePath);
  if (cfg.version === undefined) cfg.version = 1;
  else if (cfg.version !== 1) throw new Error(`${filePath}: unsupported hooks file version ${JSON.stringify(cfg.version)}; cli-ping will not modify it.`);
  if (cfg.hooks !== undefined && (typeof cfg.hooks !== "object" || cfg.hooks === null || Array.isArray(cfg.hooks))) {
    throw new Error(`${filePath}: "hooks" must be an object; cli-ping will not modify it.`);
  }
  cfg.hooks = cfg.hooks || {};
  for (const ev of [...cleanupEvents, ...Object.keys(events)]) assertHookList(filePath, ev, cfg.hooks[ev]);
  for (const ev of [...cleanupEvents, ...Object.keys(events)]) {
    if (!Array.isArray(cfg.hooks[ev])) continue;
    const { out } = stripCliPingEntries(cfg.hooks[ev]);
    if (out.length) cfg.hooks[ev] = out;
    else delete cfg.hooks[ev];
  }
  for (const [hookEvent, spec] of Object.entries(events)) {
    cfg.hooks[hookEvent] = [...(cfg.hooks[hookEvent] || []), buildEntry(spec)];
  }
  return { filePath, before, content: toJsonText(cfg) };
}

export function hasNestedSettingsHooks(filePath, eventNames) {
  try {
    const cfg = readJsonSafe(filePath);
    if (!cfg.hooks || typeof cfg.hooks !== "object") return false;
    return eventNames.some((ev) => Array.isArray(cfg.hooks[ev]) && cfg.hooks[ev].some((item) => isCliPingHookItem(item)));
  } catch {
    return false;
  }
}

/** Plan removal of cli-ping hook entries; `deleteIfEmpty` removes a file that only held cli-ping hooks. */
export function planUnmergeNestedSettingsHooks(filePath, eventNames, { deleteIfEmpty = false } = {}) {
  const before = readTextOrNull(filePath);
  if (before === null) return { filePath, before, content: undefined };
  const cfg = parseJsonObject(before, filePath);
  if (!cfg.hooks || typeof cfg.hooks !== "object" || Array.isArray(cfg.hooks)) return { filePath, before, content: undefined };

  for (const ev of eventNames) assertHookList(filePath, ev, cfg.hooks[ev]);
  let changed = false;
  for (const ev of eventNames) {
    if (cfg.hooks[ev] === undefined) continue;
    const { out, changed: c } = stripCliPingEntries(cfg.hooks[ev]);
    changed ||= c;
    if (out.length > 0) cfg.hooks[ev] = out;
    else delete cfg.hooks[ev];
  }
  if (!changed) return { filePath, before, content: undefined };
  if (Object.keys(cfg.hooks).length === 0) {
    delete cfg.hooks;
    if (deleteIfEmpty && Object.keys(cfg).every((k) => k === "version")) return { filePath, before, content: null };
  }
  return { filePath, before, content: toJsonText(cfg) };
}

/** Plan writing a plugin file cli-ping owns; never overwrites a same-named file it does not manage. */
export function planManagedFile(filePath, content) {
  const before = readTextOrNull(filePath);
  if (before !== null && !before.includes(MANAGED_MARKER)) {
    throw new Error(`${filePath} exists and is not managed by cli-ping; refusing to overwrite it.`);
  }
  return { filePath, before, content };
}

export function planRemoveManagedFile(filePath) {
  const before = readTextOrNull(filePath);
  if (before === null || !before.includes(MANAGED_MARKER)) return { filePath, before, content: undefined };
  return { filePath, before, content: null };
}

export const asArray = (plans) => (Array.isArray(plans) ? plans : [plans]);

/**
 * Build a full adapter object from a small spec. Adapters only describe file
 * plans; writing, backup and rollback happen in fsutil.applyPlans.
 */
export function defineAdapter(spec) {
  const configDir = (home) => spec.configDir(getHomeDir(home));
  const adapter = {
    ...spec,
    configDirInfo(homeDir) {
      const home = getHomeDir(homeDir);
      const envVars = Array.isArray(spec.configDirEnv) ? spec.configDirEnv : spec.configDirEnv ? [spec.configDirEnv] : [];
      const envVar = envVars.find((name) => process.env[name]);
      return {
        path: configDir(home),
        source: envVar ? `$${envVar}` : "default",
      };
    },
    detectDetail(homeDir, envPath) {
      const home = getHomeDir(homeDir);
      return detectByBinaryOrDir(spec.binaries, configDir(home), () => adapter.isConfigured(home), envPath);
    },
    detect(homeDir, envPath) {
      return adapter.detectDetail(homeDir, envPath).detected;
    },
    install(homeDir, notifyScriptPath) {
      applyPlans(asArray(spec.planInstall(getHomeDir(homeDir), notifyScriptPath)));
      return spec.targetPath(getHomeDir(homeDir));
    },
    uninstall(homeDir) {
      return applyPlans(asArray(spec.planUninstall(getHomeDir(homeDir))), { backup: false }).length > 0;
    },
  };
  return adapter;
}
