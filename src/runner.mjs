import fs from "node:fs";
import { fileURLToPath } from "node:url";

// The hook runtime is a real module (src/notify-runtime.mjs) so it can be
// tested, linted and scanned; setup copies it verbatim to ~/.cli-ping/notify.mjs.
export const RUNTIME_PATH = fileURLToPath(new URL("./notify-runtime.mjs", import.meta.url));

export const RUNNER_TEMPLATE = fs.readFileSync(RUNTIME_PATH, "utf8");

export function buildRunnerScript() {
  return RUNNER_TEMPLATE;
}

export { resolveHomeDir, loadConfig } from "./notify-runtime.mjs";
