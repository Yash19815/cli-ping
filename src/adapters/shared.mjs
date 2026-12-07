import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function getHomeDir(homeDir) {
  return homeDir || process.env.CLI_PING_HOME || os.homedir();
}

export function getNotifyScriptPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".cli-ping", "notify.mjs");
}

export function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Root JSON value must be an object");
    }
    return parsed;
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${err.message}`);
  }
}

export function writeJsonPretty(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function isCliPingCommand(str) {
  if (typeof str !== "string") return false;
  return (
    (str.includes(".cli-ping") && str.includes("notify.mjs")) ||
    str.startsWith("cli-ping-")
  );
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
  if (Array.isArray(item.hooks)) {
    return item.hooks.some((sub) => isCliPingHookItem(sub));
  }
  return false;
}

export function buildHookCommand(
  notifyScriptPath,
  agentName,
  event,
  { jsonStdout = false, posixSlashes = false } = {}
) {
  const script = posixSlashes
    ? notifyScriptPath.replace(/\\/g, "/")
    : notifyScriptPath;
  const parts = [
    `node "${script}"`,
    `--agent "${agentName}"`,
    `--event ${event}`,
  ];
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
        const candidate = path.join(
          dir,
          isWin && !bin.includes(".") ? `${bin}${ext}` : bin
        );
        try {
          const stat = fs.statSync(candidate);
          if (stat.isFile()) {
            return candidate;
          }
        } catch {
          // Continue searching
        }
      }
    }
  }
  return null;
}

export function detectByBinaryOrDir(
  binaries,
  configDirPath,
  isConfiguredFn,
  envPath = process.env.PATH || ""
) {
  const binPath = findBinaryOnPath(binaries, envPath);
  if (binPath) return { detected: true, via: "binary" };
  if (fs.existsSync(configDirPath)) return { detected: true, via: "config" };
  if (isConfiguredFn()) return { detected: true, via: "hook" };
  return { detected: false, via: null };
}

/**
 * Shared non-destructive merger for Claude-style `settings.json`:
 * { hooks: { EventName: [ { hooks: [{ type: "command", command }] } ] } }
 */
export function mergeNestedSettingsHooks(
  filePath,
  eventMap,
  agentName,
  notifyScriptPath,
  { includeMatcher = false, jsonStdout = false } = {}
) {
  const cfg = readJsonSafe(filePath);
  if (!cfg.hooks || typeof cfg.hooks !== "object" || Array.isArray(cfg.hooks)) {
    cfg.hooks = {};
  }

  for (const [hookEvent, notifyEvent] of Object.entries(eventMap)) {
    const existing = Array.isArray(cfg.hooks[hookEvent])
      ? cfg.hooks[hookEvent]
      : [];

    const preserved = [];
    for (const entry of existing) {
      if (!entry || typeof entry !== "object") continue;
      if (Array.isArray(entry.hooks)) {
        const remainingSub = entry.hooks.filter((sub) => !isCliPingHookItem(sub));
        if (remainingSub.length > 0) {
          preserved.push({ ...entry, hooks: remainingSub });
        }
      } else if (!isCliPingHookItem(entry)) {
        preserved.push(entry);
      }
    }

    const command = buildHookCommand(notifyScriptPath, agentName, notifyEvent, {
      jsonStdout,
    });
    const leaf = includeMatcher
      ? {
          name: `cli-ping-${notifyEvent.toLowerCase()}`,
          type: "command",
          command,
        }
      : {
          type: "command",
          command,
        };
    const wrapper = includeMatcher
      ? { matcher: "*", hooks: [leaf] }
      : { hooks: [leaf] };

    preserved.push(wrapper);
    cfg.hooks[hookEvent] = preserved;
  }

  writeJsonPretty(filePath, cfg);
  return filePath;
}

export function hasNestedSettingsHooks(filePath, eventNames) {
  if (!fs.existsSync(filePath)) return false;
  try {
    const cfg = readJsonSafe(filePath);
    if (!cfg.hooks || typeof cfg.hooks !== "object") return false;
    return eventNames.some((ev) => {
      const arr = cfg.hooks[ev];
      return Array.isArray(arr) && arr.some((item) => isCliPingHookItem(item));
    });
  } catch {
    return false;
  }
}

export function unmergeNestedSettingsHooks(filePath, eventNames) {
  if (!fs.existsSync(filePath)) return false;
  const cfg = readJsonSafe(filePath);
  if (!cfg.hooks || typeof cfg.hooks !== "object") return false;

  let changed = false;
  for (const ev of eventNames) {
    if (!Array.isArray(cfg.hooks[ev])) continue;
    const next = [];
    for (const entry of cfg.hooks[ev]) {
      if (entry && Array.isArray(entry.hooks)) {
        const remainingSub = entry.hooks.filter((sub) => !isCliPingHookItem(sub));
        if (remainingSub.length !== entry.hooks.length) changed = true;
        if (remainingSub.length > 0) {
          next.push({ ...entry, hooks: remainingSub });
        }
      } else if (isCliPingHookItem(entry)) {
        changed = true;
      } else {
        next.push(entry);
      }
    }
    if (next.length > 0) {
      cfg.hooks[ev] = next;
    } else {
      delete cfg.hooks[ev];
    }
  }

  if (!changed) return false;
  if (Object.keys(cfg.hooks).length === 0) {
    delete cfg.hooks;
  }
  writeJsonPretty(filePath, cfg);
  return true;
}
