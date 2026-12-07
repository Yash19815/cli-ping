import crypto from "node:crypto";

export const PUBLIC_NTFY_URL = "https://ntfy.sh";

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
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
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
