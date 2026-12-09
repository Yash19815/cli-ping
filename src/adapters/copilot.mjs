import path from "node:path";
import {
  agentDir,
  buildHookCommand,
  defineAdapter,
  hasNestedSettingsHooks,
  planFlatHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// https://docs.github.com/en/copilot/reference/hooks-configuration
// agentStop fires when the main agent finishes a turn (sessionEnd, used by
// cli-ping <= 1.x, only fires when the session terminates). `notification`
// sub-types that do not need the user and recoverable errors are filtered by the runtime.
export const EVENTS = {
  userPromptSubmitted: { event: "Start" },
  agentStop: { event: "Done" },
  notification: { event: "Input" },
  errorOccurred: { event: "Error" },
};
const LEGACY_EVENTS = ["sessionEnd"];
const ALL_EVENTS = [...Object.keys(EVENTS), ...LEGACY_EVENTS];
const NAME = "GitHub Copilot CLI";

// COPILOT_HOME replaces ~/.copilot; user hooks load from $COPILOT_HOME/hooks/ (hooks-configuration reference).
const configDir = (home) => agentDir(home, "COPILOT_HOME", [".copilot"]);
const targetPath = (home) => path.join(configDir(home), "hooks", "cli-ping.json");

export default defineAdapter({
  id: "copilot",
  name: NAME,
  configDisplay: "~/.copilot/hooks/cli-ping.json (or $COPILOT_HOME/hooks)",
  configDirEnv: "COPILOT_HOME",
  reloadHint: "Start a new `copilot` CLI session",
  binaries: ["copilot"],
  configDir,
  targetPath,
  isConfigured: (home) => hasNestedSettingsHooks(targetPath(home), ALL_EVENTS),
  planInstall: (home, runner) =>
    planFlatHooks(
      targetPath(home),
      EVENTS,
      (spec) => ({
        type: "command",
        bash: buildHookCommand(runner, NAME, spec.event, { jsonStdout: true, posixSlashes: true }),
        powershell: buildHookCommand(runner, NAME, spec.event, { jsonStdout: true }),
        timeoutSec: 20,
      }),
      { cleanupEvents: LEGACY_EVENTS }
    ),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), ALL_EVENTS, { deleteIfEmpty: true }),
});
