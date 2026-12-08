# Agent compatibility

The hook registrations below were checked against upstream documentation on **2026-12-07**. Agents change their hook APIs often. If an agent behaves differently from this table, please open an issue that includes the agent version.

## Verification levels

| Level | Meaning |
|---|---|
| **Spec** | Event names, file format and payload fields match the cited upstream documentation. |
| **Mock-tested** | Install, idempotent re-install, preservation of unrelated config, uninstall and the runtime's handling of the documented payload are covered by automated tests (`test/adapters.test.mjs`, `test/compat.test.mjs`, `test/security.test.mjs`). The real agent was not started. |
| **Live** | Confirmed against a running agent build by a maintainer or contributor. Record the version in the table. |

No agent has the **Live** level for cli-ping 2.0 yet. Installing and authenticating eight agents on the maintainer's workstation was out of scope for this change. `docs/RELEASE_CHECKLIST.md` contains a manual check per agent.

## Capability matrix

✓ = supported and wired · — = the agent offers no suitable event · ◐ = partial, see notes

| Agent | Start | Done | Input / question | Permission | Error | Session ID | Duration filter | Level |
|---|---|---|---|---|---|---|---|---|
| Claude Code | ✓ `UserPromptSubmit` | ✓ `Stop` | ✓ `Notification` (`elicitation_*`, `agent_needs_input`) | ✓ `Notification` (`permission_prompt`) | ✓ `StopFailure` | ✓ `session_id` | ✓ | Spec, Mock-tested |
| OpenAI Codex CLI | ✓ `UserPromptSubmit` | ✓ `Stop` | — | ✓ `PermissionRequest` | — | ✓ `session_id` | ✓ | Spec, Mock-tested |
| Gemini CLI | ✓ `BeforeAgent` | ✓ `AfterAgent` | ◐ `Notification` | ✓ `Notification` (`ToolPermission`) | — | ✓ `session_id` | ✓ | Spec, Mock-tested |
| GitHub Copilot CLI | ✓ `userPromptSubmitted` | ✓ `agentStop` | ✓ `notification` (`elicitation_dialog`) | ✓ `notification` (`permission_prompt`) | ✓ `errorOccurred` (non-recoverable only) | ✓ `sessionId` | ✓ | Spec, Mock-tested |
| Cursor CLI | ✓ `beforeSubmitPrompt` | ✓ `stop` (`completed`) | — | — | ✓ `stop` (`status: error`) | ✓ `conversation_id` | ✓ | Spec (IDE docs), Mock-tested |
| Qoder CLI | ✓ `UserPromptSubmit` | ✓ `Stop` | ✓ `Notification` | ✓ `Notification` | — | ✓ `session_id` | ✓ | Spec, Mock-tested |
| OpenCode | ✓ user `message.updated` / `session.status busy` | ✓ `session.idle` | — | ✓ `permission.asked` | ✓ `session.error` | ✓ `sessionID` | ✓ | Spec (V1 plugin API), Mock-tested |
| Pi Coding Agent | ✓ `agent_start` | ✓ `agent_settled` | ✓ `ui_prompt_start` | ✓ `ui_prompt_start` | — | ✓ `getSessionId()` | ✓ | Spec, Mock-tested |
| Any other CLI | ✓ `cli-ping notify --event start` | ✓ `done` | ✓ `input` | ✓ `input` | ✓ `error` | optional `--session` | ✓ with `--session` | Mock-tested ([INTEGRATIONS.md](INTEGRATIONS.md)) |

**Asynchronous delivery.** Every integration runs the hook synchronously and inside a bounded budget: a 5 s total by default (`timeoutMs`, at most 15 s) and at most 2 retries. The command-hook agents also get a hook timeout of 20 s, so the agent kills the hook if it hangs. The hook always exits `0`. Claude Code offers `async: true`, but async hooks are killed in non-interactive (`-p`) mode, so cli-ping does not use it. The OpenCode and Pi plugins run in-process and await the send. A slow ntfy server therefore delays the end of a turn by at most `timeoutMs`.

**Model-context pollution.** Claude Code, Codex and Qoder append plain stdout from `UserPromptSubmit` to the model context, so the runtime never writes to stdout. Agents that require JSON on stdout (Codex, Gemini, Copilot and Cursor) get the flag `--json-stdout`, and the runtime prints exactly `{}`.

## Per-agent notes

### Claude Code — <https://code.claude.com/docs/en/hooks>

