import fs from "node:fs";
import path from "node:path";
import {
  hasCodexCliPingNotify,
  mergeCodexToml,
  unmergeCodexToml,
} from "../toml.mjs";
import { detectByBinaryOrDir, getHomeDir } from "./shared.mjs";

function getTargetPath(homeDir) {
  return path.join(getHomeDir(homeDir), ".codex", "config.toml");
}

function isConfigured(homeDir) {
  const filePath = getTargetPath(homeDir);
  if (!fs.existsSync(filePath)) return false;
  return hasCodexCliPingNotify(fs.readFileSync(filePath, "utf8"));
}

export default {
  id: "codex",
  name: "OpenAI Codex CLI",
  configDisplay: "~/.codex/config.toml",
  reloadHint: "Run `/quit`, then `codex resume --last`",
  targetPath: getTargetPath,
  isConfigured,
  detect(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["codex"],
      path.join(home, ".codex"),
      () => isConfigured(home),
      envPath
    ).detected;
  },
  detectDetail(homeDir, envPath) {
    const home = getHomeDir(homeDir);
    return detectByBinaryOrDir(
      ["codex"],
      path.join(home, ".codex"),
      () => isConfigured(home),
      envPath
    );
  },
  install(homeDir, notifyScriptPath) {
    const filePath = getTargetPath(homeDir);
    const existing = fs.existsSync(filePath)
      ? fs.readFileSync(filePath, "utf8")
      : "";
    const next = mergeCodexToml(existing, notifyScriptPath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, next, "utf8");
    return filePath;
  },
  uninstall(homeDir) {
    const filePath = getTargetPath(homeDir);
    if (!fs.existsSync(filePath)) return false;
    const existing = fs.readFileSync(filePath, "utf8");
    const { changed, content } = unmergeCodexToml(existing);
    if (!changed) return false;
    fs.writeFileSync(filePath, content, "utf8");
    return true;
  },
};
