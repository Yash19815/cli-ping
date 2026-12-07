#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import {
  CLI_ADAPTERS,
  detectAdapters,
  getHomeDir,
  getNotifyScriptPath,
} from "../src/adapters/index.mjs";
import { buildRunnerScript, loadConfig } from "../src/runner.mjs";
import {
  PUBLIC_NTFY_URL,
  detectLocalLanIpv4,
  generateTopic,
  normalizeServerUrl,
  sendPush,
} from "../src/ntfy.mjs";
import {
  DEFAULT_NTFY_PORT,
  getDockerInstallPlan,
  installDocker,
  isDockerDaemonRunning,
  isDockerInstalled,
  pullAndStartNtfyContainer,
  tryStartDockerDaemon,
  validatePort,
  waitForNtfyHealth,
} from "../src/docker.mjs";
import { c, closePrompts, multiSelect, promptConfirm, promptLine } from "../src/ui.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "..");

function readPackageVersion() {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8")
    );
    return pkg.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

function printHelp() {
  console.log(`
${c.bold("cli-ping")} v${readPackageVersion()} — Zero-token mobile push notifications via ntfy

${c.yellow("Usage:")}
  npx cli-ping              Run the interactive setup wizard
  cli-ping --status         Show current config and hook status across all 8 AI CLIs
  cli-ping --test           Send a live test notification using saved config
  cli-ping --uninstall      Remove cli-ping hooks/plugins and ~/.cli-ping state
  cli-ping --yes            Accept defaults in setup or skip uninstall prompt
  cli-ping --help           Show this help message
  cli-ping --version        Show version
`);
}

function getCliPingDir(home) {
  return path.join(home, ".cli-ping");
}

function installRunner(home) {
  const destRunner = getNotifyScriptPath(home);
  fs.mkdirSync(path.dirname(destRunner), { recursive: true });
  fs.writeFileSync(destRunner, buildRunnerScript(), "utf8");
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(destRunner, 0o755);
    } catch {
      // Non-fatal
    }
  }
  return destRunner;
}

function saveConfig(home, config) {
  const dir = getCliPingDir(home);
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, "config.json");
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configPath;
}

async function runStatus(home) {
  const cfg = loadConfig(home);
  const runnerPath = getNotifyScriptPath(home);
  const runnerExists = fs.existsSync(runnerPath);

  console.log("");
  console.log(c.bold(c.cyan("cli-ping status")));
  console.log("");

  if (cfg) {
    const minSec = cfg.minSeconds ?? cfg.minDurationSec ?? 10;
    console.log(`  Config       : ${path.join(getCliPingDir(home), "config.json")}`);
    console.log(`  Runner       : ${runnerPath} ${runnerExists ? c.green("(ok)") : c.red("(missing)")}`);
    console.log(`  Server URL   : ${cfg.serverUrl}`);
    console.log(`  Topic        : ${c.yellow(cfg.topic)}`);
    console.log(`  Endpoint     : ${cfg.endpoint}`);
    console.log(`  Min Duration : ${minSec}s (permission/input alerts always immediate)`);
  } else {
    console.log(c.yellow("  Not configured yet. Run `npx cli-ping` to set up."));
  }

  console.log("");
  console.log(c.bold("Supported AI CLIs:"));
  const results = detectAdapters(home);
  for (const item of results) {
    const installedBadge = item.detected
      ? c.green(`detected (${item.detectedVia})`)
      : c.dim("not detected");
    const hookBadge = item.configured
      ? c.green("configured")
      : c.dim("not configured");
    console.log(
      `  - ${item.adapter.name.padEnd(20)} [${installedBadge}] [${hookBadge}]`
    );
    console.log(`    ${c.dim(item.targetPath)}`);
  }
  console.log("");
}

async function runTest(home) {
  const cfg = loadConfig(home);
  if (!cfg || !cfg.endpoint) {
    console.error(c.red("cli-ping is not configured. Run `npx cli-ping` first."));
    process.exitCode = 1;
    return;
  }

  console.log(`Sending test notification to ${c.cyan(cfg.endpoint)} ...`);
  try {
    await sendPush({
      endpoint: cfg.endpoint,
      title: "cli-ping Test",
      message: `Live test from ${os.hostname()} (${cfg.topic})`,
      priority: "high",
      tags: "rocket",
      authToken: cfg.authToken || "",
    });
    console.log(c.green("[OK] Test notification dispatched!"));
  } catch (err) {
    console.error(c.red(`[!] Failed to reach ${cfg.endpoint}: ${err.message}`));
    process.exitCode = 1;
  }
}