- The file is `~/.claude/settings.json`. cli-ping merges a `hooks` entry with `timeout: 20` and leaves the other keys and hooks untouched.
- The `Notification` matcher is `permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`. Other notification types are excluded for these reasons:
  - `idle_prompt` fires about 60 s after every finished turn and would duplicate *Done*.
  - The `auth_*`, `quota_*`, `agent_completed` and `plugin_notification` types do not need you.
- `PermissionRequest` is **not** registered. It fires immediately, and `Notification(permission_prompt)` fires about 6 s later only if the prompt is still open. Registering both would send two alerts.
- Subagent events (`SubagentStop`) are not registered. `Stop` fires once per main-agent turn.
- `StopFailure` (API error, rate limit) becomes *Error*, with the error type as a subtype.

### OpenAI Codex CLI — <https://learn.chatgpt.com/docs/hooks> (redirected from developers.openai.com/codex)

- The file is `~/.codex/hooks.json` (same nested format as Claude). Lifecycle hooks are enabled by default.
- cli-ping 1.x used the top-level `notify` program in `config.toml`. On upgrade, cli-ping removes only its own `notify` line and restores your previous `notify` value if 1.x had backed it up. Other TOML content is untouched.
- Codex has no notification event for questions. A question ends the turn, so it arrives as *Done*.

### Gemini CLI — <https://geminicli.com/docs/hooks/reference/>

- The file is `~/.gemini/settings.json`. Hook `timeout` is in milliseconds (cli-ping uses 20000).
- `BeforeAgent` and `AfterAgent` fire once per user turn. `Notification` currently carries `ToolPermission` events.

### GitHub Copilot CLI — <https://docs.github.com/en/copilot/reference/hooks-configuration>

- The file is `~/.copilot/hooks/cli-ping.json` (`{version: 1, hooks: {...}}`), which has both `bash` and `powershell` commands and `timeoutSec: 20`.
- 1.x used `sessionEnd`, which fires only when the CLI exits. 2.0 uses `agentStop` (per turn) and removes the old entry.
- `errorOccurred` with `recoverable: true` is ignored. Notification types `agent_idle`, `agent_completed` and `shell_*completed` are ignored to avoid duplicates.
- `COPILOT_HOME` is not honoured yet. A comment in `src/adapters/copilot.mjs` records this shortcut.

### Cursor CLI — <https://cursor.com/docs/agent/hooks> (the page redirected to docs.grok.com during research)

- The file is `~/.cursor/hooks.json` (`{version: 1, hooks: {...}}`).
- The documentation describes the hooks of the Cursor **IDE agent**. Whether `cursor-agent` (CLI) runs the same hooks could not be confirmed. Treat this integration as unverified until someone reports a Live check.
- `stop` with `status: aborted` (the user pressed Stop) is ignored, and `status: error` becomes *Error*.
- `beforeSubmitPrompt` receives `{}`. The documentation does not say whether an omitted `continue` defaults to `true`. If prompts are blocked after installation, report it and run `cli-ping --uninstall`.

### Qoder CLI — <https://docs.qoder.com/extensions/hooks.md>, <https://www.alibabacloud.com/help/en/lingma/qodercli-cn/user-guide/hook>

- The file is `~/.qoder/settings.json`, using the Claude-compatible format and events.
- The English documentation mainly covers the IDE. The CLI event list was checked against the Alibaba Cloud CLI guide.

### OpenCode — <https://opencode.ai/docs/plugins/>

- The file is `~/.config/opencode/plugins/cli-ping.js`. cli-ping writes this file and marks it `Managed by cli-ping`, and it never overwrites a file without that marker.
- The plugin uses the **V1** function export. Current documentation describes a V2 API (`Plugin.define`) and refers to V1 as "older releases". Whether V1 still works with V2-only builds is not verified.
- The session ID comes from `properties.sessionID`. When no session ID is present, cli-ping uses a per-agent default key and does not invent an ID.

### Pi Coding Agent — <https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/extensions.md>

- The file is `~/.pi/agent/extensions/cli-ping.js` (managed file, as with OpenCode).
- `agent_start` can repeat on retries, so it is sent with `preserve_existing` and the first start time is kept. `agent_settled` marks the final end of a turn.

## Session isolation limits

- Each state key is `agent-id` + `sha256(session id)[:16]`. Two agents that report the same session ID can therefore never collide.
- If an agent sends **no** session ID, all of its concurrent sessions share one timer. The durations can then be wrong, but no alert is lost.
- Timers are claimed with an atomic rename, so out-of-order or duplicate *Done* events cannot reuse a timer. Identical events for the same session within `dedupSeconds` (default 10 s) are sent once.
