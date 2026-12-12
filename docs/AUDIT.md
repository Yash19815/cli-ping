# cli-ping — Baseline Audit (Phase 0)

**Historical baseline:** December 7, 2026, commit `6b9c973`. Versions, findings and repository state below apply to that snapshot. For the later recorded disposition, see [targeted remediation](TARGETED_REMEDIATION.md).

Audit date: 2026-12-07. Auditor: Claude Code session, working on branch `feat/production-readiness`.

Everything in this document was checked against the source at the baseline commit. Findings that earlier reviews suggested, but that the code does not show, are not listed.

## 1. Baseline

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Item | Value |
| :--- | :--- |
| Baseline commit | `6b9c9733276dfa935fb756698502b8c2f115b9c4` (`main`) |
| Package version in repo | `1.1.0` |
| Latest version on npm | `1.0.3` (`1.1.0` was tagged in git but never published) |
| npm versions published | `0.0.0-stage`, `1.0.0`, `1.0.1`, `1.0.2`, `1.0.3` (all on 2026-12-07) |
| Git tags | `v1.0.1`, `v1.0.2`, `v1.0.3`, `v1.1.0` |
| GitHub releases | None |
| GitHub repo | `Yash19815/cli-ping` (local `origin` still points at the old name `cli-signal.git`; GitHub redirects) |
| GitHub metadata | No description, no topics, Discussions off, 2 stars, 0 forks |
| Runtime dependencies | 0 |
| Dev dependencies | 0 |
| Node engines | `>=18.0.0` |
| Test runner | `node --test` (built in) |
| Tests | 26 passing, 0 failing (Node 26.2.0, Windows 11) |
| Coverage (`--experimental-test-coverage`) | 86.41 % lines, 75.22 % branches, 87.01 % functions |
| `npm pack` | 22 files, 32.3 kB packed, 111.8 kB unpacked |

**Coverage caveat.** `src/runner.mjs` reports 100 % line coverage, but the hook runner (the code that runs on every agent event) lives inside a template string. Node's coverage cannot see inside it, so the most important runtime code had no measured coverage.

### Baseline performance

Measured with `scripts/bench.mjs` (median of 15 runs, Windows 11, Node 26.2.0, local HTTP sink on 127.0.0.1):

| Measurement | Median |
| :--- | ---: |
| `cli-ping --version` | 76.7 ms |
| `cli-ping --help` | 77.8 ms |
| Hook `Start` event (no network) | 61.1 ms |
| Hook `Done` event, local sink | 101.0 ms |
| Hook `Done` event, connection refused | 85.3 ms |
| Hook `Done` event, unreachable host | up to 8 s (fixed `AbortSignal.timeout(8000)`) |
| `~/.cli-ping` size after a run | 7.4 kB |

</details>

## 2. Architecture (as found)

<details markdown="1">
<summary>Commands, examples, and supporting notes</summary>

```
bin/cli-ping.mjs        Wizard, --status, --test, --uninstall, --help, --version
src/runner.mjs          RUNNER_TEMPLATE string -> written to ~/.cli-ping/notify.mjs
src/ntfy.mjs            Topic generation, URL normalisation, LAN IP detection, sendPush()
src/docker.mjs          Docker detect/install/start, ntfy container start
src/toml.mjs            Codex config.toml notify merge/unmerge
src/ui.mjs              Colours, prompts, multi-select
src/adapters/*.mjs      One adapter per agent (8) + shared JSON hook merger
setup-ai-ntfy.ps1       Legacy Windows-only setup (not in npm package)
update-package.ps1      Local publish helper (not in npm package)
```

Flow: the wizard writes `~/.cli-ping/notify.mjs` and `~/.cli-ping/config.json`, then merges hook entries into each agent's config. Agents call `node ~/.cli-ping/notify.mjs --agent <name> --event Start|Done|Input`. The runner keeps a per-session timer file, applies a minimum-duration filter to `Done`, and POSTs to ntfy with `fetch()`.

### Supported functionality to preserve

- `npx cli-ping` interactive wizard; `--yes`, `--status`, `--test`, `--uninstall`, `--help`, `--version`, and the positional aliases `status`, `test`, `uninstall`.
- Public `ntfy.sh` and self-hosted ntfy, optional bearer token.
- `<prefix>-<16 hex>` topic generation, `=exact-topic` for self-hosted servers.
- Minimum-duration filter, with input/permission alerts always immediate.
- Non-destructive merges that keep unrelated hooks and settings, idempotent reinstall, clean uninstall.
- Codex `notify` backup/restore of a user's own `notify` line.
- UTF-8 BOM and CRLF tolerance.
- `--json-stdout` for agents that require JSON on stdout.
- LAN IPv4 auto-detection.
- `CLI_PING_HOME` override (used by tests).
- Exported adapter API (`package.json` `exports: "."`).
- Zero dependencies, Node 18+.

</details>

## 3. Upstream agent review (summary)

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

Full detail with sources is in [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md). Results that affect the audit:

| Agent | Baseline registration | Upstream finding |
| :--- | :--- | :--- |
| Claude Code | `UserPromptSubmit`, `Stop`, `Notification` (no matcher) | `Notification` without a matcher also fires for `idle_prompt` (about 60 s after every finished turn), `auth_success`, `elicitation_complete`, quota and plugin notices. `StopFailure` exists for API errors. `UserPromptSubmit` plain stdout is added to the model context. |
| Codex CLI | top-level `notify` (Done only) | Codex now has lifecycle hooks (`UserPromptSubmit`, `Stop`, `PermissionRequest`) in `~/.codex/hooks.json`, enabled by default. `Stop` requires JSON on stdout. |
| Gemini CLI | `BeforeAgent`, `AfterAgent`, `Notification` | Matches docs. Hook `timeout` is in milliseconds. stdout must be JSON only. |
| Copilot CLI | `userPromptSubmitted`, `sessionEnd` | `sessionEnd` fires only when the session terminates, not per turn. `agentStop` is the per-turn event. `notification` (with `permission_prompt`) and `errorOccurred` exist. |
| Cursor | `beforeSubmitPrompt`, `stop` | `stop` carries `status` (`completed`/`aborted`/`error`). Session ID is `conversation_id`. Docs do not state whether hooks run in the Cursor CLI. |
| Qoder CLI | `UserPromptSubmit`, `Stop`, `Notification` | Same shape as Claude Code. English docs cover the IDE; the CLI shares the config files. |
| OpenCode | V1 function plugin in `~/.config/opencode/plugins/` | Current docs describe a V2 plugin API and say older V1 releases used function exports. Compatibility of the V1 form with current releases is not confirmed. |
| Pi | extension with `agent_start`, `agent_settled` | `agent_start` can fire more than once per prompt (retries). `ui_prompt_start` signals a user prompt. |

</details>

## 4. Findings

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

Severity: **P0** critical, **P1** high, **P2** medium, **P3** optional.

### P0 — critical

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| F-01 | **Model output is sent to ntfy by default.** `extractMessage()` forwards `last_assistant_message`, `last-assistant-message`, `prompt_response`, `message` and `summary` (up to 240 chars) as the notification body. On the default public `ntfy.sh` server, anyone who knows or guesses the topic can read it, and the text can contain source code, file paths or secrets. There is no opt-out and no redaction. | `src/runner.mjs` `extractMessage`; Claude `Stop`, Codex `notify`, Gemini `AfterAgent` payloads all carry the assistant text. |

### P1 — high

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| F-02 | Linux Docker install runs `curl -fsSL https://get.docker.com \| sh` (an unreviewed remote script with root privileges) or `sudo apt-get install`. The confirm prompt defaults to **Yes**. | `src/docker.mjs` `getDockerInstallPlan` |
| F-03 | `tryStartDockerDaemon` runs `sudo systemctl start docker` (Linux) and launches Docker Desktop without asking. | `src/docker.mjs` |
| F-04 | `docker rm -f cli-ping-ntfy` runs unconditionally. Any container with that name is deleted, even one cli-ping did not create. Containers carry no ownership label. | `pullAndStartNtfyContainer` |
| F-05 | The legacy `setup-ai-ntfy.ps1` runs `docker rm -f ntfy`, which deletes **any** container named `ntfy`, rewrites `settings.json` with `ConvertTo-Json -Depth 10`, and removes/re-adds a firewall rule. It duplicates the Node CLI with weaker safety. | `setup-ai-ntfy.ps1` lines 148–170, 320 |
| F-06 | Writes to user config files are not atomic and are not backed up. A crash or full disk during `writeFileSync` can leave `~/.claude/settings.json` (and others) truncated. | `writeJsonPretty`, codex/opencode/pi `install` |
| F-07 | Setup is not transactional. Runner and config are written first; if an adapter then fails (for example malformed JSON), setup reports success and leaves a partial install. | `runWizard` step 5 |
| F-08 | `~/.cli-ping/config.json` holds the ntfy access token with default permissions (`0644` on POSIX, world-readable). | `saveConfig` |
| F-09 | Claude Code `Notification` hook has no matcher, so it alerts on `idle_prompt` (a duplicate "needs input" about a minute after every completed task), `auth_success`, `elicitation_complete`, quota and plugin notices. | `src/adapters/claude.mjs` |
| F-10 | Copilot CLI completion uses `sessionEnd`, which fires only when the user quits the session. Per-turn completion never notifies. | `src/adapters/copilot.mjs` |
| F-11 | The Docker container publishes port `<port>:80` on all interfaces with no access control, and sets `NTFY_UPSTREAM_BASE_URL=https://ntfy.sh` without telling the user (poll requests reach ntfy.sh). The image is the unpinned `latest` tag. | `pullAndStartNtfyContainer` |