async function runUninstall(home, yesMode) {
  console.log("");
  console.log(c.bold(c.yellow("cli-ping uninstall")));
  if (!yesMode) {
    const confirmed = await promptConfirm(
      "Remove all cli-ping hooks/plugins and ~/.cli-ping directory?",
      false
    );
    if (!confirmed) {
      console.log("Cancelled.");
      return;
    }
  }

  let removedHooks = 0;
  for (const adapter of CLI_ADAPTERS) {
    try {
      const removed = adapter.uninstall(home);
      if (removed) {
        removedHooks += 1;
        console.log(`  ${c.green("[-]")} Removed hook: ${adapter.name} (${adapter.targetPath(home)})`);
      }
    } catch (err) {
      console.error(`  ${c.red("[!]")} Failed for ${adapter.name}: ${err.message}`);
    }
  }

  const cliPingDir = getCliPingDir(home);
  if (fs.existsSync(cliPingDir)) {
    fs.rmSync(cliPingDir, { recursive: true, force: true });
    console.log(`  ${c.green("[-]")} Removed directory: ${cliPingDir}`);
  }

  if (removedHooks === 0) {
    console.log(c.dim("  No active cli-ping hooks were found."));
  }
  console.log(c.green("\nUninstall complete."));
}

async function runWizard(home, yesMode) {
  console.log("");
  console.log(c.bold(c.cyan("======================================================================")));
  console.log(c.bold(c.cyan("  cli-ping — Zero-Token Mobile Push Notifications for AI Coding CLIs")));
  console.log(c.bold(c.cyan("======================================================================")));
  console.log("");

  const existingCfg = loadConfig(home);

  // Step 1: Auto-detect & multi-select installed AI CLIs
  const detection = detectAdapters(home);
  let selectedIds;

  if (yesMode) {
    selectedIds = detection.filter((d) => d.detected).map((d) => d.adapter.id);
  } else {
    const items = detection.map((d) => {
      const tags = [];
      if (d.detected) tags.push(`detected via ${d.detectedVia}`);
      if (d.configured) tags.push("already configured");
      return {
        label: d.adapter.name,
        hint: tags.length ? `(${tags.join(", ")})` : "(not detected)",
        value: d.adapter.id,
        detected: d.detected,
        selected: d.detected || d.configured,
      };
    });

    selectedIds = await multiSelect(
      "STEP 1: Select AI CLIs to configure",
      items
    );
  }

  // Step 2: Server Mode
  let serverUrl = PUBLIC_NTFY_URL;
  let authToken = "";
  let localDockerPort = null;

  if (!yesMode) {
    console.log("");
    console.log(c.yellow("STEP 2: Choose ntfy Server"));
    console.log("  [1] Public ntfy.sh (Recommended — works anywhere over Wi-Fi & 5G/LTE)");
    console.log("  [2] Self-hosted / Local ntfy server");
    const defaultMode =
      existingCfg?.serverUrl && existingCfg.serverUrl !== PUBLIC_NTFY_URL ? "2" : "1";
    const mode = await promptLine("Enter choice [1 or 2]", defaultMode);

    if (mode === "2") {
      const detectedIp = detectLocalLanIpv4();
      if (detectedIp) {
        console.log(`  -> Detected local LAN IPv4: ${c.green(detectedIp)}`);
      }

      console.log("");
      console.log("  Self-hosted setup mode:");
      console.log("    [1] Local Docker container (auto-detect/install Docker, pull binwiederhier/ntfy)");
      console.log("    [2] Existing self-hosted ntfy URL");
      const subChoice = await promptLine("  Enter choice [1 or 2]", "1");

      const directUrl = /^https?:\/\//i.test(subChoice)
        ? normalizeServerUrl(subChoice)
        : null;

      if (subChoice === "1") {
        // 1. Detect / install Docker
        if (!isDockerInstalled()) {
          console.log(c.yellow("  [!] Docker is not installed on this machine."));
          const plan = getDockerInstallPlan();
          if (!plan.cmd) {
            throw new Error(
              `No supported package manager found to auto-install Docker. Install Docker manually from ${plan.manualUrl} and re-run.`
            );
          }
          const installOk = await promptConfirm(
            `  Install Docker automatically using '${plan.cmd}'?`,
            true
          );
          if (!installOk) {
            throw new Error(
              `Docker is required for local container mode. Install from ${plan.manualUrl} or choose an existing ntfy URL.`
            );
          }
          console.log(c.cyan("  [*] Installing Docker..."));
          const res = installDocker();
          if (!res.installed) {
            throw new Error(
              `Docker installation did not complete (exit code ${res.exitCode ?? "unknown"}). Install manually from ${res.manualUrl}.`
            );
          }
          console.log(c.green("  [OK] Docker installed."));
        } else {
          console.log(c.green("  [OK] Docker CLI detected."));
        }

        // 2. Ensure Docker daemon is running
        if (!isDockerDaemonRunning()) {
          console.log(c.yellow("  [*] Docker daemon is not running; attempting to start it..."));
          tryStartDockerDaemon();
          let daemonReady = false;
          for (let i = 0; i < 15; i += 1) {
            await new Promise((r) => setTimeout(r, 2000));
            if (isDockerDaemonRunning()) {
              daemonReady = true;
              break;
            }
          }
          if (!daemonReady) {
            await promptLine(
              "  Start Docker Desktop / daemon manually, then press Enter to continue",
              "ready"
            );
            if (!isDockerDaemonRunning()) {
              throw new Error("Docker daemon is still not reachable.");
            }
          }
          console.log(c.green("  [OK] Docker daemon is running."));
        }

        // 3. Ask port (default 8085)
        let port = DEFAULT_NTFY_PORT;
        while (true) {
          const rawPort = await promptLine(
            "  Enter port for local ntfy container",
            String(DEFAULT_NTFY_PORT)
          );
          const parsedPort = validatePort(rawPort);
          if (parsedPort !== null) {
            port = parsedPort;
            break;
          }
          console.log(c.red("  Please enter a valid port number between 1 and 65535."));
        }
        localDockerPort = port;

        // 4. Confirm LAN IP for NTFY_BASE_URL & mobile access
        const fallbackIp = detectedIp || "192.168.1.100";
        const lanIp = await promptLine(
          "  Confirm LAN IPv4 address for mobile devices",
          fallbackIp
        );
        serverUrl = `http://${lanIp}:${port}`;

        // 5. Pull binwiederhier/ntfy and start container
        console.log(c.cyan(`  [*] Pulling binwiederhier/ntfy and starting container on port ${port}...`));
        const started = pullAndStartNtfyContainer({
          port,
          baseUrl: serverUrl,
        });
        console.log(
          c.green(`  [OK] Container '${started.containerName}' running on ${serverUrl}`)
        );
        await waitForNtfyHealth(serverUrl);
      } else {
        const detectedUrl = `http://${detectedIp || "192.168.1.100"}:8085`;
        if (directUrl) {
          serverUrl = directUrl;
        } else {
          while (true) {
            const defaultUrl =
              existingCfg?.serverUrl && existingCfg.serverUrl !== PUBLIC_NTFY_URL
                ? existingCfg.serverUrl
                : detectedUrl;
            const rawUrl = await promptLine("Enter self-hosted ntfy base URL", defaultUrl);
            const normalized = normalizeServerUrl(rawUrl);
            if (normalized) {
              serverUrl = normalized;
              break;
            }
            console.log(c.red("  Please enter a valid http:// or https:// URL."));
          }
        }
      }

      authToken = await promptLine(
        "Optional ntfy access token (leave blank if none)",
        ""
      );
    }
  }

  // Step 3: Topic
  let topic;
  if (yesMode) {
    topic = existingCfg?.topic || generateTopic("cli-ping");
  } else {
    console.log("");
    console.log(c.yellow("STEP 3: Configure Private Topic / Channel"));
    if (serverUrl === PUBLIC_NTFY_URL) {
      console.log(
        c.dim("  Enter a short prefix; a 16-hex random secret suffix will be appended.")
      );
      const prefix = await promptLine("Topic prefix", "cli-ping");
      topic = generateTopic(prefix);
    } else {
      console.log(
        c.dim("  Enter a prefix to generate <prefix>-<16-hex>, or type an exact topic starting with '=' (e.g. =my-alerts).")
      );
      const input = await promptLine("Topic prefix or =exact-topic", "cli-ping");
      if (input.startsWith("=") && input.slice(1).trim()) {
        topic = input.slice(1).trim();
      } else {
        topic = generateTopic(input);
      }
    }
    console.log(`  -> Topic: ${c.green(topic)}`);
  }

  const endpoint = `${serverUrl}/${topic}`;

  // Step 4: Minimum duration filter
  let minSeconds = existingCfg?.minSeconds ?? existingCfg?.minDurationSec ?? 10;
  if (!yesMode) {
    console.log("");
    console.log(c.yellow("STEP 4: Per-Session Minimum Duration Filter"));
    console.log(
      c.dim("  Skips noisy alerts for fast replies under N seconds. Input/permission prompts ALWAYS fire immediately.")
    );
    const rawSec = await promptLine(
      "Minimum task duration in seconds [0 = notify always]",
      String(minSeconds)
    );
    const parsed = Number.parseInt(rawSec, 10);
    if (Number.isInteger(parsed) && parsed >= 0) {
      minSeconds = parsed;
    }
  }

  // Step 5: Write runner, config, and merge hooks/plugins
  console.log("");
  console.log(c.cyan("Applying configuration..."));
  const runnerPath = installRunner(home);
  console.log(`  ${c.green("[+]")} Installed shared runner : ${runnerPath}`);

  const configData = {
    version: 1,
    serverUrl,
    topic,
    endpoint,
    minSeconds,
    ...(authToken ? { authToken } : {}),
    agents: selectedIds,
    updatedAt: new Date().toISOString(),
  };
  const configPath = saveConfig(home, configData);
  console.log(`  ${c.green("[+]")} Saved config            : ${configPath}`);

  const configuredAdapters = [];
  for (const id of selectedIds) {
    const adapter = CLI_ADAPTERS.find((a) => a.id === id);
    if (!adapter) continue;
    try {
      const target = adapter.install(home, runnerPath);
      configuredAdapters.push(adapter);
      console.log(`  ${c.green("[+]")} Configured ${adapter.name.padEnd(18)}: ${target}`);
    } catch (err) {
      console.error(`  ${c.red("[!]")} Failed ${adapter.name}: ${err.message}`);
    }
  }

  // Step 6: Live test notification
  console.log("");
  console.log(`Sending live test notification to ${c.cyan(endpoint)} ...`);
  try {
    await sendPush({
      endpoint,
      title: "cli-ping Setup Complete",
      message: `Hooks live! Subscribe to '${topic}' in the ntfy app.`,
      priority: "high",
      tags: "rocket",
      authToken,
    });
    console.log(c.green("  [OK] Test notification dispatched successfully!"));
  } catch (err) {
    console.log(c.red(`  [!] Could not reach ${endpoint}: ${err.message}`));
  }

  // Step 7: Mobile instructions
  console.log("");
  console.log(c.bold(c.green("======================================================================")));
  console.log(c.bold(c.green("  SUBSCRIBE ON ANDROID & IPHONE (ntfy)")));
  console.log(c.bold(c.green("======================================================================")));
  console.log("  1. Install the free 'ntfy' app (Google Play / F-Droid / Apple App Store).");
  console.log("  2. Tap '+' (Subscribe to topic) and enter:");
  console.log(`     Topic Name         : ${c.yellow(topic)}`);
  if (serverUrl === PUBLIC_NTFY_URL) {
    console.log(`     Use another server : ${c.yellow("OFF (default https://ntfy.sh)")}`);
  } else {
    console.log(`     Use another server : ${c.yellow("ON")}`);
    console.log(`     Server URL         : ${c.yellow(serverUrl)}`);
  }
  console.log("  3. Tap Subscribe. Treat the topic string like a password.");

  if (localDockerPort && process.platform === "win32") {
    console.log("");
    console.log(c.yellow(`  Windows Firewall note (if phone times out on port ${localDockerPort}):`));
    console.log(
      c.dim(
        `    New-NetFirewallRule -DisplayName 'ntfy LAN ${localDockerPort}' -Direction Inbound -Protocol TCP -LocalPort ${localDockerPort} -Action Allow`
      )
    );
  }

  if (configuredAdapters.length > 0) {
    console.log("");
    console.log("  4. Reload any already-running CLI sessions to pick up the new hooks:");
    for (const adapter of configuredAdapters) {
      console.log(`     - ${adapter.name.padEnd(18)}: ${adapter.reloadHint}`);
    }
  }
  console.log(c.bold(c.green("======================================================================")));
  console.log("");
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const home = getHomeDir();

  if (args.has("--help") || args.has("-h")) {
    printHelp();
    return;
  }
  if (args.has("--version") || args.has("-v")) {
    console.log(readPackageVersion());
    return;
  }

  const yesMode = args.has("--yes") || args.has("-y");

  try {
    if (args.has("--status") || args.has("status")) {
      await runStatus(home);
    } else if (args.has("--uninstall") || args.has("uninstall")) {
      await runUninstall(home, yesMode);
    } else if (args.has("--test") || args.has("test")) {
      await runTest(home);
    } else {
      await runWizard(home, yesMode);
    }
  } catch (err) {
    if (err?.message === "ABORTED") {
      console.log("\nAborted.");
      process.exit(130);
    }
    console.error(c.red(`Error: ${err.message}`));
    process.exit(1);
  } finally {
    closePrompts();
  }
}

await main();
