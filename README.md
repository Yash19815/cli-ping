<p align="center">
  <img src="assets/banner.svg" alt="cli-ping: a phone notification when your AI coding agent finishes or needs you" width="760">
</p>

# cli-ping

**Stop watching your terminal.** cli-ping sends a push notification to your phone when Claude Code, Codex, Gemini CLI, Copilot CLI, Cursor, Qoder, OpenCode or Pi finishes a task or is waiting for your approval.

[![npm](https://img.shields.io/npm/v/cli-ping?logo=npm)](https://www.npmjs.com/package/cli-ping)
[![CI](https://github.com/Yash19815/cli-ping/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yash19815/cli-ping/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/Yash19815/cli-ping/badge)](https://securityscorecards.dev/viewer/?uri=github.com/Yash19815/cli-ping)
[![node](https://img.shields.io/node/v/cli-ping)](package.json)
[![license](https://img.shields.io/github/license/Yash19815/cli-ping)](LICENSE)

```sh
npx cli-ping
```

> Testing an unreleased checkout (for example the 2.0.0 candidate before it is on npm)? `npx cli-ping` installs the latest *published* version instead. Run `node bin/cli-ping.mjs` from the checkout, or install the tarball that `npm pack` produces. See [docs/DEMO.md](docs/DEMO.md).

- **Zero tokens.** Notifications come from the agents' own lifecycle hooks. cli-ping makes no model call and its hooks print nothing (or an empty JSON object) back to the agent, so it adds no prompt text.
- **Zero dependencies.** The package uses only Node.js built-ins (Node 20+). It needs no account and runs no background process.
- **Minimal by default.** A notification says *which agent* and *what happened*, and that is all. Message excerpts are opt-in and redacted on a best-effort basis. The topic itself is a capability: on a server without access control, anyone who knows it can read your notifications. See [what is sent](docs/PRIVACY.md).
- **Your server or ntfy.sh.** cli-ping works with public [ntfy.sh](https://ntfy.sh), any self-hosted ntfy server, or a local Docker container that the wizard can set up for you. Notifications reach Android and iOS.
- **Safe to try.** Agent config files are backed up (`*.cli-ping.bak`, the most recent pre-edit copy) and replaced atomically; if a later file in the same run fails, earlier ones are restored unless you changed them meanwhile. `--dry-run` shows the changes first. `cli-ping --uninstall` removes the hooks and `~/.cli-ping`; it keeps the backups and any Docker container and volumes, and reports any hook it could not remove.

## How it works

```mermaid
flowchart LR
  A[AI coding agent] -- lifecycle hook --> R["~/.cli-ping/notify.mjs<br/>filter · dedup · privacy"]
  R -- HTTPS POST --> N[(ntfy server)]
  N -- push --> P[📱 ntfy app]
```

1. The setup wizard detects the agents you have installed. It then adds one hook entry per event to each agent's own config file and leaves your other settings alone.
2. When you submit a prompt, the hook records a start time. When the agent stops, asks a question or hits an error, the hook decides whether to notify you. It checks minimum duration, quiet hours, per-agent switches and duplicates, then posts one short message to ntfy.
3. The hook always exits `0`. Delivery waits at most `timeoutMs` per attempt (5 s by default, 15 s maximum) plus process start-up, so an unreachable server can delay the agent's next step by that much. It never makes the agent fail.

## Quick start

1. Install the **ntfy** app ([Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) · [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/) · [iOS](https://apps.apple.com/app/ntfy/id1625396347)).
2. Run `npx cli-ping` and answer the prompts: which agents, which server, a topic prefix, a minimum duration and a privacy level.
3. In the ntfy app, subscribe to the topic the wizard prints.
4. Restart your agent sessions. The wizard prints the exact command for each agent.

To set up without prompts:

```sh
npx cli-ping --yes --agents claude,codex --privacy minimal
CLI_PING_TOKEN=tk_... npx cli-ping --yes --server https://ntfy.example.com
npx cli-ping --dry-run        # show every file that would change, write nothing
```

## Supported agents

| Agent | Done | Needs input / permission | Error | Config cli-ping edits |
|---|---|---|---|---|
| Claude Code | ✓ | ✓ | ✓ | `~/.claude/settings.json` |
| OpenAI Codex CLI | ✓ | ✓ permission | — | `~/.codex/hooks.json` |
| Gemini CLI | ✓ | ✓ | — | `~/.gemini/settings.json` |
| GitHub Copilot CLI | ✓ | ✓ | ✓ | `~/.copilot/hooks/cli-ping.json` |
| Cursor CLI | ✓ | — | ✓ | `~/.cursor/hooks.json` |
| Qoder CLI | ✓ | ✓ | — | `~/.qoder/settings.json` |
| OpenCode | ✓ | ✓ permission | ✓ | `~/.config/opencode/plugins/cli-ping.js` |
| Pi Coding Agent | ✓ | ✓ | — | `~/.pi/agent/extensions/cli-ping.js` |
| **Anything else** | ✓ | ✓ | ✓ | [`cli-ping notify`](docs/INTEGRATIONS.md) |

Each integration is built from the agent's published documentation or source and covered by automated tests with simulated payloads. OpenCode (V1 1.3.17 and 1.19.6, V2 2.4.5 and 2.5.0) has been run live with a local stub model; the other agents have not yet been checked against a live build for v2 ([details](docs/EXTERNAL_QUALIFICATION_REPORT.md)). Codex skips new or changed hooks until you trust them in `/hooks`. OpenCode works with V2 and V1 (tested live with 1.3.17 and 1.19.6). Cursor's start event is not yet verified. [AGENT_COMPATIBILITY.md](docs/AGENT_COMPATIBILITY.md) lists, per agent, what is source-verified, spec-verified or mock-tested, and which `*_HOME` / config-dir variables are honoured. A reported live check is the most useful contribution you can make.

## What your phone receives

| Privacy | Example |
|---|---|
| `minimal` (default) | **Claude Code**: Task finished |
| `standard` | **Claude Code**: Task finished after 4m 12s in api-server |
| `detailed` | **Claude Code**: Task finished after 4m 12s<br>Refactored the auth middleware and updated 12 tests… |

Change the level with `cli-ping config set privacy standard`. Secrets in `detailed` excerpts are redacted on a best-effort basis, so read [PRIVACY.md](docs/PRIVACY.md) before you enable it. On public ntfy.sh, anyone who knows your topic can read it, so treat the topic like a password.

## Commands

| Command | What it does |
|---|---|
| `cli-ping` | Setup wizard (re-run any time to change agents or server) |
| `cli-ping --dry-run` | Preview setup without writing anything |
| `cli-ping --status` | Config summary (topic and token masked) and hook status per agent |
| `cli-ping --doctor` | Check Node, config, hooks, server reachability, token and last delivery |
| `cli-ping --test` | Send a test notification |
| `cli-ping config set <key> <value>` | Quiet hours, priorities, per-agent switches… see [CONFIGURATION.md](docs/CONFIGURATION.md) |
| `cli-ping --export` / `--import <file>` | Move preferences between machines (topic and token excluded unless `--include-secrets`) |
| `cli-ping --history` | Local log of recent notifications (off by default) |
| `cli-ping notify --agent X --event done` | Send events from any script or tool |
| `cli-ping --uninstall` | Remove cli-ping's hooks and `~/.cli-ping`; backups and Docker resources are kept (`--dry-run` to preview) |

## Self-hosting ntfy

Choose *Self-hosted → Start a local Docker container* in the wizard. cli-ping does the following:

- uses the official `binwiederhier/ntfy` image, pinned by version and digest
- asks before installing anything (it never pipes a script into a shell and never runs `sudo`)
- labels the container so that it never touches containers or volumes it did not create, and refuses a remote Docker context
- replaces an existing cli-ping container only after the new one passes a health check, and restores the old one otherwise
- keeps data in named volumes
- asks whether the server should be reachable from your LAN or from this computer only
- offers access control (deny anonymous access plus a token) and iOS instant-delivery relaying, each opt-in

For access from outside your network, put the server behind HTTPS (for example, a reverse proxy, Tailscale or Cloudflare Tunnel) rather than exposing plain HTTP.

## Troubleshooting

Start with `cli-ping --doctor`. Common causes:

- **Nothing arrives**: check that the phone is subscribed to the exact topic and server the wizard printed (`--status` masks the topic; `cli-ping --export --include-secrets` shows it). A self-hosted server on your LAN needs the phone on the same network. On Windows, allow the port through the firewall; the wizard prints the command.
- **Only some alerts arrive**: turns shorter than `minSeconds` (default 10 s) do not notify, and quiet hours or per-agent switches may apply. `CLI_PING_DEBUG=1` makes the hook print why it skipped, as a single word on stderr.
- **iOS is delayed**: a self-hosted server needs the upstream relay for instant iOS delivery. See [PRIVACY.md](docs/PRIVACY.md#who-can-see-your-notifications).
- **A config file is invalid**: cli-ping refuses to modify JSON it cannot parse. Fix the file, or restore it from `*.cli-ping.bak`.

## Project

- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security policy](SECURITY.md) · [Support](SUPPORT.md)
- [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Architecture and audit notes](docs/AUDIT.md)

MIT © Yash Gedia
