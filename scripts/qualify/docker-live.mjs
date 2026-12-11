#!/usr/bin/env node
// Real-engine qualification of src/docker.mjs (IR-09, IR-10) and of the ntfy
// server it starts. Uses the Docker engine of the current context, which must
// be local. Everything it creates is named cli-ping-qual-<random> (containers
// and volumes) on random free ports, and only those are removed at the end. The
// full inventory of every other container, volume, network and context is
// compared before and after.
//
//   node scripts/qualify/docker-live.mjs > report.json
//
// Exit 0 = every check passed. Needs network access to pull the pinned image.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CONFIG_LABEL,
  MANAGED_LABEL,
  NTFY_IMAGE,
  OWNER_LABEL,
  dockerEnv,
  dockerOwner,
  inspectContainer,
  isPortFree,
  pullAndStartNtfyContainer,
  resolveDockerEndpoint,
  volumeNames,
  waitForNtfyHealth,
} from "../../src/docker.mjs";
import { sendNtfy } from "../../src/notify-runtime.mjs";
import { chooseDockerServer } from "../../src/setup.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const id = crypto.randomBytes(4).toString("hex");
const name = `cli-ping-qual-${id}`;
const report = { startedAt: new Date().toISOString(), name, image: NTFY_IMAGE, engine: {}, checks: {}, commands: [] };
const check = (label, ok, detail = "") => (report.checks[label] = { ok: !!ok, ...(detail !== "" ? { detail: String(detail).slice(0, 500) } : {}) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every docker command the code under test runs is logged (arguments, exit code).
// `docker pull` uses stdio "inherit" in the product; here it is captured instead.
let currentStep = "setup";
const logged = (cmd, args, opts = {}) => {
  const res = spawnSync(cmd, args, { ...opts, stdio: "pipe", encoding: "utf8", timeout: 600000 });
  report.commands.push({ step: currentStep, cmd: `${cmd} ${args.map((a) => (/^NTFY_PASSWORD=/.test(a) ? "NTFY_PASSWORD=<redacted>" : a)).join(" ")}`, exit: res.status });
  return res;
};

const engine = resolveDockerEndpoint({ spawnSyncImpl: logged });
const env = dockerEnv(engine.host);
const docker = (...args) => logged("docker", args, { env });
const json = (res) => {
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
};

// Containers (incl. start time, so a restart shows), volumes, networks and contexts not named for this run.
function inventory() {
  const lines = (args) => docker(...args).stdout.trim().split("\n").filter(Boolean);
  const labels = (l) => JSON.stringify(Object.entries(l || {}).sort());
  const ids = lines(["ps", "-aq", "--no-trunc"]);
  const vols = lines(["volume", "ls", "-q"]);
  const containers = ids.length ? json(docker("inspect", "--type", "container", ...ids)) || [] : [];
  const volumes = vols.length ? json(docker("volume", "inspect", ...vols)) || [] : [];
  return [
    ...containers.filter((c) => !c.Name.slice(1).startsWith(name)).map((c) => `C ${c.Id} ${c.Name} ${c.Config.Image} ${c.State.Status} ${c.State.StartedAt} ${labels(c.Config.Labels)}`),
    ...volumes.filter((v) => !v.Name.startsWith(name)).map((v) => `V ${v.Name} ${v.Driver} ${v.CreatedAt} ${labels(v.Labels)}`),
    ...lines(["network", "ls", "--no-trunc", "--format", "N {{.ID}} {{.Name}}"]),
    ...lines(["context", "ls", "--format", "X {{.Name}} {{.DockerEndpoint}} {{.Current}}"]),
  ]
    .sort()
    .join("\n");
}

async function freePort() {
  for (let i = 0; i < 50; i += 1) {
    const port = 20000 + crypto.randomInt(10000);
    if ((await isPortFree(port, "0.0.0.0")) && (await isPortFree(port, "127.0.0.1"))) return port;
  }
  throw new Error("no free port");
}

const lanIp = Object.values(os.networkInterfaces())
  .flat()
  .find((a) => a && a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))?.address;

async function http(url, { method = "GET", token = "", body, timeoutMs = 4000 } = {}) {
  try {
    const res = await fetch(url, { method, body, headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, text: await res.text() };
  } catch (err) {
    return { status: 0, error: err?.cause?.code || err?.name || "error" };
  }
}

const messages = async (base, topic, token) => {
  const r = await http(`${base}/${topic}/json?poll=1&since=all`, { token });
  return r.status === 200 ? r.text.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === "message") : [];
};

/** A live subscriber: resolves `opened` once the stream is open and `next(predicate)` on a matching message. */
function subscribe(url, token) {
  const ac = new AbortController();
  const seen = [];
  let onOpen;
  const opened = new Promise((r) => (onOpen = r));
  const done = (async () => {
    try {
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: ac.signal });
      if (!res.ok) return onOpen(res.status);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.event === "open") onOpen(200);
          else seen.push(ev);
        }
      }
    } catch {
      onOpen(0);
    }
  })();
  return {
    opened,
    async next(pred, timeoutMs = 10000) {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const hit = seen.find(pred);
        if (hit) return hit;
        await sleep(100);
      }
      return null;
    },
    close: () => (ac.abort(), done),
  };
}

