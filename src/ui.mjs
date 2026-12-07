import readline from "node:readline";
import readlinePromises from "node:readline/promises";

const useColor =
  process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

const wrap = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

export const c = {
  bold: (t) => wrap("1", t),
  dim: (t) => wrap("2", t),
  cyan: (t) => wrap("36", t),
  green: (t) => wrap("32", t),
  yellow: (t) => wrap("33", t),
  red: (t) => wrap("31", t),
};

let pipedReader = null;

function getPipedReader() {
  if (pipedReader) return pipedReader;
  const rl = readlinePromises.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  const queue = [];
  const waiters = [];
  let closed = false;

  rl.on("line", (line) => {
    if (waiters.length > 0) {
      waiters.shift()(line);
    } else {
      queue.push(line);
    }
  });
  rl.on("close", () => {
    closed = true;
    while (waiters.length > 0) {
      waiters.shift()(null);
    }
  });

  pipedReader = {
    async nextLine() {
      if (queue.length > 0) return queue.shift();
      if (closed) return null;
      return new Promise((resolve) => {
        waiters.push(resolve);
      });
    },
    close() {
      rl.close();
    },
  };
  return pipedReader;
}

export function closePrompts() {
  if (pipedReader) {
    pipedReader.close();
    pipedReader = null;
  }
}

export async function promptLine(question, defaultValue = "") {
  const suffix = defaultValue ? ` ${c.dim(`[${defaultValue}]`)}` : "";
  const promptText = `${question}${suffix}: `;

  if (!process.stdin.isTTY) {
    process.stdout.write(promptText);
    const line = await getPipedReader().nextLine();
    if (line === null) return defaultValue;
    const trimmed = line.trim();
    return trimmed || defaultValue;
  }

  const rl = readlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(promptText);
    const trimmed = answer.trim();
    return trimmed || defaultValue;
  } catch {
    return defaultValue;
  } finally {
    rl.close();
  }
}

export async function promptConfirm(question, defaultYes = true) {
  const hint = defaultYes ? "Y/n" : "y/N";
  const answer = await promptLine(`${question} (${hint})`, "");
  if (!answer) return defaultYes;
  return /^y(es)?$/i.test(answer);
}

/**
 * Interactive multi-select checkbox list.
 * Uses raw-mode Up/Down + Space + Enter on TTYs, and falls back to
 * comma-separated numeric selection via readline/promises when non-TTY.
 */
export async function multiSelect(title, items) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
    return multiSelectFallback(title, items);
  }

  const selected = new Set(
    items.map((item, idx) => (item.selected ? idx : -1)).filter((i) => i >= 0)
  );
  let cursor = 0;
  let renderedLines = 0;

  const render = () => {
    if (renderedLines > 0) {
      process.stdout.write(`\x1b[${renderedLines}A\x1b[0J`);
    }
    const lines = [
      c.yellow(title),
      c.dim("  Use Up/Down to move, Space to toggle, 'a' for all/none, Enter to confirm"),
    ];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const pointer = i === cursor ? c.cyan(">") : " ";
      const box = selected.has(i) ? c.green("[x]") : "[ ]";
      const label = i === cursor ? c.bold(item.label) : item.label;
      const hint = item.hint ? ` ${c.dim(item.hint)}` : "";
      lines.push(`  ${pointer} ${box} ${label}${hint}`);
    }
    const output = `${lines.join("\n")}\n`;
    process.stdout.write(output);
    renderedLines = lines.length;
  };

  readline.emitKeypressEvents(process.stdin);
  const wasRaw = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();

  try {
    render();

    return await new Promise((resolve, reject) => {
      const cleanup = () => {
        process.stdin.removeListener("keypress", onKeypress);
      };

      const onKeypress = (str, key) => {
        if (key?.ctrl && key.name === "c") {
          cleanup();
          reject(new Error("ABORTED"));
          return;
        }
        if (key?.name === "return" || key?.name === "enter") {
          cleanup();
          resolve(items.filter((_, idx) => selected.has(idx)).map((it) => it.value));
          return;
        }
        if (key?.name === "up" || str === "k") {
          cursor = (cursor - 1 + items.length) % items.length;
          render();
        } else if (key?.name === "down" || str === "j") {
          cursor = (cursor + 1) % items.length;
          render();
        } else if (str === " ") {
          if (selected.has(cursor)) selected.delete(cursor);
          else selected.add(cursor);
          render();
        } else if (str === "a" || str === "A") {
          if (selected.size === items.length) selected.clear();
          else items.forEach((_, idx) => selected.add(idx));
          render();
        }
      };

      process.stdin.on("keypress", onKeypress);
    });
  } finally {
    process.stdin.setRawMode(Boolean(wasRaw));
    process.stdin.pause();
  }
}

async function multiSelectFallback(title, items) {
  console.log(title);
  items.forEach((item, idx) => {
    const mark = item.selected ? "*" : " ";
    const hint = item.hint ? ` ${item.hint}` : "";
    console.log(`  [${idx + 1}] (${mark}) ${item.label}${hint}`);
  });
  const defaultIndices = items
    .map((it, idx) => (it.selected ? String(idx + 1) : null))
    .filter(Boolean)
    .join(",");

  const raw = await promptLine(
    "Enter numbers separated by commas (or 'none')",
    defaultIndices || "none"
  );
  if (raw.toLowerCase() === "none") return [];

  const chosen = new Set();
  for (const part of raw.split(",")) {
    const num = Number.parseInt(part.trim(), 10);
    if (Number.isInteger(num) && num >= 1 && num <= items.length) {
      chosen.add(num - 1);
    }
  }
  return items.filter((_, idx) => chosen.has(idx)).map((it) => it.value);
}
