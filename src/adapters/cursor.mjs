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
  reloadHint: "Restart your active Cursor agent session",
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
