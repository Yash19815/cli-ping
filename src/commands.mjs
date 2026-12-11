import fs from "node:fs";
import path from "node:path";
import { CLI_ADAPTERS, detectAdapters, getNotifyScriptPath } from "./adapters/index.mjs";
import { asArray } from "./adapters/shared.mjs";
import { buildRunnerScript } from "./runner.mjs";
import {
  CONFIG_VERSION,
  DEFAULTS,
  configDir,
  exportConfig,
  getPath,
  isSettableKey,
  mask,
  maskEndpoint,
  migrateConfig,
  normalizeConfig,
  parseValue,
  prepareImport,
  readConfigStatus,
  saveConfig,
  setPath,
} from "./config.mjs";
import { EVENT_KINDS, getStateDir, notifyEvent, sanitizeAgentName } from "./notify-runtime.mjs";
import { acquireLock, applyPlans, isNoop, readTextOrNull, writeFileAtomic } from "./fsutil.mjs";
import { isInsecureRemoteUrl, isPrivateHost, sendPush } from "./ntfy.mjs";
import { DEFAULT_CONTAINER_NAME, inspectContainer, isDockerDaemonRunning, isDockerInstalled } from "./docker.mjs";
import { describePlan, printPlans } from "./setup.mjs";
import { c, promptConfirm } from "./ui.mjs";

const OK = () => c.green("[OK]  ");
const WARN = () => c.yellow("[WARN]");
const FAIL = () => c.red("[FAIL]");

function requireConfig(home) {
  const st = readConfigStatus(home);
  if (!st.exists) throw new Error("cli-ping is not configured. Run `npx cli-ping` first.");
  if (st.parseError) throw new Error(`${st.file} is not valid JSON: ${st.parseError}`);
  if (st.fatal) throw new Error(`${st.file} is unusable: ${st.errors.join("; ")}`);
  return st;
}

export function runStatus(home) {
  const st = readConfigStatus(home);
  const runnerPath = getNotifyScriptPath(home);
  console.log("");
  console.log(c.bold(c.cyan("cli-ping status")));
  console.log("");
  if (!st.exists) {
    console.log(c.yellow("  Not configured yet. Run `npx cli-ping` to set up."));
  } else if (st.parseError) {
    console.log(c.red(`  Config file is not valid JSON: ${st.file}`));
  } else {
    const cfg = st.config;
    console.log(`  Config       : ${st.file}`);
    console.log(`  Runner       : ${runnerPath} ${fs.existsSync(runnerPath) ? c.green("(ok)") : c.red("(missing)")}`);
    console.log(`  Server URL   : ${cfg.serverUrl || "(from endpoint)"}`);
    console.log(`  Topic        : ${mask(cfg.topic)}  ${c.dim("(masked; see config.json)")}`);
    console.log(`  Endpoint     : ${maskEndpoint(cfg.endpoint)}`);
    console.log(`  Access token : ${cfg.authToken ? "set (hidden)" : "none"}`);
    console.log(`  Privacy      : ${cfg.privacy}`);
    console.log(`  Min Duration : ${cfg.minSeconds}s (permission/input alerts always immediate)`);
    console.log(`  Quiet hours  : ${cfg.quietHours.enabled ? `${cfg.quietHours.start}-${cfg.quietHours.end}${cfg.quietHours.allowUrgent ? " (input alerts still sent)" : ""}` : "off"}`);
    console.log(`  History      : ${cfg.history.enabled ? `on (last ${cfg.history.maxEntries})` : "off"}`);
    if (st.errors.length) console.log(c.yellow(`  Warnings     : ${st.errors.join("; ")}`));
  }
  console.log("");
  console.log(c.bold("Supported AI CLIs:"));
  for (const item of detectAdapters(home)) {
    const installed = item.detected ? c.green(`detected (${item.detectedVia})`) : c.dim("not detected");
    const hook = item.configured ? c.green("configured") : c.dim("not configured");
    console.log(`  - ${item.adapter.name.padEnd(20)} [${installed}] [${hook}]`);
    console.log(`    ${c.dim(item.targetPath)}`);
  }
  console.log("");
}

