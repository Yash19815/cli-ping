# Roadmap

| State | Items |
|---|---|
| Implemented since the original list | OpenCode V1/V2 plugin, `COPILOT_HOME` / `CODEX_HOME` overrides, protected Windows DACLs |
| Still needs live evidence | Gemini, Copilot, Cursor, Qoder and Pi lifecycle checks; Cursor CLI (`cursor-agent`) and Grok Build TUI (`grok`) hook confirmation, see [#3](https://github.com/Yash19815/cli-ping/issues/3); Claude Code background-wait live qualification ([#10](https://github.com/Yash19815/cli-ping/issues/10)) |
| Future / not planned | See the original lists below; these are intent, not commitments |

The **Next (2.x)** list below records the earlier plan, not a current implementation backlog. Current evidence: [compatibility](docs/AGENT_COMPATIBILITY.md) and [remediation](docs/TARGETED_REMEDIATION.md).

This roadmap shows intent, not a commitment. Items move when someone needs them and has time to build them. Comment on the linked issue, or open one, to make the case for an item.

## Next (2.x)

<details>
<summary>Original 2.x plan; implemented items are identified in the current-state table above</summary>

- **Live compatibility checks** for each agent, recorded in [docs/AGENT_COMPATIBILITY.md](docs/AGENT_COMPATIBILITY.md). This is the most valuable help right now. See [docs/DEMO.md](docs/DEMO.md#live-agent-check-also-fills-the-compatibility-matrix).
- **OpenCode V2 plugin API.** Detect V2-only builds and ship a `Plugin.define` variant once its behaviour is verified.
- **`COPILOT_HOME` / `CODEX_HOME` support.** Honour the agents' home-directory overrides instead of assuming `~`.
- **Cursor CLI confirmation.** Verify whether `cursor-agent` runs `~/.cursor/hooks.json`. If it does not, document an alternative.
- **Windows ACL hardening.** Restrict `config.json` to the current user with `icacls` when it holds a token. Today the default user-profile ACL applies.

</details>

## Later

- Additional providers that work with plain `fetch`, behind the same privacy rules: Gotify, Pushover, a generic webhook. Each one needs its own auth handling and tests.
- `cli-ping notify --wait <cmd>`: wrap any long-running command and notify when it exits.
- Distribution through Homebrew, WinGet and Scoop. See the evaluation in [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md#distribution-channels).

## Not planned

- **Approve or deny permission prompts from the phone.** This would require an inbound channel to your machine and a resident process, which goes against the "no background service" principle.
- **Native desktop notifications.** They need a different fragile mechanism per OS, and the agents already alert at the desk. See [docs/CONFIGURATION.md](docs/CONFIGURATION.md#other-notification-channels).
- **Telemetry, accounts or a hosted backend.**
- **AI-generated summaries in notifications.** They would cost tokens and send your session content to another service.
