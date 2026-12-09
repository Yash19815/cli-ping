import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { findBinaryOnPath } from "./adapters/shared.mjs";

// Pinned to a release tag plus the multi-arch index digest published on Docker
// Hub (checked 2026-12-07). Update both together; Dependabot cannot see this.
export const NTFY_IMAGE =
  "binwiederhier/ntfy:v2.38.3@sha256:874299b207a9815e7a0cf551b3a094241db7604fa2d274bbd86f569154b6ea51";
export const DEFAULT_NTFY_PORT = 8085;
export const DEFAULT_CONTAINER_NAME = "cli-ping-ntfy";
export const MANAGED_LABEL = "dev.cli-ping.managed";
export const OWNER_LABEL = "dev.cli-ping.owner";
export const CONFIG_LABEL = "dev.cli-ping.config";
export const CACHE_VOLUME = "cli-ping-ntfy-cache";
export const AUTH_VOLUME = "cli-ping-ntfy-auth";

const MANUAL_URLS = {
  win32: "https://docs.docker.com/desktop/setup/install/windows-install/",
  darwin: "https://docs.docker.com/desktop/setup/install/mac-install/",
  linux: "https://docs.docker.com/engine/install/",
};

/** Parse and validate a TCP port (1..65535). */
export function validatePort(input) {
  const trimmed = String(input ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number.parseInt(trimmed, 10);
  if (port < 1 || port > 65535) return null;
  return port;
}

/** Container names Docker accepts. */
export function validateContainerName(name) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(String(name || ""));
}

/** Check whether the `docker` CLI binary is available. */
export function isDockerInstalled({ spawnSyncImpl = spawnSync, findBinaryImpl = findBinaryOnPath } = {}) {
  if (findBinaryImpl(["docker"])) return true;
  const res = spawnSyncImpl("docker", ["--version"], { stdio: "ignore", encoding: "utf8" });
  return res.status === 0;
}

/** Check whether the Docker daemon is currently reachable. */
export function isDockerDaemonRunning({ spawnSyncImpl = spawnSync, env } = {}) {
  const res = spawnSyncImpl("docker", ["info"], { stdio: "ignore", encoding: "utf8", ...(env ? { env } : {}) });
  return res.status === 0;
}

/**
 * Determine an official, user-level way to install Docker. Linux is never
 * automated: every route needs root, so cli-ping prints instructions instead.
 */
export function getDockerInstallPlan(platform = process.platform, { findBinaryImpl = findBinaryOnPath } = {}) {
  const manualUrl = MANUAL_URLS[platform] || "https://docs.docker.com/get-started/get-docker/";
  if (platform === "win32" && findBinaryImpl(["winget"])) {
    return {
      cmd: "winget",
      args: ["install", "-e", "--id", "Docker.DockerDesktop", "--accept-package-agreements", "--accept-source-agreements"],
      manualUrl,
    };
  }
  if (platform === "darwin" && findBinaryImpl(["brew"])) {
    return { cmd: "brew", args: ["install", "--cask", "docker-desktop"], manualUrl };
  }
  return { cmd: null, args: [], manualUrl };
}

/** Run the install plan. Refuses unless the caller passes explicit user consent. */
export function installDocker(
  platform = process.platform,
  { spawnSyncImpl = spawnSync, findBinaryImpl = findBinaryOnPath, consent = false } = {}
) {
  const plan = getDockerInstallPlan(platform, { findBinaryImpl });
  if (!plan.cmd) return { installed: false, reason: "no_package_manager", manualUrl: plan.manualUrl };
  if (consent !== true) return { installed: false, reason: "consent_required", manualUrl: plan.manualUrl };
  const res = spawnSyncImpl(plan.cmd, plan.args, { stdio: "inherit" });
  return {
    installed: res.status === 0,
    reason: res.status === 0 ? "ok" : "installer_failed",
    exitCode: res.status,
    manualUrl: plan.manualUrl,
  };
}

