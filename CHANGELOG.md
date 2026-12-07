# Changelog

All notable changes to `cli-ping` are documented in this file.

| Version | Date | Type | Summary |
| :--- | :--- | :--- | :--- |
| `v1.1.0` | 2026-12-07 | ✨ Feature | Self-hosted setup can detect/install Docker, start the daemon, and run a local `binwiederhier/ntfy` container on a chosen port (default `8085`). |
| `v1.0.2` | 2026-12-07 | 🚀 Update | Modularize CLI adapters under `src/adapters/`, export runner template via `src/runner.mjs`, add GitHub Actions CI matrix, and align CLI/docs for `Yash19815/cli-ping`. |
| `v1.0.0` | 2026-12-07 | ✨ Feature | Build zero-dependency Node.js (`>=18`) ESM `cli-ping` package supporting 8 AI CLIs, `ntfy.sh` & self-hosted servers, duration filtering, `--status`, `--test`, and `--uninstall`. |

---

## [v1.1.0] — 2026-12-07

### Added

- **`src/docker.mjs`**: Docker detection, OS-specific auto-install (winget/choco, brew, `get.docker.com`), daemon start, port validation, and `pullAndStartNtfyContainer()`.
- **`bin/cli-ping.mjs`**: Self-hosted option `[1] Local Docker container` asks for a port (default `8085`) and starts the `cli-ping-ntfy` container.
- **`test/docker.test.mjs`**: Unit tests for the Docker helpers.

---

## [v1.0.2] — 2026-12-07

### Summary

Refactored the internal module structure into per-CLI adapter modules and a string-exported runner template, added multi-OS/multi-Node CI, and updated repository metadata and documentation.

### Added

- **`src/adapters/*.mjs`**: Dedicated adapter modules (`claude.mjs`, `codex.mjs`, `gemini.mjs`, `copilot.mjs`, `cursor.mjs`, `qoder.mjs`, `opencode.mjs`, `pi.mjs`, `shared.mjs`, `index.mjs`), with `--json-stdout` support on Gemini, Copilot, and Cursor hooks.
- **`src/runner.mjs`**: Exports `RUNNER_TEMPLATE` and `buildRunnerScript()` written to `~/.cli-ping/notify.mjs`, supporting `minSeconds`, `prompt_response` payload extraction, and `<sanitized-session-id>.txt` timers.
- **`.github/workflows/ci.yml`**: Runs `npm test` across `ubuntu-latest`, `windows-latest`, and `macos-latest` on Node.js `18`, `20`, and `22`.

### Changed

- **`bin/cli-ping.mjs`, `src/ui.mjs`**: Updated wizard flow to numbered toggle multi-select (`a`, `all`, `none`, comma-separated indices) followed by server mode, topic prefix, and `minSeconds` duration filter.
- **`package.json`, `LICENSE`, `README.md`**: Updated repository URL to `https://github.com/Yash19815/cli-ping`, set `npm test` to `node --test`, updated MIT copyright to `Yash Gedia`, and refreshed documentation.

---

## [v1.0.0] — 2026-12-07

### Summary

Introduced the cross-platform, zero-dependency **`cli-ping`** ESM CLI package runnable via `npx cli-ping` for zero-token mobile push notifications via `ntfy`.

### Added

- **`bin/cli-ping.mjs`**: Interactive setup wizard using `node:readline/promises`, `node:fs`, `node:path`, `node:os`, `node:crypto`, and native `fetch()`, plus `--status`, `--test`, `--uninstall`, `--yes`, `--help`, and `--version`.
- **`src/toml.mjs`, `src/ntfy.mjs`, `src/ui.mjs`**: Surgical top-level TOML merging with user `notify` backup/restore, `<prefix>-<16-hex>` topic generation, automatic local LAN IPv4 detection (`detectLocalLanIpv4`) for self-hosted `ntfy` mode, and interactive prompts.
- **`package.json`, `LICENSE`, `test/*.test.mjs`, `update-package.ps1`**: Zero-dependency ESM package manifest, MIT license, `node:test` test suite, and PowerShell release helper.