export async function runTest(home) {
  const { config } = requireConfig(home);
  console.log(`Sending test notification to ${c.cyan(maskEndpoint(config.endpoint))} ...`);
  try {
    await sendPush({
      endpoint: config.endpoint,
      title: "cli-ping Test",
      message: "If you can read this, cli-ping can reach your phone.",
      priority: "high",
      tags: "rocket",
      authToken: config.authToken || "",
    });
    console.log(c.green("[OK] Test notification accepted by the server."));
    console.log(c.dim("     If it does not appear on your phone, check the topic and server in the ntfy app."));
  } catch (err) {
    console.error(c.red(`[!] Test notification failed: ${err.message}`));
    process.exitCode = 1;
  }
}

/** Plans for removing every cli-ping hook (unconfigured adapters plan no-ops). */
export function planUninstall(home) {
  const plans = [];
  const errors = [];
  for (const adapter of CLI_ADAPTERS) {
    try {
      for (const p of asArray(adapter.planUninstall(home))) plans.push({ ...p, label: adapter.name });
    } catch (err) {
      errors.push({ adapter, message: err.message });
    }
  }
  return { plans, errors };
}

/** Agent files that still reference the cli-ping runtime after an uninstall pass. */
export function findResidualHooks(home, plans = []) {
  const files = new Set(plans.map((p) => p.filePath));
  for (const adapter of CLI_ADAPTERS) {
    files.add(adapter.targetPath(home));
    for (const extra of adapter.extraPaths?.(home) || []) files.add(extra);
  }
  const residual = [];
  for (const file of files) {
    let text;
    try {
      text = readTextOrNull(file);
    } catch {
      residual.push(file); // unreadable: cannot verify it is clean
      continue;
    }
    if (text && text.includes(".cli-ping") && text.includes("notify.mjs")) residual.push(file);
  }
  return residual;
}

export async function runUninstall(home, { yes = false, dryRun = false, keepConfig = false } = {}) {
  console.log("");
  console.log(c.bold(c.yellow(`cli-ping uninstall${dryRun ? " (dry run)" : ""}`)));
  const { plans, errors } = planUninstall(home);
  const changes = plans.filter((p) => !isNoop(p));
  printPlans(changes);
  for (const e of errors) console.log(`  ${c.red("[error]".padEnd(12))} ${e.adapter.name.padEnd(20)} ${e.message}`);
  const dir = configDir(home);
  if (fs.existsSync(dir) && !keepConfig) console.log(`  ${c.red("[delete]".padEnd(12))} ${"cli-ping state".padEnd(20)} ${dir}`);
  if (dryRun) {
    console.log(c.green("\nDry run complete. Nothing was removed."));
    return;
  }
  if (!yes && !(await promptConfirm("Remove the changes listed above?", false))) {
    console.log("Cancelled.");
    return;
  }
  if (errors.length) console.log(c.yellow("  Some agent files could not be read; they were left unchanged."));
  const release = fs.existsSync(dir) ? acquireLock(path.join(dir, "setup.lock")) : () => {};
  try {
    applyPlans(changes, { backup: false });
  } finally {
    release();
  }
  // The runtime and its config must outlive every hook that still calls them.
  const residual = findResidualHooks(home, plans);
  if (errors.length || residual.length) {
    process.exitCode = 1;
    for (const file of residual) console.log(`  ${c.red("[remains]".padEnd(12))} ${file}`);
    console.log(c.yellow(`\nUninstall incomplete: cli-ping hooks may still be active, so ${dir} (runtime and config) was kept.`));
    console.log(c.yellow("  Fix or remove the files listed above, then run `cli-ping --uninstall` again."));
    return;
  }
  if (fs.existsSync(dir) && !keepConfig) fs.rmSync(dir, { recursive: true, force: true });
  if (changes.length === 0) console.log(c.dim("  No active cli-ping hooks were found."));
  console.log(c.green("\nUninstall complete."));
  console.log(c.dim("  Backups made at install time (*.cli-ping.bak) were kept next to each agent file."));
  console.log(c.dim("  A local Docker container (if you created one) was not removed: docker rm -f cli-ping-ntfy"));
}

