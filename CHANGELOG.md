# Changelog

All notable changes to `cli-ping` are documented in this file.

| Version | Date | Type | Summary |
| :--- | :--- | :--- | :--- |
| `v1.0.0` | 2026-12-07 | ✨ Feature | Build zero-dependency Node.js (`>=18`) ESM `cli-ping` package supporting 8 AI CLIs, `ntfy.sh` & self-hosted servers, duration filtering, `--status`, `--test`, and `--uninstall`. |

---

## [v1.0.0] — 2026-12-07

### Summary

Introduced the cross-platform, zero-dependency **`cli-ping`** ESM CLI package runnable via `npx cli-ping` for zero-token mobile push notifications via `ntfy`.

### Added

- **`bin/cli-ping.mjs`**: Interactive setup wizard using `node:readline/promises`, `node:fs`, `node:path`, `node:os`, `node:crypto`, and native `fetch()`, plus `--status`, `--test`, `--uninstall`, `--yes`, `--help`, and `--version`.
- **`src/adapters.mjs`**: Auto-detection and non-destructive hook/plugin merging and uninstallation for **Claude Code**, **OpenAI Codex CLI**, **Gemini CLI**, **GitHub Copilot CLI**, **Cursor CLI**, **Qoder CLI**, **OpenCode**, and **Pi Coding Agent**.
- **`src/notify.mjs`**: Standalone shared runner installed to `~/.cli-ping/notify.mjs` with per-session duration filtering (`minDurationSec` default `10s`), immediate `Input` priority alerts, and `--json-stdout` (`{}`) support for Gemini CLI.
- **`src/toml.mjs`, `src/ntfy.mjs`, `src/ui.mjs`**: Surgical top-level TOML merging with user `notify` backup/restore, `<prefix>-<16-hex>` topic generation, automatic local LAN IPv4 detection (`detectLocalLanIpv4`) for self-hosted `ntfy` mode, and interactive TTY multi-select with non-TTY fallback.
- **`package.json`, `LICENSE`, `test/*.test.mjs`**: Zero-dependency ESM package manifest, MIT license, and `node:test` test suite.
- **`update-package.ps1`**: PowerShell release helper to pull latest git changes, run `npm test`, bump SemVer, publish to npm, and push git release tags.

### Changed

- **`README.md`**: Rewrote project documentation following open-source `readme` / `documentation` standards and `/unslop` copy guidelines (table of contents, architecture diagram, environment variable table, CLI reference, testing breakdown, release guide, and troubleshooting).
