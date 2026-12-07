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

/**
 * Locate any top-level `notify = [...]` span [startIdx, endIdxExclusive)
 * within lines[0..limit).
 */
function findTopLevelNotifySpan(lines, limit) {
  for (let i = 0; i < limit; i += 1) {
    const line = lines[i];
    if (/^\s*notify\s*=/.test(line)) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      let sawBracket = false;

      for (let j = i; j < limit; j += 1) {
        const current = lines[j];
        for (let k = 0; k < current.length; k += 1) {
          const ch = current[k];
          if (escaped) {
            escaped = false;
            continue;
          }
          if (inString) {
            if (ch === "\\") escaped = true;
            else if (ch === '"') inString = false;
            continue;
          }
          if (ch === "#") break;
          if (ch === '"') {
            inString = true;
          } else if (ch === "[") {
            sawBracket = true;
            depth += 1;
          } else if (ch === "]") {
            depth -= 1;
          }
        }
        if (sawBracket && depth <= 0) {
          return { start: i, end: j + 1 };
        }
        if (!sawBracket && j === i && !current.includes("[")) {
          return { start: i, end: j + 1 };
        }
      }
      return { start: i, end: i + 1 };
    }
  }
  return null;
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
 * Remove cli-ping's `notify` line from config.toml and restore any backed-up user `notify`.
 */
export function unmergeCodexToml(existingContent) {
  const clean = (existingContent || "").replace(/^\uFEFF/, "");
  const eol = clean.includes("\r\n") ? "\r\n" : "\n";
  const lines = clean.split(/\r?\n/);
  const limit = findFirstTableLine(lines);
  const span = findTopLevelNotifySpan(lines, limit);

  let changed = false;
  if (span) {
    const block = lines.slice(span.start, span.end).join("\n");
    if (isCliPingNotifyBlock(block)) {
      lines.splice(span.start, span.end - span.start);
      changed = true;
    }
  }

  // Restore backed-up lines if any exist in top-level section
  const newLimit = findFirstTableLine(lines);
  for (let i = 0; i < newLimit; i += 1) {
    if (lines[i].startsWith(BACKUP_PREFIX)) {
      lines[i] = lines[i].slice(BACKUP_PREFIX.length);
      changed = true;
    }
  }

  if (!changed) return { changed: false, content: existingContent };

  const joined = lines.join(eol).trim();
  return {
    changed: true,
    content: joined ? `${joined}${eol}` : "",
  };
}
