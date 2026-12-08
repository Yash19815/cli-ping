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
export function isDockerDaemonRunning({ spawnSyncImpl = spawnSync } = {}) {
  const res = spawnSyncImpl("docker", ["info"], { stdio: "ignore", encoding: "utf8" });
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

/** Inspect a container by name: { exists, managed, labels }. */
export function inspectContainer(name, { spawnSyncImpl = spawnSync } = {}) {
  const res = spawnSyncImpl("docker", ["inspect", "--type", "container", "--format", "{{json .Config.Labels}}", name], {
    encoding: "utf8",
  });
  if (res.status !== 0) {
    const err = `${res.stderr || ""}${res.stdout || ""}`;
    if (/no such (object|container)/i.test(err)) return { exists: false, managed: false, labels: {} };
    throw new Error(`docker inspect failed: ${err.trim() || `exit ${res.status}`}`);
  }
  let labels = {};
  try {
    labels = JSON.parse((res.stdout || "").trim() || "{}") || {};
  } catch {
    labels = {};
  }
  return { exists: true, managed: labels[MANAGED_LABEL] === "true", labels };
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
} = {}) {
  const args = [
    "run",
    "-d",
    "--name",
    containerName,
    "--label",
    `${MANAGED_LABEL}=true`,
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
 * Pull the pinned image and (re)create the cli-ping container. An existing
 * container with the same name is replaced only if it carries the cli-ping
 * label; named volumes are never removed.
 */
export function pullAndStartNtfyContainer(options = {}) {
  const { containerName = DEFAULT_CONTAINER_NAME, image = NTFY_IMAGE, spawnSyncImpl = spawnSync } = options;
  if (!validateContainerName(containerName)) throw new Error(`Invalid container name: ${containerName}`);

  const existing = inspectContainer(containerName, { spawnSyncImpl });
  if (existing.exists && !existing.managed) {
    throw new Error(
      `A container named '${containerName}' already exists and was not created by cli-ping. It was left untouched. Remove or rename it yourself, or choose another container name.`
    );
  }

  const pullRes = spawnSyncImpl("docker", ["pull", image], { stdio: "inherit" });
  if (pullRes.status !== 0) throw new Error(`Failed to pull Docker image ${image}`);

  if (existing.exists) {
    const rm = spawnSyncImpl("docker", ["rm", "-f", containerName], { encoding: "utf8" });
    if (rm.status !== 0) throw new Error(`Failed to replace cli-ping container ${containerName}: ${(rm.stderr || "").trim()}`);
  }

  const runRes = spawnSyncImpl("docker", buildRunArgs({ ...options, containerName, image }), { encoding: "utf8" });
  if (runRes.status !== 0) {
    const detail = (runRes.stderr || runRes.stdout || "").trim();
    throw new Error(`Failed to start Docker container ${containerName}${detail ? `: ${detail}` : ""}`);
  }
  return {
    containerName,
    port: options.port ?? DEFAULT_NTFY_PORT,
    baseUrl: options.baseUrl,
    replaced: existing.exists,
    containerId: (runRes.stdout || "").trim(),
  };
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
