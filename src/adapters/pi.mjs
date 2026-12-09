import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MANAGED_MARKER, agentDir, defineAdapter, planManagedFile, planRemoveManagedFile } from "./shared.mjs";

// Pi extension (pi-mono coding-agent docs/extensions.md). agent_start can fire
// several times per prompt (retries), so Start keeps an existing timer;
// agent_settled is the "will not continue automatically" signal; ui_prompt_start
// fires when Pi shows a confirm/select/input prompt.
// PI_CODING_AGENT_DIR replaces ~/.pi/agent; global extensions load from <agentDir>/extensions
// (getAgentDir() and discoverAndLoadExtensions() in @earendil-works/pi-coding-agent 0.83.0).
const configDir = (home) => agentDir(home, "PI_CODING_AGENT_DIR", [".pi", "agent"], { tilde: true });
const targetPath = (home) => path.join(configDir(home), "extensions", "cli-ping.js");

export function buildPiExtensionSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// ${MANAGED_MARKER} (zero-token ntfy push notifications). Remove with: cli-ping --uninstall
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};

async function dispatch(event, payload) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "Pi Coding Agent", event, payload });
  } catch {
    // Keep Pi Coding Agent execution non-blocking
  }
}

function sessionOf(ctx) {
  try {
    return ctx?.sessionManager?.getSessionId?.() || "";
  } catch {
    return "";
  }
}

export default function cliPingExtension(pi) {
  pi.on("agent_start", async (_event, ctx) => {
    await dispatch("Start", { session_id: sessionOf(ctx), preserve_existing: true });
  });
  pi.on("agent_settled", async (event, ctx) => {
    await dispatch("Done", { session_id: sessionOf(ctx), message: event?.message || "" });
  });
  pi.on("ui_prompt_start", async (event, ctx) => {
    await dispatch("Input", { session_id: sessionOf(ctx), message: event?.title || "" });
  });
}
`;
}

export default defineAdapter({
  id: "pi",
  name: "Pi Coding Agent",
  configDirEnv: "PI_CODING_AGENT_DIR",
  configDisplay: "~/.pi/agent/extensions/cli-ping.js (or $PI_CODING_AGENT_DIR/extensions)",
  reloadHint: "Restart your active `pi` session",
  binaries: ["pi"],
  configDir,
  targetPath,
  isConfigured: (home) => {
    try {
      return fs.readFileSync(targetPath(home), "utf8").includes(MANAGED_MARKER);
    } catch {
      return false;
    }
  },
  planInstall: (home, runner) => planManagedFile(targetPath(home), buildPiExtensionSource(runner)),
  planUninstall: (home) => planRemoveManagedFile(targetPath(home)),
});
