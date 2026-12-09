import fs from "node:fs";
import path from "node:path";
import { CLI_ADAPTERS, detectAdapters, getNotifyScriptPath } from "./adapters/index.mjs";
import { asArray } from "./adapters/shared.mjs";
import { buildRunnerScript } from "./runner.mjs";
import { CONFIG_VERSION, configDir, getConfigPath, maskEndpoint, migrateConfig, readConfigStatus, sameOrigin } from "./config.mjs";
import { PRIVACY_MODES, normalizeConfig } from "./notify-runtime.mjs";
import { acquireLock, applyPlans, isNoop, readTextOrNull } from "./fsutil.mjs";
import {
  PUBLIC_NTFY_URL,
  detectLocalLanIpv4,
  generateTopic,
  isInsecureRemoteUrl,
  isValidTopic,
  normalizeServerUrl,
  sendPush,
} from "./ntfy.mjs";
import {
  DEFAULT_CONTAINER_NAME,
  DEFAULT_NTFY_PORT,
  buildRunArgs,
  dockerEnv,
  dockerOwner,
  getDaemonStartHint,
  getDockerInstallPlan,
  inspectContainer,
  installDocker,
  isDockerDaemonRunning,
  isDockerInstalled,
  isPortFree,
  pullAndStartNtfyContainer,
  resolveDockerEndpoint,
  tryStartDockerDaemon,
  validatePort,
  waitForNtfyHealth,
} from "./docker.mjs";
import { c, multiSelect, promptConfirm, promptLine } from "./ui.mjs";

const DOCKER = { isDockerInstalled, getDockerInstallPlan, installDocker, isDockerDaemonRunning, tryStartDockerDaemon, getDaemonStartHint, inspectContainer, isPortFree, pullAndStartNtfyContainer, resolveDockerEndpoint, waitForNtfyHealth };
const IO = { promptLine, promptConfirm };

const LINE = "======================================================================";

/** All file changes setup would make, in apply order. */
export function planSetup(home, config) {
  const runnerPath = getNotifyScriptPath(home);
  const plans = [
    { filePath: runnerPath, before: readTextOrNull(runnerPath), content: buildRunnerScript(), label: "cli-ping runner", skipBackup: true },
    {
      filePath: getConfigPath(home),
      before: readTextOrNull(getConfigPath(home)),
      content: `${JSON.stringify(config, null, 2)}\n`,
      mode: 0o600,
      label: "cli-ping config",
      skipBackup: true,
    },
  ];
  const errors = [];
  for (const id of config.agents) {
    const adapter = CLI_ADAPTERS.find((a) => a.id === id);
    if (!adapter) continue;
    try {
      for (const p of asArray(adapter.planInstall(home, runnerPath))) plans.push({ ...p, label: adapter.name });
    } catch (err) {
      errors.push({ adapter, message: err.message });
    }
  }
  return { plans, errors, runnerPath };
}

export function describePlan(plan) {
  if (isNoop(plan)) return "unchanged";
  if (plan.content === null) return "delete";
  return plan.before === null ? "create" : "update";
}

export function printPlans(plans) {
  for (const p of plans) {
    const action = describePlan(p);
    const color = action === "unchanged" ? c.dim : action === "delete" ? c.red : c.green;
    console.log(`  ${color(`[${action}]`.padEnd(12))} ${(p.label || "").padEnd(20)} ${p.filePath}`);
  }
}

/** Apply setup plans as one transaction under the setup lock. */
export function applySetup(home, plans) {
  fs.mkdirSync(configDir(home), { recursive: true, mode: 0o700 });
  const release = acquireLock(path.join(configDir(home), "setup.lock"));
  try {
    applyPlans(plans);
    // v1 kept timers in ~/.cli-ping/timers; v2 uses ~/.cli-ping/state.
    fs.rmSync(path.join(configDir(home), "timers"), { recursive: true, force: true });
  } finally {
    release();
  }
}

