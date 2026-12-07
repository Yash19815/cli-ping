# `test/`

Test suite using Node's built-in runner (`node:test` + `node:assert/strict`). There are no test dependencies.

## Running

```bash
npm test                                  # runs `node --test`; picks up every *.test.mjs here
node --test test/toml.test.mjs            # one file
node --test --test-name-pattern="Codex"   # tests whose name matches a pattern
```

Node 18 is the minimum, and CI runs every file on Node 18, 20, and 22 across Ubuntu, Windows, and macOS. See [`.github/workflows/`](../.github/workflows/README.md).

## Files

| File | Covers | Test cases |
| :--- | :--- | :--- |
| `adapters.test.mjs` | [`src/adapters/`](../src/adapters/README.md) | Interface shape of all 8 adapters. Claude/Gemini/Qoder non-destructive merge and clean uninstall. Codex TOML merge next to existing sections. Copilot/Cursor `--json-stdout` merge and uninstall. OpenCode/Pi plugins import as valid ESM. `findBinaryOnPath()` on a custom `PATH` |
| `cli.test.mjs` | [`bin/cli-ping.mjs`](../bin/README.md) | `--help`/`--version`. Full wizard → `--status` → `--uninstall` run with piped answers. Live HTTP pushes from the wizard (with toggle input) and from `--test`, against a local `node:http` server |
| `docker.test.mjs` | `src/docker.mjs` | `validatePort()` bounds. `isDockerInstalled()` PATH hit and `docker --version` fallback. Per-platform `getDockerInstallPlan()`. `installDocker()` without a package manager. `pullAndStartNtfyContainer()` argument list and stderr on failure |
| `notify.test.mjs` | `src/runner.mjs` (generated `notify.mjs`) | `minSeconds` filter for short vs long sessions. `extractMessage()` 240-char truncation. `--json-stdout` prints `{}` |
| `ntfy.test.mjs` | `src/ntfy.mjs` | LAN IPv4 picks a physical RFC 1918 address over virtual adapters, and returns `null` when none exist. `normalizeServerUrl()` schemes and slashes. `generateTopic()` format |
| `toml.test.mjs` | `src/toml.mjs` | Empty file. Insertion before the first `[section]`. Backup and restore of a user `notify`. Multi-line `notify` with a UTF-8 BOM |

## Conventions

- **Isolated home.** Tests that write files create a temp directory with `fs.mkdtempSync()` and pass it as `homeDir`, or set `CLI_PING_HOME` for spawned processes. They never touch the real `~/.claude`, `~/.codex`, and so on. Clean up with `fs.rmSync(dir, { recursive: true, force: true })`.
- **No real network.** HTTP tests start a `node:http` server on `127.0.0.1` port `0` and point the config `endpoint` at it. Unit tests inject `fetchImpl`.
- **No real Docker.** `docker.test.mjs` injects fake `spawnSyncImpl` and `findBinaryImpl` and asserts on the recorded arguments.
- **Piped prompts.** `cli.test.mjs` spawns `bin/cli-ping.mjs` and writes wizard answers to stdin, one per line. `src/ui.mjs` reads them through its piped-line queue.
- **ESM plugin files.** Before importing the generated OpenCode/Pi plugin `.js` files, tests write `{"type":"module"}` to a `package.json` beside them. Without it, Node 18 loads them as CommonJS and the import fails.
- **Runner tests** write `buildRunnerScript()` output into the temp home. Then they `import()` it through `pathToFileURL()`, or run it as a child process with `spawnSync()`. CLI tests spawn `process.execPath`, so the child runs on the same Node version as the test.

## Adding a test

1. Put it in the file for the module it covers, or create `test/<module>.test.mjs`.
2. Use `import test from "node:test"` and `import assert from "node:assert/strict"`.
3. Keep everything inside a temp home, and inject `fetchImpl`/`spawnSyncImpl` instead of calling real services.
4. Run `npm test` before opening a PR.
