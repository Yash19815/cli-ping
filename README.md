# cli-ping

A zero-dependency Node.js CLI for [`https://github.com/Yash19815/cli-ping`](https://github.com/Yash19815/cli-ping) that sends mobile push notifications to Android and iPhone via `ntfy` when terminal AI coding agents finish a task or pause for user input. Hooks run deterministically outside the model context window, consuming zero LLM tokens.

## Table of contents

- [Key features](#key-features)
- [Tech stack and prerequisites](#tech-stack-and-prerequisites)
- [Getting started](#getting-started)
- [CLI commands](#cli-commands)
- [Supported AI coding CLIs](#supported-ai-coding-clis)
- [Architecture](#architecture)
- [Folder documentation](#folder-documentation)
- [Configuration and environment variables](#configuration-and-environment-variables)
- [Mobile app setup](#mobile-app-setup)
- [Testing and CI](#testing-and-ci)
- [Updating and publishing releases](#updating-and-publishing-releases)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## Key features

- **Zero npm dependencies:** Uses only Node.js built-in modules (`node:readline/promises`, `node:fs`, `node:path`, `node:os`, `node:crypto`, `node:url`, `node:child_process`) and native `fetch()`.
- **Zero LLM token overhead:** Integrates directly with native CLI lifecycle hooks and plugin APIs rather than prompting the model to send alerts.
- **Auto-detection and non-destructive merging:** Scans `PATH` binaries and config directories for eight AI coding agents, preserving existing settings, unrelated hooks, and user-defined Codex `notify` entries.
- **Public or self-hosted `ntfy`:** Supports `https://ntfy.sh` with generated `<prefix>-<16-hex>` topics as well as self-hosted `ntfy` servers (LAN or Tailscale) with automatic local LAN IPv4 detection and optional bearer token authentication.
- **Per-session duration filter:** Suppresses completion alerts for replies shorter than `minSeconds` (10 seconds by default) while sending permission and input prompts immediately at high priority.
- **One-step local server:** Optionally detects or installs Docker and runs `binwiederhier/ntfy` as a `cli-ping-ntfy` container on a port you choose (default `8085`).
- **Standalone runtime copy:** Writes `~/.cli-ping/notify.mjs` and `~/.cli-ping/config.json` locally so hooks continue working after `npx` clears temporary cache directories.

## Tech stack and prerequisites

- **Runtime:** Node.js `>=18.0.0` (ESM)
- **Transport:** HTTP `POST` via native `fetch()` to `ntfy`
- **Dependencies:** None (runtime or dev)
- **Prerequisites:**
  - Node.js 18 or newer
  - At least one supported terminal AI coding CLI
  - The `ntfy` mobile app on Android or iPhone
  - Docker (optional, only for the local container mode; the wizard can install it)

## Getting started

### Option 1: Run from npm

```bash
npx cli-ping
```

### Option 2: Run directly from GitHub

```bash
npx github:Yash19815/cli-ping
```

### Option 3: Run from a local clone

```bash
git clone https://github.com/Yash19815/cli-ping.git
cd cli-ping
npx .
```

Or invoke Node directly, or link the binary globally:

```bash
node ./bin/cli-ping.mjs

# Or install the `cli-ping` binary globally from the clone:
npm link
cli-ping
```

### Interactive setup walkthrough

The wizard walks through four prompts:

1. **AI CLI selection:**
   - Auto-detects installed CLIs via `PATH` and config directories, printing a numbered toggle list (`[x]` pre-selected for detected CLIs).
   - Enter comma-separated numbers (e.g. `1,3`) to toggle, `a` for detected, `all` for all eight, `none` to clear, or press `Enter` to confirm.
2. **Server mode:**
   - `[1]` Public `https://ntfy.sh` relay (works across Wi-Fi and cellular networks without running a server).
   - `[2]` Self-hosted `ntfy`, either:
     - **Local Docker container:** `cli-ping` detects Docker, offers to install it (winget/choco on Windows, brew on macOS, `get.docker.com` on Linux) if missing, starts the daemon, asks which port to use (default `8085`), then pulls `binwiederhier/ntfy` and runs it as the `cli-ping-ntfy` container (`--restart unless-stopped`).
     - **Existing URL (LAN or Tailscale).** `cli-ping` inspects `os.networkInterfaces()`, filters out loopback, link-local (`169.254.x.x`), and virtual adapters, and pre-fills `http://<detected-lan-ip>:8085`. An optional bearer access token can also be entered.
3. **Private topic:**
   - Prompts for a short prefix (default `cli-ping`), sanitizes to `[a-z0-9_-]`, and appends 8 random bytes (`16` hex chars) to create `<prefix>-<16-hex>`.
   - In self-hosted mode, prefixing the input with `=` (for example `=team-alerts`) uses an exact topic name instead.
4. **Minimum duration filter:**
   - Sets `minSeconds` (default `10`, or `0` to notify on every completion). `Input` and permission prompts always fire immediately regardless of duration.

After writing `~/.cli-ping/notify.mjs` and `~/.cli-ping/config.json`, installing the selected adapters, and sending a live verification `POST`, the wizard prints mobile subscription instructions and session reload commands (`claude --continue`, `codex resume --last`, etc.).

Example non-interactive setup using defaults:

```bash
npx cli-ping --yes
```

## CLI commands

| Command | Description |
| :--- | :--- |
| `cli-ping` | Run the interactive setup wizard |
| `cli-ping --status` | Print saved `ntfy` endpoint, duration threshold, and detection/hook status for all eight CLIs |
| `cli-ping --test` | Send a live test notification using `~/.cli-ping/config.json` |
| `cli-ping --uninstall` | Remove `cli-ping` hooks/plugins from all CLIs and delete `~/.cli-ping/` |
| `cli-ping --yes` | Accept defaults during setup or skip confirmation during `--uninstall` |
| `cli-ping --help` | Display usage and flags |
| `cli-ping --version` | Print the package version |

`status`, `test`, and `uninstall` also work without leading dashes.

## Supported AI coding CLIs

| Agent | Target path | Events wired | Merge behavior |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `~/.claude/settings.json` | `UserPromptSubmit` (`Start`), `Stop` (`Done`), `Notification` (`Input`) | Preserves top-level keys, other hook events, and existing entries in the same event array |
| **OpenAI Codex CLI** | `~/.codex/config.toml` | Top-level `notify` array (`Done`) | Inserts `notify` on the first line, outside any `[table]` (or replaces an existing cli-ping `notify` in place); backs up any pre-existing user `notify` as `# [cli-ping backup]` and restores it on `--uninstall` |
| **Gemini CLI** | `~/.gemini/settings.json` | `BeforeAgent` (`Start`), `AfterAgent` (`Done`), `Notification` (`Input`) | Merges under `hooks` with `--json-stdout` so every invocation writes `{}` to `stdout` |
| **GitHub Copilot CLI** | `~/.copilot/hooks/cli-ping.json` | `userPromptSubmitted` (`Start`), `sessionEnd` (`Done`) | Writes both `bash` (forward-slash paths) and `powershell` commands with `--json-stdout` and `timeoutSec: 10`; removes the file on `--uninstall` if empty |
| **Cursor CLI** | `~/.cursor/hooks.json` | `beforeSubmitPrompt` (`Start`), `stop` (`Done`) | Preserves `version` and existing entries in `beforeSubmitPrompt` and `stop` with `--json-stdout` |
| **Qoder CLI** | `~/.qoder/settings.json` | `UserPromptSubmit` (`Start`), `Stop` (`Done`), `Notification` (`Input`) | Preserves top-level keys and existing hooks |
| **OpenCode** | `~/.config/opencode/plugins/cli-ping.js` | `session.created` (`Start`), `message.updated` user / `session.status` busy (`Start`), `session.idle` / `session.execution.succeeded` (`Done`, 2s dedup), `permission.asked` / `permission.updated` (`Input`) | Standalone ESM plugin importing `~/.cli-ping/notify.mjs`; deleted on `--uninstall` |
| **Pi Coding Agent** | `~/.pi/agent/extensions/cli-ping.js` | `agent_start` (`Start`), `agent_settled` (`Done`) | Standalone ESM extension importing `~/.cli-ping/notify.mjs`; deleted on `--uninstall` |

## Architecture

### Repository layout

```text
cli-ping/
├── .github/
│   └── workflows/
│       ├── ci.yml           # Matrix CI across Ubuntu, Windows, macOS (Node 18, 20, 22)
│       └── README.md
├── bin/
│   ├── README.md
│   └── cli-ping.mjs         # CLI entry point, flags, and interactive setup wizard
├── src/
│   ├── adapters/
│   │   ├── claude.mjs       # Claude Code (~/.claude/settings.json)
│   │   ├── codex.mjs        # OpenAI Codex CLI (~/.codex/config.toml)
│   │   ├── copilot.mjs      # GitHub Copilot CLI (~/.copilot/hooks/cli-ping.json)
│   │   ├── cursor.mjs       # Cursor CLI (~/.cursor/hooks.json)
│   │   ├── gemini.mjs       # Gemini CLI (~/.gemini/settings.json)
│   │   ├── index.mjs        # Adapter registry and auto-detection helper
│   │   ├── opencode.mjs     # OpenCode (~/.config/opencode/plugins/cli-ping.js)
│   │   ├── pi.mjs           # Pi Coding Agent (~/.pi/agent/extensions/cli-ping.js)
│   │   ├── qoder.mjs        # Qoder CLI (~/.qoder/settings.json)
│   │   ├── README.md
│   │   └── shared.mjs       # Non-destructive JSON helpers and PATH binary lookup
│   ├── docker.mjs           # Docker detect/install/start and local ntfy container
│   ├── ntfy.mjs             # Topic generator, URL normalizer, LAN IPv4 detector, fetch() client
│   ├── README.md
│   ├── runner.mjs           # String template written to ~/.cli-ping/notify.mjs
│   ├── toml.mjs             # Top-level TOML parser/merger for ~/.codex/config.toml
│   └── ui.mjs               # Terminal styling, piped/TTY prompts, and numbered toggle list
├── test/
│   ├── adapters.test.mjs    # Install, idempotency, merge, and uninstall tests for all 8 adapters
│   ├── cli.test.mjs         # End-to-end CLI wizard, --status, --test, --uninstall, and HTTP tests
│   ├── docker.test.mjs      # Port validation, install plans, and container start args (mocked spawn)
│   ├── notify.test.mjs      # Duration filter, Input priority, truncation, and --json-stdout tests
│   ├── ntfy.test.mjs        # LAN IPv4 detection, URL normalization, and topic generation tests
│   ├── README.md
│   └── toml.test.mjs        # Codex TOML merge, backup/restore, BOM, and multiline tests
├── CHANGELOG.md
├── LICENSE
├── package.json
├── README.md
├── setup-ai-ntfy.ps1        # Legacy Windows-only PowerShell setup script
└── update-package.ps1       # Release helper for testing, bumping SemVer, publishing, and tagging
```

### Runtime directory (`~/.cli-ping/`)

| Path | Purpose |
| :--- | :--- |
| `~/.cli-ping/config.json` | Stores `serverUrl`, `topic`, `endpoint`, `minSeconds`, optional `authToken`, and `agents` |
| `~/.cli-ping/notify.mjs` | Self-contained ESM runner executed by CLI hooks and imported by OpenCode/Pi plugins |
| `~/.cli-ping/timers/<sanitized-session-id>.txt` | Stores epoch-millisecond start timestamps for per-session duration filtering |

### Event flow

```text
AI CLI Event (stdin JSON, trailing CLI arg, or JS plugin hook)
   │
   ▼
~/.cli-ping/notify.mjs
   ├── Event == "Start" ──▶ Write timestamp to ~/.cli-ping/timers/<sanitized-session-id>.txt
   │
   ├── Event == "Done"  ──▶ Read & delete timer file (if present)
   │                        ├── elapsed < minSeconds ──▶ Skip notification
   │                        └── elapsed >= minSeconds (or no timer) ──▶ POST ntfy (Priority: default)
   │
   └── Event == "Input" ──▶ Keep Start timer intact ──▶ POST ntfy immediately (Priority: high)
   │
   ▼
If --json-stdout is set ──▶ Write `{}\n` to stdout
```

`notify.mjs` extracts summary text from `message`, `last-assistant-message`, `last_assistant_message`, `prompt_response`, `summary`, `permission`, `title`, `reason`, or `notification_type`, collapses whitespace, and truncates to 240 characters. HTTP requests time out after 8 seconds (`AbortSignal.timeout(8000)`) and catch errors so an unreachable `ntfy` server never breaks the parent AI CLI. Timer files older than 24 hours are pruned automatically.

## Folder documentation

Each source folder has its own README with module-level detail:

| Folder | Contents |
| :--- | :--- |
| [`bin/`](bin/README.md) | CLI entry point, flag dispatch, exit codes, and each wizard step |
| [`src/`](src/README.md) | `docker.mjs`, `ntfy.mjs`, `runner.mjs`, `toml.mjs`, and `ui.mjs` APIs, plus the generated runner's behavior |
| [`src/adapters/`](src/adapters/README.md) | Adapter interface, the four integration styles, hook ownership rules, and how to add a new CLI |
| [`test/`](test/README.md) | What each test file covers, test isolation conventions, and how to add tests |
| [`.github/workflows/`](.github/workflows/README.md) | CI matrix and reproducing CI failures locally |

## Configuration and environment variables

### `~/.cli-ping/config.json`

```json
{
  "version": 1,
  "serverUrl": "https://ntfy.sh",
  "topic": "cli-ping-a1b2c3d4e5f67890",
  "endpoint": "https://ntfy.sh/cli-ping-a1b2c3d4e5f67890",
  "minSeconds": 10,
  "agents": ["claude", "gemini"],
  "updatedAt": "2026-12-07T10:30:00.000Z"
}
```

If an access token was provided during self-hosted setup, `"authToken"` is stored and sent as `Authorization: Bearer <token>`.

### Environment variables

| Variable | Purpose | Default |
| :--- | :--- | :--- |
| `CLI_PING_HOME` | Overrides `os.homedir()` for config, runner, timers, and CLI config targets | `os.homedir()` |
| `NO_COLOR` | Disables ANSI colors in terminal output when set | Unset |
| `TERM` | Disables ANSI colors when set to `dumb` | Platform default |
| `PATH` / `PATHEXT` | Scanned by `findBinaryOnPath()` to detect installed AI CLI executables | System `PATH` / `.EXE;.CMD;.BAT;.COM` |

## Mobile app setup

1. Install the `ntfy` app:
   - Android: [Google Play](https://play.google.com/store/apps/details?id=io.heckel.ntfy) or [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)
   - iOS: [Apple App Store](https://apps.apple.com/app/ntfy/id1625396347)
2. Open the app, tap `+` (Subscribe to topic), and enter the generated topic name.
   - **Public `ntfy.sh`:** Leave **Use another server** turned **OFF**.
   - **Self-hosted LAN / Tailscale `ntfy`:** Turn **Use another server** **ON** and enter your server URL (for example `http://192.168.1.42:8085` or `http://100.x.y.z:8085`).
3. Tap **Subscribe**.

> **Security note:** On public servers like `ntfy.sh`, topics are unauthenticated by default. Treat your generated `<prefix>-<16-hex>` topic name like a password and avoid sharing screenshots or logs containing the full topic string.

## Testing and CI

Run the full test suite locally using Node's built-in test runner:

```bash
npm test
```

GitHub Actions (`.github/workflows/ci.yml`) runs `npm test` across `ubuntu-latest`, `windows-latest`, and `macos-latest` on Node.js `18`, `20`, and `22`.

## Updating and publishing releases

Run the included PowerShell release helper from the repository root:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\update-package.ps1
```

Available flags: `-Bump patch|minor|major`, `-Tag <dist-tag>`, `-Otp <code>`, `-DryRun`, `-SkipPull`, `-SkipPush`.

Manual release equivalent:

```bash
npm test
npm version patch
npm publish --access public
git push && git push --tags
```

To bypass a cached `npx` copy after publishing:

```bash
npx cli-ping@latest
```

## Troubleshooting

- **Active CLI session does not trigger notifications:** Most CLIs load hook files only at startup. Reload existing sessions (`claude --continue` after `/exit`, `codex resume --last` after `/quit`, or restart `gemini`, `copilot`, `cursor`, `qoder`, `opencode`, `pi`).
- **No notifications arrive in self-hosted mode on phone:** Confirm your computer and phone are on the same LAN or Tailscale network, inbound TCP traffic is allowed through the host firewall on the `ntfy` port (e.g., `8085`), and AP/client isolation is disabled on your router.
- **Local Docker container is unreachable from the phone:** Check `docker ps --filter name=cli-ping-ntfy` and `docker logs cli-ping-ntfy`. On Windows, allow the port through the firewall: `New-NetFirewallRule -DisplayName 'ntfy LAN 8085' -Direction Inbound -Protocol TCP -LocalPort 8085 -Action Allow`. Re-running the wizard replaces the container (`docker rm -f` then `docker run`).
- **Docker daemon does not start:** The wizard tries Docker Desktop (Windows), `open -a Docker` (macOS), or `sudo systemctl start docker` (Linux) and waits up to 30 seconds, then asks you to start it manually.
- **Invalid JSON error when merging an existing config:** `cli-ping` strips UTF-8 BOMs (`\uFEFF`) automatically, but refuses to overwrite malformed JSON files so user settings are not lost. Fix syntax errors in the reported config file and re-run `cli-ping`.

## Contributing

1. Fork [`Yash19815/cli-ping`](https://github.com/Yash19815/cli-ping) and create a branch from `main`.
2. Keep the package strictly zero-dependency (Node.js `>=18` built-ins only).
3. Add or update tests under `test/*.test.mjs` and verify `npm test` passes (see [`test/README.md`](test/README.md)).
4. Update `CHANGELOG.md`, `README.md`, and the relevant folder README if behavior, flags, or supported CLIs change. To add a CLI, follow [`src/adapters/README.md`](src/adapters/README.md#adding-a-new-cli).

## Credits

- **ntfy:** Built and maintained by **Philipp C. Heckel** ([`binwiederhier/ntfy`](https://github.com/binwiederhier/ntfy)).

## License

[MIT](LICENSE) — Copyright (c) 2026 Yash Gedia.
