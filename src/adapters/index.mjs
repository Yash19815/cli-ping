import claude from "./claude.mjs";
import codex from "./codex.mjs";
import gemini from "./gemini.mjs";
import copilot from "./copilot.mjs";
import cursor from "./cursor.mjs";
import qoder from "./qoder.mjs";
import opencode from "./opencode.mjs";
import pi from "./pi.mjs";
import {
  findBinaryOnPath,
  getHomeDir,
  getNotifyScriptPath,
} from "./shared.mjs";

export const CLI_ADAPTERS = [
  claude,
  codex,
  gemini,
  copilot,
  cursor,
  qoder,
  opencode,
  pi,
];

export {
  claude,
  codex,
  gemini,
  copilot,
  cursor,
  qoder,
  opencode,
  pi,
  findBinaryOnPath,
  getHomeDir,
  getNotifyScriptPath,
};

export function detectAdapters(homeDir, envPath = process.env.PATH || "") {
  const home = getHomeDir(homeDir);
  return CLI_ADAPTERS.map((adapter) => {
    const detail = adapter.detectDetail(home, envPath);
    const configured = adapter.isConfigured(home);
    return {
      adapter,
      detected: detail.detected,
      detectedVia: detail.via,
      configured,
      targetPath: adapter.targetPath(home),
      configDir: adapter.configDirInfo(home),
    };
  });
}
