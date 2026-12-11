import { homeEnv } from "../scripts/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { runDoctor, planUninstall } from "../src/commands.mjs";
import { buildRunnerScript } from "../src/runner.mjs";
import { CLI_ADAPTERS } from "../src/adapters/index.mjs";

const CLI_BIN = path.resolve("bin/cli-ping.mjs");
const TOPIC = "cmd-test-0123456789abcdef";

function home(config = { version: 2, serverUrl: "https://ntfy.example.com", topic: TOPIC, endpoint: `https://ntfy.example.com/${TOPIC}` }) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-cmd-"));
  fs.mkdirSync(path.join(h, ".cli-ping"));
  if (config) fs.writeFileSync(path.join(h, ".cli-ping", "config.json"), typeof config === "string" ? config : JSON.stringify(config));
  return h;
}
const cfgOf = (h) => JSON.parse(fs.readFileSync(path.join(h, ".cli-ping", "config.json"), "utf8"));
const cli = (args, h, input = "") =>
  spawnSync(process.execPath, [CLI_BIN, ...args], { env: { ...process.env, ...homeEnv(h), NO_COLOR: "1" }, encoding: "utf8", input });

function withExitCode(fn) {
  return async (...a) => {
    const prev = process.exitCode;
    try {
      return await fn(...a);
    } finally {
      process.exitCode = prev;
    }
  };
}

