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
    // Ctrl+C (or a closed terminal) cancels the whole command; never continue with the default.
    throw new Error("ABORTED");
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
 * Numbered multi-select toggle list using node:readline/promises.
 * Supports toggling comma-separated indices (e.g. "1,3"), "a" (detected),
 * "all", "none", and pressing Enter with empty input to confirm.
 */
export async function multiSelect(title, items) {
  const selected = new Set(
    items.map((item, idx) => (item.selected ? idx : -1)).filter((i) => i >= 0)
  );
  const detectedIndices = items
    .map((item, idx) => (item.detected ? idx : -1))
    .filter((i) => i >= 0);

  const printList = () => {
    console.log(c.yellow(title));
    items.forEach((item, idx) => {
      const box = selected.has(idx) ? c.green("[x]") : "[ ]";
      const hint = item.hint ? ` ${c.dim(item.hint)}` : "";
      console.log(`  [${idx + 1}] ${box} ${item.label}${hint}`);
    });
  };

  while (true) {
    printList();
    const raw = await promptLine(
      "Toggle numbers (e.g. 1,3), 'a' (detected), 'all', 'none', or Enter to confirm",
      "__CONFIRM__"
    );

    if (raw === "__CONFIRM__" || raw === "") {
      return items.filter((_, idx) => selected.has(idx)).map((it) => it.value);
    }

    const lower = raw.toLowerCase();
    if (lower === "a") {
      selected.clear();
      for (const idx of detectedIndices) selected.add(idx);
      continue;
    }
    if (lower === "all") {
      items.forEach((_, idx) => selected.add(idx));
      continue;
    }
    if (lower === "none") {
      selected.clear();
      continue;
    }

    let toggled = false;
    for (const part of raw.split(",")) {
      const num = Number.parseInt(part.trim(), 10);
      if (Number.isInteger(num) && num >= 1 && num <= items.length) {
        const idx = num - 1;
        if (selected.has(idx)) selected.delete(idx);
        else selected.add(idx);
        toggled = true;
      }
    }
    if (!toggled) {
      console.log(c.red("  Enter valid numbers (1-" + items.length + "), 'a', 'all', 'none', or Enter."));
    }
  }
}
