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
  return path.join(getHomeDir(homeDir), ".qoder", "settings.json");
}

function isConfigured(homeDir) {
  return hasNestedSettingsHooks(getTargetPath(homeDir), Object.keys(EVENTS));
}

export default {
  id: "qoder",
  name: "Qoder CLI",
  configDisplay: "~/.qoder/settings.json",
  reloadHint: "Restart your active `qoder` session",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["qoder", "qodercli"],
      path.join(home, ".qoder"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["qoder", "qodercli"],
      path.join(home, ".qoder"),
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
