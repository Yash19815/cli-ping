// cli-ping hook runtime.
//
// This file is copied verbatim to ~/.cli-ping/notify.mjs by `cli-ping` setup and
// is executed by AI coding agents on lifecycle events. It must stay
// self-contained: Node.js built-ins only, no imports from the npm package, so
// the installed hook keeps working after the npm cache is cleared.
//
// Invariants:
//   - Never write to stdout, except the literal `{}` when --json-stdout is set
//     (some agents add plain stdout to the model context).
//   - Never throw out of main(); always exit 0 so the parent agent never fails.
//   - Never send prompt text, model output or file contents unless the user
//     chose privacy "detailed", and redact best-effort even then.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CONFIG_VERSION = 2;
// "end" (session over) only clears the session's state; it never notifies.
export const EVENT_KINDS = ["start", "done", "input", "error", "end"];
export const PRIVACY_MODES = ["minimal", "standard", "detailed"];
export const PRIORITIES = ["min", "low", "default", "high", "urgent"];

const STALE_STATE_MS = 24 * 60 * 60 * 1000;
const MAX_STATE_FILES = 500;
const MAX_DETAIL_LEN = 240;
const MAX_AGENT_LEN = 64;
const MAX_HISTORY = 1000;
// A state transition takes milliseconds; a lock this old belongs to a crashed hook.
const LOCK_STALE_MS = 10 * 1000;
const LOCK_WAIT_MS = 5 * 1000;

export const DEFAULTS = Object.freeze({
  privacy: "minimal",
  minSeconds: 10,
  includeProject: false,
  project: "",
  dedupSeconds: 10,
  timeoutMs: 5000,
  retries: 1,
  waitForBackgroundTasks: true,
  titleTemplate: "{agent}",
  events: { done: true, input: true, error: true },
  priorities: { done: "default", input: "high", error: "high" },
  quietHours: { enabled: false, start: "22:00", end: "07:00", allowUrgent: true },
  history: { enabled: false, maxEntries: 200 },
  perAgent: {},
});

// Display names used by the built-in adapters, mapped to stable ids.
const AGENT_IDS = {
  "claude code": "claude",
  "openai codex cli": "codex",
  "codex cli": "codex",
  "gemini cli": "gemini",
  "github copilot cli": "copilot",
  "cursor cli": "cursor",
  "qoder cli": "qoder",
  opencode: "opencode",
  "pi coding agent": "pi",
};

// Notification sub-types that do not need the user. Claude Code idle_prompt
// fires ~60 s after every finished turn, so it would duplicate "done".
export const IGNORED_NOTIFICATION_TYPES = new Set([
  "idle_prompt",
  "auth_success",
  "auth_storage_failure",
  "elicitation_complete",
  "elicitation_response",
  "agent_completed",
  "agent_idle",
  "shell_completed",
  "shell_detached_completed",
  "quota_auto_resume_fired",
  "quota_auto_resume_stale",
  "quota_auto_resume_disabled",
  "plugin_notification",
]);

const LABELS = {
  done: "Task finished",
  input: "Needs your input",
  error: "Stopped with an error",
};
const TAGS = { done: "white_check_mark", input: "warning", error: "x" };

// The installed copy lives at <base>/.cli-ping/notify.mjs. Hooks and plugins
// run it without CLI_PING_HOME in their environment, so it finds its own
// config next to itself.
const INSTALLED_BASE = (() => {
  try {
    const file = fileURLToPath(import.meta.url);
    return path.basename(file) === "notify.mjs" && path.basename(path.dirname(file)) === ".cli-ping" ? path.dirname(path.dirname(file)) : "";
  } catch {
    return "";
  }
})();

/** Folder that contains `.cli-ping`: CLI_PING_HOME, else the given home, else the OS home. */
export function resolveHomeDir(homeDir) {
  if (!homeDir && INSTALLED_BASE) return INSTALLED_BASE;
  return process.env.CLI_PING_HOME || homeDir || os.homedir();
}

export function getStateDir(homeDir) {
  return path.join(resolveHomeDir(homeDir), ".cli-ping", "state");
}

export function slugify(value, fallback = "agent") {
  const s = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return s || fallback;
}

