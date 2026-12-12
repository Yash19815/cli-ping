# Integrating any CLI

| Need | Command or rule |
|---|---|
| Send an event | `cli-ping notify --agent my-tool --event done` |
| Track duration | Pair `start` and `done` with the same `--session` |
| Keep stdout out of model context | Add `--quiet` |
| Pass message text | Only `privacy: detailed` sends it; redaction and length limits apply |

**Two contracts:** the public `notify` command can fail with exit `1`; the installed hook runtime always exits `0`.

<details markdown="1">
<summary>Background, original context, and recorded status</summary>

Any tool that can run a command can send cli-ping notifications. You do not need to change cli-ping itself. The interface below is stable for the 2.x series.

```sh
cli-ping notify --agent <name> --event <start|done|input|error> [--session <id>] [--message <text>] [--cwd <dir>] [--quiet]
```

| Option | Rules |
|---|---|
| `--agent` | Required. Shown as the notification title. Control characters are stripped and the name is cut to 64 characters. |
| `--event` | Required. Must be one of `start`, `done`, `input` or `error`. |
| `--session` | Optional, up to 128 characters from `A-Z a-z 0-9 . _ : @ -`. Pair `start` and `done` with the same session ID to get durations and the `minSeconds` filter. |
| `--message` | Optional, capped at 4096 characters. It is sent **only** when `privacy` is `detailed`, and it is redacted and truncated to 240 characters first. |
| `--cwd` | Optional. Used for the project name when `includeProject` is on (standard or detailed privacy). |
| `--quiet` | Suppresses the one-word result on stdout. |

The command prints a single reason word, such as `sent`, `timer_started`, `below_min_duration`, `quiet_hours` or `duplicate`, and exits with code `0`. It exits with code `1` in these cases:

- invalid arguments
- missing or invalid configuration
- a failed delivery

The command uses the same configuration and preferences as the built-in agents:

- privacy mode
- quiet hours
- per-agent switches under `perAgent.<agent-id>` (the ID is the lower-case agent name with non-alphanumerics replaced by `-`)
- dedup

It does not read any other configuration and does not execute anything.

</details>

## Examples

**Long build in a shell**

```sh
cli-ping notify --agent build --event start --session "$$"
make release && ev=done || ev=error
cli-ping notify --agent build --event "$ev" --session "$$"
```

**PowerShell**

```powershell
cli-ping notify --agent backup --event start --session $PID
robocopy C:\src D:\backup /MIR
cli-ping notify --agent backup --event done --session $PID
```

**A CLI with its own hook system** (for example, a hypothetical `~/.mytool/hooks.json`)

```json
{
  "on_turn_start": "cli-ping notify --agent MyTool --event start --session {session}",
  "on_turn_end": "cli-ping notify --agent MyTool --event done --session {session} --quiet",
  "on_approval_needed": "cli-ping notify --agent MyTool --event input --session {session} --quiet"
}
```

If a tool appends hook stdout to a model's context, pass `--quiet`.

## Calling the runtime directly

Hooks that already pipe a JSON payload on stdin can call the installed runtime directly, without npx startup cost:

```sh
node ~/.cli-ping/notify.mjs --agent MyTool --event Done      # payload JSON on stdin
node ~/.cli-ping/notify.mjs --agent MyTool --event Done --json-stdout   # prints {} for agents that require JSON
```

The runtime reads these fields from the payload: `session_id`, `sessionId`, `conversation_id` or `thread-id` for the session; `message`, `last_assistant_message` or `prompt_response` for the detailed-mode excerpt; and `notification_type`, `status`, `error` and `recoverable`. It reads at most 1 MiB of stdin within 1 s, always exits `0` and writes nothing to stdout except `{}` with `--json-stdout`.

## Adding a built-in adapter

Built-in adapters live in `src/adapters/`. They are declared with `defineAdapter()` and return file *plans*, not writes, so that setup can apply every change as a single transaction. `CONTRIBUTING.md` describes how to add one. A new adapter needs a link to its upstream documentation in `docs/AGENT_COMPATIBILITY.md`, plus a test in `test/compat.test.mjs`.