export async function chooseDockerServer({ detectedIp, dryRun, deps = DOCKER, io = IO, platform = process.platform, pollMs = 2000, owner = "" }) {
  console.log("");
  console.log(c.bold("  Local Docker ntfy server"));
  if (!deps.isDockerInstalled()) {
    const plan = deps.getDockerInstallPlan(platform);
    console.log(c.yellow("  [!] Docker is not installed."));
    if (!plan.cmd || dryRun) {
      throw new Error(`Install Docker from ${plan.manualUrl}, then run cli-ping again (or choose an existing ntfy URL).`);
    }
    console.log(`  cli-ping can run: ${c.cyan(`${plan.cmd} ${plan.args.join(" ")}`)}`);
    console.log(c.dim("  This installs Docker Desktop system-wide and may ask for administrator approval."));
    const ok = await io.promptConfirm("  Run this installer now?", false);
    if (!ok) throw new Error(`Docker is required for this option. Install it from ${plan.manualUrl}.`);
    const res = deps.installDocker(platform, { consent: true });
    if (!res.installed) throw new Error(`Docker installation did not complete (exit ${res.exitCode ?? "unknown"}). Install manually: ${res.manualUrl}`);
    console.log(c.green("  [OK] Docker installed."));
  }

  // Identify the engine once and pin every later command to it (IR-10).
  const engine = deps.resolveDockerEndpoint();
  if (!engine.local) {
    throw new Error(
      `The Docker context '${engine.context}' points to ${engine.host}, which is not this computer. The local server option only manages a Docker engine on this computer: switch with 'docker context use default' (or unset DOCKER_HOST), or choose an existing ntfy URL.`
    );
  }
  console.log(c.dim(`  Docker engine: ${engine.context} (${engine.host})`));
  const env = dockerEnv(engine.host);

  if (!dryRun && !deps.isDockerDaemonRunning({ env })) {
    console.log(c.yellow("  [!] The Docker engine is not running."));
    const launch = platform !== "linux" && (await io.promptConfirm("  Launch Docker Desktop now?", true));
    if (launch) deps.tryStartDockerDaemon(platform, { consent: true });
    else console.log(`  Start it yourself: ${c.cyan(deps.getDaemonStartHint(platform))}`);
    let ready = false;
    for (let i = 0; i < 30 && !ready; i += 1) {
      await new Promise((r) => setTimeout(r, pollMs));
      ready = deps.isDockerDaemonRunning({ env });
    }
    if (!ready) {
      await io.promptLine("  Press Enter once Docker is running", "");
      if (!deps.isDockerDaemonRunning({ env })) throw new Error(`Docker engine is still not reachable. ${deps.getDaemonStartHint(platform)}`);
    }
  }

  let port;
  while (port === undefined) {
    const parsed = validatePort(await io.promptLine("  Port for the ntfy container", String(DEFAULT_NTFY_PORT)));
    if (parsed === null) console.log(c.red("  Enter a port between 1 and 65535."));
    else port = parsed;
  }

  console.log("");
  console.log("  Who should be able to reach this server?");
  console.log("    [1] Devices on my local network (phone on the same Wi-Fi) — binds 0.0.0.0");
  console.log("    [2] This computer only (use with your own tunnel/VPN) — binds 127.0.0.1");
  const exposure = await io.promptLine("  Enter choice [1 or 2]", "1");
  const bindAddress = exposure === "2" ? "127.0.0.1" : "0.0.0.0";

  let host = "127.0.0.1";
  if (bindAddress === "0.0.0.0") {
    host = await io.promptLine("  LAN IPv4 address your phone will use", detectedIp || "192.168.1.100");
    console.log(c.dim("  Anyone on this network who knows the topic can read or send notifications unless you enable access control."));
  }
  const baseUrl = normalizeServerUrl(`http://${host}:${port}`);
  if (!baseUrl) throw new Error(`Invalid host: ${host}`);

  const auth = await io.promptConfirm("  Enable ntfy access control (deny anonymous access; you create a user and token)?", false);
  console.log(c.dim("  iOS: instant delivery from a self-hosted server needs poll requests relayed via ntfy.sh"));
  console.log(c.dim("  (it sends a hash of the topic URL, never the message). Android does not need it."));
  const upstream = await io.promptConfirm("  Relay iOS wake-ups through ntfy.sh?", false);

  const containerName = DEFAULT_CONTAINER_NAME;
  const opts = { port, baseUrl, bindAddress, containerName, upstream, auth };

  if (dryRun) {
    console.log(c.cyan(`  [dry-run] would run: docker ${buildRunArgs(opts).join(" ")}`));
    return { serverUrl: baseUrl, docker: opts };
  }

  const existing = deps.inspectContainer(containerName, { env });
  if (existing.exists && !existing.managed) {
    throw new Error(`A container named '${containerName}' exists and was not created by cli-ping; it was left untouched.`);
  }
  if (!existing.exists && !(await deps.isPortFree(port, bindAddress))) {
    throw new Error(`Port ${port} is already in use on ${bindAddress}. Choose another port.`);
  }
  if (existing.exists && !(await io.promptConfirm(`  Replace the existing cli-ping container '${containerName}'? (its data volume is kept)`, true))) {
    throw new Error("Cancelled: existing container kept.");
  }
  console.log(c.cyan(`  [*] Pulling the pinned ntfy image and starting '${containerName}'...`));
  const started = await deps.pullAndStartNtfyContainer({ ...opts, env, owner, healthImpl: deps.waitForNtfyHealth });
  console.log(c.green(`  [OK] ntfy is answering on port ${port}${started.reused ? " (existing container reused)" : ""}.`));
  if (auth) {
    console.log("");
    console.log(c.yellow("  Access control is on. Create a user and a token, then paste the token below:"));
    console.log(c.cyan(`    docker exec -it ${containerName} ntfy user add --role=admin <name>`));
    console.log(c.cyan(`    docker exec -it ${containerName} ntfy token add <name>`));
  }
  return { serverUrl: baseUrl, docker: opts };
}

