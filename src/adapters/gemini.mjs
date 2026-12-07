import path from "node:path";
import {
  detectByBinaryOrDir,
  getHomeDir,
  hasNestedSettingsHooks,
  mergeNestedSettingsHooks,
  unmergeNestedSettingsHooks,
} from "./shared.mjs";

const EVENTS = {
  BeforeAgent: "Start",
  AfterAgent: "Done",
  Notification: "Input",
};

function getTargetPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".gemini", "settings.json");
}

function isConfigured(homeDir) {
  return hasNestedSettingsHooks(getTargetPath(homeDir), Object.keys(EVENTS));
}

export default {
  id: "gemini",
  name: "Gemini CLI",
  configDisplay: "~/.gemini/settings.json",
  reloadHint: "Restart your active `gemini` session",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["gemini"],
      path.join(home, ".gemini"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["gemini"],
      path.join(home, ".gemini"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    return mergeNestedSettingsHooks(
      getTargetPath(homeDir),
      EVENTS,
      this.name,
      notifyScriptPath,
      { includeMatcher: true, jsonStdout: true }
    );
  },
  uninstall(homeDir) {
    return unmergeNestedSettingsHooks(
      getTargetPath(homeDir),
      Object.keys(EVENTS)
    );
  },
};
