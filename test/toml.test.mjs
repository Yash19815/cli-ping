import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCodexNotifyLine,
  hasCodexCliPingNotify,
  mergeCodexToml,
  unmergeCodexToml,
} from "../src/toml.mjs";

const SCRIPT = "C:\\Users\\dev\\.cli-ping\\notify.mjs";

test("mergeCodexToml creates top-level notify on empty file", () => {
  const out = mergeCodexToml("", SCRIPT);
  assert.equal(out, `${buildCodexNotifyLine(SCRIPT)}\n`);
  assert.equal(hasCodexCliPingNotify(out), true);
});

test("mergeCodexToml preserves tables and inserts before first [section]", () => {
  const existing = [
    "# Codex config",
    'model = "gpt-5"',
    "",
    "[mcp_servers.docs]",
    'command = "npx"',
  ].join("\n");

  const out = mergeCodexToml(existing, SCRIPT);
  const lines = out.split("\n");
  assert.ok(lines[0].startsWith("notify = ["));
  assert.ok(out.indexOf("notify = [") < out.indexOf("[mcp_servers.docs]"));
  assert.ok(out.includes('model = "gpt-5"'));
  assert.ok(out.includes('command = "npx"'));
});

test("mergeCodexToml backs up existing custom notify and unmerge restores it", () => {
  const existing = [
    'notify = ["echo", "custom"]',
    'model = "o3"',
  ].join("\n");

  const merged = mergeCodexToml(existing, SCRIPT);
  assert.equal(hasCodexCliPingNotify(merged), true);
  assert.ok(merged.includes('# [cli-ping backup] notify = ["echo", "custom"]'));

  // Re-merging stays idempotent
  const mergedAgain = mergeCodexToml(merged, SCRIPT);
  assert.equal(mergedAgain, merged);

  // Uninstalling removes cli-ping notify and restores original user notify
  const { changed, content } = unmergeCodexToml(merged);
  assert.equal(changed, true);
  assert.equal(hasCodexCliPingNotify(content), false);
  assert.ok(content.includes('notify = ["echo", "custom"]'));
  assert.ok(content.includes('model = "o3"'));
});

test("mergeCodexToml handles multiline existing notify and UTF-8 BOM", () => {
  const existing = `\uFEFFnotify = [\n  "node",\n  "C:\\\\Users\\\\dev\\\\.cli-ping\\\\notify.mjs",\n  "--event",\n  "Done"\n]\n\n[tui]\ntheme = "dark"\n`;
  const merged = mergeCodexToml(existing, SCRIPT);
  assert.equal(hasCodexCliPingNotify(merged), true);
  assert.ok(merged.includes('theme = "dark"'));
  assert.equal((merged.match(/^notify\s*=/gm) || []).length, 1);
});

// IR-08: a cli-ping backup comment is restored only when cli-ping's own notify is removed.
const BK = "# [cli-ping backup] ";
const CP = buildCodexNotifyLine(SCRIPT);
const ESC = SCRIPT.split("\\").join("\\\\"); // TOML basic-string escaped path

test("IR-08: uninstall restores the user's original notify byte-for-byte", () => {
  const original = 'notify = ["echo", "custom"]\nmodel = "x"\n\n[profiles.a]\nmodel = "y"\n';
  const { changed, content } = unmergeCodexToml(mergeCodexToml(original, SCRIPT));
  assert.equal(changed, true);
  assert.equal(content, original);
});

test("IR-08: a newer user notify wins over a stale cli-ping backup comment", () => {
  const text = `notify = ["new-tool"]\n${BK}notify = ["old-tool"]\nmodel = "x"\n`;
  assert.deepEqual(unmergeCodexToml(text), { changed: false, content: text });
});

test("IR-08: duplicate top-level notify keys are refused, file untouched", () => {
  assert.throws(() => unmergeCodexToml(`${CP}\nnotify = ["x"]\n`), /more than once/);
  assert.throws(() => unmergeCodexToml(`${CP}\n"notify" = ["x"]\n`), /more than once/);
});

test("IR-08: comments and brackets inside strings do not confuse the notify span", () => {
  const text = `${CP} # trailing ] comment\n${BK}notify = ["a]b", 'c#d'] # x\nmodel = "m" # ]\n`;
  const { changed, content } = unmergeCodexToml(text);
  assert.equal(changed, true);
  assert.equal(content, `notify = ["a]b", 'c#d'] # x\nmodel = "m" # ]\n`);
});

test("IR-08: multi-line arrays and literal strings are recognised as cli-ping's notify", () => {
  const multi = `notify = [\n  "node",\n  "${ESC}",\n  "--event", "Done",\n]\nmodel = "x"\n`;
  assert.deepEqual(unmergeCodexToml(multi), { changed: true, content: 'model = "x"\n' });
  const literal = `notify = ['node', '${SCRIPT}', '--event', 'Done']\n${BK}notify = ['mine']\n`;
  assert.deepEqual(unmergeCodexToml(literal), { changed: true, content: "notify = ['mine']\n" });
});

test("IR-08: malformed or unsupported notify values are refused, never guessed", () => {
  assert.throws(() => unmergeCodexToml(`notify = ["node", "${ESC}"\nmodel = "x"\n`), /cannot parse/);
  assert.throws(() => unmergeCodexToml(`notify = ["""node""", "${ESC}"]\n`), /cannot parse/);
  assert.throws(() => unmergeCodexToml(`notify = ["node", "${ESC}"]]\n`), /cannot parse/);
});

test("IR-08: notify inside a table is not top-level and is left alone", () => {
  const text = `model = "x"\n${BK}notify = ["old"]\n\n[profiles.a]\nnotify = ["node", "${ESC}"]\n`;
  assert.deepEqual(unmergeCodexToml(text), { changed: false, content: text });
});
