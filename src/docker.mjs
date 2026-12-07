import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { findBinaryOnPath } from "./adapters/shared.mjs";

export const NTFY_IMAGE = "binwiederhier/ntfy";
export const DEFAULT_NTFY_PORT = 8085;
export const DEFAULT_CONTAINER_NAME = "cli-ping-ntfy";

/** Parse and validate a TCP port (1..65535). */
export function validatePort(input) {
  const trimmed = String(input ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number.parseInt(trimmed, 10);
  if (port < 1 || port > 65535) return null;
  return port;
}

/** Check whether the `docker` CLI binary is available. */
export function isDockerInstalled({
  spawnSyncImpl = spawnSync,
  findBinaryImpl = findBinaryOnPath,
} = {}) {
  if (findBinaryImpl(["docker"])) return true;
  const res = spawnSyncImpl("docker", ["--version"], {
    stdio: "ignore",
    encoding: "utf8",
  });
  return res.status === 0;
}

/** Check whether the Docker daemon is currently reachable. */
export function isDockerDaemonRunning({ spawnSyncImpl = spawnSync } = {}) {
  const res = spawnSyncImpl("docker", ["info"], {
    stdio: "ignore",
    encoding: "utf8",
  });
  return res.status === 0;
}

/** Determine the OS-appropriate command to install Docker automatically. */
export function getDockerInstallPlan(
  platform = process.platform,
  { findBinaryImpl = findBinaryOnPath } = {}
) {
  if (platform === "win32") {
    if (findBinaryImpl(["winget"])) {
      return {
        cmd: "winget",
        args: [
          "install",
          "-e",
          "--id",
          "Docker.DockerDesktop",
          "--accept-package-agreements",
          "--accept-source-agreements",
        ],
        manualUrl: "https://docs.docker.com/desktop/install/windows-install/",
      };
    }
    if (findBinaryImpl(["choco"])) {
      return {
        cmd: "choco",
        args: ["install", "docker-desktop", "-y"],
        manualUrl: "https://docs.docker.com/desktop/install/windows-install/",
      };
    }
    return {
      cmd: null,
      args: [],
      manualUrl: "https://docs.docker.com/desktop/install/windows-install/",
    };
  }

  if (platform === "darwin") {
    if (findBinaryImpl(["brew"])) {
      return {
        cmd: "brew",
        args: ["install", "--cask", "docker"],
        manualUrl: "https://docs.docker.com/desktop/install/mac-install/",
      };
    }
    return {
      cmd: null,
      args: [],
      manualUrl: "https://docs.docker.com/desktop/install/mac-install/",
    };
  }

  if (platform === "linux") {
    if (findBinaryImpl(["curl"])) {
      return {
        cmd: "sh",
        args: ["-c", "curl -fsSL https://get.docker.com | sh"],
        manualUrl: "https://docs.docker.com/engine/install/",
      };
    }
    if (findBinaryImpl(["apt-get"])) {
      return {
        cmd: "sudo",
        args: ["sh", "-c", "apt-get update && apt-get install -y docker.io"],
        manualUrl: "https://docs.docker.com/engine/install/",
      };
    }
    return {
      cmd: null,
      args: [],
      manualUrl: "https://docs.docker.com/engine/install/",
    };
  }

  return {
    cmd: null,
    args: [],
    manualUrl: "https://docs.docker.com/get-docker/",
  };
}

/** Run the OS-specific Docker installation command. */
export function installDocker(
  platform = process.platform,
  { spawnSyncImpl = spawnSync, findBinaryImpl = findBinaryOnPath } = {}
) {
  const plan = getDockerInstallPlan(platform, { findBinaryImpl });
  if (!plan.cmd) {
    return { installed: false, reason: "no_package_manager", manualUrl: plan.manualUrl };
  }
  const res = spawnSyncImpl(plan.cmd, plan.args, { stdio: "inherit" });
  return {
    installed: res.status === 0,
    reason: res.status === 0 ? "ok" : "installer_failed",
    exitCode: res.status,
    manualUrl: plan.manualUrl,
  };
}

/** Attempt to start the Docker daemon / Docker Desktop if installed. */
export function tryStartDockerDaemon(
  platform = process.platform,
  { spawnImpl = spawn, spawnSyncImpl = spawnSync, existsSyncImpl = fs.existsSync } = {}
) {
  if (platform === "win32") {
    const desktopExe = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
    if (existsSyncImpl(desktopExe)) {
      const child = spawnImpl(desktopExe, [], {
        detached: true,
        stdio: "ignore",
      });
      child.unref?.();
      return true;
    }
    return false;
  }

  if (platform === "darwin") {
    const res = spawnSyncImpl("open", ["-a", "Docker"], { stdio: "ignore" });
    return res.status === 0;
  }

  if (platform === "linux") {
    const res = spawnSyncImpl("sudo", ["systemctl", "start", "docker"], {
      stdio: "ignore",
    });
    return res.status === 0;
  }

  return false;
}

/** Pull binwiederhier/ntfy and start the local ntfy container on the chosen port. */
export function pullAndStartNtfyContainer({
  port = DEFAULT_NTFY_PORT,
  baseUrl,
  containerName = DEFAULT_CONTAINER_NAME,
  image = NTFY_IMAGE,
  spawnSyncImpl = spawnSync,
} = {}) {
  const pullRes = spawnSyncImpl("docker", ["pull", image], {
    stdio: "inherit",
  });
  if (pullRes.status !== 0) {
    throw new Error(`Failed to pull Docker image ${image}`);
  }

  // Remove existing managed container with same name if present
  spawnSyncImpl("docker", ["rm", "-f", containerName], {
    stdio: "ignore",
  });

  const runArgs = [
    "run",
    "-d",
    "--name",
    containerName,
    "--restart",
    "unless-stopped",
    "-p",
    `${port}:80`,
    "-v",
    "cli-ping-ntfy-cache:/var/cache/ntfy",
    "-e",
    `NTFY_BASE_URL=${baseUrl}`,
    "-e",
    "NTFY_UPSTREAM_BASE_URL=https://ntfy.sh",
    "-e",
    "NTFY_CACHE_FILE=/var/cache/ntfy/cache.db",
    image,
    "serve",
  ];

  const runRes = spawnSyncImpl("docker", runArgs, {
    encoding: "utf8",
  });
  if (runRes.status !== 0) {
    const detail = (runRes.stderr || runRes.stdout || "").trim();
    throw new Error(
      `Failed to start Docker container ${containerName}${detail ? `: ${detail}` : ""}`
    );
  }

  return {
    containerName,
    port,
    baseUrl,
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
      const res = await fetchImpl(healthUrl, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) return true;
    } catch {
      // Retry until timeout
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}