/** Human instruction for starting the daemon; Linux needs root, so it is never run for the user. */
export function getDaemonStartHint(platform = process.platform) {
  if (platform === "linux") return "sudo systemctl start docker   (or start Docker Desktop)";
  return "Start Docker Desktop and wait until it reports that the engine is running.";
}

/**
 * Launch Docker Desktop (Windows/macOS only, no elevation). Linux returns false:
 * starting the system daemon needs sudo, which cli-ping never runs.
 */
export function tryStartDockerDaemon(
  platform = process.platform,
  { spawnImpl = spawn, spawnSyncImpl = spawnSync, existsSyncImpl = fs.existsSync, consent = false } = {}
) {
  if (consent !== true) return false;
  if (platform === "win32") {
    const desktopExe = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
    if (!existsSyncImpl(desktopExe)) return false;
    const child = spawnImpl(desktopExe, [], { detached: true, stdio: "ignore" });
    child.unref?.();
    return true;
  }
  if (platform === "darwin") {
    return spawnSyncImpl("open", ["-a", "Docker"], { stdio: "ignore" }).status === 0;
  }
  return false;
}

/** Inspect a container by name or id: { exists, managed, labels, id, running, name }. */
export function inspectContainer(name, { spawnSyncImpl = spawnSync, env } = {}) {
  const res = spawnSyncImpl("docker", ["inspect", "--type", "container", "--format", "{{json .Config.Labels}}\n{{.Id}}\n{{.State.Running}}\n{{.Name}}", name], {
    encoding: "utf8",
    ...(env ? { env } : {}),
  });
  if (res.status !== 0) {
    const err = `${res.stderr || ""}${res.stdout || ""}`;
    if (/no such (object|container)/i.test(err)) return { exists: false, managed: false, labels: {} };
    throw new Error(`docker inspect failed: ${err.trim() || `exit ${res.status}`}`);
  }
  const [labelLine, id = "", running = "", cname = ""] = (res.stdout || "").trim().split("\n");
  let labels = {};
  try {
    labels = JSON.parse(labelLine || "{}") || {};
  } catch {
    labels = {};
  }
  return { exists: true, managed: labels[MANAGED_LABEL] === "true", labels, id: id.trim(), running: running.trim() === "true", name: cname.trim().replace(/^\//, "") };
}

/**
 * The Docker engine the CLI would talk to right now: its context name and
 * endpoint (DOCKER_HOST, if set, selects the default context with that host).
 */
export function resolveDockerEndpoint({ spawnSyncImpl = spawnSync } = {}) {
  const res = spawnSyncImpl("docker", ["context", "inspect", "--format", "{{.Name}}|{{.Endpoints.docker.Host}}"], { encoding: "utf8" });
  const out = (res.stdout || "").trim();
  if (res.status !== 0 || !out.includes("|")) {
    throw new Error(`Could not identify the Docker engine (docker context inspect: ${(res.stderr || "").trim() || `exit ${res.status}`}).`);
  }
  const [context, host] = out.split("|");
  return { context, host, local: isLocalDockerHost(host) };
}

/** A socket, named pipe or loopback TCP endpoint on this computer. */
export function isLocalDockerHost(host) {
  if (/^(unix|npipe):\/\/./.test(host || "")) return true;
  const m = /^tcp:\/\/(\[[^\]]+\]|[^:/[\]]+)(?::\d+)?\/?$/i.exec(host || "");
  return !!m && ["127.0.0.1", "localhost", "[::1]"].includes(m[1].toLowerCase());
}

/**
 * Environment that pins every docker command to one endpoint, so a context
 * switch mid-setup cannot redirect them. shortcut: drops a context's stored TLS
 * settings, harmless for the local socket/pipe endpoints cli-ping accepts.
 */
export function dockerEnv(host, env = process.env) {
  const out = { ...env, DOCKER_HOST: host };
  delete out.DOCKER_CONTEXT;
  return out;
}

/** Owner label value: which cli-ping installation created a container. */
export function dockerOwner(dir) {
  return crypto.createHash("sha256").update(String(dir)).digest("hex").slice(0, 16);
}

/** Resolve true when nothing is listening on host:port. */
export function isPortFree(port, host = "0.0.0.0") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

/** Build the `docker run` argument list (pure, for tests and --dry-run). */
export function buildRunArgs({
  port = DEFAULT_NTFY_PORT,
  baseUrl,
  bindAddress = "0.0.0.0",
  containerName = DEFAULT_CONTAINER_NAME,
  image = NTFY_IMAGE,
  upstream = false,
  auth = false,
  owner = "",
} = {}) {
  const args = [
    "run",
    "-d",
    "--name",
    containerName,
    "--label",
    `${MANAGED_LABEL}=true`,
    ...(owner ? ["--label", `${OWNER_LABEL}=${owner}`] : []),
    "--restart",
    "unless-stopped",
    "-p",
    `${bindAddress}:${port}:80`,
    "-v",
    `${CACHE_VOLUME}:/var/cache/ntfy`,
    "-e",
    `NTFY_BASE_URL=${baseUrl}`,
    "-e",
    "NTFY_CACHE_FILE=/var/cache/ntfy/cache.db",
  ];
  if (upstream) args.push("-e", "NTFY_UPSTREAM_BASE_URL=https://ntfy.sh");
  if (auth) {
    args.push(
      "-v",
      `${AUTH_VOLUME}:/var/lib/ntfy`,
      "-e",
      "NTFY_AUTH_FILE=/var/lib/ntfy/user.db",
      "-e",
      "NTFY_AUTH_DEFAULT_ACCESS=deny-all"
    );
  }
  args.push(image, "serve");
  return args;
}

/**
 * Pull the pinned image and start the cli-ping container, replacing an older
 * cli-ping container in stages: the old one is stopped and renamed, the new
 * one must start and answer its health check, and only then is the old one
 * (verified again by id) removed. Any failure restores the old container.
 * A container that already runs this exact configuration is reused. Foreign
 * containers and volumes, and containers of another cli-ping installation,
 * are never touched. Named volumes are never removed.
 */
export async function pullAndStartNtfyContainer(options = {}) {
  const {
    containerName = DEFAULT_CONTAINER_NAME,
    image = NTFY_IMAGE,
    port = DEFAULT_NTFY_PORT,
    owner = "",
    env,
    spawnSyncImpl = spawnSync,
    healthImpl = waitForNtfyHealth,
    nowMs = Date.now(),
  } = options;
  if (!validateContainerName(containerName)) throw new Error(`Invalid container name: ${containerName}`);
  const docker = (args, extra = {}) => spawnSyncImpl("docker", args, { encoding: "utf8", ...(env ? { env } : {}), ...extra });
  const inspect = (ref) => inspectContainer(ref, { spawnSyncImpl, env });
  const detail = (r) => (r.stderr || r.stdout || "").trim();

  const existing = inspect(containerName);
  if (existing.exists && !existing.managed) {
    throw new Error(
      `A container named '${containerName}' already exists and was not created by cli-ping. It was left untouched. Remove or rename it yourself, or choose another container name.`
    );
  }
  const theirs = existing.labels?.[OWNER_LABEL];
  if (existing.exists && owner && theirs && theirs !== owner) {
    throw new Error(`The container '${containerName}' belongs to another cli-ping installation on this Docker engine. It was left untouched.`);
  }

  const runArgs = buildRunArgs({ ...options, containerName, image, port, owner });
  const configHash = crypto.createHash("sha256").update(runArgs.join("\0")).digest("hex").slice(0, 16);
  const healthUrl = `http://127.0.0.1:${port}`;
  const result = { containerName, port, baseUrl: options.baseUrl, replaced: false, reused: false, containerId: existing.id || "" };

  if (existing.exists && existing.labels[CONFIG_LABEL] === configHash) {
    if (!existing.running && docker(["start", existing.id]).status !== 0) throw new Error(`Failed to start the existing container ${containerName}.`);
    if (!(await healthImpl(healthUrl))) throw new Error(`The existing container ${containerName} did not answer on ${healthUrl}/v1/health; check 'docker logs ${containerName}'.`);
    return { ...result, reused: true };
  }

  for (const volume of options.auth ? [CACHE_VOLUME, AUTH_VOLUME] : [CACHE_VOLUME]) {
    const v = docker(["volume", "inspect", "--format", "{{json .Labels}}", volume]);
    if (v.status !== 0) {
      if (!/no such volume/i.test(detail(v))) throw new Error(`docker volume inspect failed: ${detail(v) || `exit ${v.status}`}`);
      const created = docker(["volume", "create", "--label", `${MANAGED_LABEL}=true`, volume]);
      if (created.status !== 0) throw new Error(`Failed to create volume ${volume}: ${detail(created)}`);
      continue;
    }
    let labels = {};
    try {
      labels = JSON.parse((v.stdout || "").trim() || "{}") || {};
    } catch {
      labels = {};
    }
    // Volumes from cli-ping before 2.0 carry no label; they are ours only if our container already uses them.
    if (labels[MANAGED_LABEL] !== "true" && !existing.exists) {
      throw new Error(`A Docker volume named '${volume}' already exists and was not created by cli-ping. It was left untouched; remove or rename it yourself.`);
    }
  }

  const pull = docker(["pull", image], { stdio: "inherit" });
  if (pull.status !== 0) throw new Error(`Failed to pull Docker image ${image}`);

  const parked = `${containerName}-previous-${nowMs}`;
  if (existing.exists) {
    if (existing.running && docker(["stop", existing.id]).status !== 0) throw new Error(`Failed to stop the existing container ${containerName}; nothing was changed.`);
    const ren = docker(["rename", existing.id, parked]);
    if (ren.status !== 0) {
      if (existing.running) docker(["start", existing.id]);
      throw new Error(`Failed to replace cli-ping container ${containerName}: ${detail(ren)}`);
    }
  }

  const restore = (why) => {
    const created = inspect(containerName);
    if (created.exists && created.managed && created.labels[CONFIG_LABEL] === configHash) docker(["rm", "-f", created.id]);
    let note = "";
    if (existing.exists) {
      const back = docker(["rename", existing.id, containerName]).status === 0 && (!existing.running || docker(["start", existing.id]).status === 0);
      note = back ? " The previous container was restored." : ` Restoring the previous container failed; it is kept as '${parked}'.`;
    }
    return new Error(`${why}${note}`);
  };

  const run = docker([...runArgs.slice(0, -2), "--label", `${CONFIG_LABEL}=${configHash}`, ...runArgs.slice(-2)]);
  if (run.status !== 0) throw restore(`Failed to start Docker container ${containerName}${detail(run) ? `: ${detail(run)}` : ""}.`);
  if (!(await healthImpl(healthUrl))) throw restore(`The new container did not answer on ${healthUrl}/v1/health; check 'docker logs ${containerName}'.`);

  if (existing.exists) {
    // Verify immediately before removal that the parked container is still ours.
    const old = inspect(existing.id);
    if (old.exists && old.managed && old.name === parked) docker(["rm", existing.id]);
  }
  return { ...result, replaced: existing.exists, containerId: (run.stdout || "").trim() };
}

/** Wait briefly for the local ntfy HTTP endpoint to respond. */
export async function waitForNtfyHealth(
  baseUrl,
  { fetchImpl = globalThis.fetch, timeoutMs = 10000, intervalMs = 500 } = {}
) {
  const deadline = Date.now() + timeoutMs;
  const healthUrl = `${String(baseUrl).replace(/\/+$/, "")}/v1/health`;
  while (Date.now() < deadline) {
    try {
      const res = await fetchImpl(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      // Retry until timeout
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}
