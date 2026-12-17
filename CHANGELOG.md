# Changelog

**Read by version:** the unreleased block lists pending changes; dated blocks preserve released behavior and migration notes.

All notable changes to cli-ping are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [2.0.1] — Unreleased

- 🐛 Fix: **Claude Code** no longer sends *Task finished* each time Claude pauses for background tasks (#10). A `Stop` whose `background_tasks` metadata lists work is held. The task keeps its original start, and one *Task finished* with the whole duration is sent at the first `Stop` that reports nothing in flight, however long the build takes. Completion is never inferred from elapsed time or unchanged task ids. A dev server or watcher left running therefore holds *Task finished* until it stops. `waitForBackgroundTasks: false` (new, default `true`) restores one alert per stop. Permission, question and failure alerts are never held. Missing or malformed metadata never ends an established wait. Sessions that never waited, such as older Claude Code builds without the metadata, behave as before.
- 🐛 Fix: Session state changes are serialised per session with a lock file, so separate hook processes cannot interleave a completion with a new prompt. A hook never changes state without owning the lock: it skips a state-changing event while a live process holds it (permission and failure alerts are still sent), and recovers a lock whose owner process is gone. A lock is never taken from a live owner, however old.
- 🐛 Fix: Claude Code events are tied to their turn by `prompt_id`. A late `Stop`, `Interrupt` or `SessionEnd` from an older turn or an ended session no longer completes, cancels or erases newer work, including a newer task's hold. An interrupt or an API failure ends only its turn: background work keeps running, so a held task keeps its original start and its completion still reports the whole duration. Every turn of the session stays known, so a late event of a turn long past is still recognised. `SessionEnd` also ends the running turn, so nothing completes after it until a new prompt.
- 🐛 Fix: **Windows** private files (config, backups, qualification restores) no longer fail under accounts whose default access list gives a new file extra explicit entries, such as the logon session's or OWNER RIGHTS. Those entries are removed from the new file, which only narrows access, and the result is verified owner-only as before.
- ✨ Feature: Claude Code setup registers `SessionEnd`, which discards a held task without an alert when the session exits, is cleared or is switched. On Claude Code 2.1.335 or later, which setup detects, it also registers `Interrupt`: pressing Esc ends the turn silently, without discarding background work that is still running. Re-run `npx cli-ping` once to add them, and again after upgrading Claude Code. `CLI_PING_CLAUDE_VERSION` overrides version detection.
- 📚 Documentation: **Cursor** support is now described accurately (#3). `~/.cursor/hooks.json` is documented for the Cursor (now Grok Build) desktop agent. Whether the legacy `cursor-agent` CLI runs `stop`/`beforeSubmitPrompt` is unconfirmed, and community reports say it does not. The `grok` terminal UI also reads `.claude/settings.json`, so it may trigger both cli-ping hook sets. Setup's Cursor reload hint states the caveat.
- 🧪 Qualification: `scripts/qualify/claude-live.mjs` runs the real Claude Code binary against a local stub model (no account, no tokens), and `scripts/qualify/agents-synthetic.mjs` runs each command-hook agent's installed hooks with documented payloads. The results, with evidence levels, are in the v2.0.1 matrix of `docs/AGENT_COMPATIBILITY.md`. Remaining manual checks are in `docs/MANUAL_QUALIFICATION.md` (#1). They run Claude Code in a scratch profile (`--settings`), and back up and verify other agents' files with `scripts/qualify/agent-config-backup.mjs` instead of using `--uninstall` as a rollback. The backup records and restores each file's permissions (Windows DACL, POSIX mode and owner), and `verify` checks them, so a restore never leaves a private token file readable by others.
- 📚 Documentation: Add concise reading guides and expandable references across repository documentation. Preserve original evidence and examples, and correct export privacy, timeout, test-isolation, Windows-permission and adapter guidance while retaining superseded wording as history.

- 🎨 UI: Preserve skip-link text contrast on hover and increase landing-page badge, demonstration label and integration evidence text sizes.
- 🎨 UI: Add The Waiting Game launch commercial directly below the landing-page hero, with local click-to-play video, captions, transcript and responsive native controls. Preserve the existing demonstrations and installation flow.
- 📚 Documentation: Retain the editable full Brag/Hyperframes production, original sound design, asset licences and reproduction instructions separately from the npm package.

## [2.0.0] — 2026-12-11

### ⚠ Breaking

- **Privacy default.** Notifications contain only the agent name and the event, such as *Task finished*. In 1.x they included up to 240 characters of the agent's last message. Existing configs are migrated to `privacy: "minimal"`. To get excerpts back, run `cli-ping config set privacy detailed`; excerpts are now redacted on a best-effort basis.
- **Node.js 20 or newer** is required. Node 18 is end-of-life.
- **Codex CLI** now uses lifecycle hooks in `~/.codex/hooks.json` (`UserPromptSubmit`, `Stop`, `PermissionRequest`) instead of the `notify` program in `config.toml`. Setup removes the 1.x `notify` line and restores the `notify` value you had before, if there was one.
- **GitHub Copilot CLI** sends *Done* on `agentStop`, once per turn. In 1.x it used `sessionEnd`, which fired only when the CLI exited.
- **Claude Code** `Notification` hooks now use a matcher, so only permission prompts and questions alert. In 1.x every notification type triggered an alert, including the idle reminder that fires about 60 s after each finished turn.
- `cli-ping --status` masks the topic and the token.
- The legacy `setup-ai-ntfy.ps1` script was removed.
- Docker: cli-ping now manages only containers and volumes that carry its `dev.cli-ping.*` labels. A 1.x `cli-ping-ntfy` container and `cli-ping-ntfy-cache` volume have no labels, so 2.0 leaves them alone and setup stops with a message. Remove them (`docker rm -f cli-ping-ntfy`, `docker volume rm cli-ping-ntfy-cache`; the volume holds only cached messages) or choose another container name.

### Added

- 🎨 UI: Stitch-based responsive landing page within the existing MkDocs site, with local fonts, light/dark themes, accessible browser demonstrations, accurate qualification notes and a website validation gate. Documentation navigation and search remain available.

- `cli-ping --doctor` reports each supported agent's effective configuration directory and whether it comes from the default path or an environment variable override.

- `--dry-run` (setup and uninstall), `--doctor`, `config get|set|unset|reset`, `--export`/`--import`, `--history`, and `cli-ping notify` for any CLI ([docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)).
- Preferences, all documented in [docs/CONFIGURATION.md](docs/CONFIGURATION.md):
  - privacy modes
  - per-agent and per-event switches
  - priorities
  - quiet hours, which may cross midnight, with urgent input alerts allowed through
  - project label and title template
  - dedup window, timeout and retries
  - optional local history, bounded and without message text
- *Error* alerts for Claude Code (`StopFailure`), Copilot (`errorOccurred`), Cursor (`stop` with `status: error`) and OpenCode (`session.error`).
- Docker setup:
  - explicit consent before installing or starting anything
  - a version- and digest-pinned ntfy image
  - labelled containers, and a refusal to touch containers that cli-ping did not create
  - loopback-only binding to 127.0.0.1 while upstream ntfy CVEs remain unresolved
  - optional access control and iOS upstream relay, both off by default
- [docs/PRIVACY.md](docs/PRIVACY.md), [docs/AGENT_COMPATIBILITY.md](docs/AGENT_COMPATIBILITY.md), [docs/PERFORMANCE_REPORT.md](docs/PERFORMANCE_REPORT.md), and community files.
- CI on Windows, macOS and Linux with Node 20, 22, 24 and 26, plus a coverage gate, CodeQL, Scorecard, Semgrep, Trivy, a package check, and a release workflow with npm provenance.

### Changed

- The hook runtime is a real module (`src/notify-runtime.mjs`) that is copied verbatim to `~/.cli-ping/notify.mjs`.
- Agent config changes are planned first and then applied as one transaction. Each change is preceded by a `.cli-ping.bak` backup and checked for concurrent edits, everything is rolled back on failure, and the setup lock prevents two runs at once. Malformed files are never overwritten.
- `config.json` is written with owner-only permissions (POSIX) and is validated against schema v2.
- Session state uses hashed, agent-scoped keys; each timer is claimed only once, and duplicate events are suppressed.
- Transport:
  - the total time budget is 5 s by default (15 s at most)
  - at most 2 retries, and only for transient errors
  - redirects are refused, and authentication failures are not retried
  - UTF-8 titles are encoded per RFC 2047
- `--yes` keeps the existing server, topic and token. In 1.x it switched back to public ntfy.sh.
- `--version` and `--help` start about 25 % faster because command modules are loaded only when needed.

### Fixed (independent review of the 2.0.0 candidate)

- Windows: config, backups and replacements get a private DACL (user, SYSTEM, Administrators); a token is never stored if protection fails.
- Rollback no longer overwrites changes made by someone else during setup; Codex `notify` backups never replace a newer value; uninstall keeps the runtime while any hook remains.
- OpenCode: one plugin file works with V2 and with V1 (verified live on 1.3.17 and 1.19.6).
- Agent config-dir variables are honoured (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME`, `PI_CODING_AGENT_DIR`); setup tells Codex users to trust the hooks in `/hooks`.
- Distinct approvals in one turn are no longer deduplicated away; a repeated short completion stays filtered; state is pruned on every event; HTTP-date `Retry-After` is honoured; no sleep after the final failed attempt.
- Docker: replacement is staged and restored on failure; remote Docker contexts are refused.
- `--export` leaves out the topic and endpoint unless `--include-secrets`.
- Endpoints with a query string or fragment are rejected.
- Release workflow: valid YAML, actionlint in CI, publishes one verified tarball with re-runnable gates.

### Fixed (external qualification, 2026-12-10)

- 🔧 Fix (Docker qualification): induce replacement startup failure with a missing executable in the real pinned image, keeping the loopback-only bind. Assert parking, nonzero Docker exit, failed-container removal, original identity/health/authentication/cache restoration and cleanup.

- 🔧 Fix (targeted requalification): release rehearsal no longer needs Bash/WSL; validates Git status and refs, npm pack formats and subprocess results, uses isolated caches, and tests failure exit status from a parent process.
- 🔧 Fix (security mitigation): managed ntfy now binds only to `127.0.0.1` and refuses LAN/public binds before Docker commands while upstream dependency CVEs remain unresolved. Existing containers are not automatically migrated. The repository owner approved the restricted residual risk on December 11, 2026; all documented security restrictions remain mandatory.
- Correct compatibility evidence: owner-verified Claude/Codex completion and public iPhone delivery; Windows-only OpenCode stub qualification; other five agents lack live lifecycle qualification. Document best-effort OpenCode process-tree escape limits.

- OpenCode: notification delivery is improved using a detached Node sender. Delivery remains best effort: process-tree termination can win the startup race, and the HTTP delivery budget applies once the sender runs. Run setup again to update an installed plugin.

- Setup: Ctrl+C at a prompt now cancels setup (exit 130) with nothing written. Before, the prompt fell back to its default and setup wrote hooks for a run the user had cancelled.
- Docker: replacing a container on the same port no longer fails on Docker Desktop, which frees the old port up to a second after `docker stop`. Rollback waits the same way before it restarts the previous container.
- Docker: volumes are named after the container (`<name>-cache`, `<name>-auth`), so a second container never mounts another one's data. The default name keeps the 1.x volume names.
- OpenCode V2 (2.4.5, 2.5.0): Start, Done and Error follow `session.execution.started|succeeded|failed`. Live runs showed these versions never emit `session.status` or `session.idle`, so *Task finished* was never sent.
- OpenCode V1: a failed turn sends one *Stopped with an error* alert, not that alert followed by *Task finished*.
- OpenCode: in detailed mode, permission alerts name the requested permission (for example `bash` or `shell`), never the command.
- Release: `release-check.mjs` reads the npm 12 output formats of `npm pack --json` and `npm view --json`. With npm 12 the verify step failed, and re-running an already published release was refused as "different contents".

### Security

- Docker is never installed with `curl | sh` or `sudo`, and containers that cli-ping did not create are never removed.
- A stored access token is never sent to a different server, whether the change comes from setup, import or doctor.
- Diagnostics (`status.json`, `--doctor`, `--status`) never contain the topic, the token or message text.

## [1.1.0] — 2026-12-07

### Added

- `src/docker.mjs`: Docker detection, installation (winget/choco, brew, `get.docker.com`), daemon start, port validation, and the `cli-ping-ntfy` container on a chosen port (default `8085`).
- Self-hosted wizard option *Local Docker container*.
- `test/docker.test.mjs`.

## [1.0.3] — 2026-12-07

### Changed

- Split the CLI into per-agent adapter modules (`src/adapters/*.mjs`) and a runner template (`src/runner.mjs`), with `--json-stdout` for Gemini, Copilot and Cursor hooks.
- Wizard: numbered multi-select toggle list (`a`, `all`, `none`, comma-separated indices).
- Added a GitHub Actions CI matrix (Ubuntu, Windows, macOS × Node 18, 20, 22).

## [1.0.2] — 2026-12-07

### Changed

- Documentation and LICENSE updates (MIT copyright: Yash Gedia), and the repository URL `https://github.com/Yash19815/cli-ping`.

## [1.0.1] — 2026-12-07

### Changed

- Version bump only.

## 1.0.0 — 2026-12-07 (untagged)

### Added

- First release: a zero-dependency ESM CLI (`npx cli-ping`) with the following:
  - a setup wizard
  - support for 8 agents
  - public and self-hosted ntfy
  - a duration filter
  - `--status`, `--test`, `--uninstall`, `--yes`, `--help` and `--version`
  - TOML merging for Codex `notify`, with backup and restore of the user's own value

> **Correction (2026-12-08):** an earlier version of this file listed the adapter refactor under 1.0.2 and omitted 1.0.1 and 1.0.3. The entries above follow the git tags.

[2.0.0]: https://github.com/Yash19815/cli-ping/compare/v1.1.0...v2.0.0
[1.1.0]: https://github.com/Yash19815/cli-ping/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/Yash19815/cli-ping/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/Yash19815/cli-ping/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/Yash19815/cli-ping/tree/v1.0.1
