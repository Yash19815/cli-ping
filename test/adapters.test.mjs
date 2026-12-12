import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { CLI_ADAPTERS, findBinaryOnPath } from "../src/adapters/index.mjs";
import { buildRunnerScript } from "../src/runner.mjs";
import { mergeCodexToml } from "../src/toml.mjs";

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-adapters-"));
}

test("All 8 adapters export required interface properties", () => {
  assert.equal(CLI_ADAPTERS.length, 8);
  for (const adapter of CLI_ADAPTERS) {
    assert.equal(typeof adapter.id, "string");
    assert.equal(typeof adapter.name, "string");
    assert.equal(typeof adapter.configDisplay, "string");
    assert.equal(typeof adapter.reloadHint, "string");
    assert.equal(typeof adapter.detect, "function");
    assert.equal(typeof adapter.install, "function");
    assert.equal(typeof adapter.uninstall, "function");
  }
});

test("Claude, Gemini, and Qoder adapters merge non-destructively and uninstall cleanly", () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");

  try {
    // Seed existing Claude settings with UTF-8 BOM, extra settings, and user hooks
    const claudePath = path.join(home, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(claudePath), { recursive: true });
    fs.writeFileSync(
      claudePath,
      "\uFEFF" +
        JSON.stringify(
          {
            model: "sonnet",
            hooks: {
              PreToolUse: [{ hooks: [{ type: "command", command: "echo pre" }] }],
              Stop: [{ hooks: [{ type: "command", command: "echo user-stop" }] }],
            },
          },
          null,
          2
        ),
      "utf8"
    );

    const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
    assert.equal(claude.detect(home, ""), true);
    claude.install(home, notifyScript);
    assert.equal(claude.isConfigured(home), true);

    // Re-install must not duplicate hooks
    claude.install(home, notifyScript);
    const claudeCfg = JSON.parse(fs.readFileSync(claudePath, "utf8"));
    assert.equal(claudeCfg.model, "sonnet");
    assert.equal(claudeCfg.hooks.PreToolUse.length, 1);
    assert.equal(claudeCfg.hooks.Stop.length, 2);
    assert.equal(claudeCfg.hooks.UserPromptSubmit.length, 1);
    assert.equal(claudeCfg.hooks.Notification.length, 1);

    // Uninstall preserves user hooks & model
    assert.equal(claude.uninstall(home), true);
    assert.equal(claude.isConfigured(home), false);
    const claudeAfter = JSON.parse(fs.readFileSync(claudePath, "utf8"));
    assert.equal(claudeAfter.model, "sonnet");
    assert.equal(claudeAfter.hooks.PreToolUse.length, 1);
    assert.equal(claudeAfter.hooks.Stop.length, 1);
    assert.equal(claudeAfter.hooks.Stop[0].hooks[0].command, "echo user-stop");

    // Gemini CLI checks --json-stdout flag and preserves existing keys
    const gemini = CLI_ADAPTERS.find((a) => a.id === "gemini");
    fs.mkdirSync(path.dirname(gemini.targetPath(home)), { recursive: true });
    fs.writeFileSync(
      gemini.targetPath(home),
      JSON.stringify({ theme: "Default" }, null, 2),
      "utf8"
    );
    gemini.install(home, notifyScript);
    assert.equal(gemini.isConfigured(home), true);
    const geminiCfg = JSON.parse(fs.readFileSync(gemini.targetPath(home), "utf8"));
    assert.equal(geminiCfg.theme, "Default");
    assert.ok(geminiCfg.hooks.BeforeAgent[0].hooks[0].command.includes("--json-stdout"));
    assert.ok(geminiCfg.hooks.AfterAgent[0].hooks[0].command.includes("--json-stdout"));
    assert.ok(geminiCfg.hooks.Notification[0].hooks[0].command.includes("--json-stdout"));
    assert.equal(gemini.uninstall(home), true);
    assert.equal(gemini.isConfigured(home), false);
    assert.equal(JSON.parse(fs.readFileSync(gemini.targetPath(home), "utf8")).theme, "Default");

    // Qoder CLI
    const qoder = CLI_ADAPTERS.find((a) => a.id === "qoder");
    fs.mkdirSync(path.dirname(qoder.targetPath(home)), { recursive: true });
    fs.writeFileSync(
      qoder.targetPath(home),
      JSON.stringify({ locale: "en" }, null, 2),
      "utf8"
    );
    qoder.install(home, notifyScript);
    assert.equal(qoder.isConfigured(home), true);
    assert.equal(qoder.uninstall(home), true);
    assert.equal(qoder.isConfigured(home), false);
    assert.equal(JSON.parse(fs.readFileSync(qoder.targetPath(home), "utf8")).locale, "en");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Codex adapter installs lifecycle hooks and leaves the user's own notify and TOML untouched", () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");

  try {
    const codex = CLI_ADAPTERS.find((a) => a.id === "codex");
    const tomlPath = path.join(home, ".codex", "config.toml");
    fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
    const userToml = 'notify = ["echo", "old"]\n\n[mcp_servers.docs]\ncommand = "npx"\n';
    fs.writeFileSync(tomlPath, userToml, "utf8");

    codex.install(home, notifyScript);
    codex.install(home, notifyScript);
    assert.equal(codex.isConfigured(home), true);
    assert.equal(fs.readFileSync(tomlPath, "utf8"), userToml);

    const hooks = JSON.parse(fs.readFileSync(codex.targetPath(home), "utf8")).hooks;
    assert.deepEqual(Object.keys(hooks).sort(), ["PermissionRequest", "Stop", "UserPromptSubmit"]);
    for (const ev of Object.keys(hooks)) {
      assert.equal(hooks[ev].length, 1, `${ev} must not duplicate on reinstall`);
      assert.ok(hooks[ev][0].hooks[0].command.includes("--json-stdout"));
    }

    assert.equal(codex.uninstall(home), true);
    assert.equal(codex.isConfigured(home), false);
    assert.equal(fs.existsSync(codex.targetPath(home)), false, "hooks.json that only held cli-ping hooks is removed");
    assert.equal(fs.readFileSync(tomlPath, "utf8"), userToml);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Codex adapter migrates a v1 notify line away and restores the user's backed-up notify", () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");
  try {
    const codex = CLI_ADAPTERS.find((a) => a.id === "codex");
    const tomlPath = path.join(home, ".codex", "config.toml");
    fs.mkdirSync(path.dirname(tomlPath), { recursive: true });
    const legacy = mergeCodexToml('notify = ["echo", "mine"]\nmodel = "o3"\n', notifyScript);
    fs.writeFileSync(tomlPath, legacy, "utf8");
    assert.equal(codex.isConfigured(home), true, "legacy notify counts as configured");

    codex.install(home, notifyScript);
    const toml = fs.readFileSync(tomlPath, "utf8");
    assert.ok(!toml.includes("notify.mjs"));
    assert.ok(toml.includes('notify = ["echo", "mine"]'));
    assert.ok(toml.includes('model = "o3"'));
    assert.ok(fs.existsSync(`${tomlPath}.cli-ping.bak`), "pre-change backup is written");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Copilot and Cursor adapters merge with --json-stdout and uninstall cleanly", () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");

  try {
    const copilot = CLI_ADAPTERS.find((a) => a.id === "copilot");
    copilot.install(home, notifyScript);
    copilot.install(home, notifyScript);
    assert.equal(copilot.isConfigured(home), true);
    const copilotCfg = JSON.parse(fs.readFileSync(copilot.targetPath(home), "utf8"));
    assert.equal(copilotCfg.version, 1);
    assert.equal(copilotCfg.hooks.userPromptSubmitted.length, 1);
    // agentStop fires per turn; sessionEnd (v1) only fired when the session exited.
    assert.equal(copilotCfg.hooks.sessionEnd, undefined);
    assert.equal(copilotCfg.hooks.agentStop.length, 1);
    assert.ok(copilotCfg.hooks.agentStop[0].bash.includes("--json-stdout"));
    assert.ok(copilotCfg.hooks.agentStop[0].powershell.includes("--json-stdout"));
    assert.equal(copilotCfg.hooks.notification.length, 1);
    assert.equal(copilotCfg.hooks.errorOccurred.length, 1);
    assert.equal(copilot.uninstall(home), true);
    assert.equal(fs.existsSync(copilot.targetPath(home)), false);

    // Cursor with pre-existing hook
    const cursorPath = path.join(home, ".cursor", "hooks.json");
    fs.mkdirSync(path.dirname(cursorPath), { recursive: true });
    fs.writeFileSync(
      cursorPath,
      JSON.stringify({
        version: 1,
        hooks: { stop: [{ command: "echo keep-me" }] },
      }),
      "utf8"
    );
    const cursor = CLI_ADAPTERS.find((a) => a.id === "cursor");
    cursor.install(home, notifyScript);
    cursor.install(home, notifyScript);
    assert.equal(cursor.isConfigured(home), true);
    const cursorCfg = JSON.parse(fs.readFileSync(cursorPath, "utf8"));
    assert.equal(cursorCfg.hooks.stop.length, 2);
    assert.ok(cursorCfg.hooks.beforeSubmitPrompt[0].command.includes("--json-stdout"));
    assert.equal(cursor.uninstall(home), true);
    const cursorAfter = JSON.parse(fs.readFileSync(cursorPath, "utf8"));
    assert.equal(cursorAfter.hooks.stop.length, 1);
    assert.equal(cursorAfter.hooks.stop[0].command, "echo keep-me");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("OpenCode and Pi Coding Agent plugins install valid ESM and uninstall cleanly", async () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");
  fs.mkdirSync(path.dirname(notifyScript), { recursive: true });
  fs.writeFileSync(notifyScript, buildRunnerScript(), "utf8");

  try {
    const opencode = CLI_ADAPTERS.find((a) => a.id === "opencode");
    const ocPath = opencode.install(home, notifyScript);
    assert.equal(opencode.isConfigured(home), true);
    // Node 18 treats .js without a "type":"module" package.json as CJS
    fs.writeFileSync(path.join(path.dirname(ocPath), "package.json"), '{"type":"module"}');
    const ocMod = await import(pathToFileURL(ocPath).href);
    // V1 >= 1.18.29 loads a default object and calls server() (V2 calls setup(); see opencode.test.mjs)
    const pluginInstance = await ocMod.default.server({}, {});
    assert.equal(typeof pluginInstance.event, "function");
    await pluginInstance.event({
      event: { type: "session.created", properties: { sessionID: "s1" } },
    });
    await pluginInstance.event({
      event: {
        type: "message.updated",
        properties: { info: { role: "user", sessionID: "s1" } },
      },
    });
    await pluginInstance.event({
      event: { type: "permission.updated", properties: { sessionID: "s1", status: "pending" } },
    });
    assert.equal(opencode.uninstall(home), true);
    assert.equal(opencode.isConfigured(home), false);

    const pi = CLI_ADAPTERS.find((a) => a.id === "pi");
    const piPath = pi.install(home, notifyScript);
    assert.equal(pi.isConfigured(home), true);
    // Node 18 treats .js without a "type":"module" package.json as CJS
    fs.writeFileSync(path.join(path.dirname(piPath), "package.json"), '{"type":"module"}');
    const piMod = await import(pathToFileURL(piPath).href);
    const handlers = {};
    piMod.default({
      on(name, fn) {
        handlers[name] = fn;
      },
    });
    assert.equal(typeof handlers.agent_start, "function");
    assert.equal(typeof handlers.agent_settled, "function");
    await handlers.agent_start({}, { sessionId: "pi-1" });
    await handlers.agent_settled({ message: "done" }, { sessionId: "pi-1" });
    assert.equal(pi.uninstall(home), true);
    assert.equal(pi.isConfigured(home), false);
  } finally {
    // The plugins' fire-and-forget hook processes may still have notify.mjs open (Windows), as in opencode.test.mjs.
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});

test("findBinaryOnPath detects binaries on custom PATH", () => {
  const binDir = makeTempHome();
  try {
    const filename = process.platform === "win32" ? "claude.cmd" : "claude";
    fs.writeFileSync(path.join(binDir, filename), "", "utf8");
    const found = findBinaryOnPath(["claude"], binDir);
    assert.ok(found && found.toLowerCase().endsWith(filename));
    assert.equal(findBinaryOnPath(["nonexistent-tool-xyz"], binDir), null);
  } finally {
    fs.rmSync(binDir, { recursive: true, force: true });
  }
});
