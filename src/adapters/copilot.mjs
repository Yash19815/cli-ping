import fs from "node:fs";
import path from "node:path";
import {
  buildHookCommand,
  detectByBinaryOrDir,
  getHomeDir,
  isCliPingHookItem,
  readJsonSafe,
  writeJsonPretty,
} from "./shared.mjs";

const EVENTS = {
  userPromptSubmitted: "Start",
  sessionEnd: "Done",
};

function getTargetPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".copilot", "hooks", "cli-ping.json");
}

function isConfigured(homeDir) {
  const filePath = getTargetPath(homeDir);
  if (!fs.existsSync(filePath)) return false;
  try {
    const cfg = readJsonSafe(filePath);
    const hooks = cfg.hooks || {};
    return Object.keys(EVENTS).some(
      (k) => Array.isArray(hooks[k]) && hooks[k].some(isCliPingHookItem)
    );
  } catch {
    return false;
  }
}

export default {
  id: "copilot",
  name: "GitHub Copilot CLI",
  configDisplay: "~/.copilot/hooks/cli-ping.json",
  reloadHint: "Start a new `copilot` CLI session",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["copilot"],
      path.join(home, ".copilot"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["copilot"],
      path.join(home, ".copilot"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    const filePath = getTargetPath(homeDir);
    const cfg = readJsonSafe(filePath);
    if (typeof cfg.version !== "number") cfg.version = 1;
    if (!cfg.hooks || typeof cfg.hooks !== "object" || Array.isArray(cfg.hooks)) {
      cfg.hooks = {};
    }

    for (const [hookEvent, notifyEvent] of Object.entries(EVENTS)) {
      const existing = Array.isArray(cfg.hooks[hookEvent])
        ? cfg.hooks[hookEvent].filter((item) => !isCliPingHookItem(item))
        : [];
      existing.push({
        type: "command",
        bash: buildHookCommand(notifyScriptPath, this.name, notifyEvent, {
          jsonStdout: true,
          posixSlashes: true,
        }),
        powershell: buildHookCommand(notifyScriptPath, this.name, notifyEvent, {
          jsonStdout: true,
        }),
        timeoutSec: 10,
      });
      cfg.hooks[hookEvent] = existing;
    }

    writeJsonPretty(filePath, cfg);
    return filePath;
  },
  uninstall(homeDir) {
    const filePath = getTargetPath(homeDir);
    if (!fs.existsSync(filePath)) return false;
    const cfg = readJsonSafe(filePath);
    if (!cfg.hooks || typeof cfg.hooks !== "object") return false;

    let changed = false;
    for (const ev of Object.keys(EVENTS)) {
      if (!Array.isArray(cfg.hooks[ev])) continue;
      const remaining = cfg.hooks[ev].filter((item) => !isCliPingHookItem(item));
      if (remaining.length !== cfg.hooks[ev].length) changed = true;
      if (remaining.length > 0) cfg.hooks[ev] = remaining;
      else delete cfg.hooks[ev];
    }

    if (!changed) return false;
    if (Object.keys(cfg.hooks).length === 0) {
      fs.unlinkSync(filePath);
    } else {
      writeJsonPretty(filePath, cfg);
    }
    return true;
  },
};
