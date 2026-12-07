import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { detectByBinaryOrDir, getHomeDir } from "./shared.mjs";

function getTargetPath(homeDir) {
  return path.join(
    getHomeDir(homeDir),
    ".pi",
    "agent",
    "extensions",
    "cli-ping.js"
  );
}

function isConfigured(homeDir) {
  return fs.existsSync(getTargetPath(homeDir));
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

export default {
  id: "pi",
  name: "Pi Coding Agent",
  configDisplay: "~/.pi/agent/extensions/cli-ping.js",
  reloadHint: "Restart your active `pi` session",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["pi"],
      path.join(home, ".pi"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["pi"],
      path.join(home, ".pi"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    const filePath = getTargetPath(homeDir);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buildPiExtensionSource(notifyScriptPath), "utf8");
    return filePath;
  },
  uninstall(homeDir) {
    const filePath = getTargetPath(homeDir);
    if (!fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  },
};
