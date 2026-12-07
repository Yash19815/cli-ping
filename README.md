# cli-ping

**Zero-dependency Node.js CLI (`npx cli-ping`) for instant, zero-token mobile push notifications on Android & iPhone via `ntfy` when terminal AI coding agents finish tasks or request user input.**

---

## Features

- **Zero LLM Token Cost & Zero npm Dependencies:** Built purely on Node.js (`>=18`) ESM built-ins (`node:readline/promises`, `node:fs`, `node:path`, `node:os`, `node:crypto`, and native `fetch()`).
- **Auto-Detection & Interactive Multi-Select:** Scans installed binaries and config directories for 8 AI coding agents and non-destructively merges hooks/plugins without overwriting existing settings.
- **Public `ntfy.sh` or Self-Hosted `ntfy`:** Generates private `<prefix>-<16-hex>` topics for `https://ntfy.sh` or connects to any custom self-hosted `ntfy` URL (with optional bearer token).
- **Per-Session Minimum Duration Filter:** Skips noisy completion alerts for fast replies under `10s` (configurable, `0` to notify always) while **immediately** firing permission/input prompts.
- **Built-in Lifecycle Management:** Includes live test notifications, `--status`, `--test`, and clean `--uninstall`.

---

## Quick Start

```bash
npx cli-ping
```

Follow the interactive setup wizard:

1. **Server Mode:** Choose `https://ntfy.sh` (works anywhere over Wi-Fi & 5G/LTE) or enter a custom self-hosted `ntfy` URL.
2. **Private Topic:** Enter a prefix (e.g., `dev`). `cli-ping` appends a 16-character random hex suffix (`<prefix>-<16-hex>`) to keep your channel private.
3. **Select AI CLIs:** Auto-detected CLIs are pre-selected. Use `Up`/`Down`, `Space`, and `Enter` to toggle which agents to configure.
4. **Duration Filter:** Set the minimum task duration in seconds before completion alerts fire (default: `10` seconds; input/permission prompts always alert immediately).

### Commands

| Command | Description |
| :--- | :--- |
| `npx cli-ping` | Run the interactive setup wizard |
| `cli-ping --status` | Show saved configuration, runner status, and hook status for all 8 AI CLIs |
| `cli-ping --test` | Send a live test push notification using `~/.cli-ping/config.json` |
| `cli-ping --uninstall` | Non-destructively remove `cli-ping` hooks/plugins and delete `~/.cli-ping/` |
| `cli-ping --yes` | Accept defaults during setup or skip confirmation during `--uninstall` |

---

## Supported AI Coding CLIs

| Agent | Config / Plugin Path | Hook / Extension Events |
| :--- | :--- | :--- |
| **Claude Code** | `~/.claude/settings.json` | `UserPromptSubmit`, `Stop`, `Notification` |
| **OpenAI Codex CLI** | `~/.codex/config.toml` | Top-level `notify` array |
| **Gemini CLI** | `~/.gemini/settings.json` | `BeforeAgent`, `AfterAgent`, `Notification` (`{}` JSON stdout) |
| **GitHub Copilot CLI** | `~/.copilot/hooks/cli-ping.json` | `userPromptSubmitted`, `sessionEnd` |
| **Cursor CLI** | `~/.cursor/hooks.json` | `beforeSubmitPrompt`, `stop` |
| **Qoder CLI** | `~/.qoder/settings.json` | `UserPromptSubmit`, `Stop`, `Notification` |
| **OpenCode** | `~/.config/opencode/plugins/cli-ping.js` | `session.created`, `session.idle` / `session.execution.succeeded`, `permission.asked` |
| **Pi Coding Agent** | `~/.pi/agent/extensions/cli-ping.js` | `agent_start`, `agent_settled` |

---

## Mobile App Setup (Android & iPhone)

1. Install the free **ntfy** app:
   - [ntfy for Android (Google Play)](https://play.google.com/store/apps/details?id=io.heckel.ntfy) / [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)
   - [ntfy for iOS (Apple App Store)](https://apps.apple.com/app/ntfy/id1625396347)
2. Tap **`+`** (Subscribe to topic) and enter the exact topic name printed by `cli-ping`.
   - For **ntfy.sh**: leave **Use another server** toggled **OFF**.
   - For **self-hosted ntfy**: toggle **Use another server** **ON** and enter your server URL.
3. Tap **Subscribe**. Treat your generated topic string like a password.

---

## Files Created

| Path | Purpose |
| :--- | :--- |
| `~/.cli-ping/config.json` | Stores `serverUrl`, `topic`, `endpoint`, `minDurationSec`, and configured agent IDs. |
| `~/.cli-ping/notify.mjs` | Standalone zero-dependency hook runner invoked by CLI hooks and plugins. |
| `~/.cli-ping/timers/` | Stores per-session start timestamps for minimum duration filtering. |

> Note: A legacy Windows-only PowerShell script (`setup-ai-ntfy.ps1`) remains in the repository for reference.

---

## Updating & Publishing a New Release

To run tests, bump the package version, publish the latest code to npm, and push a git tag:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\update-package.ps1
```

Optional flags: `-Bump minor` (or `major`), `-Otp <code>`, `-DryRun`, `-SkipPull`, `-SkipPush`.

---

## Credits & Acknowledgments

- **ntfy:** Built and maintained by **Philipp C. Heckel** ([`binwiederhier/ntfy`](https://github.com/binwiederhier/ntfy)). Special thanks for creating a simple, open-source, HTTP-based pub-sub notification service and mobile apps that make self-hosted and zero-friction push alerts possible.

## License

[MIT](LICENSE)
