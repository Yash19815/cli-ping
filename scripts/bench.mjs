#!/usr/bin/env node
// Dependency-free micro-benchmark for cli-ping. Uses only a throwaway temp
// home and a local HTTP sink on 127.0.0.1 — never contacts a real ntfy server.
// Usage: node scripts/bench.mjs [repoRoot] [iterations]
import { homeEnv } from "./test-env.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(process.argv[2] || ".");
const N = Number(process.argv[3]) || 15;
const { buildRunnerScript } = await import(pathToFileURL(path.join(root, "src/runner.mjs")).href);

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

function run(args, env, input) {
  const t = process.hrtime.bigint();
  const r = spawnSync(process.execPath, args, {
    env: { ...process.env, ...env },
    input,
    encoding: "utf8",
  });
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}`);
  return ms;
}

function bench(args, env, input) {
  const samples = [];
  for (let i = 0; i < N; i += 1) samples.push(run(args, env, input));
  return Number(median(samples).toFixed(1));
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-bench-"));
const dir = path.join(home, ".cli-ping");
fs.mkdirSync(dir);
const runner = path.join(dir, "notify.mjs");
fs.writeFileSync(runner, buildRunnerScript());
const writeCfg = (endpoint) =>
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({ version: 1, serverUrl: "http://127.0.0.1", topic: "t", endpoint, minSeconds: 0, dedupSeconds: 0 })
  );

// Local HTTP sink in a child process (spawnSync would block an in-process server).
const sink = path.join(home, "sink.mjs");
fs.writeFileSync(
  sink,
  `import http from "node:http";
const s = http.createServer((q, r) => { q.resume(); q.on("end", () => r.end("{}")); });
s.listen(0, "127.0.0.1", () => process.stdout.write(String(s.address().port) + "\\n"));`
);
const srv = spawn(process.execPath, [sink], { stdio: ["ignore", "pipe", "ignore"] });
const port = await new Promise((resolve) => srv.stdout.once("data", (d) => resolve(Number(String(d).trim()))));

const env = { ...homeEnv(home), NO_COLOR: "1" };
const cli = path.join(root, "bin", "cli-ping.mjs");
const result = { node: process.version, platform: process.platform, iterations: N };
try {
  writeCfg(`http://127.0.0.1:${port}/t`);
  result.cli_version_ms = bench([cli, "--version"], env);
  result.cli_help_ms = bench([cli, "--help"], env);
  result.hook_start_ms = bench([runner, "--agent", "Bench", "--event", "Start"], env, '{"session_id":"b1"}');
  result.hook_done_local_sink_ms = bench([runner, "--agent", "Bench", "--event", "Done"], env, '{"session_id":"b2"}');
  // A port that was just closed: a real ECONNREFUSED (port 1 is on fetch's blocked list and never connects).
  const closed = net.createServer();
  await new Promise((r) => closed.listen(0, "127.0.0.1", r));
  const closedPort = closed.address().port;
  await new Promise((r) => closed.close(r));
  writeCfg(`http://127.0.0.1:${closedPort}/t`);
  result.hook_done_conn_refused_ms = bench([runner, "--agent", "Bench", "--event", "Done"], env, "{}");
  const stateBytes = fs
    .readdirSync(dir, { recursive: true })
    .map((f) => path.join(dir, f))
    .filter((p) => fs.statSync(p).isFile())
    .reduce((n, p) => n + fs.statSync(p).size, 0);
  result.state_dir_bytes = stateBytes;
} finally {
  srv.kill();
  fs.rmSync(home, { recursive: true, force: true });
}
console.log(JSON.stringify(result, null, 2));
