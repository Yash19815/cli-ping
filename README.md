# cli-ping

A zero-dependency Node.js CLI that sends mobile push notifications to Android and iPhone via `ntfy` when terminal AI coding agents finish a task or pause for user input. Hooks run deterministically outside the model context window, consuming zero LLM tokens.

## Table of contents

- [Key features](#key-features)
- [Tech stack and prerequisites](#tech-stack-and-prerequisites)
- [Getting started](#getting-started)
- [CLI commands](#cli-commands)
- [Supported AI coding CLIs](#supported-ai-coding-clis)
- [Architecture](#architecture)
- [Configuration and environment variables](#configuration-and-environment-variables)
- [Mobile app setup](#mobile-app-setup)
- [Testing](#testing)
- [Updating and publishing releases](#updating-and-publishing-releases)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## Key features

- **Zero npm dependencies:** Uses only Node.js built-in modules (`node:readline/promises`, `node:fs`, `node:path`, `node:os`, `node:crypto`, `node:url`) and native `fetch()`.
- **Zero LLM token overhead:** Integrates directly with native CLI lifecycle hooks and plugin APIs rather than prompting the model to send alerts.
- **Auto-detection and non-destructive merging:** Scans `PATH` binaries and config directories for eight AI coding agents, preserving existing settings, unrelated hooks, and user-defined Codex `notify` entries.
- **Public or self-hosted `ntfy`:** Supports `https://ntfy.sh` with generated `<prefix>-<16-hex>` topics as well as self-hosted `ntfy` servers with automatic local LAN IPv4 detection and optional bearer token authentication.
- **Per-session duration filter:** Suppresses completion alerts for replies shorter than a configurable threshold (10 seconds by default) while sending permission and input prompts immediately at high priority.
- **Standalone runtime copy:** Installs `~/.cli-ping/notify.mjs` and `~/.cli-ping/config.json` locally so hooks continue working after `npx` clears temporary cache directories.

## Tech stack and prerequisites

- **Runtime:** Node.js `>=18.0.0` (ESM)
- **Transport:** HTTP `POST` via native `fetch()` to `ntfy`
- **Dependencies:** None (runtime or dev)
- **Prerequisites:**
  - Node.js 18 or newer
  - At least one supported terminal AI coding CLI
  - The `ntfy` mobile app on Android or iPhone

## Getting started

### Option 1: Run from npm (published)

```bash
npx cli-ping
```

### Option 2: Run directly from GitHub

```bash
npx github:Yash19815/cli-signal
```

### Option 3: Run from a local clone

```bash
git clone https://github.com/Yash19815/cli-signal.git
cd cli-signal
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

1. **Server mode:**
   - `[1]` Public `https://ntfy.sh` relay (works across Wi-Fi and cellular networks without running a server).
   - `[2]` Self-hosted `ntfy` URL. `cli-ping` inspects `os.networkInterfaces()`, filters out loopback, link-local (`169.254.x.x`), and virtual adapters (WSL, Docker, vEthernet, Tailscale, etc.), and pre-fills `http://<detected-lan-ip>:8085`. An optional bearer access token can also be entered.
2. **Private topic:**
   - Prompts for a short prefix (default `cli-ping`) and generates `<prefix>-<16-hex>` using `crypto.randomBytes(8)`.
   - In self-hosted mode, prefixing the input with `=` (for example `=team-alerts`) uses an exact topic name instead.
3. **AI CLI selection:**
   - Lists all eight supported CLIs with detection status (`detected via binary`, `detected via config`, `already configured`, or `not detected`).
   - Pre-selects detected CLIs. In an interactive TTY, navigate with `Up`/`Down` (or `j`/`k`), toggle with `Space`, toggle all with `a`, and confirm with `Enter`. In non-TTY environments, enter comma-separated numbers.
4. **Minimum duration filter:**
   - Sets `minDurationSec` (default `10`, or `0` to notify on every completion).

After saving `~/.cli-ping/config.json`, copying `~/.cli-ping/notify.mjs`, and merging the selected CLI configs, the wizard sends a live test notification and prints mobile subscription instructions plus session reload commands.

Example non-interactive setup using defaults:

```bash
npx cli-ping --yes
```

## CLI commands

| Command | Description |
| :--- | :--- |
| `cli-ping` | Run the interactive setup wizard |
| `cli-ping --status` | Print saved configuration, runner status, and detection/hook status for all eight CLIs |
| `cli-ping --test` | Send a live test notification using `~/.cli-ping/config.json` |
| `cli-ping --uninstall` | Remove `cli-ping` hooks/plugins from all CLIs and delete `~/.cli-ping/` |
| `cli-ping --yes` | Accept defaults during setup or skip confirmation during `--uninstall` |
| `cli-ping --help` | Display usage and flags |
| `cli-ping --version` | Print the package version |

`status`, `test`, and `uninstall` also work without leading dashes.

Example `--status` output:

```text
cli-ping status

  Config       : /home/user/.cli-ping/config.json
  Runner       : /home/user/.cli-ping/notify.mjs (ok)
  Server URL   : https://ntfy.sh
  Topic        : cli-ping-4a7f9c12e0b38d01
  Endpoint     : https://ntfy.sh/cli-ping-4a7f9c12e0b38d01
  Min Duration : 10s (permission/input alerts always immediate)

Supported AI CLIs:
  - Claude Code          [detected (binary)] [configured]
    /home/user/.claude/settings.json
  - OpenAI Codex CLI     [not detected] [not configured]
    /home/user/.codex/config.toml
  ...
```

## Supported AI coding CLIs

| Agent | Target path | Events wired | Merge behavior |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `~/.claude/settings.json` | `UserPromptSubmit` (`Start`), `Stop` (`Done`), `Notification` (`Input`) | Preserves top-level keys, other hook events, and existing entries in the same event array |
| **OpenAI Codex CLI** | `~/.codex/config.toml` | Top-level `notify` array (`Done`) | Inserts `notify` above the first `[table]` header; comments out any pre-existing user `notify` as `# [cli-ping backup]` and restores it on `--uninstall` |
| **Gemini CLI** | `~/.gemini/settings.json` | `BeforeAgent` (`Start`), `AfterAgent` (`Done`), `Notification` (`Input`) | Merges under `hooks` with `--json-stdout` so every invocation writes `{}` to `stdout` |
| **GitHub Copilot CLI** | `~/.copilot/hooks/cli-ping.json` | `userPromptSubmitted` (`Start`), `sessionEnd` (`Done`) | Writes both `bash` (forward-slash paths) and `powershell` commands with `timeoutSec: 10`; removes the file on `--uninstall` if no other hooks remain |
| **Cursor CLI** | `~/.cursor/hooks.json` | `beforeSubmitPrompt` (`Start`), `stop` (`Done`) | Preserves `version` and any existing entries in `beforeSubmitPrompt` and `stop` |
| **Qoder CLI** | `~/.qoder/settings.json` | `UserPromptSubmit` (`Start`), `Stop` (`Done`), `Notification` (`Input`) | Preserves top-level keys and existing hooks |
| **OpenCode** | `~/.config/opencode/plugins/cli-ping.js` | `session.created` (`Start`), `session.status` busy (`Start` preserving existing timer), `session.idle` / `session.execution.succeeded` (`Done`, 2s dedup), `permission.asked` (`Input`) | Standalone ESM plugin importing `~/.cli-ping/notify.mjs`; deleted on `--uninstall` |
| **Pi Coding Agent** | `~/.pi/agent/extensions/cli-ping.js` | `agent_start` (`Start`), `agent_settled` (`Done`) | Standalone ESM extension importing `~/.cli-ping/notify.mjs`; deleted on `--uninstall` |

## Architecture

### Repository layout

```text
cli-signal/
├── bin/
│   └── cli-ping.mjs         # CLI entry point, flags, and interactive setup wizard
├── src/
│   ├── adapters.mjs         # Detection, non-destructive merge, and uninstall for 8 CLIs
│   ├── notify.mjs           # Self-contained hook runner copied to ~/.cli-ping/notify.mjs
│   ├── ntfy.mjs             # Topic generator, URL normalizer, LAN IPv4 detector, fetch() client
│   ├── toml.mjs             # Top-level TOML parser/merger for ~/.codex/config.toml
│   └── ui.mjs               # Terminal ANSI styling, piped/TTY prompts, and multi-select widget
├── test/
│   ├── adapters.test.mjs    # Hook merge, idempotency, PATH detection, and plugin tests
│   ├── cli.test.mjs         # End-to-end CLI wizard, --status, --test, --uninstall, and HTTP tests
│   ├── notify.test.mjs      # Duration filter, Input priority, truncation, and --json-stdout tests
│   ├── ntfy.test.mjs        # LAN IPv4 detection, URL normalization, and topic generation tests
│   └── toml.test.mjs        # Codex TOML merge, backup/restore, BOM, and multiline tests
├── CHANGELOG.md
├── LICENSE
├── package.json
├── README.md
├── setup-ai-ntfy.ps1        # Legacy Windows-only PowerShell setup script (includes local Docker option)
└── update-package.ps1       # Release helper for testing, bumping SemVer, publishing, and tagging
```

### Runtime directory (`~/.cli-ping/`)

| Path | Purpose |
| :--- | :--- |
| `~/.cli-ping/config.json` | Stores `serverUrl`, `topic`, `endpoint`, `minDurationSec`, optional `authToken`, and `agents` |
| `~/.cli-ping/notify.mjs` | Self-contained ESM runner executed by CLI hooks and imported by OpenCode/Pi plugins |
| `~/.cli-ping/timers/<agent>_<session>.txt` | Stores epoch-millisecond start timestamps for per-session duration filtering |

### Event flow

```text
AI CLI Event (stdin JSON, trailing CLI arg, or JS plugin hook)
   │
   ▼
~/.cli-ping/notify.mjs
   ├── Event == "Start" ──▶ Write timestamp to ~/.cli-ping/timers/<agent>_<session>.txt
   │
   ├── Event == "Done"  ──▶ Read & delete timer file (if present)
   │                        ├── elapsed < minDurationSec ──▶ Skip notification
   │                        └── elapsed >= minDurationSec (or no timer) ──▶ POST ntfy (Priority: default)
   │
   └── Event == "Input" ──▶ Keep Start timer intact ──▶ POST ntfy immediately (Priority: high)
   │
   ▼
If --json-stdout is set (Gemini CLI) ──▶ Write `{}\n` to stdout
```

`notify.mjs` extracts a concise single-line message from `message`, `last-assistant-message`, `last_assistant_message`, `summary`, `permission`, `title`, `reason`, or `notification_type`, normalizes whitespace, and truncates to 240 characters. HTTP requests time out after 8 seconds (`AbortSignal.timeout(8000)`) and swallow network errors so an unreachable `ntfy` server never blocks an AI coding session. Timer files older than 24 hours are pruned automatically.

## Configuration and environment variables

### `~/.cli-ping/config.json`

```json
{
  "version": 1,
  "serverUrl": "https://ntfy.sh",
  "topic": "cli-ping-a1b2c3d4e5f67890",
  "endpoint": "https://ntfy.sh/cli-ping-a1b2c3d4e5f67890",
  "minDurationSec": 10,
  "agents": ["claude", "gemini"],
  "updatedAt": "2026-12-07T10:30:00.000Z"
}
```

If an access token was provided during self-hosted setup, `"authToken"` is included and sent as `Authorization: Bearer <token>`.

### Environment variables

| Variable | Purpose | Default |
| :--- | :--- | :--- |
| `CLI_PING_HOME` | Overrides `os.homedir()` for config, runner, timers, and CLI config targets (used for isolated testing or custom profiles) | `os.homedir()` |
| `NO_COLOR` | Disables ANSI colors in terminal output when set | Unset |
| `TERM` | Disables ANSI colors when set to `dumb` | Platform default |
| `PATH` / `PATHEXT` | Scanned by `findBinaryOnPath()` to detect installed AI CLI executables | System `PATH` / `.EXE;.CMD;.BAT;.COM` |

## Mobile app setup

1. Install the `ntfy` app:
   - Android: [Google Play](https://play.google.com/store/apps/details?id=io.heckel.ntfy) or [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)
   - iOS: [Apple App Store](https://apps.apple.com/app/ntfy/id1625396347)
2. Open the app, tap `+` (Subscribe to topic), and enter the generated topic name.
   - **Public `ntfy.sh`:** Leave **Use another server** turned **OFF**.
   - **Self-hosted `ntfy`:** Turn **Use another server** **ON** and enter your server URL (for example `http://192.168.1.42:8085`).
3. Tap **Subscribe**. Treat the topic string like a password; anyone who knows the topic on a public server can publish or subscribe to it.

## Testing

Run the full test suite using Node's built-in test runner:

```bash
npm test
```

What is covered:

| Test file | Scope |
| :--- | :--- |
| `test/adapters.test.mjs` | Non-destructive JSON merging, idempotency, `--json-stdout` flags, PATH binary lookup, OpenCode/Pi ESM plugin loading, and clean uninstall across adapters |
| `test/cli.test.mjs` | `--help`, `--version`, interactive piped wizard setup, `--status`, `--uninstall --yes`, and real local `node:http` server verification for wizard + `--test` |
| `test/notify.test.mjs` | Per-session minimum duration filtering, immediate `Input` priority alerts preserving active timers, Codex `Done` without `Start`, 240-char truncation, and `{}` stdout for Gemini CLI |
| `test/ntfy.test.mjs` | `detectLocalLanIpv4()` adapter scoring, `normalizeServerUrl()`, and `<prefix>-<16-hex>` topic generation |
| `test/toml.test.mjs` | Top-level `notify` insertion before `[table]` sections, custom `notify` backup/restore, multiline arrays, and UTF-8 BOM handling |

## Updating and publishing releases

A Windows PowerShell helper script is included at the repository root to test, bump SemVer, publish to npm, and tag/push releases:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\update-package.ps1
```

Available flags:

| Flag | Description | Default |
| :--- | :--- | :--- |
| `-Bump` | Version increment (`patch`, `minor`, `major`) | `patch` |
| `-Tag` | npm dist-tag | `latest` |
| `-Otp` | 2FA one-time password for `npm publish` | Empty |
| `-DryRun` | Run `npm test` and `npm pack --dry-run` without bumping or publishing | `false` |
| `-SkipPull` | Skip `git pull --ff-only` | `false` |
| `-SkipPush` | Skip `git commit`, `git tag`, and `git push` | `false` |

If `npm publish` fails after bumping `package.json`, the script restores the previous `package.json` contents automatically.

Manual release equivalent:

```bash
npm test
npm version patch
npm publish --access public
git push && git push --tags
```

To bypass a stale local `npx` cache after updating:

```bash
npx cli-ping@latest
```

## Troubleshooting

- **Active CLI session does not trigger notifications:** Most CLIs load hook files only at startup. Reload existing sessions (`claude --continue` after `/exit`, `codex resume --last` after `/quit`, or restart `gemini`, `copilot`, `cursor`, `qoder`, `opencode`, `pi`).
- **`npx cli-ping` returns `404 Not Found`:** The package is not published on `registry.npmjs.org` under that name, or your local npm cache/registry points elsewhere. Run `npx .` from the repo root or `npm link && cli-ping`.
- **No notifications arrive in self-hosted mode on phone:** Confirm your computer and phone are on the same LAN subnet, inbound TCP traffic is allowed through the host firewall on the `ntfy` port (e.g., `8085`), and AP/client isolation is disabled on your router.
- **Invalid JSON error when merging an existing config:** `cli-ping` strips UTF-8 BOMs (`\uFEFF`) automatically, but refuses to overwrite malformed JSON files (including JSONC comments or trailing commas) so user settings are not lost. Fix syntax errors in the reported config file and re-run `cli-ping`.

## Contributing

1. Fork the repository and create a branch from `main`.
2. Keep the package strictly zero-dependency (Node.js `>=18` built-ins only).
3. Add or update tests under `test/*.test.mjs` and verify `npm test` passes.
4. Update `CHANGELOG.md` and `README.md` if behavior, flags, or supported CLIs change.

## Credits

- **ntfy:** Created and maintained by **Philipp C. Heckel** ([`binwiederhier/ntfy`](https://github.com/binwiederhier/ntfy)).

## License

[MIT](LICENSE)
