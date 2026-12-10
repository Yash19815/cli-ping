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
  const inputMessages = () => (globalThis[key] || []).filter((c) => c.event === "Input").map((c) => c.payload.message);
  return { home, mod, calls, inputMessages, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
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
    // Shape recorded from a live OpenCode 1.19.6 run (no `title` field).
    await send("permission.asked", { id: "per_9", sessionID: "s1", permission: "bash", patterns: ["echo hi"], metadata: { command: "echo hi" }, always: ["echo *"], tool: { messageID: "m", callID: "c" } });
    await send("session.idle", { sessionID: "s1" });
    // A failed turn, as live 1.19.6 and 1.3.17 emit it: error, then idle twice. One alert, not two.
    await send("session.status", { sessionID: "s1", status: { type: "busy" } });
    await send("session.error", { sessionID: "s1", error: { name: "APIError", data: { message: "boom" } } });
    await send("session.status", { sessionID: "s1", status: { type: "idle" } });
    await send("session.idle", { sessionID: "s1" });
    await send("message.updated", { info: { role: "assistant", sessionID: "s1" } });
    await send("session.idle", { sessionID: "s1" });
    await send("session.status", { sessionID: "s1", status: { type: "busy" } }); // the next turn is reported again
    await send("session.idle", { sessionID: "s1" });
    await hooks.event({ event: null });
    assert.deepEqual(p.calls(), [
      ["Start", "s1", ""],
      ["Input", "s1", "perm-1"],
      ["Input", "s1", "per_9"],
      ["Done", "s1", ""],
      ["Start", "s1", ""],
      ["Error", "s1", ""],
      ["Start", "s1", ""],
      ["Done", "s1", ""],
    ]);
    assert.deepEqual(p.inputMessages(), ["", "bash"], "detail names the permission, never the command");
  } finally {
    p.cleanup();
  }
});

// A V2 server stub. `honourTypes` mirrors the real server, which sends only the
// requested types; without it every event is delivered, as a stricter check.
function v2Server(events, { honourTypes = true } = {}) {
  const server = { request: null, drained: false, ended: false };
  server.ctx = {
    event: {
      subscribe(opts) {
        server.request = opts;
        return (async function* () {
          for (const e of events) if (!honourTypes || !opts.types || opts.types.includes(e.type)) yield { id: "evt", created: 0, ...e };
          server.drained = true; // reached only after the plugin handled every event
          await new Promise((resolve) => opts.signal.addEventListener("abort", resolve, { once: true }));
          server.ended = true;
        })();
      },
    },
  };
  server.settle = async () => {
    for (let i = 0; i < 200 && !server.drained; i++) await new Promise((r) => setTimeout(r, 5));
  };
  return server;
}

test("OpenCode plugin: V2 setup() follows session.execution.*, one notification per event, and cleans up", async () => {
  const p = await loadPlugin();
  try {
    const plugin = p.mod.default;
    // @opencode/plugin 2.4.5: interface Plugin { id: string; setup(ctx) => Cleanup | void }
    assert.equal(typeof plugin.id, "string");
    assert.ok(plugin.id.trim());
    assert.equal(typeof plugin.setup, "function");

    // The event stream recorded from live `@opencode/cli` 2.4.5 and 2.5.0 runs: a turn is
    // session.execution.started ... succeeded; neither version emitted session.status or session.idle.
    const server = v2Server([
      { type: "session.execution.started", data: { sessionID: "s2" } },
      { type: "permission.asked", data: { id: "per_1", sessionID: "s2", action: "shell", resources: ["echo hi"], save: ["echo *"], source: { type: "tool", messageID: "m", id: "c" } } },
      { type: "permission.asked", data: { id: "per_2", sessionID: "s2", action: "edit", resources: ["a.txt"] } },
      { type: "session.execution.failed", data: { sessionID: "s2", error: { type: "provider", message: "rate limited" } } },
      { type: "session.execution.succeeded", data: { sessionID: "s2" } },
      { type: "session.execution.interrupted", data: { sessionID: "s2" } }, // the user stopped the turn: no alert
    ]);
    const cleanup = await plugin.setup(server.ctx);
    assert.equal(typeof cleanup, "function");
    assert.deepEqual(server.request.types, OPENCODE_V2_EVENTS);
    for (const type of ["session.execution.started", "session.execution.succeeded", "session.execution.failed", "permission.asked"]) assert.ok(OPENCODE_V2_EVENTS.includes(type), type);
    assert.equal(server.request.signal.aborted, false);
    await server.settle();
    assert.deepEqual(p.calls(), [
      ["Start", "s2", ""],
      ["Input", "s2", "per_1"],
      ["Input", "s2", "per_2"],
      ["Error", "s2", ""],
      ["Done", "s2", ""],
    ]);
    assert.deepEqual(p.inputMessages(), ["shell", "edit"], "detail names the action, never the resources");
    await cleanup();
    assert.equal(server.request.signal.aborted, true);
    for (let i = 0; i < 50 && !server.ended; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(server.ended, true, "subscription loop exits on cleanup");
  } finally {
    p.cleanup();
  }
});

test("OpenCode plugin: V2 legacy session.status / step events, if delivered, never add a second Start, Error or Done", async () => {
  const p = await loadPlugin();
  try {
    const server = v2Server(
      [
        { type: "session.execution.started", data: { sessionID: "s3" } },
        { type: "session.status", data: { sessionID: "s3", status: { type: "busy" } } },
        { type: "session.step.failed", data: { sessionID: "s3", error: { type: "provider", message: "retried" } } }, // a retried step is not the turn's end
        { type: "session.execution.succeeded", data: { sessionID: "s3" } },
        { type: "session.status", data: { sessionID: "s3", status: { type: "idle" } } },
        { type: "session.idle", data: { sessionID: "s3" } },
      ],
      { honourTypes: false }
    );
    const cleanup = await p.mod.default.setup(server.ctx);
    await server.settle();
    assert.deepEqual(p.calls(), [
      ["Start", "s3", ""],
      ["Done", "s3", ""],
    ]);
    await cleanup();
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
