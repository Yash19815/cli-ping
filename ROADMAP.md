# Roadmap

This roadmap shows intent, not a commitment. Items move when someone needs them and has time to build them. Comment on the linked issue, or open one, to make the case for an item.

## Next (2.x)

- **Live compatibility checks** for each agent, recorded in [docs/AGENT_COMPATIBILITY.md](docs/AGENT_COMPATIBILITY.md). This is the most valuable help right now. See [docs/DEMO.md](docs/DEMO.md#live-agent-check-also-fills-the-compatibility-matrix).
- **OpenCode V2 plugin API.** Detect V2-only builds and ship a `Plugin.define` variant once its behaviour is verified.
- **`COPILOT_HOME` / `CODEX_HOME` support.** Honour the agents' home-directory overrides instead of assuming `~`.
- **Cursor CLI confirmation.** Verify whether `cursor-agent` runs `~/.cursor/hooks.json`. If it does not, document an alternative.
- **Windows ACL hardening.** Restrict `config.json` to the current user with `icacls` when it holds a token. Today the default user-profile ACL applies.

## Later

- Additional providers that work with plain `fetch`, behind the same privacy rules: Gotify, Pushover, a generic webhook. Each one needs its own auth handling and tests.
- `cli-ping notify --wait <cmd>`: wrap any long-running command and notify when it exits.
- Distribution through Homebrew, WinGet and Scoop. See the evaluation in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md#distribution-channels).

## Not planned

- **Approve or deny permission prompts from the phone.** This would require an inbound channel to your machine and a resident process, which goes against the "no background service" principle.
- **Native desktop notifications.** They need a different fragile mechanism per OS, and the agents already alert at the desk. See [docs/CONFIGURATION.md](docs/CONFIGURATION.md#other-notification-channels).
- **Telemetry, accounts or a hosted backend.**
- **AI-generated summaries in notifications.** They would cost tokens and send your session content to another service.
