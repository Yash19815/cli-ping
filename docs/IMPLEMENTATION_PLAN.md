# cli-ping — Implementation Plan

**Historical plan:** use the phase checklist for design intent and completion history. Current release evidence and remaining limits are in [targeted remediation](TARGETED_REMEDIATION.md).

Derived from [AUDIT.md](AUDIT.md). Work happens on `feat/production-readiness`, one commit group per phase.

## Guiding decisions

<details markdown="1">
<summary>Full explanation and supporting context</summary>

1. **Runner becomes a real file.** `src/notify-runtime.mjs` is copied verbatim to `~/.cli-ping/notify.mjs`. It stays self-contained (Node built-ins only) so the installed hook never depends on the npm cache. This makes it lintable, scannable and measurable (F-18).
2. **Privacy default is `minimal`.** New installs and migrated v1 configs send only agent name and event type. `standard` adds duration, an optional project name and safe enums (notification type, error type). `detailed` adds redacted, truncated message text and must be chosen explicitly (F-01).
3. **One write path for user config.** Adapters describe the file they want (`planInstall` / `planUninstall`). A shared transaction applies the plans with atomic writes, a `.cli-ping.bak` backup, a concurrent-modification check and rollback on failure. Dry-run uses the same plans without writing (F-06, F-07).
4. **Docker never escalates on its own.** No `curl | sh`, no `sudo`. Package-manager installs (winget/Homebrew) require explicit consent, default **No**, and are unavailable in non-interactive mode. Containers carry a `dev.cli-ping.managed=true` label and are only replaced if the label matches. Image tag is pinned. Network exposure and upstream relay are explicit choices (F-02–F-05, F-11).
5. **Normalised events.** Hooks map to `Start`, `Done`, `Input`, `Error`. The runtime filters non-actionable sub-types (Claude `idle_prompt`, Copilot `agent_idle`, Cursor `aborted`, recoverable Copilot errors) so behaviour is consistent across agents (F-09, F-10, F-16).
6. **Bounded, collision-free state.** Session keys are `<agent-slug>-<sha256(agent, id)[:16]>`. Timer files are claimed with an atomic rename so a duplicate `Done` cannot notify twice. A short dedup window suppresses repeats. State is pruned by age and count (F-12, F-13).
7. **Bounded transport.** Configurable timeout (default 5 s, max 15 s), at most one retry for 429/5xx/network errors inside the same budget, `redirect: "error"`, and a last-error record without secrets for `--doctor` (F-14, F-15).
8. **Semver major.** Default privacy and Codex/Copilot event changes are behaviour changes, so the next release is `2.0.0`.

</details>

## Phase checklist

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Phase | Scope | Findings |
| :--- | :--- | :--- |
| 1 | Runtime file, privacy modes, redaction, config schema + migration, atomic/transactional writes, permissions, Docker safety, session isolation, transport | F-01–F-08, F-11–F-15, F-18, F-19 |
| 2 | Claude matcher + `StopFailure`; Codex hooks.json; Copilot `agentStop`/`notification`/`errorOccurred`; Cursor status; Pi `ui_prompt_start`; OpenCode error event; generic `cli-ping notify`; capability matrix | F-09, F-10, F-16, F-17, F-23, F-26 |
| 3 | `--doctor`, `--dry-run`, `config get/set`, quiet hours, per-agent/per-event settings, priorities, templates, history, export/import/reset | F-28 |
| 4 | Tests to ≥90 % lines / ≥85 % branches, CI hardening, CodeQL, Scorecard, Dependabot, package validation, performance report | F-20 |
| 5–6 | README, visual identity, community files, templates, repo metadata | F-22 |
| 7 | OIDC trusted-publishing release workflow with provenance, retire `update-package.ps1` | F-21, F-27 |
| 8–9 | Launch plan, adoption script, open-source impact evidence | — |
| 10 | Fresh acceptance run and reports | — |

</details>

## Explicit non-goals

- Approve/deny from the phone (would require a persistent listener or a two-way channel).
- Desktop notification providers that need native modules or a daemon.
- Telemetry of any kind.