async function checkHttp(url, { authToken, fetchImpl = globalThis.fetch } = {}) {
  try {
    const res = await fetchImpl(url, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err?.cause?.code || err?.name || "error" };
  }
}

/**
 * Inspect the installation. Never prints the topic or token. Returns the list
 * of { level, area, message } so tests can assert on it.
 */
export async function runDoctor(home, { offline = false, fetchImpl = globalThis.fetch, print = true } = {}) {
  const results = [];
  const add = (level, area, message) => results.push({ level, area, message });

  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) add("fail", "node", `Node.js ${process.versions.node} is below the minimum 20.`);
  else if (major < 22) add("warn", "node", `Node.js ${process.versions.node} is past end-of-life upstream; Node 22 or newer is recommended.`);
  else add("ok", "node", `Node.js ${process.versions.node}`);

  const st = readConfigStatus(home);
  let cfg = null;
  if (!st.exists) add("fail", "config", `No config at ${st.file}. Run \`npx cli-ping\`.`);
  else if (st.parseError) add("fail", "config", `Config is not valid JSON: ${st.parseError}`);
  else {
    cfg = st.config;
    if (st.fatal) add("fail", "config", st.errors.join("; "));
    else if (st.errors.length) add("warn", "config", `Invalid values were replaced by defaults: ${st.errors.join("; ")}`);
    else add("ok", "config", `Valid (privacy ${cfg.privacy})`);
    if (st.outdated) add("warn", "config", `Config schema v${st.raw.version || 1} is older than v${CONFIG_VERSION}; run setup again to migrate.`);
    if (process.platform !== "win32") {
      const mode = fs.statSync(st.file).mode & 0o777;
      if (mode & 0o077) add("warn", "config", `Config permissions are ${mode.toString(8)}; run: chmod 600 ${st.file}`);
    }
  }

  const runnerPath = getNotifyScriptPath(home);
  const runner = readTextOrNull(runnerPath);
  if (runner === null) add("fail", "runner", `Missing ${runnerPath}. Run setup again.`);
  else if (runner !== buildRunnerScript()) add("warn", "runner", "Installed runner differs from this cli-ping version. Run setup again to update it.");
  else add("ok", "runner", "Installed and current");

  for (const item of detectAdapters(home)) {
    const name = item.adapter.name;
    add("info", name, `Config directory: ${item.configDir.path} (${item.configDir.source})`);
    if (item.configured) {
      const text = readTextOrNull(item.targetPath) || "";
      const pointsHere = text.includes(runnerPath) || text.includes(runnerPath.replace(/\\/g, "\\\\")) || text.includes(runnerPath.replace(/\\/g, "/"));
      if (!pointsHere) add("warn", name, "Hooks point to a different runner path; run setup again.");
      else if (!item.detected) add("warn", name, "Hooks installed but the agent was not found on PATH.");
      else add("ok", name, `Hooks installed (${item.targetPath})`);
    } else if (item.detected) {
      add("info", name, "Detected but not configured.");
    }
  }

  if (cfg && !st.fatal) {
    let host = "";
    try {
      host = new URL(cfg.endpoint).hostname;
    } catch {
      host = "";
    }
    if (isInsecureRemoteUrl(cfg.endpoint)) add("warn", "server", "Plain HTTP to a public host; use https:// so the topic and token are encrypted.");
    if (offline) {
      add("info", "server", "Connectivity checks skipped (--offline).");
    } else {
      // Derive the server from the validated endpoint (never from serverUrl) so the token only goes where messages go.
      const base = cfg.endpoint.replace(/\/[^/]*$/, "");
      const health = await checkHttp(`${base.replace(/\/+$/, "")}/v1/health`, { fetchImpl });
      if (health.ok) add("ok", "server", `Reachable (${new URL(base).origin})`);
      else add("fail", "server", `Not reachable: ${health.status ? `HTTP ${health.status}` : health.error}`);
      if (cfg.authToken && health.ok) {
        const acct = await checkHttp(`${base.replace(/\/+$/, "")}/v1/account`, { authToken: cfg.authToken, fetchImpl });
        if (acct.status === 401 || acct.status === 403) add("fail", "auth", "The server rejected the access token.");
        else if (acct.ok) add("ok", "auth", "Access token accepted");
        else add("info", "auth", `Could not verify the token (${acct.status ? `HTTP ${acct.status}` : acct.error}).`);
      }
    }
    if (isPrivateHost(host) && host !== "ntfy.sh") {
      if (!isDockerInstalled()) add("info", "docker", "Docker not installed (only needed for the local container option).");
      else if (!isDockerDaemonRunning()) add("info", "docker", "Docker engine not running.");
      else {
        try {
          const ct = inspectContainer(DEFAULT_CONTAINER_NAME);
          if (ct.exists) add(ct.managed ? "ok" : "warn", "docker", ct.managed ? `Container '${DEFAULT_CONTAINER_NAME}' exists (managed by cli-ping)` : `Container '${DEFAULT_CONTAINER_NAME}' exists but is not managed by cli-ping`);
        } catch (err) {
          add("info", "docker", err.message);
        }
      }
    }
  }

  try {
    const s = JSON.parse(fs.readFileSync(path.join(getStateDir(home), "status.json"), "utf8"));
    if (s.lastError && (!s.lastSuccess || s.lastError.at > s.lastSuccess)) {
      add("warn", "delivery", `Last hook delivery failed at ${s.lastError.at} (${s.lastError.agent}): ${s.lastError.category}${s.lastError.status ? ` HTTP ${s.lastError.status}` : ""}`);
    } else if (s.lastSuccess) {
      add("ok", "delivery", `Last hook delivery succeeded at ${s.lastSuccess}`);
    }
  } catch {
    add("info", "delivery", "No hook deliveries recorded yet.");
  }

  if (print) {
    console.log("");
    console.log(c.bold(c.cyan("cli-ping doctor")));
    console.log("");
    const label = { ok: OK, warn: WARN, fail: FAIL, info: () => c.dim("[INFO]") };
    for (const r of results) console.log(`  ${label[r.level]()} ${r.area.padEnd(20)} ${r.message}`);
    const fails = results.filter((r) => r.level === "fail").length;
    const warns = results.filter((r) => r.level === "warn").length;
    console.log("");
    console.log(fails ? c.red(`${fails} problem(s), ${warns} warning(s).`) : c.green(`No problems found${warns ? ` (${warns} warning(s))` : ""}.`));
  }
  if (results.some((r) => r.level === "fail")) process.exitCode = 1;
  return results;
}