### P2 — medium

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| F-12 | Session key collisions: `sanitizeKey` maps distinct IDs to one file (`a/b` and `a_b`), and keys are not namespaced by agent, so two agents with the same session ID share a timer. Sessions without an ID share `<agent>_default`. OpenCode and Pi fall back to the constants `"opencode"`/`"pi"`. | runner `sanitizeKey`; plugin sources |
| F-13 | No duplicate suppression. Two `Done` events for one session (for example a Claude `Stop` re-fired after another hook blocked it) both notify. | runner `notifyEvent` |
| F-14 | Hook network timeout is a fixed 8 s, no retry on 429/5xx, and failures are discarded with no diagnostic trail. | runner |
| F-15 | `fetch()` follows redirects by default; the bearer token is attached to the first request only by spec, but redirects to other hosts are still followed silently. | runner, `sendPush` |
| F-16 | Cursor `stop` status is ignored (an aborted turn notifies as "finished"), and `conversation_id` is not used as the session ID, so all Cursor sessions share one timer. | runner, `cursor.mjs` |
| F-17 | Codex only supports completion; duration filtering and approval alerts are impossible through `notify`, although Codex now has native hooks. | `codex.mjs` |
| F-18 | The hook runner is a template string, so it cannot be linted, statically scanned or covered. | `src/runner.mjs` |
| F-19 | `--status` and `--test` print the full secret topic and endpoint. | `runStatus`, `runTest` |
| F-20 | CI: actions are tag-pinned, not SHA-pinned; no `permissions:` block; no concurrency cancellation; tests Node 18 (EOL) but not 24/26. | `.github/workflows/ci.yml` |
| F-21 | Releases are published from a developer machine with `update-package.ps1` (OTP on the command line, no provenance). | `update-package.ps1` |
| F-22 | No SECURITY.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md, issue templates or Dependabot. | repo tree |
| F-23 | OpenCode plugin targets the V1 function-plugin API; current upstream docs describe V2. | `opencode.mjs` |

### P3 — optional

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| F-24 | Hook commands quote the runner path with `"…"`; a home path that contains `"` would break the command. | `buildHookCommand` |
| F-25 | Stdin read gives up after 250 ms; a slow writer loses the payload (and the session ID). | runner `readStdinSafe` |
| F-26 | Pi `agent_start` can fire several times per prompt, resetting the timer. No input event is registered although `ui_prompt_start` exists. | `pi.mjs` |
| F-27 | `CHANGELOG.md` has no `v1.0.3` entry; git `origin` URL still uses the old repository name. | repo |
| F-28 | No `--doctor`, `--dry-run`, export/import, quiet hours, per-agent settings or history. | feature gap |

### Checked and not defective

- JSON mergers refuse malformed JSON and never overwrite it (good).
- Uninstall preserves unrelated hooks and settings; reinstall is idempotent (tests cover this).
- The runner swallows all errors and exits 0, so a notification failure cannot fail the parent agent (verified by reading `main()`).
- `--yes` mode never installs Docker or starts containers (server step is skipped).
- No `postinstall` or other npm lifecycle scripts.
- Colour output honours `NO_COLOR`, `TERM=dumb` and non-TTY output.
- `npm pack` contents contain no secrets or test files.

</details>

## 5. Legacy PowerShell script

`setup-ai-ntfy.ps1` predates the Node CLI and supports only Claude Code and Codex. It writes a second runner at `%USERPROFILE%\.ai-hooks\notify-ntfy.ps1`, so running both tools produces two sets of hooks. It deletes any container named `ntfy` (F-05) and changes firewall rules. It is not shipped on npm. Recommendation: remove it from the repository (it stays in git history) and point users to `npx cli-ping`.

## 6. Comparable tools

These were found by web search on 2026-12-07. Stars, licences and maintenance status were **not** verified.

| Project | Scope (from its own description) |
| :--- | :--- |
| `claude-code-ntfy-notification-hook` (PyPI) | Claude Code `Notification` events to ntfy |
| `coa00/claude-push` | Claude Code `PermissionRequest` with approve/deny buttons on the phone |
| `claude-ntfy-hook` | Single-file Claude Code hook to ntfy |
| `DevinoSolutions/ai-agent-notifier` | Claude Code, Codex, Gemini CLI, Cursor; desktop toast and ntfy |
| `anotifier` (npm) | Multi-agent notifier |
| `zpoint/code-notify` | Claude Code, Codex, Gemini CLI hooks |
| `ccnotify` | Claude Code Stop hooks to Discord, ntfy, macOS |

cli-ping's distinguishing points are factual design choices, not claims of superiority: a single `npx` command for eight agents, zero npm dependencies, a Node-only runner (no Python/jq), and self-hosted ntfy with Docker. Approve/deny from the phone (offered by `claude-push`) is **not** a cli-ping feature.

## 7. Known limitations at baseline

- Session isolation depends on the agent sending a session ID.
- iOS instant delivery for self-hosted servers needs an upstream relay (`ntfy.sh`).
- Physical Android/iOS delivery has never been verified by automated tests.
- None of the eight agents is installed in CI; adapter tests use fixtures.