/** Interactive (or --yes) setup. */
export async function runSetup(home, { yes = false, dryRun = false, flags = {} } = {}) {
  console.log("");
  console.log(c.bold(c.cyan(LINE)));
  console.log(c.bold(c.cyan("  cli-ping — Zero-token mobile push notifications for AI coding agents")));
  console.log(c.bold(c.cyan(LINE)));
  if (dryRun) console.log(c.yellow("  Dry run: nothing will be written, installed or started."));
  console.log("");

  const status = readConfigStatus(home);
  if (status.parseError) {
    throw new Error(`${status.file} is not valid JSON (${status.parseError}). Fix it by hand, or move it aside and run cli-ping again to recreate it; it was not overwritten.`);
  }
  const existing = status.exists ? migrateConfig(status.raw) : null;

  // Step 1: agents
  const detection = detectAdapters(home);
  let agents;
  if (flags.agents) {
    agents = flags.agents.split(",").map((s) => s.trim()).filter(Boolean);
    const unknown = agents.filter((id) => !CLI_ADAPTERS.some((a) => a.id === id));
    if (unknown.length) throw new Error(`Unknown agent id(s): ${unknown.join(", ")}. Valid: ${CLI_ADAPTERS.map((a) => a.id).join(", ")}`);
  } else if (yes) {
    agents = detection.filter((d) => d.detected || d.configured).map((d) => d.adapter.id);
  } else {
    agents = await multiSelect(
      "STEP 1: Select AI CLIs to configure",
      detection.map((d) => {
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
      })
    );
  }

  // Step 2: server
  let serverUrl = existing?.serverUrl || PUBLIC_NTFY_URL;
  // A token entered now (or via CLI_PING_TOKEN) wins; a stored one is reused only for the same server.
  let authToken = process.env.CLI_PING_TOKEN || "";
  let tokenChosen = Boolean(authToken);
  let docker = null;
  if (flags.server) {
    serverUrl = normalizeServerUrl(flags.server);
    if (!serverUrl) throw new Error(`Invalid --server URL: ${flags.server}`);
  }
  if (!yes && !flags.server) {
    console.log("");
    console.log(c.yellow("STEP 2: Choose ntfy server"));
    console.log("  [1] Public ntfy.sh (works on Wi-Fi and mobile data; topic name is the only secret)");
    console.log("  [2] Self-hosted / local ntfy server");
    const mode = await promptLine("Enter choice [1 or 2]", serverUrl !== PUBLIC_NTFY_URL ? "2" : "1");
    if (mode === "2") {
      const detectedIp = detectLocalLanIpv4();
      console.log("");
      console.log("  Self-hosted setup:");
      console.log("    [1] Start a local Docker container (pinned binwiederhier/ntfy image)");
      console.log("    [2] Use an existing ntfy server URL");
      const sub = await promptLine("  Enter choice [1 or 2]", "2");
      if (sub === "1") {
        ({ serverUrl, docker } = await chooseDockerServer({ detectedIp, dryRun, owner: dockerOwner(configDir(home)) }));
      } else {
        const fallback = serverUrl !== PUBLIC_NTFY_URL ? serverUrl : `http://${detectedIp || "192.168.1.100"}:${DEFAULT_NTFY_PORT}`;
        const direct = /^https?:\/\//i.test(sub) ? normalizeServerUrl(sub) : null;
        serverUrl = direct;
        while (!serverUrl) {
          serverUrl = normalizeServerUrl(await promptLine("Self-hosted ntfy base URL", fallback));
          if (!serverUrl) console.log(c.red("  Enter a valid http:// or https:// URL without credentials."));
        }
      }
      if (isInsecureRemoteUrl(serverUrl)) {
        console.log(c.yellow("  [!] This is plain HTTP to a public host: the topic and token travel unencrypted. Use https:// if you can."));
      }
      const tokenInput = await promptLine("Optional ntfy access token (Enter keeps the current one for the same server, '-' clears it)", "");
      if (tokenInput === "-") [authToken, tokenChosen] = ["", true];
      else if (tokenInput) [authToken, tokenChosen] = [tokenInput, true];
    } else {
      serverUrl = PUBLIC_NTFY_URL;
      [authToken, tokenChosen] = ["", true];
    }
  }
  if (!tokenChosen && existing?.authToken) {
    if (sameOrigin(serverUrl, existing.endpoint || existing.serverUrl)) authToken = existing.authToken;
    else console.log(c.yellow("  [!] The server changed, so the stored access token was not reused. Enter it again or set CLI_PING_TOKEN."));
  }

  // Step 3: topic
  let topic = flags.topic || (existing?.serverUrl === serverUrl ? existing?.topic : "") || "";
  if (topic && !isValidTopic(topic)) throw new Error(`Invalid topic '${topic}': use 1-64 letters, digits, '-' or '_'.`);
  if (!yes && !flags.topic) {
    console.log("");
    console.log(c.yellow("STEP 3: Topic"));
    console.log(c.dim("  On ntfy.sh a topic is not a private channel: anyone who knows the name can read and post."));
    console.log(c.dim("  A random 16-hex suffix makes it hard to guess. Treat it like a password."));
    const hint = serverUrl === PUBLIC_NTFY_URL ? "Topic prefix" : "Topic prefix or =exact-topic";
    const input = await promptLine(`${hint} (Enter keeps the current topic)`, topic ? "" : "cli-ping");
    if (input.startsWith("=") && serverUrl !== PUBLIC_NTFY_URL) {
      topic = input.slice(1).trim();
      if (!isValidTopic(topic)) throw new Error(`Invalid topic '${topic}'.`);
    } else if (input) {
      topic = generateTopic(input);
    }
  }
  if (!topic) topic = generateTopic("cli-ping");

  // Step 4: privacy + duration
  let privacy = flags.privacy || existing?.privacy || "minimal";
  if (!PRIVACY_MODES.includes(privacy)) throw new Error(`--privacy must be one of ${PRIVACY_MODES.join(", ")}`);
  let minSeconds = flags.minSeconds !== undefined ? Number(flags.minSeconds) : existing?.minSeconds ?? 10;
  if (!Number.isInteger(minSeconds) || minSeconds < 0) throw new Error("--min-seconds must be a non-negative integer");
  if (!yes) {
    // Order kept from v1 (topic, duration) so piped answer files still line up.
    console.log("");
    console.log(c.yellow("STEP 4: Minimum task duration"));
    console.log(c.dim("  Skip 'finished' alerts for turns shorter than N seconds. Input/permission alerts always fire."));
    const raw = await promptLine("Minimum duration in seconds [0 = always]", String(minSeconds));
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 0) minSeconds = parsed;

    console.log("");
    console.log(c.yellow("STEP 5: Privacy"));
    console.log("  [1] minimal  — agent name and event only (default)");
    console.log("  [2] standard — adds duration, notification type and optional project name");
    console.log("  [3] detailed — adds a redacted excerpt of the agent's message (may include code or text from your session)");
    const pick = await promptLine("Enter choice [1-3]", String(PRIVACY_MODES.indexOf(privacy) + 1));
    privacy = PRIVACY_MODES[Number(pick) - 1] || privacy;
    if (privacy === "detailed") {
      const sure = await promptConfirm("  Detailed mode sends message text to the ntfy server. Redaction is best effort, not a guarantee. Continue?", false);
      if (!sure) privacy = "standard";
    }
  }

  const config = {
    ...(existing || {}),
    version: CONFIG_VERSION,
    serverUrl,
    topic,
    endpoint: `${serverUrl}/${topic}`,
    privacy,
    minSeconds,
    agents,
    updatedAt: new Date().toISOString(),
  };
  if (authToken) config.authToken = authToken;
  else delete config.authToken;
  const check = normalizeConfig(config);
  if (check.fatal || check.errors.length) throw new Error(`Generated config is invalid: ${check.errors.join("; ")}`);

  // Step 6: plan + apply
  const { plans, errors } = planSetup(home, config);
  console.log("");
  console.log(c.cyan(dryRun ? "Planned changes (dry run):" : "Applying configuration:"));
  printPlans(plans);
  for (const e of errors) console.log(`  ${c.red("[error]".padEnd(12))} ${e.adapter.name.padEnd(20)} ${e.message}`);
  if (errors.length) {
    throw new Error(`${errors.length} agent configuration(s) cannot be updated safely; nothing was changed. Fix the files above or deselect those agents.`);
  }
  if (dryRun) {
    console.log("");
    console.log(c.green("Dry run complete. No files were written."));
    return { config, plans, dryRun: true };
  }
  try {
    applySetup(home, plans);
  } catch (err) {
    throw new Error(`${err.message}${err.rolledBack ? ` Rolled back ${err.rolledBack.length} file(s).` : ""}`);
  }
  console.log(c.green(`  [OK] Saved ${plans.filter((p) => !isNoop(p)).length} change(s). Backups of edited agent files end in .cli-ping.bak`));

  // Step 7: live test
  console.log("");
  console.log(`Sending a test notification to ${c.cyan(maskEndpoint(config.endpoint))} ...`);
  try {
    await sendPush({
      endpoint: config.endpoint,
      title: "cli-ping Setup Complete",
      message: "Hooks installed. You will be notified when your agent finishes or needs you.",
      priority: "default",
      tags: "rocket",
      authToken,
    });
    console.log(c.green("  [OK] Test notification accepted by the server."));
  } catch (err) {
    console.log(c.red(`  [!] Test notification failed: ${err.message}. Run 'cli-ping --doctor'.`));
  }

  printSubscribeInstructions(config, docker);
  const configured = agents.map((id) => CLI_ADAPTERS.find((a) => a.id === id)).filter(Boolean);
  if (configured.length) {
    console.log("");
    console.log("  Reload running agent sessions so they pick up the hooks:");
    for (const a of configured) console.log(`     - ${a.name.padEnd(20)}: ${a.reloadHint}`);
  }
  console.log(c.bold(c.green(LINE)));
  return { config, plans };
}

