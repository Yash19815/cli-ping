// Keeps tests, benchmarks and package checks out of the real home directory.
// Agents' config folders follow HOME/USERPROFILE and their own override
// variables, not CLI_PING_HOME, so every spawned CLI needs all of them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const AGENT_DIR_VARS = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_CLI_HOME", "COPILOT_HOME", "XDG_CONFIG_HOME", "PI_CODING_AGENT_DIR"];

/** Environment entries that point cli-ping and every agent at `home`. */
export function homeEnv(home) {
  const env = { CLI_PING_HOME: home, HOME: home, USERPROFILE: home };
  for (const name of AGENT_DIR_VARS) env[name] = "";
  return env;
}

// Safety net for anything that forgets homeEnv(): this process (and every
// child it spawns with process.env) gets a throwaway home.
if (!process.env.CLI_PING_TEST_HOME) {
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ping-fakehome-"));
  Object.assign(process.env, homeEnv(fake), { CLI_PING_TEST_HOME: fake });
  // Setup must not depend on the Claude Code installed on this machine (empty: unknown version).
  process.env.CLI_PING_CLAUDE_VERSION ??= "";
  delete process.env.CLI_PING_HOME;
}
