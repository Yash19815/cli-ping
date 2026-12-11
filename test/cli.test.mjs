import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";

const CLI_BIN = path.resolve("bin/cli-ping.mjs");

function runAsync(args, { input, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

test("cli-ping --help and --version succeed", () => {
  const help = spawnSync(process.execPath, [CLI_BIN, "--help"], {
    encoding: "utf8",
  });
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes("cli-ping"));
  assert.ok(help.stdout.includes("--status"));
  assert.ok(help.stdout.includes("--uninstall"));

  const ver = spawnSync(process.execPath, [CLI_BIN, "--version"], {
    encoding: "utf8",
  });
  assert.equal(ver.status, 0);
  assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+/);
});

test("cli-ping interactive wizard, --status, and --uninstall work end-to-end", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-e2e-"));
  // Create fake config dirs so Claude Code (#1) and Gemini CLI (#3) are auto-detected
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.mkdirSync(path.join(home, ".gemini"), { recursive: true });

  try {
    // Wizard step order:
    // Step 1 (multi-select): "" (accept detected Claude + Gemini)
    // Step 2 (server mode): "2" (custom URL), "http://127.0.0.1:1", "" (blank token)
    // Step 3 (topic): "dev"
    // Step 4 (minSeconds): "15"
    const answers = ["", "2", "http://127.0.0.1:1", "", "dev", "15"].join("\n");
    const setup = await runAsync([], {
      input: answers,
      env: { ...homeEnv(home), NO_COLOR: "1" },
    });

    assert.equal(setup.status, 0, setup.stderr);
    const cfgPath = path.join(home, ".cli-ping", "config.json");
    const runnerPath = path.join(home, ".cli-ping", "notify.mjs");
    assert.equal(fs.existsSync(cfgPath), true);
    assert.equal(fs.existsSync(runnerPath), true);

    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    assert.equal(cfg.serverUrl, "http://127.0.0.1:1");
    assert.match(cfg.topic, /^dev-[0-9a-f]{16}$/);
    assert.equal(cfg.minSeconds, 15);
    assert.ok(cfg.agents.includes("claude"));
    assert.ok(cfg.agents.includes("gemini"));

    assert.equal(
      fs.existsSync(path.join(home, ".claude", "settings.json")),
      true
    );
    assert.equal(
      fs.existsSync(path.join(home, ".gemini", "settings.json")),
      true
    );

    // --status
    const status = spawnSync(process.execPath, [CLI_BIN, "--status"], {
      env: { ...process.env, ...homeEnv(home), NO_COLOR: "1" },
      encoding: "utf8",
    });
    assert.equal(status.status, 0);
    // The topic is a secret on public ntfy: status shows only a masked form.
    assert.ok(!status.stdout.includes(cfg.topic));
    assert.ok(status.stdout.includes(`${cfg.topic.slice(0, 4)}…${cfg.topic.slice(-4)}`));
    assert.ok(status.stdout.includes("Claude Code"));
    assert.ok(status.stdout.includes("[configured]"));

    // --uninstall --yes
    const uninstall = spawnSync(
      process.execPath,
      [CLI_BIN, "--uninstall", "--yes"],
      {
        env: { ...process.env, ...homeEnv(home), NO_COLOR: "1" },
        encoding: "utf8",
      }
    );
    assert.equal(uninstall.status, 0);
    assert.equal(fs.existsSync(path.join(home, ".cli-ping")), false);

    // Verify hooks removed from settings.json
    const claudeAfter = JSON.parse(
      fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8")
    );
    assert.equal(claudeAfter.hooks, undefined);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("wizard: exact topic, cleared token, detailed privacy needs confirmation, re-run keeps topic", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-wiz-"));
  const cfgPath = path.join(home, ".cli-ping", "config.json");
  const env = { ...homeEnv(home), NO_COLOR: "1", CLI_PING_TOKEN: "" };
  try {
    // agents: none | server: self-hosted, existing URL, token "-" | topic: =exact | min 0 | privacy 3 + yes
    let r = await runAsync([], { input: ["none", "", "2", "2", "http://127.0.0.1:1", "-", "=my_exact-topic", "0", "3", "y"].join("\n"), env });
    assert.equal(r.status, 0, r.stderr);
    let cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    assert.equal(cfg.topic, "my_exact-topic");
    assert.equal(cfg.privacy, "detailed");
    assert.equal(cfg.minSeconds, 0);
    assert.deepEqual(cfg.agents, []);
    assert.equal(cfg.authToken, undefined);

    // Same server, Enter keeps topic; declining the detailed warning falls back to standard.
    r = await runAsync([], { input: ["none", "", "2", "2", "http://127.0.0.1:1", "", "", "", "3", "n"].join("\n"), env });
    assert.equal(r.status, 0, r.stderr);
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    assert.equal(cfg.topic, "my_exact-topic");
    assert.equal(cfg.privacy, "standard");

    // Invalid exact topic is rejected without touching the saved config.
    r = await runAsync([], { input: ["none", "", "2", "2", "http://127.0.0.1:1", "", "=bad topic!", "", ""].join("\n"), env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Invalid topic/);
    assert.equal(JSON.parse(fs.readFileSync(cfgPath, "utf8")).privacy, "standard");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("cli-ping dispatches live HTTP push notifications for wizard (with toggle) and --test", async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({
        url: req.url,
        method: req.method,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"id":"ok"}');
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-http-"));

  try {
    // Step 1: "none" clears, "2" toggles Codex CLI, "" confirms
    // Step 2: "2", URL, token
    // Step 3: "work"
    // Step 4: "10"
    const answers = [
      "none",
      "2",
      "",
      "2",
      `http://127.0.0.1:${port}`,
      "secret-token",
      "work",
      "10",
    ].join("\n");

    const setup = await runAsync([], {
      input: answers,
      env: { ...homeEnv(home), NO_COLOR: "1" },
    });
    assert.equal(setup.status, 0, setup.stderr);
    assert.equal(received.length, 1);
    assert.match(received[0].url, /^\/work-[0-9a-f]{16}$/);
    assert.equal(received[0].headers.authorization, "Bearer secret-token");
    assert.equal(received[0].headers.title, "cli-ping Setup Complete");
    // Codex is configured through native lifecycle hooks since v2.
    assert.equal(fs.existsSync(path.join(home, ".codex", "hooks.json")), true);
    // IR-19: Codex skips new or changed hooks until the user trusts them in /hooks.
    assert.ok(/Codex CLI.*open `.hooks` and trust the cli-ping hooks/.test(setup.stdout), setup.stdout);

    const testCmd = await runAsync(["--test"], {
      env: { ...homeEnv(home), NO_COLOR: "1" },
    });
    assert.equal(testCmd.status, 0, testCmd.stderr);
    assert.equal(received.length, 2);
    assert.equal(received[1].headers.title, "cli-ping Test");
  } finally {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
