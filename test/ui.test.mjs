import test from "node:test";
import assert from "node:assert/strict";
import readlinePromises from "node:readline/promises";
import { promptConfirm, promptLine } from "../src/ui.mjs";

// A real interactive setup (2026-12-10) continued after Ctrl+C at the minimum-duration prompt:
// the readline abort was swallowed and the default used, so hooks were written for a run the
// user had cancelled. Ctrl+C must abort the whole command (bin/cli-ping.mjs exits 130).
async function withTty(question, fn) {
  const saved = { isTTY: process.stdin.isTTY, createInterface: readlinePromises.createInterface };
  const closed = [];
  process.stdin.isTTY = true;
  readlinePromises.createInterface = () => ({ question, close: () => closed.push(true) });
  try {
    await fn();
  } finally {
    process.stdin.isTTY = saved.isTTY;
    readlinePromises.createInterface = saved.createInterface;
  }
  return closed;
}

test("Ctrl+C at an interactive prompt aborts instead of answering with the default", async () => {
  const ctrlC = () => Promise.reject(Object.assign(new Error("Aborted with Ctrl+C"), { name: "AbortError", code: "ABORT_ERR" }));
  const closed = await withTty(ctrlC, async () => {
    await assert.rejects(promptLine("Minimum duration in seconds", "10"), { message: "ABORTED" });
    await assert.rejects(promptConfirm("Continue?", true), { message: "ABORTED" });
  });
  assert.equal(closed.length, 2, "the interface is closed either way");
});

test("an interactive prompt still returns the answer, or the default on Enter", async () => {
  const answers = ["  42 ", ""];
  await withTty(async () => answers.shift(), async () => {
    assert.equal(await promptLine("Minimum duration in seconds", "10"), "42");
    assert.equal(await promptLine("Minimum duration in seconds", "10"), "10");
  });
});
