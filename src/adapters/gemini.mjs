import path from "node:path";
import {
  agentDir,
  defineAdapter,
  hasNestedSettingsHooks,
  planNestedSettingsHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// https://geminicli.com/docs/hooks/reference/ — timeout is in milliseconds and
// stdout must be JSON only, hence --json-stdout.
export const EVENTS = {
  BeforeAgent: { event: "Start", matcher: "*", name: "cli-ping-start", timeout: 20000 },
  AfterAgent: { event: "Done", matcher: "*", name: "cli-ping-done", timeout: 20000 },
  Notification: { event: "Input", matcher: "*", name: "cli-ping-input", timeout: 20000 },
};

// GEMINI_CLI_HOME replaces the home directory that holds .gemini (docs/reference/configuration.md).
const configDir = (home) => path.join(agentDir(home, "GEMINI_CLI_HOME"), ".gemini");
const targetPath = (home) => path.join(configDir(home), "settings.json");

export default defineAdapter({
  id: "gemini",
  name: "Gemini CLI",
  configDisplay: "~/.gemini/settings.json (or $GEMINI_CLI_HOME/.gemini)",
  configDirEnv: "GEMINI_CLI_HOME",
  reloadHint: "Restart your active `gemini` session",
  binaries: ["gemini"],
  configDir,
  targetPath,
  isConfigured: (home) => hasNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
  planInstall: (home, runner) =>
    planNestedSettingsHooks(targetPath(home), EVENTS, "Gemini CLI", runner, { jsonStdout: true }),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
});
