import { homeEnv, AGENT_DIR_VARS } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { CLI_ADAPTERS, detectAdapters } from "../src/adapters/index.mjs";
import { buildRunnerScript } from "../src/runner.mjs";

const CLI = path.resolve("bin/cli-ping.mjs");
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `cli-ping-${p}-`));

// Each agent's documented override and where its cli-ping file must land.
const RELOCATED = {
  claude: ["CLAUDE_CONFIG_DIR", (d) => path.join(d, "settings.json")],
  codex: ["CODEX_HOME", (d) => path.join(d, "hooks.json")],
  gemini: ["GEMINI_CLI_HOME", (d) => path.join(d, ".gemini", "settings.json")],
  copilot: ["COPILOT_HOME", (d) => path.join(d, "hooks", "cli-ping.json")],
  opencode: ["XDG_CONFIG_HOME", (d) => path.join(d, "opencode", "plugins", "cli-ping.js")],
  pi: ["PI_CODING_AGENT_DIR", (d) => path.join(d, "extensions", "cli-ping.js")],
};
const RELOCATED_CONFIG_DIR = {
  claude: (d) => d,
  codex: (d) => d,
  gemini: (d) => path.join(d, ".gemini"),
  copilot: (d) => d,
  opencode: (d) => path.join(d, "opencode"),
  pi: (d) => d,
};

function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

test("doctor adapter config details report defaults and every supported override", () => {
  const home = path.resolve("/isolated/agent-home");
  const cleared = Object.fromEntries(AGENT_DIR_VARS.map((name) => [name, ""]));
  withEnv(cleared, () => {
    const defaults = new Map(detectAdapters(home).map(({ adapter, configDir }) => [adapter.id, configDir]));
    const defaultPaths = {
      claude: path.join(home, ".claude"),
      codex: path.join(home, ".codex"),
      gemini: path.join(home, ".gemini"),
      copilot: path.join(home, ".copilot"),
      cursor: path.join(home, ".cursor"),
      qoder: path.join(home, ".qoder"),
      opencode: path.join(home, ".config", "opencode"),
      pi: path.join(home, ".pi", "agent"),
    };
    assert.equal(defaults.size, 8, "all eight supported agents are included");
    for (const [id, configDir] of Object.entries(defaultPaths)) {
      assert.deepEqual(defaults.get(id), { path: configDir, source: "default" }, `${id} default config directory`);
    }

    for (const [id, [envVar, expectedFile]] of Object.entries(RELOCATED)) {
      const override = path.resolve("/custom", id);
      const adapter = CLI_ADAPTERS.find((item) => item.id === id);
      withEnv({ [envVar]: override }, () => {
        assert.deepEqual(adapter.configDirInfo(home), {
          path: RELOCATED_CONFIG_DIR[id](override),
          source: `$${envVar}`,
        }, `${id} reports its override`);
      });
    }
  });
});

const filesUnder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }) : []);

test("IR-07: every adapter installs, detects and uninstalls at its agent's relocated folder only", () => {
  for (const adapter of CLI_ADAPTERS) {
    const home = tmp("home");
    const moved = tmp("moved");
    const runner = path.join(home, ".cli-ping", "notify.mjs");
    const spec = RELOCATED[adapter.id];
    try {
      withEnv(Object.fromEntries(AGENT_DIR_VARS.map((v) => [v, ""])), () => {
        if (spec) process.env[spec[0]] = moved;
        const target = adapter.targetPath(home);
        assert.equal(target, spec ? spec[1](moved) : target, `${adapter.id} target`);
        if (!spec) assert.ok(target.startsWith(home), `${adapter.id} has no override and stays in the home folder`);
        assert.equal(adapter.install(home, runner), target);
        assert.ok(fs.existsSync(target), `${adapter.id} wrote ${target}`);
        assert.equal(adapter.isConfigured(home), true);
        assert.equal(adapter.detect(home, ""), true);
        if (spec) assert.deepEqual(filesUnder(home), [], `${adapter.id} left the default folder alone`);
        assert.equal(adapter.uninstall(home), true);
        assert.equal(adapter.isConfigured(home), false);
      });
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
      fs.rmSync(moved, { recursive: true, force: true });
    }
  }
});

test("IR-07: Pi expands a leading ~ in PI_CODING_AGENT_DIR; Claude keeps the path as given", () => {
  const pi = CLI_ADAPTERS.find((a) => a.id === "pi");
  const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
  const home = path.resolve("/h");
  withEnv({ PI_CODING_AGENT_DIR: "~/pi-agent", CLAUDE_CONFIG_DIR: path.resolve("/abs/claude-work") }, () => {
    assert.equal(pi.targetPath(home), path.join(home, "pi-agent", "extensions", "cli-ping.js"));
    assert.equal(claude.targetPath(home), path.join(path.resolve("/abs/claude-work"), "settings.json"));
  });
});

test("IR-07: CLI_PING_HOME moves only cli-ping's files; --uninstall cleans CODEX_HOME and keeps the default profile untouched", () => {
  const own = tmp("own");
  const profile = tmp("profile");
  const codexHome = tmp("codexhome");
  const env = { ...process.env, ...homeEnv(profile), CLI_PING_HOME: own, CODEX_HOME: codexHome, NO_COLOR: "1" };
  try {
    const codex = CLI_ADAPTERS.find((a) => a.id === "codex");
    fs.mkdirSync(path.join(own, ".cli-ping"), { recursive: true });
    const runner = path.join(own, ".cli-ping", "notify.mjs");
    fs.writeFileSync(runner, buildRunnerScript());
    withEnv({ CODEX_HOME: codexHome }, () => codex.install(profile, runner));
    assert.ok(fs.readFileSync(path.join(codexHome, "hooks.json"), "utf8").includes("notify.mjs"));

    const status = spawnSync(process.execPath, [CLI, "--status"], { env, encoding: "utf8" });
    assert.ok(status.stdout.includes(path.join(codexHome, "hooks.json")), status.stdout);

    const r = spawnSync(process.execPath, [CLI, "--uninstall", "--yes"], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const left = path.join(codexHome, "hooks.json");
    assert.ok(!fs.existsSync(left) || !fs.readFileSync(left, "utf8").includes("notify.mjs"), "hook removed from CODEX_HOME");
    assert.ok(!fs.existsSync(path.join(own, ".cli-ping")), "runtime removed from CLI_PING_HOME");
    assert.deepEqual(filesUnder(profile), [], "nothing written to the default profile");
  } finally {
    for (const d of [own, profile, codexHome]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test("IR-07: the installed runtime reads the config next to itself, without CLI_PING_HOME", () => {
  const base = tmp("base");
  const elsewhere = tmp("elsewhere");
  try {
    const runner = path.join(base, ".cli-ping", "notify.mjs");
    fs.mkdirSync(path.dirname(runner), { recursive: true });
    fs.writeFileSync(runner, buildRunnerScript());
    const run = () => {
      const env = { ...process.env, ...homeEnv(elsewhere), CLI_PING_DEBUG: "1" };
      delete env.CLI_PING_HOME;
      return spawnSync(process.execPath, [runner, "--agent", "X", "--event", "input", "--payload", "{}"], { env, encoding: "utf8" }).stderr.trim();
    };
    assert.equal(run(), "cli-ping: missing_config");
    fs.writeFileSync(path.join(base, ".cli-ping", "config.json"), JSON.stringify({ endpoint: "http://127.0.0.1:9/t", agents: [] }));
    assert.notEqual(run(), "cli-ping: missing_config", "found its own config");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(elsewhere, { recursive: true, force: true });
  }
});
