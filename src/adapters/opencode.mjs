import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MANAGED_MARKER, agentDir, defineAdapter, planManagedFile, planRemoveManagedFile } from "./shared.mjs";

// One dependency-free plugin file for both OpenCode plugin APIs
// (https://opencode.ai/docs/build/plugins/migrate-v1):
//   - V2 calls `setup(ctx)`; events arrive from ctx.event.subscribe() as { type, data }.
//     `Plugin.define` is an identity function in @opencode/plugin v2.4.5, so a
//     plain object needs no npm dependency.
//   - V1 >= 1.18.29 detects a default-exported object with `id` and calls
//     `server()`, whose `event` hook receives { event: { type, properties } }.
// Older V1 releases (function exports only) are not supported. The module has
// no other export: V1's legacy loader rejects any non-function export.
// Global plugins load from $XDG_CONFIG_HOME/opencode/plugins (default ~/.config).
// OPENCODE_CONFIG_DIR is an *additional* directory, so it is not used here:
// installing in both places would load the plugin twice.
// V2 marks session.idle deprecated and reports idle inside session.status, so
// only session.status is used for Start/Done (subscribing to both would send Done twice).
export const OPENCODE_V2_EVENTS = ["session.status", "session.step.failed", "permission.asked"];

const configDir = (home) => path.join(agentDir(home, "XDG_CONFIG_HOME", [".config"]), "opencode");
const targetPath = (home) => path.join(configDir(home), "plugins", "cli-ping.js");

export function buildOpenCodePluginSource(notifyScriptPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// ${MANAGED_MARKER} (zero-token ntfy push notifications). Remove with: cli-ping --uninstall
const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};
const V2_EVENTS = ${JSON.stringify(OPENCODE_V2_EVENTS)};

async function dispatch(event, payload) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "OpenCode", event, payload });
  } catch {
    // Keep OpenCode execution non-blocking
  }
}

// V1: { type, properties }, delivered to the server() hook.
async function routeV1(event) {
  const type = event?.type;
  const p = event?.properties;
  if (!type || !p || typeof p !== "object") return;
  const session_id = p.sessionID || p.info?.sessionID || p.session?.id || "";
  if (type === "message.updated" && p.info?.role === "user") {
    await dispatch("Start", { session_id, preserve_existing: true });
  } else if (type === "session.status" && p.status?.type === "busy") {
    await dispatch("Start", { session_id, preserve_existing: true });
  } else if (type === "session.idle") {
    await dispatch("Done", { session_id });
  } else if (type === "session.error") {
    await dispatch("Error", { session_id, error: p.error?.name || "", message: p.error?.data?.message || "" });
  } else if (type === "permission.asked" || (type === "permission.updated" && (!p.status || p.status === "pending"))) {
    await dispatch("Input", { session_id, request_id: p.id || "", message: p.title || "" });
  }
}

// V2: { id, created, type, data }, from ctx.event.subscribe().
async function routeV2(event) {
  const type = event?.type;
  const p = event?.data;
  if (!type || !p || typeof p !== "object") return;
  const session_id = p.sessionID || "";
  if (type === "session.status" && p.status?.type === "busy") {
    await dispatch("Start", { session_id, preserve_existing: true });
  } else if (type === "session.status" && p.status?.type === "idle") {
    await dispatch("Done", { session_id });
  } else if (type === "session.step.failed") {
    await dispatch("Error", { session_id, error: p.error?.type || "", message: p.error?.message || "" });
  } else if (type === "permission.asked") {
    await dispatch("Input", { session_id, request_id: p.id || "", message: p.message || "" });
  }
}

export default {
  id: "cli-ping",
  setup(ctx) {
    const controller = new AbortController();
    (async () => {
      try {
        for await (const event of ctx.event.subscribe({ types: V2_EVENTS, signal: controller.signal })) {
          await routeV2(event);
        }
      } catch {
        // Stream closed or aborted on unload.
      }
    })();
    return () => controller.abort();
  },
  async server() {
    return {
      event: async ({ event }) => routeV1(event),
    };
  },
};
`;
}

export default defineAdapter({
  id: "opencode",
  name: "OpenCode",
  configDirEnv: "XDG_CONFIG_HOME",
  configDisplay: "~/.config/opencode/plugins/cli-ping.js (or $XDG_CONFIG_HOME/opencode/plugins)",
  reloadHint: "Restart your active `opencode` session (requires OpenCode V2, or V1 1.18.29 or newer)",
  binaries: ["opencode"],
  configDir,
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