test("config get / set / unset / reset", () => {
  const h = home();
  try {
    assert.equal(cli(["config", "set", "quietHours.enabled", "true"], h).status, 0);
    assert.equal(cli(["config", "set", "titleTemplate", "{agent}", "·", "{project}"], h).status, 0);
    assert.equal(cfgOf(h).titleTemplate, "{agent} · {project}");
    assert.equal(cli(["config", "get", "quietHours.enabled"], h).stdout.trim(), "true");
    assert.equal(cli(["config", "unset", "quietHours"], h).status, 1, "only leaf keys are settable");
    assert.equal(cli(["config", "unset", "quietHours.enabled"], h).status, 0);
    assert.equal(cfgOf(h).quietHours.enabled, undefined);
    cli(["config", "set", "privacy", "detailed"], h);
    assert.equal(cli(["config", "reset"], h).status, 0);
    const after = cfgOf(h);
    assert.equal(after.privacy, "minimal");
    assert.equal(after.topic, TOPIC, "reset keeps the server and topic");
    assert.equal(cli(["config", "frobnicate"], h).status, 1);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("commands fail clearly when not configured or config is not JSON", () => {
  const none = home(null);
  const bad = home("{nope");
  try {
    assert.match(cli(["--test"], none).stderr, /not configured/);
    assert.match(cli(["config"], bad).stderr, /not valid JSON/);
    assert.match(cli(["--status"], bad).stdout, /not valid JSON/);
    const setup = cli(["--yes"], bad);
    assert.equal(setup.status, 1);
    assert.match(setup.stderr, /was not overwritten/);
    assert.equal(fs.readFileSync(path.join(bad, ".cli-ping", "config.json"), "utf8"), "{nope");
    assert.equal(cli(["bogus"], none).status, 1);
  } finally {
    fs.rmSync(none, { recursive: true, force: true });
    fs.rmSync(bad, { recursive: true, force: true });
  }
});

test("--history shows and clears entries; tolerates corrupted lines", () => {
  const h = home({ version: 2, endpoint: "https://ntfy.example.com/t", history: { enabled: true } });
  try {
    const state = path.join(h, ".cli-ping", "state");
    fs.mkdirSync(state);
    fs.writeFileSync(path.join(state, "history.jsonl"), '{"ts":"2026-01-01T00:00:00.000Z","agent":"claude","event":"done","sent":true}\n{broken\n');
    const shown = cli(["--history"], h);
    assert.match(shown.stdout, /claude\s+done\s+sent/);
    assert.equal(cli(["--history", "--clear"], h).status, 0);
    assert.match(cli(["--history"], h).stdout, /No history entries/);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("--import validates, confirms and keeps hooks untouched", () => {
  const h = home();
  const file = path.join(h, "in.json");
  try {
    fs.writeFileSync(file, JSON.stringify({ endpoint: "https://ntfy.example.com/new-topic", privacy: "standard" }));
    assert.match(cli(["--import", file], h, "n\n").stdout, /Cancelled/);
    assert.equal(cfgOf(h).topic, TOPIC);
    assert.equal(cli(["--import", file, "--yes"], h).status, 0);
    assert.equal(cfgOf(h).privacy, "standard");
    fs.writeFileSync(file, JSON.stringify({ endpoint: "https://ntfy.example.com/x", retries: 99 }));
    const rej = cli(["--import", file, "--yes"], h);
    assert.equal(rej.status, 1);
    assert.match(rej.stderr, /retries/);
    const out = path.join(h, "out.json");
    assert.equal(cli(["--export", out], h).status, 0);
    assert.equal(JSON.parse(fs.readFileSync(out, "utf8")).privacy, "standard");
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("--uninstall --dry-run changes nothing; --keep-config keeps ~/.cli-ping", () => {
  const h = home();
  try {
    const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
    claude.install(h, path.join(h, ".cli-ping", "notify.mjs"));
    const before = fs.readFileSync(claude.targetPath(h), "utf8");
    assert.equal(planUninstall(h).plans.filter((p) => p.content !== undefined && p.content !== p.before).length, 1);
    const dry = cli(["--uninstall", "--dry-run"], h);
    assert.match(dry.stdout, /Dry run complete/);
    assert.equal(fs.readFileSync(claude.targetPath(h), "utf8"), before);
    assert.match(cli(["--uninstall"], h, "n\n").stdout, /Cancelled/);
    assert.equal(cli(["--uninstall", "--yes", "--keep-config"], h).status, 0);
    assert.equal(claude.isConfigured(h), false);
    assert.equal(fs.existsSync(path.join(h, ".cli-ping", "config.json")), true);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test(
  "doctor reports runner, config, server, token and delivery state",
  withExitCode(async () => {
    const h = home({ version: 1, endpoint: `https://ntfy.example.com/${TOPIC}`, authToken: "tk_x", retries: 9 });
    try {
      const ok = async (url) => ({ ok: !url.endsWith("/v1/account"), status: url.endsWith("/v1/account") ? 401 : 200 });
      let r = await runDoctor(h, { fetchImpl: ok, print: false });
      const by = (area) => r.filter((x) => x.area === area).map((x) => x.level);
      assert.deepEqual(by("runner"), ["fail"]);
      assert.ok(by("config").includes("warn"), "invalid value and outdated schema are warnings");
      assert.deepEqual(by("server"), ["ok"]);
      assert.deepEqual(by("auth"), ["fail"]);
      assert.deepEqual(by("delivery"), ["info"]);

      fs.writeFileSync(path.join(h, ".cli-ping", "notify.mjs"), buildRunnerScript());
      fs.mkdirSync(path.join(h, ".cli-ping", "state"));
      fs.writeFileSync(path.join(h, ".cli-ping", "state", "status.json"), JSON.stringify({ lastError: { at: "2026-01-02", agent: "claude", category: "timeout" } }));
      r = await runDoctor(h, { offline: true, print: true });
      assert.ok(r.some((x) => x.area === "Claude Code" && /Config directory: .* \(default\)/.test(x.message)));
      assert.deepEqual(r.filter((x) => x.area === "runner").map((x) => x.level), ["ok"]);
      assert.ok(r.some((x) => x.area === "delivery" && x.level === "warn" && /timeout/.test(x.message)));
      assert.ok(r.some((x) => x.area === "server" && x.level === "info"));

      const down = async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      };
      r = await runDoctor(h, { fetchImpl: down, print: false });
      assert.ok(r.some((x) => x.area === "server" && x.level === "fail" && /ECONNREFUSED/.test(x.message)));
    } finally {
      fs.rmSync(h, { recursive: true, force: true });
    }
  })
);

test(
  "doctor reports an overridden agent config directory",
  withExitCode(async () => {
    const h = home();
    const override = path.join(h, "custom-codex");
    const previousCodexHome = process.env.CODEX_HOME;
    try {
      process.env.CODEX_HOME = override;
      const results = await runDoctor(h, { offline: true, print: false });
      assert.ok(results.some((result) =>
        result.area === "OpenAI Codex CLI" &&
        result.message === `Config directory: ${override} ($CODEX_HOME)`
      ));
    } finally {
      if (previousCodexHome === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = previousCodexHome;
      fs.rmSync(h, { recursive: true, force: true });
    }
  })
);

test(
  "doctor flags plain HTTP to public hosts and hooks pointing at another runner",
  withExitCode(async () => {
    const h = home({ version: 2, endpoint: "http://ntfy.example.com/t" });
    try {
      fs.mkdirSync(path.join(h, ".claude"));
      CLI_ADAPTERS.find((a) => a.id === "claude").install(h, path.join(os.tmpdir(), "old-home", ".cli-ping", "notify.mjs"));
      const r = await runDoctor(h, { offline: true, print: false });
      assert.ok(r.some((x) => x.area === "server" && x.level === "warn" && /Plain HTTP/.test(x.message)));
      assert.ok(r.some((x) => x.area === "Claude Code" && x.level === "warn" && /different runner/.test(x.message)));
    } finally {
      fs.rmSync(h, { recursive: true, force: true });
    }
  })
);

test("uninstall leaves malformed agent files alone and reports failure", () => {
  const h = home();
  try {
    const settings = path.join(h, ".claude", "settings.json");
    fs.mkdirSync(path.dirname(settings));
    fs.writeFileSync(settings, "{broken");
    const gemini = CLI_ADAPTERS.find((a) => a.id === "gemini");
    gemini.install(h, path.join(h, ".cli-ping", "notify.mjs"));
    const r = cli(["--uninstall", "--yes"], h);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Invalid JSON/);
    assert.equal(fs.readFileSync(settings, "utf8"), "{broken");
    assert.equal(gemini.isConfigured(h), false, "other agents are still cleaned up");
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test(
  "doctor without config fails clearly; masking handles odd input",
  withExitCode(async () => {
    const none = home(null);
    const bad = home("[1,");
    try {
      const r = await runDoctor(none, { offline: true, print: false });
      assert.ok(r.some((x) => x.area === "config" && x.level === "fail" && /No config/.test(x.message)));
      const r2 = await runDoctor(bad, { offline: true, print: false });
      assert.ok(r2.some((x) => x.area === "config" && x.level === "fail" && /not valid JSON/.test(x.message)));
      const { maskEndpoint, mask } = await import("../src/config.mjs");
      assert.equal(maskEndpoint("not a url at all"), "not … all");
      assert.equal(mask("not a url at all"), "not … all");
      assert.equal(mask("short"), "*****");
      assert.equal(mask(""), "");
    } finally {
      fs.rmSync(none, { recursive: true, force: true });
      fs.rmSync(bad, { recursive: true, force: true });
    }
  })
);

test("--test exits 1 with a reason when the server is unreachable", () => {
  const h = home({ version: 2, endpoint: "http://127.0.0.1:1/t" });
  try {
    const r = cli(["--test"], h);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Test notification failed: network error/);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("--help documents every command and --version matches package.json", () => {
  const h = home(null);
  try {
    const help = cli(["--help"], h).stdout;
    for (const s of ["--doctor", "--dry-run", "--status", "--test", "--uninstall", "--export", "--import", "--history", "config set", "notify"]) {
      assert.ok(help.includes(s), s);
    }
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    assert.equal(cli(["--version"], h).stdout.trim(), pkg.version);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("IR-15: a hook that cannot be removed keeps the runtime; a rerun after the fix completes", () => {
  const h = home();
  try {
    const runner = path.join(h, ".cli-ping", "notify.mjs");
    fs.writeFileSync(runner, buildRunnerScript());
    const claude = CLI_ADAPTERS.find((a) => a.id === "claude");
    const gemini = CLI_ADAPTERS.find((a) => a.id === "gemini");
    claude.install(h, runner);
    gemini.install(h, runner);
    const settings = path.join(h, ".claude", "settings.json");
    const good = JSON.parse(fs.readFileSync(settings, "utf8"));
    const odd = JSON.stringify({ ...good, hooks: { ...good.hooks, Stop: [...good.hooks.Stop, "stray"] } }, null, 2);
    fs.writeFileSync(settings, odd);

    const r = cli(["--uninstall", "--yes"], h);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /remains/);
    assert.ok(fs.existsSync(runner), "runtime kept: Claude's hooks still call it");
    assert.equal(fs.readFileSync(settings, "utf8"), odd, "refused file is byte-identical");
    assert.equal(gemini.isConfigured(h), false, "other agents are still cleaned up");

    // An unmanaged event with an unknown shape is preserved, not normalised away.
    fs.writeFileSync(settings, JSON.stringify({ ...good, hooks: { ...good.hooks, SessionStart: { future: "shape" } } }, null, 2));
    const again = cli(["--uninstall", "--yes"], h);
    assert.equal(again.status, 0, again.stdout);
    assert.equal(claude.isConfigured(h), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")).hooks.SessionStart, { future: "shape" });
    assert.ok(!fs.existsSync(path.join(h, ".cli-ping")), "runtime removed once nothing references it");
    assert.equal(cli(["--uninstall", "--yes"], h).status, 0, "repeated uninstall is a no-op");
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});

test("IR-15: an unreadable agent file counts as unverified and keeps the runtime", () => {
  const h = home();
  try {
    fs.mkdirSync(path.join(h, ".gemini", "settings.json"), { recursive: true }); // a folder where a file belongs
    const r = cli(["--uninstall", "--yes"], h);
    assert.equal(r.status, 1, r.stdout);
    assert.ok(fs.existsSync(path.join(h, ".cli-ping", "config.json")));
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});
