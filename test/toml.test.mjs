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
