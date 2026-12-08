import path from "node:path";
import { readTextOrNull } from "../fsutil.mjs";
import { hasCodexCliPingNotify, unmergeCodexToml } from "../toml.mjs";
import {
  defineAdapter,
  hasNestedSettingsHooks,
  planNestedSettingsHooks,
  planUnmergeNestedSettingsHooks,
} from "./shared.mjs";

// Codex lifecycle hooks (https://learn.chatgpt.com/docs/hooks), enabled by
// default. `Stop` requires JSON on stdout, so every command uses --json-stdout
// (UserPromptSubmit and PermissionRequest accept `{}` as "no decision").
// cli-ping <= 1.x used the top-level `notify` key instead; install migrates it away.
export const EVENTS = {
  UserPromptSubmit: { event: "Start", timeout: 20 },
  Stop: { event: "Done", timeout: 20 },
  PermissionRequest: { event: "Input", timeout: 20 },
};

const hooksPath = (home) => path.join(home, ".codex", "hooks.json");
const tomlPath = (home) => path.join(home, ".codex", "config.toml");

function planRemoveLegacyNotify(home) {
  const filePath = tomlPath(home);
  const before = readTextOrNull(filePath);
  if (before === null) return { filePath, before, content: undefined };
  const { changed, content } = unmergeCodexToml(before);
  return { filePath, before, content: changed ? content : undefined };
}

export default defineAdapter({
  id: "codex",
  name: "OpenAI Codex CLI",
  configDisplay: "~/.codex/hooks.json",
  reloadHint: "Run `/quit`, then `codex resume --last`",
  binaries: ["codex"],
  configDir: [".codex"],
  targetPath: hooksPath,
  isConfigured: (home) =>
    hasNestedSettingsHooks(hooksPath(home), Object.keys(EVENTS)) || hasCodexCliPingNotify(readTextOrNull(tomlPath(home)) || ""),
  planInstall: (home, runner) => [
    planNestedSettingsHooks(hooksPath(home), EVENTS, "OpenAI Codex CLI", runner, { jsonStdout: true }),
    planRemoveLegacyNotify(home),
  ],
  planUninstall: (home) => [
    planUnmergeNestedSettingsHooks(hooksPath(home), Object.keys(EVENTS), { deleteIfEmpty: true }),
    planRemoveLegacyNotify(home),
  ],
});
