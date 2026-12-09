import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { OPENCODE_V2_EVENTS, buildOpenCodePluginSource } from "../src/adapters/opencode.mjs";
import { CLI_ADAPTERS } from "../src/adapters/index.mjs";

const opencode = CLI_ADAPTERS.find((a) => a.id === "opencode");

// Installs the real plugin next to a stub runtime that records notifyEvent calls.
// The folder name has a space and '#' so the plugin's file URL must be encoded.
async function loadPlugin() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli ping #oc-"));
  const key = `__oc_${path.basename(home).replace(/\W/g, "_")}`;
  const runner = path.join(home, ".cli-ping", "notify.mjs");
  fs.mkdirSync(path.dirname(runner), { recursive: true });
  fs.writeFileSync(runner, `export async function notifyEvent(a) { (globalThis[${JSON.stringify(key)}] ||= []).push(a); }\n`);
  const file = path.join(home, ".config", "opencode", "plugins", "cli-ping.js");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(file), "package.json"), '{"type":"module"}');
  fs.writeFileSync(file, buildOpenCodePluginSource(runner));
  const mod = await import(pathToFileURL(file).href);
  const calls = () => (globalThis[key] || []).map((c) => [c.event, c.payload.session_id, c.payload.request_id ?? ""]);
  return { home, mod, calls, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
}

// Ported from OpenCode v1.18.29 packages/opencode/src/plugin/shared.ts
// (readPluginId, readV1Plugin) and plugin/index.ts (getLegacyPlugins).
function v118Load(mod) {
  const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const value = mod.default;
  let plugin;
  if (isRecord(value) && ("id" in value || "server" in value || "tui" in value)) {
    const { server, tui } = value;
    if (server !== undefined && typeof server !== "function") throw new TypeError("invalid server export");
    if (tui !== undefined && typeof tui !== "function") throw new TypeError("invalid tui export");
    if (server !== undefined && tui !== undefined) throw new TypeError("either server() or tui(), not both");
    if (server === undefined) throw new TypeError("must default export an object with server()");
    if (value.id !== undefined && (typeof value.id !== "string" || !value.id.trim())) throw new TypeError("invalid id");
    plugin = value;
  }
  if (plugin) return [plugin.server];
  // Legacy path: every export must be a function or an object with server().
  return [...new Set(Object.values(mod))].map((entry) => {
    if (typeof entry === "function") return entry;
    if (isRecord(entry) && typeof entry.server === "function") return entry.server;
    throw new TypeError("Plugin export is not a function");
  });
}

test("OpenCode plugin: V1 1.18.29 loader detects the object entrypoint and calls server() once", async () => {
  const p = await loadPlugin();
  try {
    assert.deepEqual(Object.keys(p.mod), ["default"], "no extra exports (V1's legacy loader rejects them)");
    const servers = v118Load(p.mod);
    assert.equal(servers.length, 1);
    const hooks = await servers[0]({}, {});
    const send = (type, properties) => hooks.event({ event: { type, properties } });
    await send("session.created", { sessionID: "s1" });
    await send("message.updated", { info: { role: "user", sessionID: "s1" } });
    await send("message.updated", { info: { role: "assistant", sessionID: "s1" } });
    await send("permission.updated", { id: "perm-1", sessionID: "s1", status: "pending" });
    await send("permission.updated", { id: "perm-1", sessionID: "s1", status: "approved" });
    await send("session.error", { sessionID: "s1", error: { name: "APIError", data: { message: "boom" } } });
    await send("session.idle", { sessionID: "s1" });
    await hooks.event({ event: null });
    assert.deepEqual(p.calls(), [
      ["Start", "s1", ""],
      ["Input", "s1", "perm-1"],
      ["Error", "s1", ""],
      ["Done", "s1", ""],
    ]);
  } finally {
    p.cleanup();
  }
});

test("OpenCode plugin: V2 2.4.5 setup() subscribes, maps one notification per event and cleans up", async () => {
  const p = await loadPlugin();
  try {
    const plugin = p.mod.default;
    // @opencode/plugin 2.4.5: interface Plugin { id: string; setup(ctx) => Cleanup | void }
    assert.equal(typeof plugin.id, "string");
    assert.ok(plugin.id.trim());
    assert.equal(typeof plugin.setup, "function");

    let request;
    const events = [
      { type: "session.status", data: { sessionID: "s2", status: { type: "busy" } } },
      { type: "session.status", data: { sessionID: "s2", status: { type: "retry", attempt: 1, message: "x", next: 1 } } },
      { type: "permission.asked", data: { id: "per_1", sessionID: "s2", action: "edit", resources: [], message: "Edit a.txt?" } },
      { type: "permission.asked", data: { id: "per_2", sessionID: "s2", action: "bash", resources: [] } },
      { type: "session.step.failed", data: { sessionID: "s2", assistantMessageID: "m1", error: { type: "provider", message: "rate limited" } } },
      { type: "session.status", data: { sessionID: "s2", status: { type: "idle" } } },
      { type: "session.idle", data: { sessionID: "s2" } }, // deprecated twin; not subscribed, ignored if delivered
    ];
    let ended = false;
    const ctx = {
      event: {
        subscribe(opts) {
          request = opts;
          return (async function* () {
            for (const e of events) yield { id: "evt", created: 0, ...e };
            await new Promise((resolve) => opts.signal.addEventListener("abort", resolve, { once: true }));
            ended = true;
          })();
        },
      },
    };
    const cleanup = await plugin.setup(ctx);
    assert.equal(typeof cleanup, "function");
    assert.deepEqual(request.types, OPENCODE_V2_EVENTS);
    assert.equal(request.signal.aborted, false);
    for (let i = 0; i < 200 && p.calls().length < 5; i++) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(p.calls(), [
      ["Start", "s2", ""],
      ["Input", "s2", "per_1"],
      ["Input", "s2", "per_2"],
      ["Error", "s2", ""],
      ["Done", "s2", ""],
    ]);
    await cleanup();
    assert.equal(request.signal.aborted, true);
    for (let i = 0; i < 50 && !ended; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(ended, true, "subscription loop exits on cleanup");
  } finally {
    p.cleanup();
  }
});

test("OpenCode plugin: V2 setup() survives a subscription that throws", async () => {
  const p = await loadPlugin();
  try {
    const cleanup = await p.mod.default.setup({ event: { subscribe: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error("closed")) }) }) } });
    await new Promise((r) => setTimeout(r, 10));
    await cleanup();
    assert.deepEqual(p.calls(), []);
  } finally {
    p.cleanup();
  }
});

test("OpenCode adapter installs under $XDG_CONFIG_HOME/opencode, never OPENCODE_CONFIG_DIR", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-ocxdg-"));
  const saved = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, OPENCODE_CONFIG_DIR: process.env.OPENCODE_CONFIG_DIR };
  try {
    process.env.OPENCODE_CONFIG_DIR = path.join(home, "extra");
    process.env.XDG_CONFIG_HOME = "";
    assert.equal(opencode.targetPath(home), path.join(home, ".config", "opencode", "plugins", "cli-ping.js"));
    process.env.XDG_CONFIG_HOME = path.join(home, "xdg");
    assert.equal(opencode.targetPath(home), path.join(home, "xdg", "opencode", "plugins", "cli-ping.js"));
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
