import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import {
  DEFAULT_NTFY_PORT,
  MANAGED_LABEL,
  NTFY_IMAGE,
  buildRunArgs,
  getDaemonStartHint,
  getDockerInstallPlan,
  inspectContainer,
  installDocker,
  isDockerDaemonRunning,
  isDockerInstalled,
  isPortFree,
  pullAndStartNtfyContainer,
  tryStartDockerDaemon,
  validateContainerName,
  validatePort,
} from "../src/docker.mjs";

/** Fake `docker` CLI: records calls, answers inspect with the given labels (or "missing"). */
function fakeDocker({ labels = "missing", runStatus = 0, runStderr = "", rmStatus = 0, pullStatus = 0 } = {}) {
  const calls = [];
  const impl = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === "inspect") {
      return labels === "missing"
        ? { status: 1, stderr: "Error: No such object: cli-ping-ntfy" }
        : { status: 0, stdout: `${JSON.stringify(labels)}\n` };
    }
    if (args[0] === "pull") return { status: pullStatus };
    if (args[0] === "rm") return { status: rmStatus, stderr: "rm failed" };
    if (args[0] === "run") return { status: runStatus, stdout: "abc123\n", stderr: runStderr };
    return { status: 0 };
  };
  return { calls, impl };
}

test("validatePort accepts 1..65535 and rejects everything else", () => {
  assert.equal(validatePort("8085"), 8085);
  assert.equal(validatePort(" 65535 "), 65535);
  for (const bad of ["", "0", "65536", "80a", "-1", "1.5", null, undefined]) {
    assert.equal(validatePort(bad), null, String(bad));
  }
});

test("validateContainerName follows Docker's naming rules", () => {
  assert.equal(validateContainerName("cli-ping-ntfy"), true);
  for (const bad of ["", "-lead", "has space", "a/b", "x".repeat(64)]) assert.equal(validateContainerName(bad), false, bad);
});

test("isDockerInstalled: true on PATH hit, falls back to `docker --version`", () => {
  assert.equal(isDockerInstalled({ findBinaryImpl: () => "/usr/bin/docker" }), true);
  assert.equal(isDockerInstalled({ findBinaryImpl: () => null, spawnSyncImpl: () => ({ status: 0 }) }), true);
  assert.equal(isDockerInstalled({ findBinaryImpl: () => null, spawnSyncImpl: () => ({ status: null }) }), false);
  assert.equal(isDockerDaemonRunning({ spawnSyncImpl: () => ({ status: 1 }) }), false);
});