const state = (ref) => {
  const c = inspectContainer(ref, { spawnSyncImpl: logged, env });
  return c.exists ? { id: c.id, running: c.running, name: c.name, managed: c.managed, owner: c.labels[OWNER_LABEL] || "" } : null;
};
const leftovers = () => docker("ps", "-a", "--filter", `name=^${name}-previous-`, "--format", "{{.Names}}").stdout.trim();

const before = { inventory: "", imagePresent: false };
const created = { containers: new Set(), volumes: new Set() };
let exitCode = 1;
try {
  // --- engine ----------------------------------------------------------------
  currentStep = "engine";
  const ver = json(docker("version", "--format", "{{json .}}")) || {};
  const info = json(docker("info", "--format", "{{json .}}")) || {};
  report.engine = {
    context: engine.context,
    endpoint: engine.host,
    local: engine.local,
    client: ver.Client?.Version,
    server: ver.Server?.Version,
    api: ver.Server?.ApiVersion,
    os: `${ver.Server?.Os}/${ver.Server?.Arch}`,
    kernel: info.KernelVersion,
    operatingSystem: info.OperatingSystem,
    cpus: info.NCPU,
    memBytes: info.MemTotal,
    host: `${process.platform}-${process.arch}`,
    node: process.version,
  };
  check("IR-10 engine: the current context resolves to a local endpoint", engine.local, `${engine.context} ${engine.host}`);
  const withEnv = (extra) => (cmd, args, opts = {}) => logged(cmd, args, { ...opts, env: { ...process.env, ...extra } });
  for (const remote of ["tcp://192.0.2.10:2376", "ssh://qual@192.0.2.10"]) {
    const r = resolveDockerEndpoint({ spawnSyncImpl: withEnv({ DOCKER_HOST: remote }) });
    check(`IR-10 engine: DOCKER_HOST=${remote} is identified and classed remote`, r.host === remote && r.local === false, JSON.stringify(r));
  }
  let unknownCtx = "";
  try {
    resolveDockerEndpoint({ spawnSyncImpl: withEnv({ DOCKER_CONTEXT: `qual-missing-${id}` }) });
  } catch (err) {
    unknownCtx = err.message;
  }
  check("IR-10 engine: an unknown context is refused, never guessed", /Could not identify the Docker engine/.test(unknownCtx), unknownCtx);
  process.env.DOCKER_HOST = "tcp://192.0.2.10:2376";
  const log = console.log;
  console.log = () => {};
  let refused = "";
  try {
    await chooseDockerServer({ detectedIp: "192.0.2.1", dryRun: true });
  } catch (err) {
    refused = err.message;
  } finally {
    console.log = log;
    delete process.env.DOCKER_HOST;
  }
  check("IR-10 setup: the Docker option refuses a remote engine", /not this computer/.test(refused), refused);
  // The "default" context is a different endpoint here; without pinning the same command would follow it.
  const conflicting = { ...process.env, DOCKER_CONTEXT: "default" };
  const pinnedId = json(logged("docker", ["info", "--format", "{{json .ID}}"], { env: dockerEnv(engine.host, conflicting) }));
  const unpinned = logged("docker", ["info", "--format", "{{json .ID}}"], { env: conflicting });
  const defaultHost = logged("docker", ["context", "inspect", "default", "--format", "{{.Endpoints.docker.Host}}"], { env: process.env }).stdout.trim();
  check(
    "IR-10 pinning: the pinned environment ignores a conflicting DOCKER_CONTEXT",
    pinnedId && pinnedId === info.ID,
    `pinned ${pinnedId === info.ID ? "same engine" : pinnedId}; unpinned DOCKER_CONTEXT=default (${defaultHost}) -> exit ${unpinned.status}${unpinned.status === 0 ? `, ${json(unpinned) === info.ID ? "same" : "different"} engine` : ""}`
  );

  before.inventory = inventory();
  before.imagePresent = docker("image", "inspect", NTFY_IMAGE).status === 0;
  report.inventoryBefore = { lines: before.inventory.split("\n").length, sha256: crypto.createHash("sha256").update(before.inventory).digest("hex").slice(0, 16) };

  // --- fresh install, loopback, access control ----------------------------------
  currentStep = "install";
  const port = await freePort();
  const owner = dockerOwner(path.join(os.tmpdir(), `qual-${id}`));
  const base = `http://127.0.0.1:${port}`;
  const opts = { containerName: name, port, baseUrl: base, bindAddress: "127.0.0.1", auth: true, owner, env, spawnSyncImpl: logged };
  created.containers.add(name);
  for (const v of Object.values(volumeNames(name))) created.volumes.add(v);
  const r1 = await pullAndStartNtfyContainer(opts);
  const c1 = json(docker("inspect", "--type", "container", name))?.[0] || {};
  const img = json(docker("image", "inspect", NTFY_IMAGE))?.[0] || {};
  report.image = { repoDigests: img.RepoDigests, id: img.Id, platform: `${img.Os}/${img.Architecture}`, version: img.Config?.Labels?.["org.opencontainers.image.version"] };
  check("image: the pinned digest was pulled (not latest)", (img.RepoDigests || []).includes(`binwiederhier/ntfy@${NTFY_IMAGE.split("@")[1]}`) && c1.Config?.Image === NTFY_IMAGE && c1.Image === img.Id, JSON.stringify(report.image));
  check("install: new container, labelled, running, healthy", !r1.replaced && !r1.reused && c1.State?.Running && c1.Config?.Labels?.[MANAGED_LABEL] === "true" && c1.Config?.Labels?.[OWNER_LABEL] === owner && !!c1.Config?.Labels?.[CONFIG_LABEL]);
  const binding = c1.HostConfig?.PortBindings?.["80/tcp"]?.[0];
  check("install: published on loopback only", binding?.HostIp === "127.0.0.1" && binding?.HostPort === String(port), JSON.stringify(binding));
  const mounts = (c1.Mounts || []).map((m) => `${m.Name}:${m.Destination}`).sort();
  check("install: the container's own named volumes", JSON.stringify(mounts) === JSON.stringify([`${name}-auth:/var/lib/ntfy`, `${name}-cache:/var/cache/ntfy`]), mounts.join(", "));
  const health = await http(`${base}/v1/health`);
  check("health: /v1/health answers healthy", health.status === 200 && /"healthy":\s*true/.test(health.text), `${health.status} ${health.text?.trim()}`);

  currentStep = "access-control";
  const topic = `qual-${crypto.randomBytes(8).toString("hex")}`;
  const anonPub = await http(`${base}/${topic}`, { method: "POST", body: "anonymous" });
  const anonSub = await http(`${base}/${topic}/json?poll=1`);
  check("auth: anonymous publish and subscribe are refused (deny-all)", anonPub.status === 403 && anonSub.status === 403, `publish ${anonPub.status}, subscribe ${anonSub.status}`);
  const user = `qual${id}`;
  const add = logged("docker", ["exec", "-e", `NTFY_PASSWORD=${crypto.randomBytes(12).toString("hex")}`, name, "ntfy", "user", "add", "--role=admin", user], { env });
  const tok = docker("exec", name, "ntfy", "token", "add", user);
  const token = (`${tok.stdout}${tok.stderr}`.match(/tk_[A-Za-z0-9]{29}/) || [""])[0];
  check("auth: admin user and access token created with the ntfy CLI", add.status === 0 && !!token, `user add ${add.status}, token add ${tok.status}`);
  const badTok = await http(`${base}/${topic}`, { method: "POST", body: "bad", token: `tk_${"x".repeat(29)}` });
  check("auth: an unknown token is refused", badTok.status === 401, String(badTok.status));

  currentStep = "publish-subscribe";
  const sub = subscribe(`${base}/${topic}/json`, token);
  const openStatus = await sub.opened;
  const marker = `qual-${crypto.randomBytes(6).toString("hex")}`;
  const sent = await sendNtfy({ endpoint: `${base}/${topic}`, title: "cli-ping qualification", body: marker, authToken: token, retries: 0 });
  const got = await sub.next((e) => e.event === "message" && e.message === marker);
  await sub.close();
  check("publish/subscribe: cli-ping's transport publishes with the token; a live subscriber receives it", openStatus === 200 && sent.status === 200 && got?.title === "cli-ping qualification", `open ${openStatus}, publish ${sent.status}, received ${!!got}`);

  // The real CLI against the real server: setup (test push), notify, redaction, doctor.
  currentStep = "cli";
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-dq-"));
  fs.mkdirSync(path.join(home, ".claude"));
  const cliEnv = { ...process.env, HOME: home, USERPROFILE: home, CLI_PING_HOME: home, CLI_PING_TOKEN: token, CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", GEMINI_CLI_HOME: "", COPILOT_HOME: "", XDG_CONFIG_HOME: "", PI_CODING_AGENT_DIR: "" };
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [path.join(repo, "bin", "cli-ping.mjs"), ...args], { env: cliEnv, encoding: "utf8", timeout: 60000 });
    report.commands.push({ step: currentStep, cmd: `cli-ping ${args.join(" ").replace(/ghp_[A-Za-z0-9]+/g, "<fake-token>")}`, exit: r.status });
    return r;
  };
  const setup = cli("--yes", "--agents", "claude", "--server", base, "--topic", topic, "--min-seconds", "0");
  const doneCli = cli("notify", "--agent", "Qualification", "--event", "done", "--session", `s-${id}`);
  cli("config", "set", "privacy", "detailed");
  const fake = `ghp_${Array.from(crypto.randomBytes(36), (b) => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[b % 62]).join("")}`;
  const inputCli = cli("notify", "--agent", "Qualification", "--event", "input", "--session", `s2-${id}`, "--message", `deploy with token ${fake}`);
  const doctor = cli("--doctor");
  const uninstall = cli("--uninstall", "--yes");
  fs.rmSync(home, { recursive: true, force: true });
  const all = await messages(base, topic, token);
  const redacted = all.find((m) => /deploy with token/.test(m.message || ""));
  check("cli: setup's test push and a Done notification reach the real server", setup.status === 0 && doneCli.status === 0 && all.some((m) => m.title === "cli-ping Setup Complete") && all.some((m) => m.message === "Task finished"), `setup ${setup.status}, notify ${doneCli.status}, messages ${all.length}`);
  check("cli: detailed mode redacts the fake token before it reaches the server", inputCli.status === 0 && !!redacted && !all.some((m) => JSON.stringify(m).includes(fake)) && /\[REDACTED\]/.test(redacted.message), redacted?.message.replace(fake, "<LEAKED>") ?? "no message");
  check("cli: --doctor passes against the real authenticated server; uninstall exits 0", doctor.status === 0 && uninstall.status === 0, `doctor ${doctor.status}: ${doctor.stdout.split("\n").filter((l) => /server|token|deliver/i.test(l)).join(" | ").replace(topic, "<topic>").slice(0, 300)}`);
  const count = all.length;

  // --- persistence across restart -------------------------------------------------
  currentStep = "restart";
  const id1 = state(name).id;
  const restart = docker("restart", name);
  const healthy = await waitForNtfyHealth(base);
  const afterRestart = await messages(base, topic, token);
  check("restart: same container healthy; token and cached messages survive", restart.status === 0 && healthy && state(name).id === id1 && afterRestart.length === count, `messages ${afterRestart.length}/${count}`);

  // --- replacement, reuse, LAN binding ---------------------------------------------
  currentStep = "replace";
  const r2 = await pullAndStartNtfyContainer({ ...opts, upstream: true });
  const s2 = state(name);
  check("replace: a changed config replaces the owned container by staged swap", r2.replaced && s2.id !== id1 && s2.running && !state(id1) && !leftovers(), `old ${id1.slice(0, 12)} new ${s2.id.slice(0, 12)}`);
  check("replace: token and cached messages survive replacement", (await messages(base, topic, token)).length === count);
  currentStep = "reuse";
  const r3 = await pullAndStartNtfyContainer({ ...opts, upstream: true });
  check("reuse: an identical config reuses the running container", r3.reused && state(name).id === s2.id);

  currentStep = "lan";
  let refusedNetwork = false;
  try {
    await pullAndStartNtfyContainer({ ...opts, upstream: true, bindAddress: "0.0.0.0" });
  } catch (err) {
    refusedNetwork = /must bind to 127/.test(err.message);
  }
  check("LAN: network binding is refused without replacing the loopback container", refusedNetwork && state(name).id === s2.id);
  if (lanIp) {
    const lanBinding = json(docker("inspect", "--type", "container", name))?.[0]?.HostConfig?.PortBindings?.["80/tcp"]?.[0];
    const viaLan = await http(`http://${lanIp}:${port}/v1/health`);
    check("LAN: the loopback binding does not answer on the host's LAN address", lanBinding?.HostIp === "127.0.0.1" && viaLan.status === 0, `${JSON.stringify(lanBinding)} -> ${viaLan.status || viaLan.error}`);
    const lanAfter = await http(`http://${lanIp}:${port}/v1/health`, { timeoutMs: 2500 });
    const loopAfter = await http(`${base}/v1/health`);
    check("LAN: back on 127.0.0.1, the LAN address no longer answers", lanAfter.status === 0 && loopAfter.status === 200, `lan ${lanAfter.status || lanAfter.error}, loopback ${loopAfter.status}`);
  } else {
    check("LAN: no non-loopback IPv4 address on this host", false, "skipped");
  }

  // --- controlled failures: the previous container must come back ---------------------
  const good = state(name);
  const cachedBefore = JSON.stringify(await messages(base, topic, token));
  const intact = async (label, promise, expect, evidence = () => true) => {
    let msg = "";
    try {
      await promise;
    } catch (err) {
      msg = err.message;
    }
    const now = state(name);
    const healthy = await waitForNtfyHealth(base);
    const health = await http(`${base}/v1/health`);
    const authenticated = await http(`${base}/${topic}/json?poll=1&since=all`, { token });
    const anonymous = await http(`${base}/${topic}/json?poll=1`);
    const anonymousPublish = await http(`${base}/${topic}`, { method: "POST", body: "rollback-anonymous-control" });
    const unknownToken = await http(`${base}/${topic}/json?poll=1`, { token: `tk_${"x".repeat(29)}` });
    const cached = await messages(base, topic, token);
    const ok = expect.test(msg) && now?.id === good.id && now.running && healthy && health.status === 200 && /"healthy":\s*true/.test(health.text) && authenticated.status === 200 && anonymous.status === 403 && anonymousPublish.status === 403 && unknownToken.status === 401 && !leftovers() && cached.length === count && JSON.stringify(cached) === cachedBefore && evidence();
    check(label, ok, msg.replace(base, "<base>"));
  };
  currentStep = "fail-pull";
  await intact("rollback: a failed pull changes nothing", pullAndStartNtfyContainer({ ...opts, image: `binwiederhier/ntfy@sha256:${"0".repeat(64)}` }), /Failed to pull/);
  currentStep = "fail-start";
  const startup = { parked: false, exit: null, failedId: "" };
  const failStart = (cmd, args, options) => {
    if (args[0] !== "run") return logged(cmd, args, options);
    const parked = state(good.id);
    startup.parked = !!parked && !parked.running && parked.name.startsWith(`${name}-previous-`) && !state(name);
    // Use the real image/daemon with an absent executable: Docker creates the replacement but cannot start it.
    const result = logged(cmd, [...args.slice(0, -2), "--entrypoint", `/cli-ping-qual-${id}-missing`, ...args.slice(-2)], options);
    const failed = state(name);
    startup.exit = result.status;
    startup.failedId = failed && !failed.running && failed.id !== good.id ? failed.id : "";
    return result;
  };
  await intact("rollback: a container that cannot start restores the previous one", pullAndStartNtfyContainer({ ...opts, spawnSyncImpl: failStart }), /Failed to start Docker container.*The previous container was restored/s, () => startup.parked && Number.isInteger(startup.exit) && startup.exit !== 0 && !!startup.failedId && !state(startup.failedId));
  report.startupFailure = startup;
  currentStep = "fail-health";
  await intact("rollback: a failed health check restores the previous one", pullAndStartNtfyContainer({ ...opts, upstream: false, baseUrl: "not-a-url" }), /did not answer.*The previous container was restored/s);

  // --- identity check before removal ------------------------------------------------------
  currentStep = "identity";
  const parkedTaken = `${name}-moved`;
  created.containers.add(parkedTaken);
  const r4 = await pullAndStartNtfyContainer({
    ...opts,
    healthImpl: async (url) => {
      docker("rename", leftovers(), parkedTaken); // another actor claims the parked container mid-swap
      return waitForNtfyHealth(url);
    },
  });
  const moved = state(parkedTaken);
  check("identity: a parked container that changed name is not removed", r4.replaced && moved?.id === good.id && state(name).running, moved ? `kept ${moved.name}` : "removed");

  // --- foreign and other-installation resources stay untouched --------------------------------
  currentStep = "foreign";
  const port2 = await freePort();
  const foreign = `${name}-foreign`;
  created.containers.add(foreign);
  docker("create", "--name", foreign, NTFY_IMAGE, "serve");
  const fBefore = JSON.stringify(state(foreign));
  let e1 = "";
  await pullAndStartNtfyContainer({ ...opts, containerName: foreign, port: port2 }).catch((err) => (e1 = err.message));
  check("foreign: an unlabeled container with the chosen name is refused and unchanged", /not created by cli-ping/.test(e1) && JSON.stringify(state(foreign)) === fBefore, e1);
  const fv = `${name}-fv`;
  const fvVolume = volumeNames(fv).cache;
  created.volumes.add(fvVolume);
  docker("volume", "create", fvVolume);
  let e2 = "";
  await pullAndStartNtfyContainer({ ...opts, containerName: fv, port: port2 }).catch((err) => (e2 = err.message));
  const fvLabels = json(docker("volume", "inspect", "--format", "{{json .Labels}}", fvVolume));
  check("foreign: an unlabeled volume is refused and unchanged; no container created", /volume named/.test(e2) && !fvLabels && !state(fv), e2);
  const other = `${name}-other`;
  created.containers.add(other);
  docker("create", "--name", other, "--label", `${MANAGED_LABEL}=true`, "--label", `${OWNER_LABEL}=another-installation`, NTFY_IMAGE, "serve");
  const oBefore = JSON.stringify(state(other));
  let e3 = "";
  await pullAndStartNtfyContainer({ ...opts, containerName: other, port: port2 }).catch((err) => (e3 = err.message));
  check("foreign: another installation's container is refused and unchanged", /another cli-ping installation/.test(e3) && JSON.stringify(state(other)) === oBefore, e3);

  exitCode = 0;
} catch (err) {
  report.error = String(err?.stack || err);
} finally {
  // --- cleanup: only what this run created -----------------------------------------------------
  currentStep = "cleanup";
  for (const c of created.containers) docker("rm", "-f", c);
  for (const n of docker("ps", "-a", "--filter", `name=^${name}`, "--format", "{{.Names}}").stdout.trim().split("\n").filter(Boolean)) docker("rm", "-f", n);
  for (const v of created.volumes) docker("volume", "rm", v);
  const after = inventory();
  const left = docker("ps", "-a", "--filter", `name=^${name}`, "-q").stdout.trim() + docker("volume", "ls", "-q", "--filter", `name=^${name}`).stdout.trim();
  check("cleanup: nothing named for this run is left", !left, left);
  check("isolation: every other container, volume, network and context is unchanged", before.inventory !== "" && after === before.inventory, `${before.inventory.split("\n").length} lines`);
  if (!before.imagePresent && before.inventory) report.imageRemoved = docker("image", "rm", NTFY_IMAGE).status === 0;
  report.finishedAt = new Date().toISOString();
  report.ok = exitCode === 0 && Object.values(report.checks).every((c) => c.ok);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.ok ? 0 : 1);
}
