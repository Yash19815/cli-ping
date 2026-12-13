# Agent compatibility

| Evidence | Scope |
|---|---|
| Owner observations | Claude and Codex completion, Codex hook trust, public ntfy.sh iPhone delivery |
| OpenCode live runs | Windows, local stub model, four recorded versions (1.3.17 re-run for 2.0.1); best-effort delivery |
| Claude Code live runs (2.0.1) | Windows, Claude Code 2.1.346, local stub model: completion and background-wait lifecycle |
| Other six integrations | Synthetic hook-command runs (five) or mock coverage (Pi), without live lifecycle qualification |

**Do not infer support from detection.** Permission delivery, fresh-install coverage and self-hosted iPhone delivery have separate limits below.

## v2.0.1 qualification matrix

Recorded 2026-12-13 on Windows 11 (10.0.26300), Node v26.2.0, candidate branch `fix/v2.0.1-live-issues`. Evidence levels, from strongest to weakest:

| Level | Meaning |
|---|---|
| **Live (stub model)** | The real agent binary ran with hooks installed by setup, and only the model was a local deterministic stub. No account, no quota. |
| **Owner-observed** | Seen by the owner on their own installation (2026-12-11), not a fresh install. |
| **Synthetic** | `scripts/qualify/agents-synthetic.mjs`: real setup in a scratch home with a pre-existing user hook. The exact installed hook commands run through a shell with the documented payloads, against a local ntfy sink. Then re-install, uninstall and preservation checks. The agent binary is **not** run. |
| **Spec / Source / Mock** | As defined under [Verification levels](#verification-levels). |

| Agent | Version tested | Config and schema | Install / re-install / uninstall, user hooks kept | Done | Permission / question | Error | Session identity | Level reached | Gaps |
|---|---|---|---|---|---|---|---|---|---|
| Claude Code | 2.1.346 | `~/.claude/settings.json`, nested hooks | Synthetic 24/24 | Live (stub): exactly one alert per logical task, sent with the final `Stop` and timed from the first prompt, in the `plain`, `single`, `long` (20 s), `sequential` and `parallel` scenarios. `persistent`: no *Done* while the server runs (strict policy). The legacy path reproduces #10 (2 alerts). Setup registered `Interrupt` for 2.1.346, with no unknown-hook warning; each turn, automatic wake-ups included, carried its own `prompt_id`. `Interrupt` delivery is live-verified through an Agent SDK interrupt (`scripts/qualify/claude-live-interrupt.mjs`, stream-json input) and, once, through terminal Esc in an isolated pseudo-console (`via: terminal`; [V2.0.1_INVESTIGATION.md](V2.0.1_INVESTIGATION.md#round-3-self-review-and-remediation)): the hook fires with the running turn's `prompt_id` and no `Stop` follows; a background build started earlier keeps running, wakes Claude, and its single *Done* reports the whole task (8/8 checks; `d676631` reported only the wake turn). | Synthetic; Live not possible in `-p` mode | Synthetic (`StopFailure`) | Live: `session_id` stable across the automatic wake-up turns; `prompt_id` new per turn | **Live (stub model)** for completion and background waits | Permission prompt and real-model runs: [manual](MANUAL_QUALIFICATION.md#1-claude-code-background-waits-10-needs-claude-model-quota) |
| OpenAI Codex CLI | 0.172.0 installed; not run | `~/.codex/hooks.json`, nested | Synthetic 20/20 | Synthetic; Owner-observed (2.0.0) | Synthetic (`PermissionRequest`) | — | Synthetic | Synthetic, Owner-observed | Live run needs a model provider stub or quota |
| Gemini CLI | not installed | `~/.gemini/settings.json`, nested, ms timeouts | Synthetic 20/20 | Synthetic | Synthetic (`ToolPermission`) | — | Synthetic | Synthetic, Spec | Live: manual |
| GitHub Copilot CLI | not installed | `~/.copilot/hooks/cli-ping.json`, flat `bash`/`powershell` | Synthetic 21/21 (file owned by cli-ping) | Synthetic | Synthetic | Synthetic (non-recoverable) | Synthetic (`sessionId`) | Synthetic, Spec | Live: manual |
| Cursor (desktop agent; CLI unconfirmed) | not installed | `~/.cursor/hooks.json`, `version: 1` | Synthetic 24/24 | Synthetic (`completed`; `aborted` ignored) | — | Synthetic (`status: error`) | Synthetic (`conversation_id`) | Synthetic, Spec (desktop docs) | CLI support unconfirmed with contrary evidence; `grok` duplicate risk ([#3](V2.0.1_INVESTIGATION.md#3-cursor-cli-hooks)) |
| Qoder CLI | not installed | `~/.qoder/settings.json`, nested | Synthetic 20/20 | Synthetic | Synthetic | — | Synthetic | Synthetic, Spec | Live: manual |
| OpenCode | 1.3.17 (V1) | managed plugin file | Live 14/14 | Live | Live (permission) | Live | Live (`sessionID`) | **Live (stub model)** | One earlier run under heavy parallel load gave 13/14 (endpoint-down turn 31.2 s against a 30 s bound); alone it was 27.6 s, 14/14. V2 builds not re-run (unchanged since 2.0.0, 14/14 on 2026-12-11) |
| Pi Coding Agent | not installed | managed extension file | Mock (`test/adapters.test.mjs`) | Mock | Mock | — | Mock | Mock, Source | Not covered by the command-hook script; live: manual |

**Live-qualified, counting only real agent binaries in this release cycle: 2 of 8** (Claude Code and OpenCode, both with a stub model on Windows). The remaining six have Synthetic or Mock evidence only and are **not** marked live. Privacy: every synthetic and live run used loopback sinks. In the Claude live runs (`privacy: standard`), every alert body was only *Task finished after N s*. The OpenCode run checks privacy and redaction itself. The live report redacts `cwd` and transcript paths.

<details markdown="1">
<summary>Background, original context, and recorded status</summary>

> **Live results 2026-12-10** ([EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md)).
>
> OpenCode is **LIVE PASS (stub model)** on V1 1.3.17 and 1.19.6 and on V2 2.4.5 and 2.5.0:
> - **V2** runs a turn as `session.execution.started` … `succeeded|failed` and emits no `session.status` or `session.idle`. The plugin follows the execution events.
> - **V1** ends a failed turn with `session.error` followed by two `session.idle` events, and cli-ping sends one alert for it.
> - **V1 1.3.17** also loads the plugin, so the source-based minimum of 1.18.29 below is conservative.
> - **`opencode run`** exits without waiting for plugins, and V2 kills its process tree. Since `737c8b1`, cli-ping uses a short-lived detached Node sender; live 14/14 on all four builds (2026-12-11, Windows only, local stub model). Delivery is best effort and bounded: if process-tree termination occurs before the sender starts and re-spawns, delivery can be lost. Run setup again to update an installed plugin.
>
> Owner-verified on the existing installation: Claude Code completion, Codex completion and hook trust prompt, and physical iPhone delivery through public ntfy.sh. These are not independent fresh-install tests. Permission-request delivery and self-hosted iPhone delivery remain unconfirmed. Gemini and Copilot are detected, but neither has live lifecycle evidence. Cursor, Qoder and Pi also lack live lifecycle qualification.

The hook registrations below were checked against upstream documentation on **2026-12-07**; OpenCode, Codex, Pi and the config-dir overrides were rechecked against upstream source and docs on **2026-12-09** during the independent-audit remediation ([AUDIT_REMEDIATION.md](AUDIT_REMEDIATION.md)). Agents change their hook APIs often. If an agent behaves differently from this table, please open an issue that includes the agent version.

</details>

## Verification levels

| Level | Meaning |
|---|---|
| **Source** | Checked against the agent's published source at a named version (loader, event schema or path resolution). |
| **Spec** | Event names, file format and payload fields match the cited upstream documentation. |
| **Mock-tested** | Install, idempotent re-install, preservation of unrelated config, uninstall and the runtime's handling of the documented payload are covered by automated tests (`test/adapters.test.mjs`, `test/compat.test.mjs`, `test/security.test.mjs`, `test/opencode.test.mjs`, `test/agent-dirs.test.mjs`). The real agent was not started. |
| **Live** | Confirmed against a running agent build by a maintainer or contributor. Record the version in the table. |

Live evidence covers the owner observations above and implementation-side Windows OpenCode stub-model runs. Other capabilities in this table describe registered hooks and mock coverage, not live certification. `docs/RELEASE_CHECKLIST.md` contains a manual check per agent.

## Capability matrix

<details markdown="1">
<summary>Complete event and evidence matrix</summary>

✓ = supported and wired · — = the agent offers no suitable event · ◐ = partial, see notes

| Agent | Start | Done | Input / question | Permission | Error | Session ID | Duration filter | Level |
|---|---|---|---|---|---|---|---|---|
| Claude Code | ✓ `UserPromptSubmit` | ✓ `Stop` | ✓ `Notification` (`elicitation_*`, `agent_needs_input`) | ✓ `Notification` (`permission_prompt`) | ✓ `StopFailure` | ✓ `session_id` | ✓ | Spec, Mock-tested |
| OpenAI Codex CLI | ✓ `UserPromptSubmit` | ✓ `Stop` | — | ✓ `PermissionRequest` | — | ✓ `session_id` | ✓ | Spec, Mock-tested; hooks need trust in `/hooks` |
| Gemini CLI | ✓ `BeforeAgent` | ✓ `AfterAgent` | ◐ `Notification` | ✓ `Notification` (`ToolPermission`) | — | ✓ `session_id` | ✓ | Spec, Mock-tested |
| GitHub Copilot CLI | ✓ `userPromptSubmitted` | ✓ `agentStop` | ✓ `notification` (`elicitation_dialog`) | ✓ `notification` (`permission_prompt`) | ✓ `errorOccurred` (non-recoverable only) | ✓ `sessionId` | ✓ | Spec, Mock-tested |
| Cursor (desktop agent; CLI unconfirmed) | ◐ `beforeSubmitPrompt` (unconfirmed for the CLI) | ◐ `stop` (`completed`; unconfirmed for the CLI) | — | — | ◐ `stop` (`status: error`) | ✓ `conversation_id` | ✓ | Spec (desktop Agents Window docs, 2026-12-13), Mock-tested; CLI not verified, see #3 |
| Qoder CLI | ✓ `UserPromptSubmit` | ✓ `Stop` | ✓ `Notification` | ✓ `Notification` | — | ✓ `session_id` | ✓ | Spec, Mock-tested |
| OpenCode V2 (2.4.5, 2.5.0) | ✓ `session.execution.started` | ✓ `session.execution.succeeded` | — | ✓ `permission.asked` | ✓ `session.execution.failed` | ✓ `sessionID` | ✓ | Live 14/14 each, Windows stub model; Mock-tested |
| OpenCode V1 (1.3.17, 1.19.6 tested) | ✓ user `message.updated` / `session.status` busy | ✓ `session.idle` | — | ✓ `permission.asked` / pending `permission.updated` | ✓ `session.error` | ✓ `sessionID` | ✓ | Live 14/14 each, Windows stub model; Mock-tested |
| Pi Coding Agent | ✓ `agent_start` | ✓ `agent_settled` | ✓ `ui_prompt_start` | ✓ `ui_prompt_start` | — | ✓ `getSessionId()` | ✓ | Spec, Source (extension dir), Mock-tested |
| Any other CLI | ✓ `cli-ping notify --event start` | ✓ `done` | ✓ `input` | ✓ `input` | ✓ `error` | optional `--session` | ✓ with `--session` | Mock-tested ([INTEGRATIONS.md](INTEGRATIONS.md)) |

**Timing.** The runtime bounds each HTTP attempt by `timeoutMs` (5 s by default, at most 15 s) with at most 2 retries, and never sleeps after the final attempt. The hook always exits `0`. How the agent schedules the hook differs:

| Agent | Hook timeout cli-ping sets | Notes |
|---|---|---|
| Claude Code, Codex | `timeout: 20` (s) | command hook, run synchronously by the agent |
| Gemini CLI | `timeout: 20000` (ms) | command hook |
| Copilot CLI | `timeoutSec: 20` | command hook |
| Cursor CLI, Qoder CLI | none (agent default) | the format has no per-hook timeout field cli-ping sets; the runtime's own budget applies |
| OpenCode | none | Start stays in-process; other events use a short-lived Node sender with the runtime delivery budget, plus process startup/scheduling time |
| Pi | none | in-process extension awaits the runtime |

Claude Code offers `async: true`, but async hooks are killed in non-interactive (`-p`) mode, so cli-ping does not use it. Whether an agent delivers its own notification events synchronously is up to the agent.

**Model-context pollution.** Claude Code, Codex and Qoder append plain stdout from `UserPromptSubmit` to the model context, so the runtime never writes to stdout. Agents that require JSON on stdout (Codex, Gemini, Copilot and Cursor) get the flag `--json-stdout`, and the runtime prints exactly `{}`.

</details>

## Per-agent notes

<details markdown="1">
<summary>Agent-specific events, paths, source links, and limitations</summary>

### Claude Code — <https://code.claude.com/docs/en/hooks>

- The file is `$CLAUDE_CONFIG_DIR/settings.json`, by default `~/.claude/settings.json` (the variable is used as given; `~` is not expanded). cli-ping merges a `hooks` entry with `timeout: 20` and leaves the other keys and hooks untouched.
- The `Notification` matcher is `permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`. Other notification types are excluded for these reasons:
  - `idle_prompt` fires about 60 s after every finished turn and would duplicate *Done*.
  - The `auth_*`, `quota_*`, `agent_completed` and `plugin_notification` types do not need you.
- `PermissionRequest` is **not** registered. It fires immediately, and `Notification(permission_prompt)` fires about 6 s later only if the prompt is still open. Registering both would send two alerts.
- Subagent events (`SubagentStop`) are not registered. `Stop` fires once per main-agent turn.
- `StopFailure` (API error, rate limit) becomes *Error*, with the error type as a subtype.
- **Background waits (2.0.1, issue #10).** Claude Code ends its turn while background tasks run and starts a new turn by itself when they finish. Its `Stop` input lists them in `background_tasks`; upstream documents a non-empty array as "paused waiting for background work to wake it back up".
  - *Done* is sent only on affirmative evidence: a `Stop` whose `background_tasks` is present and empty (and that lists no one-shot `session_crons` wakeup). A `Stop` that lists anything (running, finished, failed or cancelled tasks, even malformed entries) is held. Nothing is sent, and the task keeps its original start across every later turn until that final `Stop`, which reports the whole duration. `minSeconds` applies to that whole duration.
  - Nothing is inferred from elapsed time or from unchanged task ids, and there is no timeout or background sender. The metadata cannot tell a long build from a server: both are a running `shell` task. So a dev server or watcher left running holds *Done* until a `Stop` reports it gone (for example after "stop the dev server"). Such a session gets no *Done* in the meantime. `waitForBackgroundTasks: false` restores one *Done* per stop.
  - Permission, question and `StopFailure` alerts are never held. A `StopFailure` ends only its turn and reports that turn's duration; background work keeps the hold, so the build's later *Done* still reports the whole task. Recurring `session_crons` (such as a weekday schedule) do not hold.
  - `SessionEnd` (exit, `/clear`, `/resume`) discards a held task and the running turn without an alert, so a resumed or restarted session starts fresh. A `Stop` or `StopFailure` arriving after `SessionEnd`, with nothing started since, is ignored. A `SessionEnd` whose `prompt_id` names an earlier turn of the session (one that started before the latest) is late: it changes nothing (hold, running turn and session alike). Any other `SessionEnd` is applied, including one without a `prompt_id` and one whose id no prompt carried: live, `/exit` is a local command and its `SessionEnd` carries a fresh id. Existing installs need `npx cli-ping` once to add the hook; without it only that cleanup is missing.
  - `Interrupt` (Esc ends a turn and no `Stop` follows) ends only that turn, without an alert. Live, a background shell keeps running after an interrupt and wakes Claude later, so an established hold keeps its original start and the next `Stop`'s `background_tasks` decides. A late `Stop` of the interrupted turn is ignored. The `Interrupt` input has no background metadata, so a turn interrupted before its first `Stop` leaves nothing to hold: if it had started background work, that work's wake is timed from the wake-up. It exists from Claude Code 2.1.335, and older versions warn about unknown hook events on every start. So setup reads the installed version (`claude --version`, or an npm shim's `package.json`) and registers it only from 2.1.335. When the version is unknown (for example `claude` not on `PATH`), it is not registered; set `CLI_PING_CLAUDE_VERSION` before setup to override. After upgrading Claude Code, re-run `npx cli-ping`.
  - `prompt_id` (new for every turn, automatic wake-ups included) ties `Stop`, `Interrupt` and `SessionEnd` to their turn. It identifies a turn, not a background task: a hold spans turns. An event is late only when its `prompt_id` names an earlier turn of the session; a late event never ends or cancels newer work. Every `prompt_id` of the session is kept (one short line per prompt, expiring with the session's state after a day without events), so a turn seen long ago stays known. Ids are unordered, so an id no prompt carried is not older: live, `/exit` gives `SessionEnd` a fresh id, and a message queued with Ctrl+Enter submits with the interrupted turn's id and stops with a new one.
  - Each hook process changes a session's state only while it owns a per-session lock file. A live owner past 5 s means a state-changing event is skipped (`state_busy` in history), never applied unlocked. Permission and failure alerts change no state and are still delivered, timed from a read-only look at the same files, so a redelivery is still a duplicate; a late failure of an earlier turn is ignored there too. A lock whose owner process is gone is recovered at once; age never takes a live owner's lock, so a paused hook cannot be overtaken. A crashed hook whose pid another live process reuses keeps the lock until that process exits; meanwhile state changes for that session are skipped and permission and failure alerts still go out. Without a usable state folder, alerts go out untimed, as in v2.0.0.
  - Missing, `null` or non-array metadata is unknown, not "finished": it keeps an established hold. A session that never held (older builds without the field) keeps the v2.0.0 behaviour.
  - Limits: background work stopped without any event (killed by hand, or ended by a Ctrl+Enter queued-message interrupt, which fires no `Interrupt`) followed by an unrelated prompt looks exactly like an automatic continuation, so the next final `Stop` reports the whole span (an inflated duration, never a lost or premature *Done*). An automatic wake differs from a typed prompt only in its text, which cli-ping does not classify. A prompt typed while background work runs continues the held task. How a finished task whose result is still queued appears is undocumented. Live stub runs only ever showed it listed or already processed. State older than 24 h is discarded, so a hold idle longer than that reports a shorter duration. Evidence: [V2.0.1_INVESTIGATION.md](V2.0.1_INVESTIGATION.md).

### OpenAI Codex CLI — <https://learn.chatgpt.com/docs/hooks> (redirected from developers.openai.com/codex)

- The file is `$CODEX_HOME/hooks.json`, by default `~/.codex/hooks.json` (same nested format as Claude). Lifecycle hooks are enabled by default.
- **Trust.** Codex skips new or changed hooks until you review and trust them in `/hooks`. Setup prints this step; without it no Codex notification arrives. No official minimum Codex version for this hooks format was found, so none is claimed.
- cli-ping 1.x used the top-level `notify` program in `config.toml`. On upgrade, cli-ping removes only its own `notify` line and restores your previous `notify` value if 1.x had backed it up. Other TOML content is untouched.
- Codex has no notification event for questions. A question ends the turn, so it arrives as *Done*.

### Gemini CLI — <https://geminicli.com/docs/hooks/reference/>

- The file is `$GEMINI_CLI_HOME/.gemini/settings.json`, by default `~/.gemini/settings.json`. Hook `timeout` is in milliseconds (cli-ping uses 20000).
- `BeforeAgent` and `AfterAgent` fire once per user turn. `Notification` currently carries `ToolPermission` events.

### GitHub Copilot CLI — <https://docs.github.com/en/copilot/reference/hooks-configuration>

- The file is `$COPILOT_HOME/hooks/cli-ping.json`, by default `~/.copilot/hooks/cli-ping.json` (`{version: 1, hooks: {...}}`), which has both `bash` and `powershell` commands and `timeoutSec: 20`.
- 1.x used `sessionEnd`, which fires only when the CLI exits. 2.0 uses `agentStop` (per turn) and removes the old entry.
- `errorOccurred` with `recoverable: true` is ignored. Notification types `agent_idle`, `agent_completed` and `shell_*completed` are ignored to avoid duplicates.
- All supported agent config directory overrides are honoured by setup, `--status`, `--doctor` and `--uninstall`. `--doctor` reports each agent's effective config directory and whether it came from the default or its override variable. The displayed directory comes from the same adapter resolver used by setup.

### Cursor CLI — <https://cursor.com/docs/agent/hooks> (the page redirected to docs.grok.com during research)

- The file is `~/.cursor/hooks.json` (`{version: 1, hooks: {...}}`).
- **Product change (2026-11-30):** Cursor was renamed **Grok Build**, and `cursor.com/docs` now redirects to `docs.grok.com`. As of 2026-12-13 three surfaces exist, and the evidence differs for each:
  - **Desktop app (Agents Window, formerly the Cursor editor agent):** documents `~/.cursor/hooks.json` with `beforeSubmitPrompt` and `stop`. This adapter matches it. Level: Spec, Mock-tested. Not live-verified.
  - **Legacy `cursor-agent` CLI:** **unconfirmed, with contrary evidence.** A January 2026 community source review found no caller for `stop` or `beforeSubmitPrompt` in the CLI. Later reports describe a Linux-only failure to run `hooks.json` (2026-08) and missing events (2026-06). If the CLI does not fire `stop`, this integration sends nothing for CLI users.
  - **`grok` Terminal UI (the successor CLI):** reads `~/.grok/hooks/*.json` and also, per its docs, `.cursor/hooks.json` and `.claude/settings.json` (<https://docs.grok.com/build/features/hooks>). Not live-verified. **Known risk:** with both the cli-ping Claude and Cursor hooks installed, a `grok` turn may produce two alerts, labelled *Claude Code* and *Cursor CLI*. cli-ping has no `grok` adapter.
- The adapter keeps its id `cursor` and its display name *Cursor CLI* so that existing configs, per-agent settings and notification titles keep working. Setup's reload hint states the CLI caveat. Evidence and sources: [V2.0.1_INVESTIGATION.md](V2.0.1_INVESTIGATION.md#3-cursor-cli-hooks).
- `stop` with `status: aborted` (the user pressed Stop) is ignored, and `status: error` becomes *Error*.
- `beforeSubmitPrompt` receives `{}`. The documentation does not say whether an omitted `continue` defaults to `true`. If prompts are blocked after installation, report it and run `cli-ping --uninstall`.

### Qoder CLI — <https://docs.qoder.com/extensions/hooks.md>, <https://www.alibabacloud.com/help/en/lingma/qodercli-cn/user-guide/hook>

- The file is `~/.qoder/settings.json`, using the Claude-compatible format and events.
- The English documentation mainly covers the IDE. The CLI event list was checked against the Alibaba Cloud CLI guide.

### OpenCode — <https://opencode.ai/docs/plugins/>

- The file is `$XDG_CONFIG_HOME/opencode/plugins/cli-ping.js`, by default `~/.config/opencode/plugins/cli-ping.js`. `OPENCODE_CONFIG_DIR` adds a directory rather than replacing this one, so it is not used. cli-ping writes this file and marks it `Managed by cli-ping`, and it never overwrites a file without that marker.
- The file default-exports one plain object `{ id, setup, server }` with no imports from OpenCode (`Plugin.define` is an identity helper in the reviewed source):
  - **V2**: `setup(ctx)` subscribes to `session.execution.started`, `session.execution.succeeded`, `session.execution.failed` and `permission.asked`, and returns an abort cleanup. Legacy status/step events do not end turns.
  - **V1**: the object entrypoint's `server` loader was source-checked at 1.18.29 and loaded live by 1.3.17 and 1.19.6. Other V1 versions are not certified by these results.
- Both paths have implementation-side Windows live stub-model evidence on the four builds listed above. Linux/macOS live OpenCode remains unverified. The detached sender's escape scheduling window prevents guaranteed delivery.
- The session ID comes from `sessionID`. When no session ID is present, the runtime never merges the events with another session's.

### Pi Coding Agent — <https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/extensions.md>

- The file is `$PI_CODING_AGENT_DIR/extensions/cli-ping.js`, by default `~/.pi/agent/extensions/cli-ping.js` (managed file, as with OpenCode). A leading `~` in the variable is expanded, as Pi itself does.
- `agent_start` can repeat on retries, so it is sent with `preserve_existing` and the first start time is kept. `agent_settled` marks the final end of a turn.

</details>

## Session isolation limits

- Each state key is `agent-id` + `sha256(session id)[:16]`. Two agents that report the same session ID can therefore never collide.
- If an agent sends **no** session ID, all of its concurrent sessions share one timer, so durations can be wrong. Such events are never deduplicated against each other, so none is dropped as a duplicate.
- A completion moves the turn's timer to a `.last` file, so a repeated *Done* for the same turn keeps its real (short) duration and the minimum-duration filter still applies.
- Duplicates are detected by an identity made of the session, the event kind, the turn start and the upstream request id (`request_id`, `tool_use_id`, `permission_id`, …), plus the message for input events. Two different approvals in one turn are both delivered; an exact repeat within `dedupSeconds` (default 10 s) is sent once, and concurrent copies are serialised by an in-flight claim.