function printSubscribeInstructions(config, docker) {
  console.log("");
  console.log(c.bold(c.green(LINE)));
  console.log(c.bold(c.green("  SUBSCRIBE ON YOUR PHONE (ntfy app for Android or iOS)")));
  console.log(c.bold(c.green(LINE)));
  console.log("  1. Install 'ntfy' (Google Play, F-Droid or the App Store).");
  console.log("  2. Tap '+' and subscribe to:");
  console.log(`       Topic              : ${c.yellow(config.topic)}`);
  if (config.serverUrl === PUBLIC_NTFY_URL) {
    console.log(`       Use another server : ${c.yellow("OFF (default https://ntfy.sh)")}`);
  } else {
    console.log(`       Use another server : ${c.yellow("ON")}`);
    console.log(`       Server URL         : ${c.yellow(config.serverUrl)}`);
  }
  console.log("  3. Keep the topic private. On ntfy.sh, anyone who knows it can read your alerts.");
  if (docker && docker.bindAddress === "0.0.0.0" && process.platform === "win32") {
    console.log("");
    console.log(c.yellow(`  Windows Firewall: if your phone times out, allow inbound TCP ${docker.port} (run as administrator):`));
    console.log(c.dim(`    New-NetFirewallRule -DisplayName 'cli-ping ntfy ${docker.port}' -Direction Inbound -Protocol TCP -LocalPort ${docker.port} -Profile Private -Action Allow`));
  }
}
