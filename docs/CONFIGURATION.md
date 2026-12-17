# Configuration

| Need | Setting or command |
|---|---|
| Edit a preference | `cli-ping config set <key> <value>` |
| Locate settings | `~/.cli-ping/config.json`; `CLI_PING_HOME` relocates cli-ping only |
| Reduce noise | `minSeconds`, `quietHours.*`, `perAgent.*` |
| Control content | `privacy`: `minimal` by default; excerpts require `detailed` |
| Share preferences | `cli-ping --export` excludes token, topic and endpoint; `--include-secrets` includes them |

**Validation:** malformed JSON is never overwritten. Change the server or topic by rerunning setup, not `config set`.

<details markdown="1">
<summary>Storage, validation, and portable setups</summary>

cli-ping keeps its settings in `~/.cli-ping/config.json` (schema version 2). You can change them with `cli-ping config set <key> <value>`, which validates each value before saving, or you can edit the file by hand. If a hand-edited value is invalid, the default is used for that value and `cli-ping --doctor` reports it. A file that is not valid JSON is never overwritten.

Set `CLI_PING_HOME` to use a different home directory, which is useful for tests or portable setups.

Setup registers Claude Code's `Interrupt` hook only for Claude Code 2.1.335 or later, which it detects with `claude --version`. If `claude` is not on `PATH` (for example, you use only an editor extension), set `CLI_PING_CLAUDE_VERSION` (such as `2.1.346`) before running setup. Set it empty to skip detection.

</details>

## Keys

<details markdown="1">
<summary>All keys, defaults, allowed values, and effects</summary>

| Key | Default | Values | Effect |
|---|---|---|---|
| `serverUrl`, `topic`, `endpoint` | set by the setup wizard | http(s) URL without credentials | Where notifications are posted. Change them by running setup again; `config set` does not change them. |
| `authToken` | none | string | Sent as `Authorization: Bearer …`. It is hidden in `--status`, `--doctor` and `config get`, and excluded from `--export` unless you pass `--include-secrets`. |
| `privacy` | `minimal` | `minimal` \| `standard` \| `detailed` | What a notification contains. See [PRIVACY.md](PRIVACY.md). |
| `minSeconds` | `10` | 0–86400 | Skips *Task finished* alerts for turns shorter than this. It applies only when a start event was seen. |
| `includeProject` | `false` | boolean | `standard`/`detailed`: appends the working folder's name. |
| `project` | `""` | ≤ 64 chars | A fixed project label, used in every mode in place of the folder name. |
| `titleTemplate` | `{agent}` | ≤ 100 chars | Placeholders: `{agent}`, `{event}`, `{project}`. |
| `events.done` / `events.input` / `events.error` | `true` | boolean | Turns each event type on or off. |
| `priorities.done` / `.input` / `.error` | `default` / `high` / `high` | `min` `low` `default` `high` `urgent` | The ntfy priority (controls sound and vibration on the phone). |
| `quietHours.enabled` | `false` | boolean | Holds alerts back between `start` and `end`, in local time. The window may cross midnight. |
| `quietHours.start` / `.end` | `22:00` / `07:00` | `HH:MM` | When `start` equals `end`, quiet hours are off. |
| `quietHours.allowUrgent` | `true` | boolean | *Needs your input* alerts still arrive during quiet hours. |
| `dedupSeconds` | `10` | 0–3600 | Identical events for the same session within this window are sent once. |
| `waitForBackgroundTasks` | `true` | boolean | Claude Code only. While Claude reports background work in flight, *Task finished* is held; it is sent once, with the whole task's duration, at the first stop that reports nothing in flight. There is no timeout. A dev server or watcher left running therefore holds *Task finished* until it stops; permission, question and error alerts are never held. `false` sends every stop at once, as v2.0.0 did. See [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md#claude-code-httpscodeclaudecomdocsenhooks). |
| `timeoutMs` | `5000` | 500–15000 | Total time budget per notification, retries included. |
| `retries` | `1` | 0–2 | Retries on network errors, HTTP 429 and 5xx. 401, 403 and other 4xx responses are never retried. |
| `history.enabled` | `false` | boolean | Keeps a local log of time, agent, event and result in `~/.cli-ping/state/history.jsonl`. No message text is stored. |
| `history.maxEntries` | `200` | 1–1000 | When the log is longer, the oldest entries are dropped. |
| `perAgent.<id>.enabled` | — | boolean | Mutes one agent. |
| `perAgent.<id>.minSeconds` | — | 0–86400 | Per-agent duration filter. |
| `perAgent.<id>.events.<done\|input\|error>` | — | boolean | Per-agent event switch. |

Agent IDs: `claude`, `codex`, `gemini`, `copilot`, `cursor`, `qoder`, `opencode`, `pi`. Integrations that use `cli-ping notify` take the lower-case slug of their `--agent` name, for example `my-tool`.

</details>

## Examples

```sh
cli-ping config set privacy standard
cli-ping config set quietHours.enabled true
cli-ping config set quietHours.start 23:30
cli-ping config set perAgent.codex.events.done false   # only permission prompts from Codex
cli-ping config set priorities.done low
cli-ping config set titleTemplate "{agent} · {project}"
cli-ping config unset minSeconds                       # back to the default
cli-ping config reset                                  # all preferences to defaults; server, topic, token and agents kept
```

## Export, import and reset

- `cli-ping --export [file]` excludes `authToken`, `topic` and `endpoint`. Add `--include-secrets` to include them; a warning is printed. A default export can reuse the current topic only on the same server origin; a new machine needs setup or an explicitly secret-bearing export.
- `cli-ping --import <file>` validates the whole file first and asks before it replaces anything (pass `--yes` to skip the question). A missing token is kept from the current config **only when the server is the same**. Import does not change agent hooks; run `npx cli-ping` afterwards.
- `cli-ping config reset` restores every preference to its safe default.

## Precedence

Rules are checked in this order: per-agent `enabled` → per-agent event switch, otherwise the global event switch → `minSeconds` (per-agent, otherwise global) → quiet hours → dedup → send.

## Other notification channels

cli-ping supports only ntfy. Other channels were evaluated for 2.0 and are not built in:

| Channel | Decision | Reason |
|---|---|---|
| Desktop notifications (Windows toast, macOS `osascript`, Linux `notify-send`) | Not built in | Each OS needs a different, version-dependent mechanism, and no single dependency-free API covers all three. The agents' own desktop alerts already cover the at-the-desk case. The ntfy desktop web app and ntfy's own clients work as an alternative. |
| Slack / Discord / Telegram / email | Not built in | ntfy can forward to email itself. For chat apps, use ntfy's webhook support or a self-hosted bridge, which keeps tokens for those services out of cli-ping. |
| Gotify, Pushover, generic webhook | Roadmap | Possible with plain `fetch`, but each provider needs its own auth model and tests. These are tracked in [ROADMAP.md](https://github.com/Yash19815/cli-ping/blob/main/ROADMAP.md) and depend on demand. |

## Superseded wording

<details markdown="1">
<summary>Earlier wording retained for history; use the corrected guidance above</summary>

These excerpts are historical and do not describe current behavior.

````text
- `cli-ping --export [file]` writes the configuration without the token. The file contains the topic, and the topic is a secret on public ntfy. Add `--include-secrets` to include the token; a warning is printed.
````

</details>
