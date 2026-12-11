import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import {
  DEFAULT_NTFY_PORT,
  MANAGED_LABEL,
  NTFY_IMAGE,
  OWNER_LABEL,
  buildRunArgs,
  dockerEnv,
  getDaemonStartHint,
  getDockerInstallPlan,
  inspectContainer,
  installDocker,
  isDockerDaemonRunning,
  isDockerInstalled,
  isLocalDockerHost,
  isPortFree,
  pullAndStartNtfyContainer,
  resolveDockerEndpoint,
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
  assert.ok(lan.includes("127.0.0.1:9000:80"));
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

test("RR-05: managed ntfy refuses network binds before any Docker command", async () => {
  for (const bindAddress of ["0.0.0.0", "::", "192.168.1.2", "127.0.0.2", "localhost", ""]) {
    assert.throws(() => buildRunArgs({ bindAddress, auth: true }), /must bind to 127/);
    await assert.rejects(pullAndStartNtfyContainer({ bindAddress, spawnSyncImpl: () => assert.fail("Docker must not run") }), /must bind to 127/);
  }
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

/**
 * Stateful fake Docker engine: containers (by name and id) and volumes.
 * `fail` makes one verb fail; `health` decides the health check.
 */
function engine({ containers = [], volumes = {}, fail = {} } = {}) {
  const state = { containers: containers.map((c, i) => ({ id: `old${i}`, running: true, labels: {}, ...c })), volumes: { ...volumes }, calls: [], envs: [] };
  let seq = 0;
  const find = (ref) => state.containers.find((c) => c.name === ref || c.id === ref);
  const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  const err = (stderr) => ({ status: 1, stdout: "", stderr });
  const impl = (cmd, args, opts = {}) => {
    const verb = args[0] === "volume" ? `volume ${args[1]}` : args[0];
    state.calls.push(verb);
    state.envs.push(opts.env);
    if (fail[verb]) return err(fail[verb]);
    const last = args[args.length - 1];
    switch (verb) {
      case "inspect": {
        const c = find(last);
        return c ? ok(`${JSON.stringify(c.labels)}\n${c.id}\n${c.running}\n/${c.name}\n`) : err(`Error: No such object: ${last}`);
      }
      case "volume inspect":
        return last in state.volumes ? ok(`${JSON.stringify(state.volumes[last])}\n`) : err(`Error response from daemon: get ${last}: no such volume`);
      case "volume create":
        state.volumes[last] = { [MANAGED_LABEL]: "true" };
        return ok(last);
      case "pull":
        return ok();
      case "stop":
        find(last).running = false;
        return ok();
      case "start":
        find(last).running = true;
        return ok();
      case "rename":
        find(args[1]).name = args[2];
        return ok();
      case "rm":
        state.containers = state.containers.filter((c) => c !== find(last));
        return ok();
      case "run": {
        const name = args[args.indexOf("--name") + 1];
        if (find(name)) return err(`Conflict. The container name "/${name}" is already in use`);
        const labels = {};
        args.forEach((a, i) => args[i - 1] === "--label" && (labels[a.split("=")[0]] = a.split("=").slice(1).join("=")));
        state.containers.push({ id: `new${++seq}`, name, labels, running: true });
        return ok(`new${seq}\n`);
      }
      default:
        return ok();
    }
  };
  return { state, impl, names: () => state.containers.map((c) => `${c.name}:${c.running ? "up" : "down"}`).sort() };
}

const ours = (extra = {}) => ({ name: "cli-ping-ntfy", labels: { [MANAGED_LABEL]: "true", ...extra } });
const start = (e, opts = {}) =>
  pullAndStartNtfyContainer({ port: 9000, baseUrl: "http://10.0.0.5:9000", spawnSyncImpl: e.impl, healthImpl: async () => true, portFreeImpl: async () => true, nowMs: 7, ...opts });

test("IR-09: never touches a container or volume cli-ping did not create", async () => {
  const foreign = engine({ containers: [{ name: "cli-ping-ntfy", labels: { "com.example": "theirs" } }] });
  await assert.rejects(start(foreign), /not created by cli-ping/);
  assert.deepEqual(foreign.state.calls, ["inspect"]);
  const vol = engine({ volumes: { "cli-ping-ntfy-cache": {} } });
  await assert.rejects(start(vol), /volume named 'cli-ping-ntfy-cache'/);
  assert.ok(!vol.state.calls.includes("run"));
  const other = engine({ containers: [ours({ [OWNER_LABEL]: "aaaa" })] });
  await assert.rejects(start(other, { owner: "bbbb" }), /another cli-ping installation/);
  assert.deepEqual(other.names(), ["cli-ping-ntfy:up"]);
});

// Live Docker Desktop 29.10.1 (Windows) frees a stopped container's host port 0.5-0.8 s after
// `docker stop` returns, so an immediate `docker run` on the same port failed every time.
test("IR-09: replacement waits until the old container's host port is free before docker run", async () => {
  const e = engine({ containers: [ours()] });
  const order = [];
  let busy = 2; // the port is still bound for the first two probes after the stop
  const spy = (c, a, o) => (order.push(a[0]), e.impl(c, a, o));
  const portFreeImpl = async (port, host) => (order.push(`probe ${host}:${port}`), !(busy > 0 && busy--));
  await start(e, { spawnSyncImpl: spy, portFreeImpl, bindAddress: "127.0.0.1" });
  const probes = order.flatMap((v, i) => (v.startsWith("probe") ? [i] : []));
  assert.ok(probes.length >= 4, `probed until free: ${order.join(", ")}`);
  assert.ok(order.indexOf("rename") < probes[0] && probes.at(-1) < order.indexOf("run"), order.join(", "));
  assert.deepEqual([...new Set(order.filter((v) => v.startsWith("probe")))].sort(), ["probe 0.0.0.0:9000", "probe 127.0.0.1:9000"]);
  assert.deepEqual(e.names(), ["cli-ping-ntfy:up"]);

  const fresh = engine();
  const probed = [];
  await start(fresh, { portFreeImpl: async (...a) => (probed.push(a), true) });
  assert.deepEqual(probed, [], "nothing to wait for on a fresh install");
});

test("IR-09: rollback waits for the failed container's port before restarting the previous one", async () => {
  const e = engine({ containers: [ours()] });
  const order = [];
  const spy = (c, a, o) => (order.push(a[0]), e.impl(c, a, o));
  const portFreeImpl = async () => (order.push("probe"), true);
  await assert.rejects(start(e, { spawnSyncImpl: spy, portFreeImpl, healthImpl: async () => false }), /previous container was restored/);
  const tail = order.slice(order.indexOf("run") + 1).filter((v) => v !== "inspect");
  assert.deepEqual(tail.slice(0, 2), ["rm", "rename"], order.join(", "));
  assert.ok(tail.indexOf("probe") > tail.indexOf("rename") && tail.lastIndexOf("probe") < tail.indexOf("start"), order.join(", "));
  assert.deepEqual(e.names(), ["cli-ping-ntfy:up"]);
});

test("volumes follow the container name, so a second container never mounts another's data", async () => {
  const e = engine({ volumes: { "cli-ping-ntfy-cache": {} } }); // e.g. left by cli-ping 1.x, unlabeled
  const runs = [];
  const spy = (c, a, o) => (a[0] === "run" && runs.push(a), e.impl(c, a, o));
  await start(e, { containerName: "qual-x", auth: true, spawnSyncImpl: spy });
  assert.deepEqual(Object.keys(e.state.volumes).sort(), ["cli-ping-ntfy-cache", "qual-x-auth", "qual-x-cache"]);
  assert.deepEqual(e.state.volumes["cli-ping-ntfy-cache"], {}, "the other container's volume is untouched");
  assert.ok(runs[0].includes("qual-x-cache:/var/cache/ntfy") && runs[0].includes("qual-x-auth:/var/lib/ntfy"));
  assert.ok(!runs[0].some((a) => a.startsWith("cli-ping-ntfy-")));
  const def = buildRunArgs({ baseUrl: "http://x", auth: true }); // the default name keeps the 1.x/2.0 volume names
  assert.ok(def.includes("cli-ping-ntfy-cache:/var/cache/ntfy") && def.includes("cli-ping-ntfy-auth:/var/lib/ntfy"));
});

test("IR-09: replacement is staged: the old container is removed by id only after the new one is healthy", async () => {
  const e = engine({ containers: [ours()], volumes: { "cli-ping-ntfy-cache": {} } }); // pre-2.0 volume without a label
  const res = await start(e, { owner: "me" });
  assert.deepEqual(e.state.calls, ["inspect", "volume inspect", "pull", "stop", "rename", "run", "inspect", "rm"]);
  assert.equal(e.state.calls.indexOf("rm") > e.state.calls.indexOf("run"), true);
  assert.deepEqual(e.names(), ["cli-ping-ntfy:up"]);
  assert.equal(e.state.containers[0].id, "new1");
  assert.equal(e.state.containers[0].labels[OWNER_LABEL], "me");
  assert.equal(res.replaced, true);
  assert.deepEqual(Object.keys(e.state.volumes), ["cli-ping-ntfy-cache"], "volumes are kept");
});

test("IR-09: a failed pull, run or health check leaves the previous container running", async () => {
  const pull = engine({ containers: [ours()] });
  await assert.rejects(start(pull, { spawnSyncImpl: (c, a, o) => (a[0] === "pull" ? { status: 1 } : pull.impl(c, a, o)) }), /Failed to pull/);
  assert.deepEqual(pull.names(), ["cli-ping-ntfy:up"]);
  assert.ok(!pull.state.calls.includes("stop"));

  const run = engine({ containers: [ours()], fail: { run: "port is already allocated" } });
  await assert.rejects(start(run), /port is already allocated\. The previous container was restored/);
  assert.deepEqual(run.names(), ["cli-ping-ntfy:up"]);
  assert.equal(run.state.containers[0].id, "old0");

  const sick = engine({ containers: [ours()] });
  await assert.rejects(start(sick, { healthImpl: async () => false }), /did not answer.*restored/);
  assert.deepEqual(sick.names(), ["cli-ping-ntfy:up"]);
  assert.equal(sick.state.containers[0].id, "old0", "the unhealthy new container was removed");

  const stopped = engine({ containers: [{ ...ours(), running: false }] });
  await assert.rejects(start(stopped, { healthImpl: async () => false }), /restored/);
  assert.deepEqual(stopped.names(), ["cli-ping-ntfy:down"], "a stopped container is restored stopped");
});

test("IR-09: an identical running container is reused; a changed port replaces it", async () => {
  const first = engine();
  await start(first);
  const created = first.state.containers[0];
  const again = engine({ containers: [{ ...created, id: "old0" }], volumes: first.state.volumes });
  const res = await start(again);
  assert.equal(res.reused, true);
  assert.deepEqual(again.state.calls, ["inspect"]);
  const stoppedSame = engine({ containers: [{ ...created, id: "old0", running: false }], volumes: first.state.volumes });
  assert.equal((await start(stoppedSame)).reused, true);
  assert.deepEqual(stoppedSame.names(), ["cli-ping-ntfy:up"]);
  const moved = engine({ containers: [{ ...created, id: "old0" }], volumes: first.state.volumes });
  assert.equal((await start(moved, { port: 9100, baseUrl: "http://10.0.0.5:9100" })).replaced, true);
});

test("IR-09: the parked container is not removed if it changed identity before cleanup", async () => {
  const e = engine({ containers: [ours()] });
  const spawnSyncImpl = (c, a, o) => {
    const r = e.impl(c, a, o);
    if (a[0] === "run") e.state.containers.find((x) => x.id === "old0").labels = { "com.example": "someone else" };
    return r;
  };
  await start(e, { spawnSyncImpl });
  assert.ok(!e.state.calls.includes("rm"));
  assert.ok(e.state.containers.some((x) => x.id === "old0"));
});

test("IR-10: only socket, named-pipe or loopback engines count as local", () => {
  for (const h of ["unix:///var/run/docker.sock", "npipe:////./pipe/dockerDesktopLinuxEngine", "tcp://127.0.0.1:2375", "tcp://localhost:2376", "tcp://[::1]:2375"]) assert.equal(isLocalDockerHost(h), true, h);
  for (const h of ["tcp://10.1.2.3:2375", "ssh://me@build-box", "tcp://127.0.0.1.evil.com:2375", "tcp://localhost@evil:1", "", undefined, "unix://"]) assert.equal(isLocalDockerHost(h), false, String(h));
});

test("IR-10: the engine is identified once and every command is pinned to it", async () => {
  const ctx = (stdout, status = 0) => () => ({ status, stdout, stderr: status ? "context not found" : "" });
  assert.deepEqual(resolveDockerEndpoint({ spawnSyncImpl: ctx("desktop-linux|npipe:////./pipe/dockerDesktopLinuxEngine\n") }), {
    context: "desktop-linux",
    host: "npipe:////./pipe/dockerDesktopLinuxEngine",
    local: true,
  });
  assert.equal(resolveDockerEndpoint({ spawnSyncImpl: ctx("remote|ssh://me@box\n") }).local, false);
  assert.throws(() => resolveDockerEndpoint({ spawnSyncImpl: ctx("", 1) }), /Could not identify the Docker engine/);
  const env = dockerEnv("unix:///var/run/docker.sock", { DOCKER_CONTEXT: "remote", PATH: "p" });
  assert.deepEqual(env, { DOCKER_HOST: "unix:///var/run/docker.sock", PATH: "p" });
  const e = engine({ containers: [ours()] });
  await start(e, { env });
  assert.ok(e.state.envs.every((x) => x === env), "inspect, pull, stop, rename, run and rm all use the pinned endpoint");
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
