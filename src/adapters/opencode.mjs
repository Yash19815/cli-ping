import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MANAGED_MARKER, defineAdapter, planManagedFile, planRemoveManagedFile } from "./shared.mjs";

// OpenCode V1 function-style plugin. Current upstream docs describe a V2 plugin
// API and note that older V1 releases used function exports; V2 compatibility
// is not verified (see docs/AGENT_COMPATIBILITY.md).
const targetPath = (home) => path.join(home, ".config", "opencode", "plugins", "cli-ping.js");

export function buildOpenCodePluginSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// ${MANAGED_MARKER} (zero-token ntfy push notifications). Remove with: npx cli-ping --uninstall
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};

async function dispatch(event, payload) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "OpenCode", event, payload });
  } catch {
    // Keep OpenCode execution non-blocking
  }
}

export const CliPingPlugin = async () => ({
  event: async ({ event }) => {
    if (!event || !event.type) return;
    const props = event.properties || {};
    const session_id = props.sessionID || props.info?.sessionID || props.session?.id || "";
    if (event.type === "message.updated" && props.info?.role === "user") {
      await dispatch("Start", { session_id, preserve_existing: true });
    } else if (event.type === "session.status" && props.status?.type === "busy") {
      await dispatch("Start", { session_id, preserve_existing: true });
    } else if (event.type === "session.idle") {
      await dispatch("Done", { session_id });
    } else if (event.type === "session.error") {
      await dispatch("Error", { session_id, error: props.error?.name || "", message: props.error?.data?.message || "" });
    } else if (
      event.type === "permission.asked" ||
      (event.type === "permission.updated" && (!props.status || props.status === "pending"))
    ) {
      await dispatch("Input", { session_id, message: props.title || "" });
    }
  },
});

export default CliPingPlugin;
`;
}

export default defineAdapter({
  id: "opencode",
  name: "OpenCode",
  configDisplay: "~/.config/opencode/plugins/cli-ping.js",
  reloadHint: "Restart your active `opencode` session",
  binaries: ["opencode"],
  configDir: [".config", "opencode"],
  targetPath,
  isConfigured: (home) => {
    try {
      return fs.readFileSync(targetPath(home), "utf8").includes(MANAGED_MARKER);
    } catch {
      return false;
    }
  },
  planInstall: (home, runner) => planManagedFile(targetPath(home), buildOpenCodePluginSource(runner)),
  planUninstall: (home) => planRemoveManagedFile(targetPath(home)),
});