export function runConfig(home, [action, key, ...rest]) {
  const st = requireConfig(home);
  const raw = migrateConfig(st.raw);
  if (!action || action === "get") {
    const view = exportConfig(st.config);
    if (st.config.authToken) view.authToken = "(hidden)";
    view.topic = mask(view.topic);
    view.endpoint = maskEndpoint(view.endpoint);
    const value = key ? getPath(view, key) : view;
    console.log(typeof value === "object" ? JSON.stringify(value, null, 2) : String(value));
    return;
  }
  if (action === "reset") {
    const keep = { serverUrl: raw.serverUrl, topic: raw.topic, endpoint: raw.endpoint, authToken: raw.authToken, agents: raw.agents };
    const next = { version: CONFIG_VERSION, ...structuredClone(DEFAULTS), ...keep, updatedAt: new Date().toISOString() };
    if (!next.authToken) delete next.authToken;
    saveConfig(home, next);
    console.log(c.green("Preferences reset to safe defaults (server, topic, token and agents kept)."));
    return;
  }
  if (action !== "set" && action !== "unset") throw new Error("Usage: cli-ping config [get [key] | set <key> <value> | unset <key> | reset]");
  if (!key || !isSettableKey(key)) throw new Error(`Unknown or read-only key '${key || ""}'. See docs/CONFIGURATION.md.`);
  if (action === "set" && rest.length === 0) throw new Error("Missing value.");
  const next = setPath(raw, key, action === "set" ? parseValue(rest.join(" ")) : undefined);
  const { errors } = normalizeConfig(next);
  if (errors.length) throw new Error(`Rejected: ${errors.join("; ")}`);
  saveConfig(home, { ...next, updatedAt: new Date().toISOString() });
  console.log(c.green(`${key} ${action === "set" ? `= ${JSON.stringify(getPath(next, key))}` : "removed (default applies)"}`));
}

