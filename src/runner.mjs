import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const RUNNER_TEMPLATE = `import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

const DEFAULT_TIMEOUT_MS = 8000;
const STALE_TIMER_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGE_LEN = 240;

export function resolveHomeDir(homeDir) {
  return homeDir || process.env.CLI_PING_HOME || os.homedir();
}

export function loadConfig(homeDir) {
  const configPath = path.join(resolveHomeDir(homeDir), ".cli-ping", "config.json");
  if (!fs.existsSync(configPath)) return null;
  const raw = fs.readFileSync(configPath, "utf8").replace(/^\\uFEFF/, "");
  return JSON.parse(raw);
}

function sanitizeKey(value, fallback = "default") {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  return cleaned || fallback;
}

function pruneStaleTimers(timerDir, nowMs) {
  try {
    const entries = fs.readdirSync(timerDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".txt")) continue;
      const fullPath = path.join(timerDir, entry.name);
      const stat = fs.statSync(fullPath);
      if (nowMs - stat.mtimeMs > STALE_TIMER_MS) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // Best-effort cleanup
  }
}

export function extractMessage(event, data) {
  let message =
    event === "Input"
      ? "Waiting for your input or permission"
      : "Task finished";

  if (data && typeof data === "object") {
    const candidate =
      data.message ||
      data["last-assistant-message"] ||
      data.last_assistant_message ||
      data.prompt_response ||
      data.summary ||
      (data.permission ? \`Permission requested: \${data.permission}\` : "") ||
      data.title ||
      (data.reason ? \`Stopped: \${data.reason}\` : "") ||
      (data.notification_type ? \`Notification: \${data.notification_type}\` : "");

    if (candidate) {
      message = String(candidate);
    }
  }

  const normalized = message.replace(/\\s+/g, " ").trim();
  if (normalized.length > MAX_MESSAGE_LEN) {
    return \`\${normalized.slice(0, MAX_MESSAGE_LEN - 3)}...\`;
  }
  return normalized || "Task finished";
}

function safeJsonParse(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.replace(/^\\uFEFF/, "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export async function notifyEvent({
  agent = "AI Agent",
  event = "Done",
  payload = null,
  homeDir = undefined,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
} = {}) {
  const home = resolveHomeDir(homeDir);
  const config = loadConfig(home);
  if (!config) {
    return { sent: false, skipped: true, reason: "missing_config" };
  }

  const endpoint =
    config.endpoint ||
    (config.serverUrl && config.topic
      ? \`\${String(config.serverUrl).replace(/\\/+$/, "")}/\${config.topic}\`
      : "");
  if (!endpoint) {
    return { sent: false, skipped: true, reason: "missing_endpoint" };
  }

  const data = typeof payload === "string" ? safeJsonParse(payload) : payload;
  const rawSessionId = data?.session_id || data?.sessionId || data?.sessionID || "";
  const agentKey = sanitizeKey(agent, "agent");
  const sessionKey = rawSessionId
    ? sanitizeKey(rawSessionId, \`\${agentKey}_default\`)
    : \`\${agentKey}_default\`;

  const timerDir = path.join(home, ".cli-ping", "timers");
  const timerFile = path.join(timerDir, \`\${sessionKey}.txt\`);

  if (event === "Start") {
    fs.mkdirSync(timerDir, { recursive: true });
    if (!(data?.preserve_existing && fs.existsSync(timerFile))) {
      fs.writeFileSync(timerFile, String(nowMs), "utf8");
    }
    pruneStaleTimers(timerDir, nowMs);
    return { sent: false, skipped: false, reason: "timer_started", timerFile };
  }

  const rawMin = config.minSeconds ?? config.minDurationSec ?? 10;
  const minSeconds = typeof rawMin === "number" && rawMin >= 0 ? rawMin : 10;

  if (event === "Done" && fs.existsSync(timerFile)) {
    let startMs = Number.NaN;
    try {
      startMs = Number(fs.readFileSync(timerFile, "utf8").trim());
      fs.unlinkSync(timerFile);
    } catch {
      // Ignore read/unlink races
    }

    if (
      minSeconds > 0 &&
      Number.isFinite(startMs) &&
      nowMs - startMs < minSeconds * 1000
    ) {
      return { sent: false, skipped: true, reason: "below_min_duration" };
    }
  }

  const title = \`\${agent} - \${event}\`;
  const body = extractMessage(event, data);
  const isInput = event === "Input";
  const headers = {
    Title: title,
    Priority: isInput ? "high" : "default",
    Tags: isInput ? "warning" : "white_check_mark",
  };
  if (config.authToken) {
    headers.Authorization = \`Bearer \${config.authToken}\`;
  }

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(\`ntfy HTTP \${response.status} \${response.statusText || ""}\`.trim());
  }

  return { sent: true, title, body, endpoint };
}

function parseCliArgs(argv) {
  const result = {
    agent: "AI Agent",
    event: "Done",
    payload: "",
    jsonStdout: false,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--agent" && i + 1 < argv.length) {
      result.agent = argv[++i];
    } else if (arg === "--event" && i + 1 < argv.length) {
      result.event = argv[++i];
    } else if (arg === "--payload" && i + 1 < argv.length) {
      result.payload = argv[++i];
    } else if (arg === "--json-stdout") {
      result.jsonStdout = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    }
  }

  if (!result.payload && positional.length > 0) {
    result.payload = positional[positional.length - 1];
  }
  return result;
}

async function readStdinSafe(timeoutMs = 250) {
  if (process.stdin.isTTY) return "";

  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeListener("data", onData);
      process.stdin.removeListener("end", finish);
      process.stdin.removeListener("error", finish);
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const onData = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    };

    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();

    process.stdin.on("data", onData);
    process.stdin.once("end", finish);
    process.stdin.once("error", finish);
    process.stdin.resume();
  });
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  try {
    let rawPayload = args.payload;
    if (!rawPayload) {
      rawPayload = await readStdinSafe();
    }
    const payload = safeJsonParse(rawPayload);
    await notifyEvent({
      agent: args.agent,
      event: args.event,
      payload,
    });
  } catch {
    // Never break the parent AI CLI
  } finally {
    if (args.jsonStdout) {
      process.stdout.write("{}\\n");
    }
  }
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;

if (isMain) {
  await main();
}
`;

export function buildRunnerScript() {
  return RUNNER_TEMPLATE;
}

export function resolveHomeDir(homeDir) {
  return homeDir || process.env.CLI_PING_HOME || os.homedir();
}

export function loadConfig(homeDir) {
  const configPath = path.join(resolveHomeDir(homeDir), ".cli-ping", "config.json");
  if (!fs.existsSync(configPath)) return null;
  const raw = fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw);
}
