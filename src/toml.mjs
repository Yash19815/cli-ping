const BACKUP_PREFIX = "# [cli-ping backup] ";

/** Escape a string for a TOML double-quoted basic string. */
export function tomlEscape(str) {
  return String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Build the top-level `notify = [...]` TOML line for Codex CLI. */
export function buildCodexNotifyLine(notifyScriptPath) {
  const args = [
    "node",
    notifyScriptPath,
    "--agent",
    "Codex CLI",
    "--event",
    "Done",
  ];
  return `notify = [${args.map((a) => `"${tomlEscape(a)}"`).join(", ")}]`;
}

/** Check whether a block of TOML lines belongs to cli-ping. */
function isCliPingNotifyBlock(blockText) {
  return blockText.includes(".cli-ping") && blockText.includes("notify.mjs");
}

/**
 * Find the line index where the first TOML [table] header begins,
 * so we only inspect/modify top-level keys.
 */
function findFirstTableLine(lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("[")) {
      return i;
    }
  }
  return lines.length;
}

const NOTIFY_KEY = /^\s*(?:notify|"notify"|'notify')\s*=/;

/**
 * Scan one `notify = ...` value starting at line i. Handles basic ("...") and
 * literal ('...') strings, comments and multi-line arrays. Multi-line strings
 * or an array that never closes before `limit` make the span `uncertain`.
 */
function scanNotifySpan(lines, i, limit) {
  let depth = 0;
  let quote = "";
  let escaped = false;
  let sawBracket = false;
  for (let j = i; j < limit; j += 1) {
    const current = j === i ? lines[j].slice(lines[j].indexOf("=") + 1) : lines[j];
    if (/"""|'''/.test(current)) return { start: i, end: j + 1, uncertain: true };
    for (let k = 0; k < current.length; k += 1) {
      const ch = current[k];
      if (quote) {
        if (escaped) escaped = false;
        else if (quote === '"' && ch === "\\") escaped = true;
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === "#") break;
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "[") {
        sawBracket = true;
        depth += 1;
      } else if (ch === "]") depth -= 1;
    }
    if (quote) return { start: i, end: j + 1, uncertain: true }; // strings cannot span lines
    if (!sawBracket) return { start: i, end: j + 1, uncertain: false };
    if (depth <= 0) return { start: i, end: j + 1, uncertain: depth < 0 };
  }
  return { start: i, end: limit, uncertain: true };
}

/** Every top-level `notify` assignment within lines[0..limit). */
function findTopLevelNotifySpans(lines, limit) {
  const spans = [];
  for (let i = 0; i < limit; i += 1) {
    if (!NOTIFY_KEY.test(lines[i])) continue;
    const span = scanNotifySpan(lines, i, limit);
    spans.push(span);
    i = span.end - 1;
  }
  return spans;
}

function findTopLevelNotifySpan(lines, limit) {
  return findTopLevelNotifySpans(lines, limit)[0] || null;
}

export function hasCodexCliPingNotify(content) {
  if (!content) return false;
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  const limit = findFirstTableLine(lines);
  const span = findTopLevelNotifySpan(lines, limit);
  if (!span) return false;
  return isCliPingNotifyBlock(lines.slice(span.start, span.end).join("\n"));
}

/**
 * Non-destructively insert or update the top-level `notify` array in config.toml.
 * Any pre-existing non-cli-ping `notify` is preserved as commented backup lines.
 */
export function mergeCodexToml(existingContent, notifyScriptPath) {
  const clean = (existingContent || "").replace(/^\uFEFF/, "");
  const eol = clean.includes("\r\n") ? "\r\n" : "\n";
  const notifyLine = buildCodexNotifyLine(notifyScriptPath);

  if (!clean.trim()) {
    return `${notifyLine}${eol}`;
  }

  const lines = clean.split(/\r?\n/);
  const limit = findFirstTableLine(lines);
  const span = findTopLevelNotifySpan(lines, limit);

  if (span) {
    const block = lines.slice(span.start, span.end).join("\n");
    if (isCliPingNotifyBlock(block)) {
      lines.splice(span.start, span.end - span.start, notifyLine);
    } else {
      const backedUp = lines
        .slice(span.start, span.end)
        .map((l) => `${BACKUP_PREFIX}${l}`);
      lines.splice(span.start, span.end - span.start, notifyLine, ...backedUp);
    }
    return lines.join(eol).replace(/(\r?\n)*$/, eol);
  }

  // Insert at top of file (preserving leading empty/comment lines? Putting at index 0 is valid top-level TOML)
  const trimmedHead = lines[0]?.trim() === "" ? lines.slice(1) : lines;
  return [notifyLine, ...trimmedHead].join(eol).replace(/(\r?\n)*$/, eol);
}

/**
 * Remove cli-ping's top-level `notify` from config.toml and restore the user
 * `notify` it backed up. The backup is restored only in the same step that
 * removes cli-ping's own notify: if the user has since set a different notify
 * (or removed ours), their current value wins and the old backup stays a
 * comment. A file that mentions cli-ping but cannot be read with certainty
 * (duplicate notify keys, multi-line strings, unclosed arrays) is refused.
 */
export function unmergeCodexToml(existingContent) {
  const clean = (existingContent || "").replace(/^\uFEFF/, "");
  if (!isCliPingNotifyBlock(clean) && !clean.includes(BACKUP_PREFIX)) return { changed: false, content: existingContent };
  const eol = clean.includes("\r\n") ? "\r\n" : "\n";
  const lines = clean.split(/\r?\n/);
  const limit = findFirstTableLine(lines);
  const spans = findTopLevelNotifySpans(lines, limit);
  const refuse = (why) => {
    throw new Error(`Codex config.toml ${why}; cli-ping will not change it. Remove the cli-ping notify line (and any "${BACKUP_PREFIX.trim()}" comments) by hand.`);
  };
  if (spans.length > 1) refuse("defines the top-level `notify` key more than once");
  const span = spans[0];
  if (span?.uncertain) refuse("has a `notify` value cli-ping cannot parse with certainty");
  if (!span || !isCliPingNotifyBlock(lines.slice(span.start, span.end).join("\n"))) {
    return { changed: false, content: existingContent };
  }
  lines.splice(span.start, span.end - span.start);
  const newLimit = findFirstTableLine(lines);
  for (let i = 0; i < newLimit; i += 1) {
    if (lines[i].startsWith(BACKUP_PREFIX)) lines[i] = lines[i].slice(BACKUP_PREFIX.length);
  }

  const joined = lines.join(eol).trim();
  return {
    changed: true,
    content: joined ? `${joined}${eol}` : "",
  };
}
