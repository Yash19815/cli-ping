import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { detectByBinaryOrDir, getHomeDir } from "./shared.mjs";

function getTargetPath(homeDir) {
  return path.join(
    getHomeDir(homeDir),
    ".config",
    "opencode",
    "plugins",
    "cli-ping.js"
  );
}

function isConfigured(homeDir) {
  return fs.existsSync(getTargetPath(homeDir));
}

function buildOpenCodePluginSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// Managed by cli-ping (zero-token ntfy push notifications)
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};
const lastDoneBySession = new Map();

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
        props.sessionID ||
        props.info?.sessionID ||
        props.info?.id ||
        props.session?.id ||
        "opencode";

      if (event.type === "session.created") {
        await dispatch("Start", { session_id: sessionId });
      } else if (
        (event.type === "message.updated" && props.info?.role === "user") ||
        (event.type === "session.status" && props.status?.type === "busy")
      ) {
        await dispatch("Start", { session_id: sessionId, preserve_existing: true });
      } else if (
        event.type === "session.idle" ||
        event.type === "session.execution.succeeded"
      ) {
        const now = Date.now();
        const prev = lastDoneBySession.get(sessionId) || 0;
        if (now - prev < 2000) return;
        lastDoneBySession.set(sessionId, now);
        await dispatch("Done", {
          session_id: sessionId,
          message: props.message || props.summary || "",
        });
      } else if (
        event.type === "permission.asked" ||
        (event.type === "permission.updated" &&
          (!props.status || props.status === "pending"))
      ) {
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

export default {
  id: "opencode",
  name: "OpenCode",
  configDisplay: "~/.config/opencode/plugins/cli-ping.js",
  reloadHint: "Restart your active `opencode` session",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["opencode"],
      path.join(home, ".config", "opencode"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["opencode"],
      path.join(home, ".config", "opencode"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    const filePath = getTargetPath(homeDir);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      buildOpenCodePluginSource(notifyScriptPath),
      "utf8"
    );
    return filePath;
  },
  uninstall(homeDir) {
    const filePath = getTargetPath(homeDir);
    if (!fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  },
};
