import crypto from "node:crypto";
import os from "node:os";

export const PUBLIC_NTFY_URL = "https://ntfy.sh";

const VIRTUAL_IFACE_RE =
  /loopback|vethernet|wsl|docker|bluetooth|vmware|virtualbox|vboxnet|hyper-v|veth|br-|virbr|tun|tap|utun|tailscale|zerotier|hamachi/i;
const PHYSICAL_IFACE_RE = /^(wi-?fi|wlan|en\d+|eth\d+|ethernet)/i;

function isPrivateLanIpv4(ip) {
  if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true;
  const match = /^172\.(\d+)\./.exec(ip);
  if (!match) return false;
  const second = Number(match[1]);
  return second >= 16 && second <= 31;
}

/**
 * Auto-detect the machine's primary local LAN IPv4 address using os.networkInterfaces(),
 * filtering out loopback, link-local (169.254.x.x), and virtual/container adapters.
 */
export function detectLocalLanIpv4(interfaces = os.networkInterfaces()) {
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces || {})) {
    if (!Array.isArray(addrs)) continue;
    for (const iface of addrs) {
      const isIpv4 = iface.family === "IPv4" || iface.family === 4;
      if (!isIpv4 || iface.internal) continue;

      const ip = iface.address;
      if (!ip || ip.startsWith("127.") || ip.startsWith("169.254.")) continue;

      let score = 0;
      if (!VIRTUAL_IFACE_RE.test(name)) score += 100;
      if (PHYSICAL_IFACE_RE.test(name)) score += 20;
      if (isPrivateLanIpv4(ip)) score += 50;

      candidates.push({ ip, score });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].ip;
}

/** Sanitize a topic prefix into valid ntfy topic characters. */
export function sanitizeTopicPrefix(prefix, fallback = "cli-ping") {
  const cleaned = String(prefix || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || fallback;
}

/** Generate a unique private topic name: <prefix>-<16-hex>. */
export function generateTopic(prefix = "cli-ping") {
  const cleanPrefix = sanitizeTopicPrefix(prefix);
  const hex = crypto.randomBytes(8).toString("hex");
  return `${cleanPrefix}-${hex}`;
}

/** Validate and normalize a custom ntfy server base URL. */
export function normalizeServerUrl(input) {
  const trimmed = String(input || "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname) return null;
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

/** Send a push notification via native fetch() to the configured ntfy endpoint. */
export async function sendPush({
  endpoint,
  title,
  message,
  priority = "default",
  tags = "white_check_mark",
  authToken = "",
  fetchImpl = globalThis.fetch,
}) {
  const headers = {
    Title: title,
    Priority: priority,
    Tags: tags,
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: message,
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  }
  return response;
}
