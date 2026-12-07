import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { CLI_ADAPTERS, findBinaryOnPath } from "../src/adapters.mjs";

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-adapters-"));
}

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

    // Gemini CLI checks --json-stdout flag
    const gemini = CLI_ADAPTERS.find((a) => a.id === "gemini");
    gemini.install(home, notifyScript);
    assert.equal(gemini.isConfigured(home), true);
    const geminiCfg = JSON.parse(fs.readFileSync(gemini.targetPath(home), "utf8"));
    assert.ok(geminiCfg.hooks.BeforeAgent[0].hooks[0].command.includes("--json-stdout"));
    assert.ok(geminiCfg.hooks.AfterAgent[0].hooks[0].command.includes("--json-stdout"));
    assert.ok(geminiCfg.hooks.Notification[0].hooks[0].command.includes("--json-stdout"));
    assert.equal(gemini.uninstall(home), true);
    assert.equal(gemini.isConfigured(home), false);

    // Qoder CLI
    const qoder = CLI_ADAPTERS.find((a) => a.id === "qoder");
    qoder.install(home, notifyScript);
    assert.equal(qoder.isConfigured(home), true);
    assert.equal(qoder.uninstall(home), true);
    assert.equal(qoder.isConfigured(home), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("Copilot and Cursor adapters merge and uninstall cleanly", () => {
  const home = makeTempHome();
  const notifyScript = path.join(home, ".cli-ping", "notify.mjs");

  try {
    const copilot = CLI_ADAPTERS.find((a) => a.id === "copilot");
    copilot.install(home, notifyScript);
    assert.equal(copilot.isConfigured(home), true);
    const copilotCfg = JSON.parse(fs.readFileSync(copilot.targetPath(home), "utf8"));
    assert.equal(copilotCfg.version, 1);
    assert.equal(copilotCfg.hooks.userPromptSubmitted.length, 1);
    assert.equal(copilotCfg.hooks.sessionEnd.length, 1);
    assert.ok(copilotCfg.hooks.sessionEnd[0].bash);
    assert.ok(copilotCfg.hooks.sessionEnd[0].powershell);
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
    assert.equal(cursor.isConfigured(home), true);
    const cursorCfg = JSON.parse(fs.readFileSync(cursorPath, "utf8"));
    assert.equal(cursorCfg.hooks.stop.length, 2);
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
  fs.copyFileSync(
    path.resolve("src/notify.mjs"),
    notifyScript
  );

  try {
    const opencode = CLI_ADAPTERS.find((a) => a.id === "opencode");
    const ocPath = opencode.install(home, notifyScript);
    assert.equal(opencode.isConfigured(home), true);
    const ocMod = await import(pathToFileURL(ocPath).href);
    const pluginInstance = await ocMod.default();
    assert.equal(typeof pluginInstance.event, "function");
    // Invoke event without config present (should be non-blocking no-op)
    await pluginInstance.event({
      event: { type: "session.created", properties: { sessionID: "s1" } },
    });
    assert.equal(opencode.uninstall(home), true);
    assert.equal(opencode.isConfigured(home), false);

    const pi = CLI_ADAPTERS.find((a) => a.id === "pi");
    const piPath = pi.install(home, notifyScript);
    assert.equal(pi.isConfigured(home), true);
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
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("findBinaryOnPath detects binaries on custom PATH", () => {
  const binDir = makeTempHome();
  try {
    const filename = process.platform === "win32" ? "claude.cmd" : "claude";
    fs.writeFileSync(path.join(binDir, filename), "", "utf8");
    const found = findBinaryOnPath(["claude"], binDir);
    assert.ok(found && found.endsWith(filename));
    assert.equal(findBinaryOnPath(["nonexistent-tool-xyz"], binDir), null);
  } finally {
    fs.rmSync(binDir, { recursive: true, force: true });
  }
});
