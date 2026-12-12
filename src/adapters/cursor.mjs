import path from "node:path";
import {
  buildHookCommand,
  defineAdapter,
  hasNestedSettingsHooks,
  planFlatHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// Cursor agent hooks (~/.cursor/hooks.json, version 1). `stop` carries
// status completed|aborted|error, which the runtime maps to done/skip/error;
// conversation_id is used as the session id.
// Documented for the desktop agent (Cursor, renamed Grok Build in 2026-11).
// Whether the legacy cursor-agent CLI calls `stop`/`beforeSubmitPrompt` is
// unconfirmed (issue #3, docs/V2.0.1_INVESTIGATION.md).
export const EVENTS = {
  beforeSubmitPrompt: { event: "Start" },
  stop: { event: "Done" },
};
const NAME = "Cursor CLI";

const targetPath = (home) => path.join(home, ".cursor", "hooks.json");

export default defineAdapter({
  id: "cursor",
  name: NAME,
  configDisplay: "~/.cursor/hooks.json",
  reloadHint: "Restart your Cursor (Grok Build) agent session. These hooks are documented for the desktop agent; the cursor-agent CLI is unconfirmed (see docs/AGENT_COMPATIBILITY.md)",
  binaries: ["cursor-agent", "cursor"],
  configDir: (home) => path.join(home, ".cursor"),
  targetPath,
  isConfigured: (home) => hasNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
  planInstall: (home, runner) =>
    planFlatHooks(targetPath(home), EVENTS, (spec) => ({
      command: buildHookCommand(runner, NAME, spec.event, { jsonStdout: true }),
    })),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
});
