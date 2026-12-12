<p align="center">
  <img src="assets/banner.svg" alt="cli-ping: a phone notification when your AI coding agent finishes or needs you" width="760">
</p>

# cli-ping

Phone notifications when your AI coding agent finishes or needs your attention. Zero npm dependencies and zero extra model tokens.

| Need | Start here |
|---|---|
| Install | Node.js 20+, the ntfy phone app, then `npx cli-ping` |
| Run this checkout | `node bin/cli-ping.mjs`; no npm dependency installation is needed |
| Diagnose | `cli-ping --doctor`; then [troubleshooting](#troubleshooting) |
| Tune notifications | [Configuration](docs/CONFIGURATION.md) and [privacy](docs/PRIVACY.md) |
| Develop or release | [Contributing](CONTRIBUTING.md) and [release checklist](docs/RELEASE_CHECKLIST.md) |

**Deployment limit:** managed Docker is loopback-only; phones need public ntfy.sh or a separately secured reachable server. [Recorded restrictions and owner decision](docs/TARGETED_REMEDIATION.md).

<details markdown="1">
<summary>Features, badges, privacy, and setup safety</summary>

**Stop watching your terminal.** cli-ping sends a push notification to your phone when Claude Code, Codex, Gemini CLI, Copilot CLI, Cursor, Qoder, OpenCode or Pi finishes a task or is waiting for your approval.

[![npm version](https://img.shields.io/npm/v/cli-ping)](https://www.npmjs.com/package/cli-ping)
[![npm downloads](https://img.shields.io/npm/dm/cli-ping)](https://www.npmjs.com/package/cli-ping)
[![CI](https://github.com/Yash19815/cli-ping/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yash19815/cli-ping/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/Yash19815/cli-ping/badge)](https://securityscorecards.dev/viewer/?uri=github.com/Yash19815/cli-ping)
[![node](https://img.shields.io/node/v/cli-ping)](package.json)
[![license](https://img.shields.io/github/license/Yash19815/cli-ping)](LICENSE)

```sh
npx cli-ping
```

> Testing an unreleased source checkout? `npx cli-ping` installs the latest *published* version instead. Run `node bin/cli-ping.mjs` from the checkout, or install the tarball that `npm pack` produces. See [docs/DEMO.md](docs/DEMO.md).

- **Zero tokens.** Notifications come from the agents' own lifecycle hooks. cli-ping makes no model call and its hooks print nothing (or an empty JSON object) back to the agent, so it adds no prompt text.
- **Zero dependencies.** The package uses only Node.js built-ins (Node 20+). It needs no account and runs no background process.
- **Minimal by default.** A notification says *which agent* and *what happened*, and that is all. Message excerpts are opt-in and redacted on a best-effort basis. The topic itself is a capability: on a server without access control, anyone who knows it can read your notifications. See [what is sent](docs/PRIVACY.md).
- **Your server or ntfy.sh.** cli-ping works with public [ntfy.sh](https://ntfy.sh), any self-hosted ntfy server, or a local Docker container that the wizard can set up for you. Notifications reach Android and iOS.
- **Safe to try.** Agent config files are backed up (`*.cli-ping.bak`, the most recent pre-edit copy) and replaced atomically; if a later file in the same run fails, earlier ones are restored unless you changed them meanwhile. `--dry-run` shows the changes first. `cli-ping --uninstall` removes the hooks and `~/.cli-ping`; it keeps the backups and any Docker container and volumes, and reports any hook it could not remove.

</details>

## How it works

```mermaid
flowchart LR
  A[AI coding agent] -- lifecycle hook --> R["~/.cli-ping/notify.mjs<br/>filter · dedup · privacy"]
  R -- HTTPS POST --> N[(ntfy server)]
  N -- push --> P[📱 ntfy app]
```

1. The setup wizard detects the agents you have installed. It then adds one hook entry per event to each agent's own config file and leaves your other settings alone.
2. When you submit a prompt, the hook records a start time. When the agent stops, asks a question or hits an error, the hook decides whether to notify you. It checks minimum duration, quiet hours, per-agent switches and duplicates, then posts one short message to ntfy.
3. The hook always exits `0`. One `timeoutMs` budget covers the notification and all retries (5 s by default, 15 s maximum), plus process start-up. An unreachable server can delay the next step within that bound; delivery failure never makes the agent fail.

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

<details markdown="1">
<summary>All supported adapters, config paths, and qualification limits</summary>

| Agent | Done | Needs input / permission | Error | Config cli-ping edits |
|---|---|---|---|---|
| Claude Code | ✓ | ✓ | ✓ | `~/.claude/settings.json` |
| OpenAI Codex CLI | ✓ | ✓ permission | — | `~/.codex/hooks.json` |
| Gemini CLI | ✓ | ✓ | — | `~/.gemini/settings.json` |
| GitHub Copilot CLI | ✓ | ✓ | ✓ | `~/.copilot/hooks/cli-ping.json` |
| Cursor (desktop agent; CLI unconfirmed) | ✓ | — | ✓ | `~/.cursor/hooks.json` |
| Qoder CLI | ✓ | ✓ | — | `~/.qoder/settings.json` |
| OpenCode | ✓ | ✓ permission | ✓ | `~/.config/opencode/plugins/cli-ping.js` |
| Pi Coding Agent | ✓ | ✓ | — | `~/.pi/agent/extensions/cli-ping.js` |
| **Anything else** | ✓ | ✓ | ✓ | [`cli-ping notify`](docs/INTEGRATIONS.md) |

Each integration follows published documentation or source and has simulated-payload tests. The owner verified Claude Code and Codex completion, Codex hook trust, and iPhone delivery through public ntfy.sh on the existing installation. OpenCode passed implementation-side live qualification (14/14 on V1 1.3.17 and 1.19.6, V2 2.4.5 and 2.5.0), Windows only, with a local stub model. OpenCode delivery is best effort and bounded: process-tree termination can win a scheduling race before the sender escapes. Gemini, Copilot, Cursor, Qoder and Pi have no live lifecycle qualification. Detection alone does not verify hooks. Codex requires trusting new or changed hooks in `/hooks`. See [AGENT_COMPATIBILITY.md](docs/AGENT_COMPATIBILITY.md) for evidence levels and configuration paths.

</details>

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

<details markdown="1">
<summary>Docker behavior, consent, authentication, and mandatory restrictions</summary>

Choose *Self-hosted → Start a local Docker container* in the wizard. cli-ping does the following:

- uses the official `binwiederhier/ntfy` image, pinned by version and digest
- asks before installing anything (it never pipes a script into a shell and never runs `sudo`)
- labels the container so that it never touches containers or volumes it did not create, and refuses a remote Docker context
- replaces an existing cli-ping container only after the new one passes a health check, and restores the old one otherwise
- keeps data in named volumes
- binds only to `127.0.0.1`; managed LAN/public exposure is disabled pending upstream ntfy CVE fixes
- offers access control (deny anonymous access plus a token) and iOS instant-delivery relaying, each opt-in

The pinned image still has six unique dependency CVEs (eight UNKNOWN scan entries per architecture). No patched official image was found on December 11, 2026. Loopback limits exposure but does not fix the vulnerabilities. Do not forward this managed container publicly. External servers require a patched build or an explicitly approved restricted deployment with deny-anonymous authentication, trusted clients, HTTPS, firewall rules and resource limits. Proxy/relay responses remain an outbound attack surface. The repository owner explicitly approved this restricted deployment risk on December 11, 2026. All documented restrictions remain mandatory. Phones cannot directly reach this computer's loopback URL. See [targeted remediation](docs/TARGETED_REMEDIATION.md).

</details>

## Troubleshooting

Start with `cli-ping --doctor`. Common causes:

- **Nothing arrives**: check the topic and server (`--status` masks the topic; `cli-ping --export --include-secrets` reveals it). Managed Docker is loopback-only and cannot be reached directly by a phone. Use public ntfy.sh or a separately secured external server for phone delivery.
- **Only some alerts arrive**: turns shorter than `minSeconds` (default 10 s) do not notify, and quiet hours or per-agent switches may apply. `CLI_PING_DEBUG=1` makes the hook print why it skipped, as a single word on stderr.
- **iOS is delayed**: a self-hosted server needs the upstream relay for instant iOS delivery. See [PRIVACY.md](docs/PRIVACY.md#who-can-see-your-notifications).
- **A config file is invalid**: cli-ping refuses to modify JSON it cannot parse. Fix the file, or restore it from `*.cli-ping.bak`.

## Project

- [Website and documentation](https://yash19815.github.io/cli-ping/). Preview the landing page with the existing pinned Python environment; see [local preview instructions](docs/LANDING_PAGE_IMPLEMENTATION.md#local-preview). The Pages workflow builds and validates both the landing page and documentation.
- [Launch film production](brag-output/README.md): editable Brag/Hyperframes sources, local Kokoro narration, rendering instructions and validation evidence. Video tools stay separate from the production npm package.

- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security policy](SECURITY.md) · [Support](SUPPORT.md)
- [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Architecture and audit notes](docs/AUDIT.md)

MIT © Yash Gedia

## Superseded wording

<details markdown="1">
<summary>Earlier wording retained for history; use the corrected guidance above</summary>

These excerpts are historical and do not describe current behavior.

````text
3. The hook always exits `0`. Delivery waits at most `timeoutMs` per attempt (5 s by default, 15 s maximum) plus process start-up, so an unreachable server can delay the agent's next step by that much. It never makes the agent fail.
````

</details>
