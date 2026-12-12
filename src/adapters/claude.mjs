import path from "node:path";
import {
  agentDir,
  defineAdapter,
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
  // Interrupt (v2.1.335+) is not registered: older versions warn about unknown events.
  SessionEnd: { event: "End", timeout: 5 },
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
  planInstall: (home, runner) => planNestedSettingsHooks(targetPath(home), EVENTS, "Claude Code", runner),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
});