test("install plans use only official user-level package managers; Linux is never automated", () => {
  const only = (name) => (bins) => (bins.includes(name) ? name : null);
  assert.equal(getDockerInstallPlan("win32", { findBinaryImpl: only("winget") }).cmd, "winget");
  assert.equal(getDockerInstallPlan("darwin", { findBinaryImpl: only("brew") }).cmd, "brew");
  // No curl | sh, no sudo apt-get, no choco (needs an elevated shell).
  for (const bin of ["curl", "apt-get", "sudo", "choco"]) {
    for (const platform of ["linux", "win32"]) {
      const plan = getDockerInstallPlan(platform, { findBinaryImpl: only(bin) });
      assert.equal(plan.cmd, null, `${platform}/${bin}`);
      assert.match(plan.manualUrl, /^https:\/\/docs\.docker\.com\//);
    }
  }
  assert.match(getDaemonStartHint("linux"), /sudo systemctl start docker/);
  assert.doesNotMatch(getDaemonStartHint("darwin"), /sudo/);
});

test("installDocker never runs without explicit consent", () => {
  const spawnSyncImpl = () => assert.fail("must not spawn");
  const noConsent = installDocker("win32", { findBinaryImpl: () => "winget", spawnSyncImpl });
  assert.equal(noConsent.reason, "consent_required");
  const none = installDocker("darwin", { findBinaryImpl: () => null, spawnSyncImpl });
  assert.equal(none.reason, "no_package_manager");
  const calls = [];
  const ok = installDocker("win32", {
    findBinaryImpl: () => "winget",
    spawnSyncImpl: (cmd, args) => (calls.push([cmd, ...args]), { status: 0 }),
    consent: true,
  });
  assert.equal(ok.installed, true);
  assert.equal(calls[0][0], "winget");
});

test("tryStartDockerDaemon requires consent and never uses sudo", () => {
  const spawnSyncImpl = () => assert.fail("must not spawn");
  const spawnImpl = () => assert.fail("must not spawn");
  assert.equal(tryStartDockerDaemon("win32", { spawnImpl, spawnSyncImpl, existsSyncImpl: () => true }), false);
  assert.equal(tryStartDockerDaemon("linux", { spawnImpl, spawnSyncImpl, consent: true }), false);
  let launched = false;
  tryStartDockerDaemon("win32", {
    consent: true,
    existsSyncImpl: () => true,
    spawnImpl: () => ((launched = true), { unref() {} }),
  });
  assert.equal(launched, true);
  assert.equal(tryStartDockerDaemon("darwin", { consent: true, spawnSyncImpl: () => ({ status: 0 }) }), true);
});

test("buildRunArgs pins the image, labels the container and makes exposure explicit", () => {
  const lan = buildRunArgs({ port: 9000, baseUrl: "http://10.0.0.5:9000" });
  assert.ok(lan.includes(`${MANAGED_LABEL}=true`));
  assert.ok(lan.includes("0.0.0.0:9000:80"));
  assert.ok(lan.includes("NTFY_BASE_URL=http://10.0.0.5:9000"));
  assert.ok(!lan.some((a) => a.startsWith("NTFY_UPSTREAM_BASE_URL")), "upstream relay is opt-in");
  assert.ok(!lan.some((a) => a.startsWith("NTFY_AUTH")), "auth is opt-in");
  assert.match(NTFY_IMAGE, /^binwiederhier\/ntfy:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
  assert.equal(lan.at(-2), NTFY_IMAGE);

  const local = buildRunArgs({ port: 8085, baseUrl: "http://127.0.0.1:8085", bindAddress: "127.0.0.1", upstream: true, auth: true });
  assert.ok(local.includes("127.0.0.1:8085:80"));
  assert.ok(local.includes("NTFY_UPSTREAM_BASE_URL=https://ntfy.sh"));
  assert.ok(local.includes("NTFY_AUTH_DEFAULT_ACCESS=deny-all"));
  assert.equal(DEFAULT_NTFY_PORT, 8085);
});

test("inspectContainer distinguishes missing, managed and foreign containers", () => {
  assert.deepEqual(inspectContainer("x", { spawnSyncImpl: fakeDocker().impl }), { exists: false, managed: false, labels: {} });
  assert.equal(inspectContainer("x", { spawnSyncImpl: fakeDocker({ labels: { [MANAGED_LABEL]: "true" } }).impl }).managed, true);
  assert.equal(inspectContainer("x", { spawnSyncImpl: fakeDocker({ labels: null }).impl }).managed, false);
  assert.throws(
    () => inspectContainer("x", { spawnSyncImpl: () => ({ status: 1, stderr: "Cannot connect to the Docker daemon" }) }),
    /docker inspect failed/
  );
});

test("pullAndStartNtfyContainer never removes a container cli-ping did not create", () => {
  const { calls, impl } = fakeDocker({ labels: { "com.example": "theirs" } });
  assert.throws(() => pullAndStartNtfyContainer({ baseUrl: "http://x:8085", spawnSyncImpl: impl }), /not created by cli-ping/);
  assert.ok(!calls.some((c) => c[1] === "rm" || c[1] === "run" || c[1] === "pull"));
});

test("pullAndStartNtfyContainer replaces only its own labelled container and keeps volumes", () => {
  const { calls, impl } = fakeDocker({ labels: { [MANAGED_LABEL]: "true" } });
  const res = pullAndStartNtfyContainer({ port: 9000, baseUrl: "http://10.0.0.5:9000", spawnSyncImpl: impl });
  const verbs = calls.map((c) => c[1]);
  assert.deepEqual(verbs, ["inspect", "pull", "rm", "run"]);
  assert.deepEqual(calls[2], ["docker", "rm", "-f", "cli-ping-ntfy"], "no -v: named volumes survive");
  assert.equal(res.replaced, true);
  assert.equal(res.containerId, "abc123");

  const fresh = fakeDocker();
  pullAndStartNtfyContainer({ baseUrl: "http://x:8085", spawnSyncImpl: fresh.impl });
  assert.deepEqual(fresh.calls.map((c) => c[1]), ["inspect", "pull", "run"]);
});

test("pullAndStartNtfyContainer surfaces docker errors", () => {
  assert.throws(
    () => pullAndStartNtfyContainer({ baseUrl: "http://x:8085", spawnSyncImpl: fakeDocker({ runStatus: 125, runStderr: "port is already allocated" }).impl }),
    /port is already allocated/
  );
  assert.throws(() => pullAndStartNtfyContainer({ baseUrl: "http://x", spawnSyncImpl: fakeDocker({ pullStatus: 1 }).impl }), /Failed to pull/);
  assert.throws(
    () => pullAndStartNtfyContainer({ baseUrl: "http://x", spawnSyncImpl: fakeDocker({ labels: { [MANAGED_LABEL]: "true" }, rmStatus: 1 }).impl }),
    /Failed to replace/
  );
  assert.throws(() => pullAndStartNtfyContainer({ containerName: "bad name", spawnSyncImpl: () => assert.fail() }), /Invalid container name/);
});

test("isPortFree detects a port that is already bound", async () => {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  try {
    assert.equal(await isPortFree(port, "127.0.0.1"), false);
  } finally {
    await new Promise((r) => srv.close(r));
  }
  assert.equal(await isPortFree(port, "127.0.0.1"), true);
});
