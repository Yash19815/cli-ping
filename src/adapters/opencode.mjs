import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MANAGED_MARKER, agentDir, defineAdapter, planManagedFile, planRemoveManagedFile } from "./shared.mjs";

// One dependency-free plugin file for both OpenCode plugin APIs
// (https://opencode.ai/docs/build/plugins/migrate-v1):
//   - V2 calls `setup(ctx)`; events arrive from ctx.event.subscribe() as { type, data }.
//     `Plugin.define` is an identity function in @opencode/plugin v2.4.5, so a
//     plain object needs no npm dependency.
//   - V1 (source: 1.18.29; loaded live by 1.3.17 and 1.19.6) detects a default-exported object and calls
//     `server()`, whose `event` hook receives { event: { type, properties } }.
// Older V1 releases (function exports only) are not supported. The module has
// no other export: V1's legacy loader rejects any non-function export.
// Global plugins load from $XDG_CONFIG_HOME/opencode/plugins (default ~/.config).
// OPENCODE_CONFIG_DIR is an *additional* directory, so it is not used here:
// installing in both places would load the plugin twice.
// V2 runs a turn as session.execution.started ... succeeded | failed | interrupted.
// Live runs of @opencode/cli 2.4.5 and 2.5.0 emitted no session.status or
// session.idle at all, and a failed step can be retried, so only the execution
// events end a turn. Permission events carry `action` (V2) / `permission` (V1);
// only that name is passed on as detail, never the command or path.
// "opencode run" exits ~100 ms after a turn and does not await plugins, so a
// request made inside OpenCode is cut off on a slow link. Whatever sends is
// handed to a short-lived detached Node process (the one that ran setup).
export const OPENCODE_V2_EVENTS = ["session.execution.started", "session.execution.succeeded", "session.execution.failed", "permission.asked"];

const configDir = (home) => path.join(agentDir(home, "XDG_CONFIG_HOME", [".config"]), "opencode");
const targetPath = (home) => path.join(configDir(home), "plugins", "cli-ping.js");

export function buildOpenCodePluginSource(notifyScriptPath, nodePath = process.execPath) {
  const moduleUrl = pathToFileURL(notifyScriptPath).href;
  return `// ${MANAGED_MARKER} (zero-token ntfy push notifications). Remove with: cli-ping --uninstall
import { spawn } from "node:child_process";
import fs from "node:fs";

const NOTIFY_MODULE = ${JSON.stringify(moduleUrl)};
const NOTIFY_SCRIPT = ${JSON.stringify(notifyScriptPath)};
const NODE = ${JSON.stringify(nodePath)};
const V2_EVENTS = ${JSON.stringify(OPENCODE_V2_EVENTS)};

const failedV1 = new Set();

// Loaded with the plugin, so a finished turn can be ended without waiting.
let runtime;
import(NOTIFY_MODULE).then((module) => (runtime = module)).catch(() => {});

async function inProcess(event, payload) {
  try {
    const { notifyEvent } = await import(NOTIFY_MODULE);
    await notifyEvent({ agent: "OpenCode", event, payload });
  } catch {
    // Keep OpenCode execution non-blocking
  }
}

// The payload goes in the child's environment: never argv, and not stdin, which
// OpenCode's Bun runtime drops if it exits before the pipe is flushed (seen live
// on 1.3.17 and 2.5.0). The sender ends by itself within the delivery timeout. Returns false when it cannot be started.
function handOff(event, payload) {
  try {
    if (!NODE || !fs.existsSync(NODE)) return false;
    // Capped to stay well under the environment variable size limit.
    const data = JSON.stringify(payload, (_key, value) => (typeof value === "string" ? value.slice(0, 4096) : value));
    const env = { ...process.env, CLI_PING_PAYLOAD: data };
    const child = spawn(NODE, [NOTIFY_SCRIPT, "--agent", "OpenCode", "--event", event, "--payload-env", "--detach"], { detached: true, stdio: "ignore", windowsHide: true, env });
    child.on("error", () => inProcess(event, payload));
    child.unref();
    return true;
  } catch {
    return false;
  }
}

// Start only writes a timer file. Doing it here keeps it ahead of the same turn's Done.
async function dispatch(event, payload) {
  // The sender runs later, so the turn is ended now: the next one gets its own timer.
  if (event === "Done" || event === "Error") {
    try {
      if (runtime?.endTurn) payload = { ...payload, turn_started_ms: runtime.endTurn("OpenCode", payload) };
    } catch {
      // The sender ends it instead.
    }
  }
  if (event !== "Start" && handOff(event, payload)) return;
  await inProcess(event, payload);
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
    failedV1.delete(session_id);
    await dispatch("Start", { session_id, preserve_existing: true });
  } else if (type === "session.idle") {
    // A failed turn ends with session.error and then one or more session.idle: alert once.
    if (!failedV1.has(session_id)) await dispatch("Done", { session_id });
  } else if (type === "session.error") {
    failedV1.add(session_id);
    await dispatch("Error", { session_id, error: p.error?.name || "", message: p.error?.data?.message || "" });
  } else if (type === "permission.asked" || (type === "permission.updated" && (!p.status || p.status === "pending"))) {
    await dispatch("Input", { session_id, request_id: p.id || "", message: p.title || p.permission || "" });
  }
}

// V2: { id, created, type, data }, from ctx.event.subscribe().
async function routeV2(event) {
  const type = event?.type;
  const p = event?.data;
  if (!type || !p || typeof p !== "object") return;
  const session_id = p.sessionID || "";
  if (type === "session.execution.started") {
    await dispatch("Start", { session_id });
  } else if (type === "session.execution.succeeded") {
    await dispatch("Done", { session_id });
  } else if (type === "session.execution.failed") {
    await dispatch("Error", { session_id, error: p.error?.type || "", message: p.error?.message || "" });
  } else if (type === "permission.asked") {
    await dispatch("Input", { session_id, request_id: p.id || "", message: p.action || "" });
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
  reloadHint: "Restart your active `opencode` session (OpenCode V2, or V1; verified live with 1.3.17, 1.19.6, 2.4.5 and 2.5.0)",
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