export function runExport(home, { file, includeSecrets = false } = {}) {
  const { config } = requireConfig(home);
  const text = `${JSON.stringify({ ...exportConfig(config, { includeSecrets }), version: CONFIG_VERSION }, null, 2)}\n`;
  if (includeSecrets) console.error(c.yellow("Warning: the export contains your topic and access token. Anyone with them can read and send your notifications; store it like a password."));
  if (!file) {
    process.stdout.write(text);
    return;
  }
  writeFileAtomic(file, text, { mode: 0o600 });
  console.error(c.green(`Exported to ${file}${includeSecrets ? "" : " (topic and access token excluded)"}`));
}

export async function runImport(home, { file, yes = false } = {}) {
  if (!file) throw new Error("Usage: cli-ping --import <file>");
  const text = fs.readFileSync(file, "utf8");
  const st = readConfigStatus(home);
  const current = st.exists && !st.parseError ? st.raw : null;
  const res = prepareImport(text, current);
  if (!res.ok) throw new Error(`Import rejected, nothing changed: ${res.errors.join("; ")}`);
  console.log(`Importing: server ${new URL(res.config.endpoint).origin}, topic ${maskEndpoint(res.config.endpoint).split("/").pop()}, privacy ${res.config.privacy}`);
  if (res.droppedSecrets) console.log(c.yellow("The imported server differs from the current one, so your current access token was not carried over."));
  if (current && !yes && !(await promptConfirm("Replace your current cli-ping preferences?", false))) {
    console.log("Cancelled.");
    return;
  }
  saveConfig(home, { ...res.config, updatedAt: new Date().toISOString() });
  console.log(c.green("Imported. Hooks were not changed; run `cli-ping` to (re)install hooks for agents."));
}

export function runHistory(home, { clear = false } = {}) {
  const file = path.join(getStateDir(home), "history.jsonl");
  if (clear) {
    fs.rmSync(file, { force: true });
    console.log(c.green("History cleared."));
    return;
  }
  const st = readConfigStatus(home);
  if (!st.config?.history?.enabled) console.log(c.dim("History is off. Enable with: cli-ping config set history.enabled true"));
  const text = readTextOrNull(file);
  if (!text) {
    console.log(c.dim("No history entries."));
    return;
  }
  let shown = 0;
  for (const line of text.split("\n").filter(Boolean)) {
    try {
      const e = JSON.parse(line);
      console.log(`${e.ts}  ${String(e.agent).padEnd(10)} ${String(e.event).padEnd(6)} ${e.sent ? c.green("sent") : c.dim(e.reason)}`);
      shown += 1;
    } catch {
      // Skip corrupted lines.
    }
  }
  if (!shown) console.log(c.dim("No readable history entries."));
}

/** Stable integration point for other CLIs: `cli-ping notify --agent X --event done`. */
export async function runNotify(home, flags) {
  const event = String(flags.event || "").toLowerCase();
  if (!EVENT_KINDS.includes(event)) throw new Error(`--event must be one of: ${EVENT_KINDS.join(", ")}`);
  if (!flags.agent || typeof flags.agent !== "string") throw new Error("--agent <name> is required");
  if (flags.session !== undefined && !/^[\w.:@-]{1,128}$/.test(flags.session)) {
    throw new Error("--session may contain letters, digits and . _ : @ - (max 128 chars)");
  }
  const payload = {};
  if (flags.session) payload.session_id = flags.session;
  if (flags.message) payload.message = String(flags.message).slice(0, 4096);
  if (flags.cwd) payload.cwd = flags.cwd;
  const result = await notifyEvent({ agent: sanitizeAgentName(flags.agent), event, payload, homeDir: home });
  const ok = result.sent || result.reason === "timer_started" || result.skipped;
  if (!flags.quiet) console.log(result.sent ? "sent" : result.reason);
  if (!ok || result.reason === "missing_config" || result.reason === "invalid_config") process.exitCode = 1;
  return result;
}

export { describePlan };
