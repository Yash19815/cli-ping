// Cross-adapter contract: idempotent install, unrelated config preserved,
// clean uninstall, and hook commands that cannot pollute model context.
import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { spawn } from "node:child_process";
import { CLI_ADAPTERS } from "../src/adapters/index.mjs";
import { isNoop } from "../src/fsutil.mjs";
import { asArray } from "../src/adapters/shared.mjs";

const JSON_TARGETS = ["claude", "gemini", "qoder", "codex", "copilot", "cursor"];

function seedUserHook(adapter, home) {
  const file = adapter.targetPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const userCmd = "echo user-hook";
  let seed;
  if (adapter.id === "copilot") seed = { version: 1, hooks: { agentStop: [{ type: "command", bash: userCmd, powershell: userCmd }] } };
  else if (adapter.id === "cursor") seed = { version: 1, hooks: { stop: [{ command: userCmd }] } };
  else seed = { model: "keep-me", hooks: { Stop: [{ hooks: [{ type: "command", command: userCmd }] }], AfterAgent: [{ hooks: [{ type: "command", command: userCmd }] }] } };
  fs.writeFileSync(file, JSON.stringify(seed, null, 2));
  return userCmd;
}

for (const adapter of CLI_ADAPTERS) {
  test(`${adapter.name}: install is idempotent, preserves user config and uninstalls cleanly`, () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), `cli-ping-compat-${adapter.id}-`));
    const runner = path.join(home, ".cli-ping", "notify.mjs");
    try {
      const userCmd = JSON_TARGETS.includes(adapter.id) ? seedUserHook(adapter, home) : null;
      adapter.install(home, runner);
      const first = fs.readFileSync(adapter.targetPath(home), "utf8");
      assert.ok(asArray(adapter.planInstall(home, runner)).every(isNoop), "second install plans no change");
      adapter.install(home, runner);
      assert.equal(fs.readFileSync(adapter.targetPath(home), "utf8"), first);
      assert.equal(adapter.isConfigured(home), true);

      if (JSON_TARGETS.includes(adapter.id)) {
        const parsed = JSON.parse(first);
        assert.ok(first.includes(userCmd), "user hook kept");
        if (parsed.model) assert.equal(parsed.model, "keep-me");
        // Claude and Qoder add plain stdout to model context: their hooks must not request JSON output.
        const flag = first.includes("--json-stdout");
        assert.equal(flag, !["claude", "qoder"].includes(adapter.id), "--json-stdout only where stdout must be JSON");
      }

      assert.equal(adapter.uninstall(home), true);
      assert.equal(adapter.isConfigured(home), false);
      if (userCmd) assert.ok(fs.readFileSync(adapter.targetPath(home), "utf8").includes(userCmd), "user hook survives uninstall");
      else assert.equal(fs.existsSync(adapter.targetPath(home)), false);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
}

test("adapters refuse unexpected shapes and unsafe runner paths instead of guessing", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-shape-"));
  try {
    const runner = path.join(home, ".cli-ping", "notify.mjs");
    const cases = [
      ["claude", "[]", /root value must be an object/],
      ["claude", '{"hooks": []}', /"hooks" must be an object/],
      ["cursor", '{"hooks": "x"}', /"hooks" must be an object/],
    ];
    for (const [id, text, re] of cases) {
      const adapter = CLI_ADAPTERS.find((a) => a.id === id);
      fs.mkdirSync(path.dirname(adapter.targetPath(home)), { recursive: true });
      fs.writeFileSync(adapter.targetPath(home), text);
      assert.throws(() => adapter.planInstall(home, runner), re, `${id}: ${text}`);
      assert.equal(fs.readFileSync(adapter.targetPath(home), "utf8"), text);
    }
    const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
    fs.writeFileSync(claude.targetPath(home), "");
    for (const bad of ['/tmp/a"b/notify.mjs', "/tmp/$HOME/notify.mjs", "/tmp/a`b/notify.mjs"]) {
      assert.throws(() => claude.planInstall(home, bad), /Unsupported characters/);
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("plugin files that cli-ping did not write are never overwritten", () => {
  for (const id of ["opencode", "pi"]) {
    const adapter = CLI_ADAPTERS.find((a) => a.id === id);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-own-"));
    try {
      const file = adapter.targetPath(home);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "// my own plugin\n");
      assert.throws(() => adapter.install(home, path.join(home, "r.mjs")), /not managed by cli-ping/);
      assert.equal(adapter.uninstall(home), false);
      assert.equal(fs.readFileSync(file, "utf8"), "// my own plugin\n");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  }
});

test("generic integration: `cli-ping notify` delivers start/done with duration for any CLI", async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-generic-"));
  fs.mkdirSync(path.join(home, ".cli-ping"));
  fs.writeFileSync(
    path.join(home, ".cli-ping", "config.json"),
    JSON.stringify({ version: 2, endpoint: `http://127.0.0.1:${server.address().port}/t`, minSeconds: 0, privacy: "detailed" })
  );
  const run = (args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [path.resolve("bin/cli-ping.mjs"), "notify", ...args], { env: { ...process.env, ...homeEnv(home) } });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("close", (status) => resolve({ status, out: out.trim() }));
    });
  try {
    assert.deepEqual(await run(["--agent", "Aider", "--event", "start", "--session", "build-42"]), { status: 0, out: "timer_started" });
    const done = await run(["--agent", "Aider", "--event", "done", "--session", "build-42", "--message", "deploy key ghp_abcdefghijklmnopqrstuvwxyz0123 rotated"]);
    assert.deepEqual(done, { status: 0, out: "sent" });
    assert.equal(received.length, 1);
    assert.equal(received[0].headers.title, "Aider");
    assert.match(received[0].body, /^Task finished after \d+s\ndeploy key \[REDACTED\] rotated$/);
  } finally {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
