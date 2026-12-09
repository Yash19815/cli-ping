import path from "node:path";
import {
  defineAdapter,
  hasNestedSettingsHooks,
  planNestedSettingsHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// https://docs.qoder.com/extensions/hooks — Claude-style settings shared by the
// IDE and the CLI. Non-actionable Notification sub-types are filtered by the runtime.
export const EVENTS = {
  UserPromptSubmit: { event: "Start" },
  Stop: { event: "Done" },
  Notification: { event: "Input" },
};

const targetPath = (home) => path.join(home, ".qoder", "settings.json");

export default defineAdapter({
  id: "qoder",
  name: "Qoder CLI",
  configDisplay: "~/.qoder/settings.json",
  reloadHint: "Restart your active `qodercli` session",
  binaries: ["qoder", "qodercli"],
  configDir: (home) => path.join(home, ".qoder"),
  targetPath,
  isConfigured: (home) => hasNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
  planInstall: (home, runner) => planNestedSettingsHooks(targetPath(home), EVENTS, "Qoder CLI", runner),
  planUninstall: (home) => planUnmergeNestedSettingsHooks(targetPath(home), Object.keys(EVENTS)),
});
