import path from "node:path";
import {
  detectByBinaryOrDir,
  getHomeDir,
  hasNestedSettingsHooks,
  mergeNestedSettingsHooks,
  unmergeNestedSettingsHooks,
} from "./shared.mjs";

const EVENTS = {
  UserPromptSubmit: "Start",
  Stop: "Done",
  Notification: "Input",
};

function getTargetPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".claude", "settings.json");
}

function isConfigured(homeDir) {
  return hasNestedSettingsHooks(getTargetPath(homeDir), Object.keys(EVENTS));
}

export default {
  id: "claude",
  name: "Claude Code",
  configDisplay: "~/.claude/settings.json",
  reloadHint: "Run `/exit`, then `claude --continue`",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["claude"],
      path.join(home, ".claude"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["claude"],
      path.join(home, ".claude"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    return mergeNestedSettingsHooks(
      getTargetPath(homeDir),
      EVENTS,
      this.name,
      notifyScriptPath
    );
  },
  uninstall(homeDir) {
    return unmergeNestedSettingsHooks(
      getTargetPath(homeDir),
      Object.keys(EVENTS)
    );
  },
};
