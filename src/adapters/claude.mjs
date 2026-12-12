import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  agentDir,
  defineAdapter,
  findBinaryOnPath,
  hasNestedSettingsHooks,
  planNestedSettingsHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// https://code.claude.com/docs/en/hooks
// Notification is limited to types that need the user. idle_prompt is excluded:
// it fires ~60 s after every finished turn and would duplicate "Stop".
// PermissionRequest is not used: it fires immediately (before the ~6 s
// permission_prompt delay) and would duplicate the Notification alert.
export const NOTIFICATION_MATCHER = "permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input";

export const EVENTS = {
  UserPromptSubmit: { event: "Start", timeout: 20 },
  Stop: { event: "Done", timeout: 20 },
  StopFailure: { event: "Error", timeout: 20 },
  Notification: { event: "Input", matcher: NOTIFICATION_MATCHER, timeout: 20 },
  // Clears a held background wait when the session ends (no alert). SessionEnd hooks
  // share a short exit budget; the runtime does no network work for it.
  SessionEnd: { event: "End", timeout: 5 },
};

// Interrupt (Esc ends a turn with no Stop) cancels the turn's task, held part included.
// It exists from v2.1.335; older versions warn about an unknown event on every start,
// so it is registered only when setup finds a version that has it.
export const INTERRUPT = { Interrupt: { event: "Cancel", timeout: 5 } };
const INTERRUPT_SINCE = [2, 1, 335];

const parseVersion = (s) => {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(s ?? ""));
  return m ? m.slice(1, 4).map(Number) : null;
};
const atLeast = (v, min) => {
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
  return true;
};

/**
 * The installed Claude Code version as [major, minor, patch], or null when unknown.
 * CLI_PING_CLAUDE_VERSION overrides detection (empty: unknown). An npm `.cmd`
 * shim cannot run without a shell, so its package.json is read instead.
 */
export function claudeVersion({ env = process.env, findBinary = findBinaryOnPath, run = spawnSync } = {}) {
  if (env.CLI_PING_CLAUDE_VERSION !== undefined) return parseVersion(env.CLI_PING_CLAUDE_VERSION);
  const bin = findBinary(["claude"], env.PATH || env.Path || "");
  if (!bin) return null;
  if (/\.(cmd|bat|ps1)$/i.test(bin)) {
    try {
      const pkg = path.join(path.dirname(bin), "node_modules", "@anthropic-ai", "claude-code", "package.json");
      return parseVersion(JSON.parse(fs.readFileSync(pkg, "utf8")).version);
    } catch {
      return null;
    }
  }
  const res = run(bin, ["--version"], { encoding: "utf8", timeout: 15000, windowsHide: true });
  return res?.status === 0 ? parseVersion(res.stdout) : null;
}

const supportsInterrupt = () => {
  const v = claudeVersion();
  return !!v && atLeast(v, INTERRUPT_SINCE);
};

// CLAUDE_CONFIG_DIR replaces ~/.claude (https://code.claude.com/docs/en/env-vars).
const configDir = (home) => agentDir(home, "CLAUDE_CONFIG_DIR", [".claude"]);
const targetPath = (home) => path.join(configDir(home), "settings.json");

export default defineAdapter({
  id: "claude",
  name: "Claude Code",
  configDisplay: "~/.claude/settings.json (or $CLAUDE_CONFIG_DIR)",
  configDirEnv: "CLAUDE_CONFIG_DIR",
  reloadHint: "Run `/exit`, then `claude --continue`",
  binaries: ["claude"],
  configDir,
  targetPath,
  isConfigured: (home) => hasNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
  planInstall: (home, runner) =>
    supportsInterrupt()
      ? planNestedSettingsHooks(targetPath(home), { ...EVENTS, ...INTERRUPT }, "Claude Code", runner)
      : planNestedSettingsHooks(targetPath(home), EVENTS, "Claude Code", runner, { drop: Object.keys(INTERRUPT) }),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), [...Object.keys(EVENTS), ...Object.keys(INTERRUPT)]),
});