export function agentIdFor(agentName) {
  const key = String(agentName || "").trim().toLowerCase();
  return AGENT_IDS[key] || slugify(key);
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isTime = (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const isBool = (v) => typeof v === "boolean";
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function pick(errors, name, value, valid, fallback) {
  if (value === undefined) return fallback;
  if (valid(value)) return value;
  errors.push(`${name}: invalid value ${JSON.stringify(value)}`);
  return fallback;
}

/**
 * Validate a parsed config object. Invalid optional fields fall back to
 * defaults and are reported in `errors`; a missing endpoint is `fatal`.
 */
export function normalizeConfig(raw) {
  const errors = [];
  if (!isObj(raw)) {
    return { config: null, errors: ["config root must be a JSON object"], fatal: true };
  }
  const c = { ...raw };
  if (raw.version !== undefined && (!Number.isInteger(raw.version) || raw.version > CONFIG_VERSION)) {
    errors.push(`version: unsupported value ${JSON.stringify(raw.version)}`);
  }
  // v1 used minDurationSec in some builds.
  const rawMin = raw.minSeconds ?? raw.minDurationSec;
  c.minSeconds = pick(errors, "minSeconds", rawMin, (v) => isInt(v, 0, 86400), DEFAULTS.minSeconds);
  c.privacy = pick(errors, "privacy", raw.privacy, (v) => PRIVACY_MODES.includes(v), DEFAULTS.privacy);
  c.includeProject = pick(errors, "includeProject", raw.includeProject, isBool, DEFAULTS.includeProject);
  c.project = pick(errors, "project", raw.project, (v) => typeof v === "string" && v.length <= 64, DEFAULTS.project);
  c.dedupSeconds = pick(errors, "dedupSeconds", raw.dedupSeconds, (v) => isInt(v, 0, 3600), DEFAULTS.dedupSeconds);
  c.timeoutMs = pick(errors, "timeoutMs", raw.timeoutMs, (v) => isInt(v, 500, 15000), DEFAULTS.timeoutMs);
  c.retries = pick(errors, "retries", raw.retries, (v) => isInt(v, 0, 2), DEFAULTS.retries);
  c.waitForBackgroundTasks = pick(errors, "waitForBackgroundTasks", raw.waitForBackgroundTasks, isBool, DEFAULTS.waitForBackgroundTasks);
  c.titleTemplate = pick(
    errors,
    "titleTemplate",
    raw.titleTemplate,
    (v) => typeof v === "string" && v.length > 0 && v.length <= 100,
    DEFAULTS.titleTemplate
  );

  const events = isObj(raw.events) ? raw.events : {};
  c.events = {};
  for (const k of ["done", "input", "error"]) {
    c.events[k] = pick(errors, `events.${k}`, events[k], isBool, DEFAULTS.events[k]);
  }
  const prios = isObj(raw.priorities) ? raw.priorities : {};
  c.priorities = {};
  for (const k of ["done", "input", "error"]) {
    c.priorities[k] = pick(errors, `priorities.${k}`, prios[k], (v) => PRIORITIES.includes(v), DEFAULTS.priorities[k]);
  }
  const qh = isObj(raw.quietHours) ? raw.quietHours : {};
  c.quietHours = {
    enabled: pick(errors, "quietHours.enabled", qh.enabled, isBool, DEFAULTS.quietHours.enabled),
    start: pick(errors, "quietHours.start", qh.start, isTime, DEFAULTS.quietHours.start),
    end: pick(errors, "quietHours.end", qh.end, isTime, DEFAULTS.quietHours.end),
    allowUrgent: pick(errors, "quietHours.allowUrgent", qh.allowUrgent, isBool, DEFAULTS.quietHours.allowUrgent),
  };
  const hist = isObj(raw.history) ? raw.history : {};
  c.history = {
    enabled: pick(errors, "history.enabled", hist.enabled, isBool, DEFAULTS.history.enabled),
    maxEntries: pick(errors, "history.maxEntries", hist.maxEntries, (v) => isInt(v, 1, MAX_HISTORY), DEFAULTS.history.maxEntries),
  };
  c.perAgent = {};
  if (raw.perAgent !== undefined && !isObj(raw.perAgent)) errors.push("perAgent: must be an object");
  for (const [id, o] of Object.entries(isObj(raw.perAgent) ? raw.perAgent : {})) {
    if (!isObj(o)) {
      errors.push(`perAgent.${id}: must be an object`);
      continue;
    }
    const ev = isObj(o.events) ? o.events : {};
    const entry = {};
    if (o.enabled !== undefined) entry.enabled = pick(errors, `perAgent.${id}.enabled`, o.enabled, isBool, true);
    if (o.minSeconds !== undefined) entry.minSeconds = pick(errors, `perAgent.${id}.minSeconds`, o.minSeconds, (v) => isInt(v, 0, 86400), c.minSeconds);
    const evOut = {};
    for (const k of ["done", "input", "error"]) {
      if (ev[k] !== undefined) evOut[k] = pick(errors, `perAgent.${id}.events.${k}`, ev[k], isBool, true);
    }
    if (Object.keys(evOut).length) entry.events = evOut;
    c.perAgent[id] = entry;
  }

  if (typeof raw.authToken !== "undefined" && typeof raw.authToken !== "string") {
    errors.push("authToken: must be a string");
    delete c.authToken;
  }
  c.endpoint = resolveEndpoint(raw);
  let fatal = false;
  if (!c.endpoint) {
    errors.push("endpoint: missing or not an http(s) URL");
    fatal = true;
  }
  delete c.minDurationSec;
  return { config: c, errors, fatal };
}

export function resolveEndpoint(raw) {
  const candidate =
    (typeof raw.endpoint === "string" && raw.endpoint) ||
    (typeof raw.serverUrl === "string" && typeof raw.topic === "string" && raw.topic
      ? `${raw.serverUrl.replace(/\/+$/, "")}/${raw.topic}`
      : "");
  // A query string or fragment is never part of an ntfy topic URL (`?` alone leaves URL.search empty).
  if (!candidate || /[?#]/.test(candidate)) return "";
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (u.username || u.password) return "";
    return u.href;
  } catch {
    return "";
  }
}

export function getConfigPath(homeDir) {
  return path.join(resolveHomeDir(homeDir), ".cli-ping", "config.json");
}

/** Read config.json. Returns null when absent; throws on unreadable/invalid JSON. */
export function loadConfig(homeDir) {
  const configPath = getConfigPath(homeDir);
  let raw;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
  return JSON.parse(raw.replace(/^﻿/, ""));
}

// ---------------------------------------------------------------------------
// Redaction (best effort, never complete)
// ---------------------------------------------------------------------------

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b(authorization|proxy-authorization)\s*[:=]\s*[^\n]+/gi,
  /\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bbasic\s+[A-Za-z0-9+/=]{12,}/gi,
  /\b(?:sk-ant-|sk-proj-|sk-)[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\btk_[A-Za-z0-9]{20,}/g,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/gi,
  /\b([A-Za-z0-9_]*(?:api[_-]?key|secret|token|passw(?:or)?d|pwd|credential)[A-Za-z0-9_]*)(\s*["']?\s*[:=]\s*)["']?[^\s"',;]{4,}/gi,
];

/** Best-effort removal of common secret formats from free text. */
export function redactSecrets(text) {
  let out = String(text ?? "");
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (match, name, sep) =>
      typeof name === "string" && typeof sep === "string" && re === SECRET_PATTERNS[SECRET_PATTERNS.length - 1]
        ? `${name}${sep}[REDACTED]`
        : "[REDACTED]"
    );
  }
  return out;
}

function truncate(text, max = MAX_DETAIL_LEN) {
  const normalized = String(text).replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max - 3)}...` : normalized;
}

// ---------------------------------------------------------------------------
// Event normalisation
// ---------------------------------------------------------------------------

const scalar = (v) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "";

export function extractSessionId(data) {
  if (!isObj(data)) return "";
  for (const k of ["session_id", "sessionId", "sessionID", "conversation_id", "thread-id", "thread_id"]) {
    if (scalar(data[k])) return String(data[k]).slice(0, 256);
  }
  return "";
}

/** Text the agent attached to the event; only ever used in "detailed" mode. */
export function extractDetail(data) {
  if (!isObj(data)) return "";
  const v =
    data.message ||
    data.last_assistant_message ||
    data["last-assistant-message"] ||
    data.prompt_response ||
    data.summary ||
    data.title ||
    (isObj(data.error) ? data.error.message : data.error_details) ||
    "";
  return typeof v === "string" ? v : "";
}

/**
 * Map an agent event + payload to a normalised kind, or a skip reason.
 * @returns {{kind: string, skip?: string, sessionId: string, subtype: string}}
 */
export function normalizeEvent(event, data) {
  let kind = String(event || "").trim().toLowerCase();
  const d = isObj(data) ? data : {};
  const sessionId = extractSessionId(d);
  let subtype = "";
  if (!EVENT_KINDS.includes(kind)) return { kind, skip: "unsupported_event", sessionId, subtype };

  if (kind === "input") {
    const t = typeof d.notification_type === "string" ? d.notification_type : "";
    subtype = /^[A-Za-z0-9_-]{1,48}$/.test(t) ? t : "";
    if (IGNORED_NOTIFICATION_TYPES.has(t)) return { kind, skip: "ignored_notification_type", sessionId, subtype };
  }
  if (kind === "done" && typeof d.status === "string") {
    // Cursor `stop` payload.
    if (d.status === "aborted") return { kind, skip: "aborted", sessionId, subtype };
    if (d.status === "error") kind = "error";
  }
  if (kind === "error") {
    if (d.recoverable === true) return { kind, skip: "recoverable_error", sessionId, subtype };
    const e = typeof d.error === "string" ? d.error : isObj(d.error) && typeof d.error.name === "string" ? d.error.name : "";
    subtype = /^[A-Za-z0-9_-]{1,48}$/.test(e) ? e : "";
  }
  return { kind, sessionId, subtype };
}

// ---------------------------------------------------------------------------
// Session state (bounded, collision-free)
// ---------------------------------------------------------------------------

export function sessionKey(agentId, sessionId) {
  if (!sessionId) return `${agentId}-default`;
  const h = crypto.createHash("sha256").update(`${agentId}\0${sessionId}`).digest("hex").slice(0, 16);
  return `${agentId}-${h}`;
}

function writeFileAtomic(file, content) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function pruneState(stateDir, nowMs) {
  let entries;
  try {
    entries = fs.readdirSync(stateDir, { withFileTypes: true }).filter((e) => e.isFile());
  } catch {
    return 0;
  }
  const files = [];
  for (const e of entries) {
    if (e.name === "status.json" || e.name === "history.jsonl") continue;
    const full = path.join(stateDir, e.name);
    try {
      files.push({ full, mtime: fs.statSync(full).mtimeMs });
    } catch {
      // Raced with another process.
    }
  }
  files.sort((a, b) => a.mtime - b.mtime);
  // Running turns and in-flight sends are removed only once stale, never to cap the count.
  const active = (f) => /\.(timer|inflight|hold|lock)$/.test(f.full);
  let removed = 0;
  files.forEach((f, i) => {
    if (nowMs - f.mtime > STALE_STATE_MS || (i < files.length - MAX_STATE_FILES && !active(f))) {
      try {
        fs.unlinkSync(f.full);
        removed += 1;
      } catch {
        // Already gone.
      }
    }
  });
  return removed;
}

function readMs(file) {
  try {
    const v = Number(fs.readFileSync(file, "utf8").trim());
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Atomically end the running turn: the timer moves to `lastFile`, so a repeated
 * completion of the same turn still knows when it started. Returns start ms or null.
 */
function claimTimer(timerFile, lastFile) {
  try {
    fs.renameSync(timerFile, lastFile);
  } catch {
    return null;
  }
  return readMs(lastFile);
}

/**
 * End the running turn when its event happens, for a sender that runs later:
 * the next turn may already have started by then. Pass the result to that
 * sender as `turn_started_ms`.
 */
export function endTurn(agent, payload, homeDir) {
  const base = path.join(getStateDir(homeDir), sessionKey(agentIdFor(sanitizeAgentName(agent)), extractSessionId(payload)));
  return claimTimer(`${base}.timer`, `${base}.last`) ?? readMs(`${base}.last`);
}

// ---------------------------------------------------------------------------
// Claude Code background waits (issue #10)
// ---------------------------------------------------------------------------
// A Stop whose `background_tasks` lists work means the session is paused until
// that work wakes it; empty means done (https://code.claude.com/docs/en/hooks).
// Such a Stop is held: the logical task keeps its start and ends only at a Stop
// that reports nothing in flight (or carries no metadata, as older versions).
// Nothing is inferred from elapsed time or unchanged task ids: the metadata
// cannot tell a long build from a server, so neither is declared finished.

/**
 * Whether a Stop says Claude will wake itself: background work in flight or a
 * one-shot scheduled wakeup. Null when the metadata is missing (older Claude Code).
 */
export function backgroundPending(data) {
  if (!isObj(data) || !Array.isArray(data.background_tasks)) return null;
  if (data.background_tasks.length > 0) return true;
  return Array.isArray(data.session_crons) && data.session_crons.some((c) => isObj(c) && c.recurring === false);
}

function readJson(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** End a held task at its original start: later repeats of this completion see the same turn. */
function closeHold(hold, holdFile, timerFile, lastFile) {
  const start = Number.isFinite(hold.start) ? hold.start : null;
  try {
    fs.rmSync(holdFile, { force: true });
    fs.rmSync(timerFile, { force: true });
    if (start !== null) writeFileAtomic(lastFile, String(start));
  } catch {
    // State is best effort.
  }
  return start;
}

const pauseBriefly = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);

/**
 * Run `fn` holding the session's lock, so the read-check-write of one hook
 * process never interleaves with another's. Never blocks the agent: a lock
 * that cannot be had in time, or a state dir that cannot hold one, runs `fn` unlocked.
 */
export function withSessionLock(lockFile, fn, { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS, now = Date.now, pause = pauseBriefly } = {}) {
  const deadline = now() + waitMs;
  let owned = false;
  while (!owned) {
    try {
      fs.writeFileSync(lockFile, String(process.pid), { flag: "wx", mode: 0o600 });
      owned = true;
    } catch (err) {
      if (err.code !== "EEXIST") break;
      let stale = false;
      try {
        stale = now() - fs.statSync(lockFile).mtimeMs > staleMs;
      } catch {
        // Released meanwhile: retry.
      }
      if (stale) {
        // shortcut: two hooks taking over the same crashed lock at once can both win; needs a crash plus a race within ms.
        try {
          fs.rmSync(lockFile, { force: true });
        } catch {
          break;
        }
        continue;
      }
      if (now() >= deadline) break;
      pause();
    }
  }
  try {
    return fn();
  } finally {
    if (owned) fs.rmSync(lockFile, { force: true });
  }
}

// Upstream ids that tell one request or turn from another (any agent).
const REQUEST_ID_KEYS = ["request_id", "tool_use_id", "permission_id", "approval_id", "call_id", "turn_id", "turn-id"];

/**
 * Identity of one notification: the same agent session, event kind, upstream
 * request/turn ids, input details and turn start. Null (no dedup) without a
 * session id, since unrelated sessions would otherwise share it.
 */
export function eventIdentity(ev, data, turnStart) {
  if (!ev.sessionId) return null;
  const d = isObj(data) ? data : {};
  const parts = [ev.kind, turnStart ?? ""];
  for (const k of REQUEST_ID_KEYS) parts.push(scalar(d[k]) ? String(d[k]) : "");
  if (ev.kind === "input") {
    for (const k of ["notification_type", "message", "title", "tool_name"]) parts.push(typeof d[k] === "string" ? d[k] : "");
    parts.push(d.tool_input === undefined ? "" : JSON.stringify(d.tool_input));
  }
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

/** True when `marker` records a decision for this identity within the window. */
function decidedRecently(marker, nowMs, windowMs) {
  const at = readMs(marker);
  // Either direction: a concurrent sender can hold a slightly later clock reading.
  return at !== null && Math.abs(nowMs - at) < windowMs;
}

/** Exclusive in-flight claim; a claim older than `staleMs` is taken over. */
function claimInflight(file, nowMs, staleMs) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      fs.writeFileSync(file, String(nowMs), { flag: "wx", mode: 0o600 });
      return true;
    } catch (err) {
      if (err.code !== "EEXIST") return true; // state dir unusable: deliver rather than drop
      try {
        // Empty means another sender created it and has not written the time yet.
        const at = readMs(file) || fs.statSync(file).mtimeMs;
        if (Math.abs(nowMs - at) < staleMs) return false;
        fs.unlinkSync(file);
      } catch {
        // Another process took it over.
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

function minutesOf(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Quiet hours in local time; windows may cross midnight. start === end means never. */
export function isQuietTime(date, quietHours) {
  if (!quietHours?.enabled) return false;
  const start = minutesOf(quietHours.start);
  const end = minutesOf(quietHours.end);
  if (start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  return start < end ? now >= start && now < end : now >= start || now < end;
}

export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function projectLabel(config, data) {
  if (config.project) return config.project;
  if (!config.includeProject || config.privacy === "minimal") return "";
  const cwd = isObj(data) && typeof data.cwd === "string" ? data.cwd : process.cwd();
  return path.basename(cwd).slice(0, 64);
}

/** Build title/body for the configured privacy mode. Pure function. */
export function buildMessage({ config, agent, kind, subtype, durationMs, data }) {
  const label = LABELS[kind];
  const project = projectLabel(config, data);
  const parts = [label];
  if (config.privacy !== "minimal") {
    if (subtype) parts.push(`(${subtype.replace(/_/g, " ")})`);
    if (Number.isFinite(durationMs)) parts.push(`after ${formatDuration(durationMs)}`);
  }
  let body = parts.join(" ");
  if (project) body += ` in ${project}`;
  if (config.privacy === "detailed") {
    const detail = truncate(redactSecrets(extractDetail(data)));
    if (detail) body += `\n${detail}`;
  }
  const title = config.titleTemplate
    .replace(/\{agent\}/g, agent)
    .replace(/\{event\}/g, label)
    .replace(/\{project\}/g, project)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return { title: title || agent, body };
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

/** RFC 2047-encode header values that are not printable ASCII (supported by ntfy). */
export function encodeHeader(value) {
  const v = String(value).replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

class DeliveryError extends Error {
  constructor(category, message, status) {
    super(message);
    this.category = category;
    this.status = status;
  }
}

/**
 * POST to ntfy with a total time budget and bounded retries (429, 5xx, network).
 * Redirects are refused so credentials are never replayed to another host.
 */
/** Retry-After (RFC 9110 §10.2.3): delta-seconds or an HTTP-date; ms to wait, 0 for a past date, null if invalid. */
export function parseRetryAfter(value, nowMs) {
  const v = typeof value === "string" ? value.trim() : "";
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  if (!/[A-Za-z]/.test(v)) return null;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : null;
}

export async function sendNtfy({
  endpoint,
  title,
  body,
  priority = "default",
  tags = "",
  authToken = "",
  timeoutMs = DEFAULTS.timeoutMs,
  retries = DEFAULTS.retries,
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  const headers = { Title: encodeHeader(title), Priority: priority };
  if (tags) headers.Tags = tags;
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 50) break;
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(remaining),
      });
    } catch (err) {
      const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
      const code = err?.cause?.code || "";
      lastErr = new DeliveryError(timedOut ? "timeout" : "network", timedOut ? "request timed out" : `network error (${code || err?.name || "unknown"})`); // never err.message: it can contain the URL (topic)
      // Retry only transient socket errors. No cause code means the request itself was rejected (bad port, invalid
      // URL); nothing listening or no such host will not change within the retry window either.
      if (timedOut || !code || code === "ECONNREFUSED" || code === "ENOTFOUND" || attempt === retries) break;
      await sleep(Math.min(300, Math.max(0, deadline - Date.now() - 50)));
      continue;
    }
    if (res.ok) return { attempts: attempt + 1, status: res.status };
    const status = res.status;
    if (status === 401 || status === 403) throw new DeliveryError("auth", `HTTP ${status}: authentication rejected`, status);
    if (status >= 300 && status < 400) throw new DeliveryError("http", `HTTP ${status}: redirect refused`, status);
    lastErr = new DeliveryError(status === 429 ? "rate_limited" : "http", `HTTP ${status}`, status);
    if ((status !== 429 && status < 500) || attempt === retries) break;
    const wait = parseRetryAfter(res.headers?.get?.("retry-after"), Date.now()) ?? 500;
    if (wait > deadline - Date.now() - 100) break;
    await sleep(wait);
  }
  throw lastErr || new DeliveryError("timeout", "request timed out");
}

// ---------------------------------------------------------------------------
// Diagnostics (no secrets: no endpoint, topic, token or message text)
// ---------------------------------------------------------------------------

function recordStatus(stateDir, update) {
  const file = path.join(stateDir, "status.json");
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    current = {};
  }
  try {
    writeFileAtomic(file, `${JSON.stringify({ ...current, ...update })}\n`);
  } catch {
    // Diagnostics are best effort.
  }
}

export function appendHistory(stateDir, entry, maxEntries) {
  const file = path.join(stateDir, "history.jsonl");
  try {
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    if (lines.length > maxEntries) writeFileAtomic(file, `${lines.slice(-maxEntries).join("\n")}\n`);
  } catch {
    // History is best effort.
  }
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function sanitizeAgentName(agent) {
  const cleaned = String(agent ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_AGENT_LEN);
  return cleaned || "AI Agent";
}

/**
 * Handle one agent event. Never throws for expected conditions; returns
 * { sent, skipped, reason, ... }. Network errors are returned as reason "delivery_failed".
 */
export async function notifyEvent({
  agent = "AI Agent",
  event = "done",
  payload = null,
  homeDir = undefined,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
  now = new Date(nowMs),
  sleep,
} = {}) {
  const home = resolveHomeDir(homeDir);
  const agentName = sanitizeAgentName(agent);
  const agentId = agentIdFor(agentName);
  const data = typeof payload === "string" ? safeJsonParse(payload) : payload;
  const stateDir = getStateDir(home);
  const done = (result, extra = {}) => ({ sent: false, skipped: true, ...result, ...extra });

  let raw;
  try {
    raw = loadConfig(home);
  } catch {
    return done({ reason: "invalid_config" });
  }
  if (!raw) return done({ reason: "missing_config" });
  const { config, fatal } = normalizeConfig(raw);
  if (fatal) return done({ reason: "missing_endpoint" });

  const ev = normalizeEvent(event, data);
  if (ev.skip) return done({ reason: ev.skip });

  try {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  } catch {
    // Fall through: timers/dedup simply won't work.
  }
  pruneState(stateDir, nowMs);
  const key = sessionKey(agentId, ev.sessionId);
  const timerFile = path.join(stateDir, `${key}.timer`);
  const lastFile = path.join(stateDir, `${key}.last`);
  const agentPrefs = config.perAgent[agentId] || {};
  const finish = (result) => {
    if (config.history.enabled) {
      appendHistory(
        stateDir,
        { ts: new Date(nowMs).toISOString(), agent: agentId, event: ev.kind, sent: !!result.sent, reason: result.reason || "sent" },
        config.history.maxEntries
      );
    }
    return result;
  };

  // Claude background waits need a session id: state is per session.
  const holdFile = agentId === "claude" && ev.sessionId ? path.join(stateDir, `${key}.hold`) : "";

  // One hook process at a time per session reads and changes its state.
  const state = withSessionLock(path.join(stateDir, `${key}.lock`), () => {
    if (ev.kind === "end") {
      // The session is over (exit, /clear, /resume): its work, held or running, ends unannounced.
      for (const f of [holdFile, timerFile]) if (f) fs.rmSync(f, { force: true });
      return { early: { reason: "session_ended" } };
    }
    if (ev.kind === "start") {
      // During a hold the held task keeps its start; this timer covers only the new turn.
      try {
        const keep = isObj(data) && data.preserve_existing && fs.existsSync(timerFile);
        if (!keep) writeFileAtomic(timerFile, String(nowMs));
      } catch {
        // Timer is optional.
      }
      return { early: { reason: "timer_started", key } };
    }
    if (ev.kind === "input") return { turnStart: readMs(timerFile) ?? readMs(lastFile) };

    const hold = holdFile ? readJson(holdFile) : null;
    if (ev.kind === "done" && holdFile && config.waitForBackgroundTasks && backgroundPending(data) === true) {
      try {
        const start = hold ? hold.start : readMs(timerFile);
        writeFileAtomic(holdFile, JSON.stringify({ start: Number.isFinite(start) ? start : null, at: nowMs }));
        return { early: { reason: "background_wait" } };
      } catch {
        // Cannot hold without state: notify now, as v2.0.0 did.
      }
    }
    // Completion ends the turn; a repeated completion uses the ended turn's start.
    // `turn_started_ms` present (even null): the caller already ended the turn, see endTurn().
    if (isObj(data) && "turn_started_ms" in data) return { turnStart: Number.isFinite(data.turn_started_ms) ? data.turn_started_ms : null };
    if (hold) return { turnStart: closeHold(hold, holdFile, timerFile, lastFile) }; // also on a failure or missing metadata
    return { turnStart: claimTimer(timerFile, lastFile) ?? readMs(lastFile) };
  });
  if (state.early) return state.early.reason === "timer_started" ? { sent: false, skipped: false, ...state.early } : finish(done(state.early));
  const { turnStart } = state;
  const endMs = nowMs;
  let durationMs;
  if (ev.kind !== "input" && turnStart !== null && endMs >= turnStart) durationMs = endMs - turnStart;

  const dedupMs = config.dedupSeconds * 1000;
  const id = dedupMs > 0 ? eventIdentity(ev, data, turnStart) : null;
  const sentFile = id && path.join(stateDir, `${key}.${id}.sent`);
  const inflightFile = id && path.join(stateDir, `${key}.${id}.inflight`);
  const decide = () => {
    try {
      if (sentFile) writeFileAtomic(sentFile, String(nowMs));
    } catch {
      // Dedup is best effort.
    }
  };

  if (agentPrefs.enabled === false) return finish(done({ reason: "agent_disabled" }));
  const eventEnabled = agentPrefs.events?.[ev.kind] ?? config.events[ev.kind];
  if (!eventEnabled) return finish(done({ reason: "event_disabled" }));

  if (sentFile && decidedRecently(sentFile, nowMs, dedupMs)) return finish(done({ reason: "duplicate" }));
  const minSeconds = agentPrefs.minSeconds ?? config.minSeconds;
  if (ev.kind === "done" && minSeconds > 0 && durationMs !== undefined && durationMs < minSeconds * 1000) {
    decide(); // a repeat of this completion stays filtered
    return finish(done({ reason: "below_min_duration" }));
  }
  if (isQuietTime(now, config.quietHours) && !(ev.kind === "input" && config.quietHours.allowUrgent)) {
    return finish(done({ reason: "quiet_hours" }));
  }
  if (inflightFile && !claimInflight(inflightFile, nowMs, config.timeoutMs + 5000)) {
    return finish(done({ reason: "duplicate" }));
  }

  const { title, body } = buildMessage({ config, agent: agentName, kind: ev.kind, subtype: ev.subtype, durationMs, data });
  try {
    const res = await sendNtfy({
      endpoint: config.endpoint,
      title,
      body,
      priority: config.priorities[ev.kind],
      tags: TAGS[ev.kind],
      authToken: typeof config.authToken === "string" ? config.authToken : "",
      timeoutMs: config.timeoutMs,
      retries: config.retries,
      fetchImpl,
      ...(sleep ? { sleep } : {}),
    });
    decide();
    recordStatus(stateDir, { lastSuccess: new Date(nowMs).toISOString(), lastSuccessAgent: agentId });
    return finish({ sent: true, skipped: false, title, body, attempts: res.attempts });
  } catch (err) {
    recordStatus(stateDir, {
      lastError: {
        at: new Date(nowMs).toISOString(),
        agent: agentId,
        category: err?.category || "unknown",
        status: err?.status,
        message: err?.category ? err.message : "unexpected error",
      },
    });
    return finish({ sent: false, skipped: false, reason: "delivery_failed", category: err?.category || "unknown" });
  } finally {
    if (inflightFile) fs.rmSync(inflightFile, { force: true }); // a failed send can be retried
  }
}

export function safeJsonParse(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.replace(/^﻿/, "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function parseCliArgs(argv) {
  const result = { agent: "AI Agent", event: "done", payload: "", jsonStdout: false, detach: false, session: "", message: "" };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => (i + 1 < argv.length ? argv[++i] : "");
    if (arg === "--agent") result.agent = next();
    else if (arg === "--event") result.event = next();
    else if (arg === "--payload") result.payload = next();
    // Used by the OpenCode plugin: the payload stays out of the command line.
    else if (arg === "--payload-env") result.payload = process.env.CLI_PING_PAYLOAD || "";
    else if (arg === "--session") result.session = next();
    else if (arg === "--message") result.message = next();
    else if (arg === "--json-stdout") result.jsonStdout = true;
    else if (arg === "--detach") result.detach = true;
    else if (!arg.startsWith("-")) positional.push(arg);
  }
  // Codex `notify` passes the JSON payload as the last positional argument.
  if (!result.payload && positional.length > 0) result.payload = positional[positional.length - 1];
  return result;
}

/** Merge explicit --session/--message flags into the payload (generic integrations). */
export function buildPayload(args, stdinText) {
  let data = safeJsonParse(args.payload || stdinText);
  if (!isObj(data)) data = {};
  if (args.session) data = { ...data, session_id: String(args.session).slice(0, 256) };
  if (args.message) data = { ...data, message: String(args.message).slice(0, 4096) };
  return data;
}

async function readStdinSafe(timeoutMs = 1000, maxBytes = 1024 * 1024) {
  if (process.stdin.isTTY) return "";
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeListener("data", onData);
      process.stdin.pause();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > maxBytes) return finish();
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    };
    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();
    process.stdin.on("data", onData);
    process.stdin.once("end", finish);
    process.stdin.once("error", finish);
    process.stdin.resume();
  });
}

/**
 * Run this script again outside the caller's process tree. "opencode run" (V2)
 * kills its tree on exit, detached children included; once this process has
 * exited, its own child is no longer part of that tree. False if not started.
 */
function respawnDetached(argv) {
  try {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv.filter((a) => a !== "--detach")], { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return Boolean(child.pid);
  } catch {
    return false;
  }
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.detach && respawnDetached(argv)) return;
  try {
    const stdinText = args.payload ? "" : await readStdinSafe();
    const result = await notifyEvent({ agent: args.agent, event: args.event, payload: buildPayload(args, stdinText) });
    if (process.env.CLI_PING_DEBUG === "1") process.stderr.write(`cli-ping: ${result.sent ? "sent" : result.reason}\n`);
  } catch {
    // Never break the parent AI CLI.
  } finally {
    if (args.jsonStdout) process.stdout.write("{}\n");
  }
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  await main();
}
