#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { c, closePrompts } from "../src/ui.mjs";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readPackageVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8")).version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function printHelp() {
  console.log(`
${c.bold("cli-ping")} v${readPackageVersion()} — zero-token mobile push notifications for AI coding agents (via ntfy)

${c.yellow("Setup")}
  npx cli-ping                     Interactive setup wizard
  cli-ping --yes                   Non-interactive setup with defaults / existing config
      --agents claude,codex        Agents to configure (ids: claude codex gemini copilot cursor qoder opencode pi)
      --server <url>               ntfy server (default https://ntfy.sh); token via CLI_PING_TOKEN env var
      --topic <name>               Exact topic (default: generated <prefix>-<16 hex>)
      --privacy <mode>             minimal | standard | detailed (default minimal)
      --min-seconds <n>            Skip "finished" alerts for turns shorter than n seconds
  cli-ping --dry-run               Show what setup would change, without writing anything

${c.yellow("Manage")}
  cli-ping --status                Config summary (secrets masked) and hook status per agent
  cli-ping --doctor [--offline]    Diagnose config, hooks, server, token and last delivery
  cli-ping --test                  Send a test notification
  cli-ping config [get [key]]      Show preferences (secrets masked)
  cli-ping config set <key> <val>  e.g. privacy standard | quietHours.enabled true | perAgent.codex.enabled false
  cli-ping config unset <key>      Restore a key's default
  cli-ping config reset            Reset preferences to safe defaults (keeps server, topic, token)
  cli-ping --export [file]         Export preferences (topic and token excluded; --include-secrets includes them)
  cli-ping --import <file>         Validate and import preferences
  cli-ping --history [--clear]     Show or clear local notification history (off by default)
  cli-ping --uninstall [--yes]     Remove all cli-ping hooks and ~/.cli-ping (add --dry-run to preview, --keep-config to keep it)

${c.yellow("Integrate any CLI")}
  cli-ping notify --agent <name> --event start|done|input|error [--session <id>] [--message <text>]

  cli-ping --help | --version
`);
}

const VALUE_FLAGS = new Set(["--agents", "--server", "--topic", "--privacy", "--min-seconds", "--agent", "--event", "--session", "--message", "--cwd", "--export", "--import"]);

/** Minimal parser: positionals plus --flag / --flag value / --flag=value. */
export function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("-")) {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    let value = eq > 0 ? arg.slice(eq + 1) : true;
    if (eq < 0 && VALUE_FLAGS.has(name) && i + 1 < argv.length && !argv[i + 1].startsWith("--")) value = argv[++i];
    flags[name] = value;
  }
  return { flags, positionals };
}

const str = (v) => (typeof v === "string" ? v : undefined);

async function main() {
  const { flags, positionals } = parseArgs(process.argv.slice(2));
  const has = (...names) => names.some((n) => flags[n] !== undefined || positionals[0] === n.replace(/^-+/, ""));
  const yes = Boolean(flags["--yes"] || flags["-y"]);
  const dryRun = Boolean(flags["--dry-run"]);

  if (flags["--help"] || flags["-h"] || positionals[0] === "help") return printHelp();
  if (flags["--version"] || flags["-v"]) return console.log(readPackageVersion());

  try {
    // Loaded lazily so --help/--version start fast.
    const [{ getHomeDir }, { runSetup }, cmds] = await Promise.all([
      import("../src/adapters/index.mjs"),
      import("../src/setup.mjs"),
      import("../src/commands.mjs"),
    ]);
    const { runConfig, runDoctor, runExport, runHistory, runImport, runNotify, runStatus, runTest, runUninstall } = cmds;
    const home = getHomeDir();
    if (positionals[0] === "notify") {
      await runNotify(home, {
        agent: str(flags["--agent"]),
        event: str(flags["--event"]),
        session: str(flags["--session"]),
        message: str(flags["--message"]),
        cwd: str(flags["--cwd"]),
        quiet: Boolean(flags["--quiet"]),
      });
    } else if (positionals[0] === "config") {
      runConfig(home, positionals.slice(1));
    } else if (has("--status")) {
      runStatus(home);
    } else if (has("--doctor")) {
      await runDoctor(home, { offline: Boolean(flags["--offline"]) });
    } else if (has("--uninstall")) {
      await runUninstall(home, { yes, dryRun, keepConfig: Boolean(flags["--keep-config"]) });
    } else if (has("--test")) {
      await runTest(home);
    } else if (flags["--export"] !== undefined || positionals[0] === "export") {
      runExport(home, { file: str(flags["--export"]) || positionals[1], includeSecrets: Boolean(flags["--include-secrets"]) });
    } else if (flags["--import"] !== undefined || positionals[0] === "import") {
      await runImport(home, { file: str(flags["--import"]) || positionals[1], yes });
    } else if (has("--history")) {
      runHistory(home, { clear: Boolean(flags["--clear"]) || positionals[1] === "clear" });
    } else if (positionals.length > 0) {
      throw new Error(`Unknown command '${positionals[0]}'. Run 'cli-ping --help'.`);
    } else {
      await runSetup(home, {
        yes,
        dryRun,
        flags: {
          agents: str(flags["--agents"]),
          server: str(flags["--server"]),
          topic: str(flags["--topic"]),
          privacy: str(flags["--privacy"]),
          minSeconds: str(flags["--min-seconds"]),
        },
      });
    }
  } catch (err) {
    if (err?.message === "ABORTED") {
      console.log("\nAborted.");
      process.exitCode = 130;
    } else {
      console.error(c.red(`Error: ${err.message}`));
      process.exitCode = 1;
    }
  } finally {
    closePrompts();
  }
}

await main();
