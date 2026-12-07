import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NTFY_PORT,
  getDockerInstallPlan,
  installDocker,
  isDockerInstalled,
  pullAndStartNtfyContainer,
  validatePort,
} from "../src/docker.mjs";

test("validatePort accepts 1..65535 and rejects everything else", () => {
  assert.equal(validatePort("8085"), 8085);
  assert.equal(validatePort(" 65535 "), 65535);
  for (const bad of ["", "0", "65536", "80a", "-1", "1.5", null, undefined]) {
    assert.equal(validatePort(bad), null, String(bad));
  }
});

test("isDockerInstalled: true on PATH hit, falls back to `docker --version`", () => {
  assert.equal(isDockerInstalled({ findBinaryImpl: () => "/usr/bin/docker" }), true);
  const ok = () => ({ status: 0 });
  const missing = () => ({ status: null });
  assert.equal(isDockerInstalled({ findBinaryImpl: () => null, spawnSyncImpl: ok }), true);
  assert.equal(isDockerInstalled({ findBinaryImpl: () => null, spawnSyncImpl: missing }), false);
});

test("getDockerInstallPlan picks the platform package manager or gives a manual URL", () => {
  const only = (name) => (bins) => (bins.includes(name) ? name : null);
  assert.equal(getDockerInstallPlan("win32", { findBinaryImpl: only("winget") }).cmd, "winget");
  assert.equal(getDockerInstallPlan("win32", { findBinaryImpl: only("choco") }).cmd, "choco");
  assert.equal(getDockerInstallPlan("darwin", { findBinaryImpl: only("brew") }).cmd, "brew");
  assert.equal(getDockerInstallPlan("linux", { findBinaryImpl: only("curl") }).cmd, "sh");
  const none = getDockerInstallPlan("win32", { findBinaryImpl: () => null });
  assert.equal(none.cmd, null);
  assert.match(none.manualUrl, /^https:\/\//);
});

test("installDocker reports no_package_manager without spawning", () => {
  const res = installDocker("darwin", {
    findBinaryImpl: () => null,
    spawnSyncImpl: () => assert.fail("must not spawn"),
  });
  assert.equal(res.installed, false);
  assert.equal(res.reason, "no_package_manager");
});

test("pullAndStartNtfyContainer pulls, replaces old container, maps chosen port", () => {
  const calls = [];
  const spawnSyncImpl = (cmd, args) => {
    calls.push(args);
    return { status: 0, stdout: "abc123\n" };
  };
  const res = pullAndStartNtfyContainer({
    port: 9000,
    baseUrl: "http://10.0.0.5:9000",
    spawnSyncImpl,
  });
  assert.deepEqual(calls[0], ["pull", "binwiederhier/ntfy"]);
  assert.deepEqual(calls[1].slice(0, 2), ["rm", "-f"]);
  assert.ok(calls[2].includes("9000:80"));
  assert.ok(calls[2].includes("NTFY_BASE_URL=http://10.0.0.5:9000"));
  assert.equal(res.containerId, "abc123");
  assert.equal(DEFAULT_NTFY_PORT, 8085);
});

test("pullAndStartNtfyContainer surfaces docker's stderr on run failure", () => {
  const spawnSyncImpl = (cmd, args) =>
    args[0] === "run"
      ? { status: 125, stderr: "port is already allocated" }
      : { status: 0 };
  assert.throws(
    () => pullAndStartNtfyContainer({ baseUrl: "http://x:8085", spawnSyncImpl }),
    /port is already allocated/
  );
});
