// The Docker branch of the setup wizard, with docker and prompts faked:
// nothing is installed, started or pulled on the test machine.
import test from "node:test";
import assert from "node:assert/strict";
import { chooseDockerServer } from "../src/setup.mjs";

function fakes({ installed = true, plan = { cmd: "winget", args: ["install"], manualUrl: "https://docs.docker.com/x" }, installOk = true, daemon = [true], container = { exists: false, managed: false }, portFree = true, endpoint = { context: "default", host: "npipe:////./pipe/docker_engine", local: true } } = {}, answers = []) {
  const calls = [];
  const daemonStates = [...daemon];
  const deps = {
    isDockerInstalled: () => installed,
    getDockerInstallPlan: () => plan,
    installDocker: (p, o) => (calls.push(["install", o.consent]), { installed: installOk, exitCode: 1, manualUrl: plan.manualUrl }),
    resolveDockerEndpoint: () => (calls.push(["endpoint"]), endpoint),
    isDockerDaemonRunning: () => (daemonStates.length > 1 ? daemonStates.shift() : daemonStates[0]),
    tryStartDockerDaemon: (p, o) => (calls.push(["start", o.consent]), true),
    getDaemonStartHint: () => "start it",
    inspectContainer: (name, o) => (calls.push(["inspect", o?.env?.DOCKER_HOST]), container),
    isPortFree: async () => portFree,
    pullAndStartNtfyContainer: async (opts) => (calls.push(["run", opts]), {}),
    waitForNtfyHealth: async () => true,
  };
  const queue = [...answers];
  const io = {
    promptLine: async (q, d) => {
      const a = queue.shift();
      return a === undefined || a === "" ? d : a;
    },
    promptConfirm: async (q, d) => {
      const a = queue.shift();
      return a === undefined ? d : a;
    },
  };
  return { deps, io, calls };
}

const run = (f, extra = {}) => chooseDockerServer({ detectedIp: "192.168.1.9", dryRun: false, deps: f.deps, io: f.io, platform: "win32", pollMs: 1, ...extra });

test("missing Docker: manual URL when no package manager, or in dry-run", async () => {
  await assert.rejects(run(fakes({ installed: false, plan: { cmd: null, manualUrl: "https://docs.docker.com/m" } })), { message: "Install Docker from https://docs.docker.com/m, then run cli-ping again (or choose an existing ntfy URL)." });
  await assert.rejects(run(fakes({ installed: false }), { dryRun: true }), /Install Docker/);
});

test("missing Docker: installs only after an explicit yes", async () => {
  const declined = fakes({ installed: false }, [false]);
  await assert.rejects(run(declined), /Docker is required/);
  assert.deepEqual(declined.calls, [], "nothing runs before the install consent");
  const failed = fakes({ installed: false, installOk: false }, [true]);
  await assert.rejects(run(failed), /did not complete/);
  const ok = fakes({ installed: false }, [true, "", "", "", false, false]);
  const res = await run(ok);
  assert.deepEqual(ok.calls[0], ["install", true]);
  assert.deepEqual(ok.calls[1], ["endpoint"]);
  assert.equal(res.serverUrl, "http://192.168.1.9:8085");
});

test("daemon not running: launch with consent, poll, then continue", async () => {
  const f = fakes({ daemon: [false, false, true] }, [true, "9000", "2", false, false]);
  const res = await run(f);
  assert.deepEqual(f.calls[1], ["start", true]);
  assert.equal(res.docker.bindAddress, "127.0.0.1");
  assert.equal(res.serverUrl, "http://127.0.0.1:9000");
});

test("daemon never starts: Linux gets a hint (no sudo) and setup stops", async () => {
  const f = fakes({ daemon: [false] }, [""]);
  await assert.rejects(run(f, { platform: "linux" }), /still not reachable/);
  assert.ok(!f.calls.some((c) => c[0] === "start"), "never launches a daemon on Linux");
});

test("port validation re-prompts; dry-run never touches containers", async () => {
  const f = fakes({}, ["0", "99999", "8090", "1", "10.0.0.2", true, true]);
  const res = await run(f, { dryRun: true });
  assert.deepEqual(res.docker, { port: 8090, baseUrl: "http://10.0.0.2:8090", bindAddress: "0.0.0.0", containerName: "cli-ping-ntfy", upstream: true, auth: true });
  assert.deepEqual(f.calls, [["endpoint"]], "dry-run only identifies the engine");
});

test("container conflicts: foreign container, busy port, declined replacement", async () => {
  await assert.rejects(run(fakes({ container: { exists: true, managed: false } })), /not created by cli-ping/);
  await assert.rejects(run(fakes({ portFree: false })), /already in use/);
  const declined = fakes({ container: { exists: true, managed: true } }, ["", "", "", false, false, false]);
  await assert.rejects(run(declined), /Cancelled/);
  assert.ok(!declined.calls.some((c) => c[0] === "run"));
});

test("happy path replaces own container and prints auth instructions", async () => {
  const f = fakes({ container: { exists: true, managed: true } }, ["", "", "", true, false, true]);
  const res = await run(f);
  const runCall = f.calls.find((c) => c[0] === "run");
  assert.equal(runCall[1].auth, true);
  assert.equal(res.docker.upstream, false);
  await assert.rejects(run(fakes({}, ["", "1", "bad host!"])), /Invalid host/);
});

test("IR-10: a remote Docker context is refused before anything is pulled or started", async () => {
  const f = fakes({ endpoint: { context: "build-box", host: "ssh://me@build-box", local: false } });
  await assert.rejects(run(f), /'build-box' points to ssh:\/\/me@build-box, which is not this computer/);
  assert.deepEqual(f.calls, [["endpoint"]]);
});

test("IR-10: every container command is pinned to the identified engine and owner", async () => {
  const f = fakes({}, ["", "2", false, false]);
  await run(f, { owner: "abc123" });
  const inspect = f.calls.find((c) => c[0] === "inspect");
  assert.equal(inspect[1], "npipe:////./pipe/docker_engine");
  const runCall = f.calls.find((c) => c[0] === "run")[1];
  assert.equal(runCall.env.DOCKER_HOST, "npipe:////./pipe/docker_engine");
  assert.equal("DOCKER_CONTEXT" in runCall.env, false);
  assert.equal(runCall.owner, "abc123");
});
