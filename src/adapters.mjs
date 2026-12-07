import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import {
  hasCodexCliPingNotify,
  mergeCodexToml,
  unmergeCodexToml,
} from "./toml.mjs";

export function getHomeDir(homeDir) {
  return homeDir || process.env.CLI_PING_HOME || os.homedir();
}

export function getNotifyScriptPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".cli-ping", "notify.mjs");
}

function readJsonSafe(filePath) {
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

function writeJsonPretty(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function isCliPingCommand(str) {
  if (typeof str !== "string") return false;
  return (
    (str.includes(".cli-ping") && str.includes("notify.mjs")) ||
    str.startsWith("cli-ping-")
  );
}

function isCliPingHookItem(item) {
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

function buildHookCommand(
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

/** Check if any of the candidate executables exists on PATH. */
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

/**
 * Shared non-destructive merger for Claude-style `settings.json`:
 * { hooks: { EventName: [ { hooks: [{ type: "command", command }] } ] } }
 */
function mergeNestedSettingsHooks(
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

function hasNestedSettingsHooks(filePath, eventNames) {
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

function unmergeNestedSettingsHooks(filePath, eventNames) {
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

function buildOpenCodePluginSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// Managed by cli-ping (zero-token ntfy push notifications)
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};
let lastDoneAt = 0;

async function dispatch(event, payload = {}) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "OpenCode", event, payload });
  } catch {
    // Keep OpenCode execution non-blocking
  }
}

export const CliPingPlugin = async () => {
  return {
    event: async ({ event }) => {
      if (!event || !event.type) return;
      const props = event.properties || {};
      const sessionId =
        props.sessionID || props.info?.id || props.session?.id || "opencode";

      if (event.type === "session.created") {
        await dispatch("Start", { session_id: sessionId });
      } else if (event.type === "session.status" && props.status?.type === "busy") {
        await dispatch("Start", { session_id: sessionId, preserve_existing: true });
      } else if (
        event.type === "session.idle" ||
        event.type === "session.execution.succeeded"
      ) {
        const now = Date.now();
        if (now - lastDoneAt < 2000) return;
        lastDoneAt = now;
        await dispatch("Done", {
          session_id: sessionId,
          message: props.message || props.summary || "",
        });
      } else if (event.type === "permission.asked") {
        await dispatch("Input", {
          session_id: sessionId,
          message:
            props.permission ||
            props.title ||
            props.message ||
            "Permission requested",
        });
      }
    },
  };
};

export default CliPingPlugin;
`;
}

function buildPiExtensionSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// Managed by cli-ping (zero-token ntfy push notifications)
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};

async function dispatch(event, payload = {}) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "Pi Coding Agent", event, payload });
  } catch {
    // Keep Pi Coding Agent execution non-blocking
  }
}

export default function cliPingExtension(pi) {
  pi.on("agent_start", async (event, ctx) => {
    const sessionId =
      ctx?.sessionManager?.getSessionId?.() ||
      ctx?.sessionId ||
      event?.session_id ||
      "pi";
    await dispatch("Start", { session_id: sessionId });
  });

  pi.on("agent_settled", async (event, ctx) => {
    const sessionId =
      ctx?.sessionManager?.getSessionId?.() ||
      ctx?.sessionId ||
      event?.session_id ||
      "pi";
    await dispatch("Done", {
      session_id: sessionId,
      message: event?.message || event?.reason || "",
    });
  });
}
`;
}

export const CLI_ADAPTERS = [
  {
    id: "claude",
    name: "Claude Code",
    binaries: ["claude"],
    configDir: (home) => path.join(home, ".claude"),
    targetPath: (home) => path.join(home, ".claude", "settings.json"),
    reloadHint: "Run `/exit`, then `claude --continue`",
    isConfigured(home) {
      return hasNestedSettingsHooks(this.targetPath(home), [
        "UserPromptSubmit",
        "Stop",
        "Notification",
      ]);
    },
    install(home, notifyScriptPath) {
      return mergeNestedSettingsHooks(
        this.targetPath(home),
        {
          UserPromptSubmit: "Start",
          Stop: "Done",
          Notification: "Input",
        },
        this.name,
        notifyScriptPath
      );
    },
    uninstall(home) {
      return unmergeNestedSettingsHooks(this.targetPath(home), [
        "UserPromptSubmit",
        "Stop",
        "Notification",
      ]);
    },
  },
  {
    id: "codex",
    name: "OpenAI Codex CLI",
    binaries: ["codex"],
    configDir: (home) => path.join(home, ".codex"),
    targetPath: (home) => path.join(home, ".codex", "config.toml"),
    reloadHint: "Run `/quit`, then `codex resume --last`",
    isConfigured(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      return hasCodexCliPingNotify(fs.readFileSync(filePath, "utf8"));
    },
    install(home, notifyScriptPath) {
      const filePath = this.targetPath(home);
      const existing = fs.existsSync(filePath)
        ? fs.readFileSync(filePath, "utf8")
        : "";
      const next = mergeCodexToml(existing, notifyScriptPath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, next, "utf8");
      return filePath;
    },
    uninstall(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      const existing = fs.readFileSync(filePath, "utf8");
      const { changed, content } = unmergeCodexToml(existing);
      if (!changed) return false;
      fs.writeFileSync(filePath, content, "utf8");
      return true;
    },
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    binaries: ["gemini"],
    configDir: (home) => path.join(home, ".gemini"),
    targetPath: (home) => path.join(home, ".gemini", "settings.json"),
    reloadHint: "Restart your active `gemini` session",
    isConfigured(home) {
      return hasNestedSettingsHooks(this.targetPath(home), [
        "BeforeAgent",
        "AfterAgent",
        "Notification",
      ]);
    },
    install(home, notifyScriptPath) {
      return mergeNestedSettingsHooks(
        this.targetPath(home),
        {
          BeforeAgent: "Start",
          AfterAgent: "Done",
          Notification: "Input",
        },
        this.name,
        notifyScriptPath,
        { includeMatcher: true, jsonStdout: true }
      );
    },
    uninstall(home) {
      return unmergeNestedSettingsHooks(this.targetPath(home), [
        "BeforeAgent",
        "AfterAgent",
        "Notification",
      ]);
    },
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    binaries: ["copilot"],
    configDir: (home) => path.join(home, ".copilot"),
    targetPath: (home) =>
      path.join(home, ".copilot", "hooks", "cli-ping.json"),
    reloadHint: "Start a new `copilot` CLI session",
    isConfigured(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      try {
        const cfg = readJsonSafe(filePath);
        const h = cfg.hooks || {};
        return ["userPromptSubmitted", "sessionEnd"].some(
          (k) => Array.isArray(h[k]) && h[k].some(isCliPingHookItem)
        );
      } catch {
        return false;
      }
    },
    install(home, notifyScriptPath) {
      const filePath = this.targetPath(home);
      const cfg = readJsonSafe(filePath);
      if (typeof cfg.version !== "number") cfg.version = 1;
      if (!cfg.hooks || typeof cfg.hooks !== "object" || Array.isArray(cfg.hooks)) {
        cfg.hooks = {};
      }

      const eventMap = {
        userPromptSubmitted: "Start",
        sessionEnd: "Done",
      };
      for (const [hookEvent, notifyEvent] of Object.entries(eventMap)) {
        const existing = Array.isArray(cfg.hooks[hookEvent])
          ? cfg.hooks[hookEvent].filter((item) => !isCliPingHookItem(item))
          : [];
        existing.push({
          type: "command",
          bash: buildHookCommand(notifyScriptPath, this.name, notifyEvent, {
            posixSlashes: true,
          }),
          powershell: buildHookCommand(notifyScriptPath, this.name, notifyEvent),
          timeoutSec: 10,
        });
        cfg.hooks[hookEvent] = existing;
      }

      writeJsonPretty(filePath, cfg);
      return filePath;
    },
    uninstall(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      const cfg = readJsonSafe(filePath);
      if (!cfg.hooks || typeof cfg.hooks !== "object") return false;

      let changed = false;
      for (const ev of ["userPromptSubmitted", "sessionEnd"]) {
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
  },
  {
    id: "cursor",
    name: "Cursor CLI",
    binaries: ["cursor-agent", "cursor"],
    configDir: (home) => path.join(home, ".cursor"),
    targetPath: (home) => path.join(home, ".cursor", "hooks.json"),
    reloadHint: "Restart your active Cursor CLI session",
    isConfigured(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      try {
        const cfg = readJsonSafe(filePath);
        const h = cfg.hooks || {};
        return ["beforeSubmitPrompt", "stop"].some(
          (k) => Array.isArray(h[k]) && h[k].some(isCliPingHookItem)
        );
      } catch {
        return false;
      }
    },
    install(home, notifyScriptPath) {
      const filePath = this.targetPath(home);
      const cfg = readJsonSafe(filePath);
      if (typeof cfg.version !== "number") cfg.version = 1;
      if (!cfg.hooks || typeof cfg.hooks !== "object" || Array.isArray(cfg.hooks)) {
        cfg.hooks = {};
      }

      const eventMap = {
        beforeSubmitPrompt: "Start",
        stop: "Done",
      };
      for (const [hookEvent, notifyEvent] of Object.entries(eventMap)) {
        const existing = Array.isArray(cfg.hooks[hookEvent])
          ? cfg.hooks[hookEvent].filter((item) => !isCliPingHookItem(item))
          : [];
        existing.push({
          command: buildHookCommand(notifyScriptPath, this.name, notifyEvent),
        });
        cfg.hooks[hookEvent] = existing;
      }

      writeJsonPretty(filePath, cfg);
      return filePath;
    },
    uninstall(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      const cfg = readJsonSafe(filePath);
      if (!cfg.hooks || typeof cfg.hooks !== "object") return false;

      let changed = false;
      for (const ev of ["beforeSubmitPrompt", "stop"]) {
        if (!Array.isArray(cfg.hooks[ev])) continue;
        const remaining = cfg.hooks[ev].filter((item) => !isCliPingHookItem(item));
        if (remaining.length !== cfg.hooks[ev].length) changed = true;
        if (remaining.length > 0) cfg.hooks[ev] = remaining;
        else delete cfg.hooks[ev];
      }

      if (!changed) return false;
      writeJsonPretty(filePath, cfg);
      return true;
    },
  },
  {
    id: "qoder",
    name: "Qoder CLI",
    binaries: ["qoder", "qodercli"],
    configDir: (home) => path.join(home, ".qoder"),
    targetPath: (home) => path.join(home, ".qoder", "settings.json"),
    reloadHint: "Restart your active `qoder` session",
    isConfigured(home) {
      return hasNestedSettingsHooks(this.targetPath(home), [
        "UserPromptSubmit",
        "Stop",
        "Notification",
      ]);
    },
    install(home, notifyScriptPath) {
      return mergeNestedSettingsHooks(
        this.targetPath(home),
        {
          UserPromptSubmit: "Start",
          Stop: "Done",
          Notification: "Input",
        },
        this.name,
        notifyScriptPath
      );
    },
    uninstall(home) {
      return unmergeNestedSettingsHooks(this.targetPath(home), [
        "UserPromptSubmit",
        "Stop",
        "Notification",
      ]);
    },
  },
  {
    id: "opencode",
    name: "OpenCode",
    binaries: ["opencode"],
    configDir: (home) => path.join(home, ".config", "opencode"),
    targetPath: (home) =>
      path.join(home, ".config", "opencode", "plugins", "cli-ping.js"),
    reloadHint: "Restart your active `opencode` session",
    isConfigured(home) {
      return fs.existsSync(this.targetPath(home));
    },
    install(home, notifyScriptPath) {
      const filePath = this.targetPath(home);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, buildOpenCodePluginSource(notifyScriptPath), "utf8");
      return filePath;
    },
    uninstall(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      fs.unlinkSync(filePath);
      return true;
    },
  },
  {
    id: "pi",
    name: "Pi Coding Agent",
    binaries: ["pi"],
    configDir: (home) => path.join(home, ".pi"),
    targetPath: (home) =>
      path.join(home, ".pi", "agent", "extensions", "cli-ping.js"),
    reloadHint: "Restart your active `pi` session",
    isConfigured(home) {
      return fs.existsSync(this.targetPath(home));
    },
    install(home, notifyScriptPath) {
      const filePath = this.targetPath(home);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, buildPiExtensionSource(notifyScriptPath), "utf8");
      return filePath;
    },
    uninstall(home) {
      const filePath = this.targetPath(home);
      if (!fs.existsSync(filePath)) return false;
      fs.unlinkSync(filePath);
      return true;
    },
  },
];

/** Detect installed AI CLIs via PATH binaries and existing config directories. */
export function detectAdapters(homeDir, envPath = process.env.PATH || "") {
  const home = getHomeDir(homeDir);
  return CLI_ADAPTERS.map((adapter) => {
    const binPath = findBinaryOnPath(adapter.binaries, envPath);
    const hasConfigDir = fs.existsSync(adapter.configDir(home));
    const configured = adapter.isConfigured(home);
    const detected = Boolean(binPath || hasConfigDir || configured);
    const detectedVia = binPath
      ? "binary"
      : hasConfigDir
        ? "config"
        : configured
          ? "hook"
          : null;

    return {
      adapter,
      detected,
      detectedVia,
      configured,
      targetPath: adapter.targetPath(home),
    };
  });
}
