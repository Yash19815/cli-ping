# Privacy and data flow

| Boundary | What to know |
|---|---|
| Default payload | Agent name and event; no message excerpts |
| Detailed mode | Opt-in, redacted on a best-effort basis; not a guarantee |
| Public topic | Anyone who knows it can read and publish; treat it as a password |
| Default export | Excludes token, topic and endpoint |
| Local config | POSIX `0600`; verified protected DACL on Windows |

**Network path:** the configured ntfy server and applicable push relays receive the data described below. Prefer HTTPS beyond trusted local networks.

cli-ping has no telemetry and no backend of its own. The only network traffic it creates is one HTTP `POST` to the ntfy server **you** configured, each time an agent event passes your filters.

## What is sent per notification

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Field | minimal (default) | standard | detailed |
|---|---|---|---|
| Title (`Title` header) | agent name, e.g. `Claude Code` | same, or your `titleTemplate` | same |
| Event label (`Task finished`, `Needs your input`, `Stopped with an error`) | ✓ | ✓ | ✓ |
| Notification sub-type (e.g. `permission prompt`), error type | — | ✓ | ✓ |
| Task duration | — | ✓ (when a start event was seen) | ✓ |
| Project name (folder basename or the `project` value) | only if you set `project` | if `includeProject: true` or `project` set | same as standard |
| Text from the agent's hook payload (last assistant message, notification text, error message) | — | — | ✓, redacted, max 240 characters |
| Priority and tag headers | ✓ | ✓ | ✓ |
| `Authorization: Bearer <token>` | only if you configured a token | same | same |

cli-ping never reads or attaches these fields, in any mode: your prompts, file contents, tool inputs and outputs, environment variables, full transcripts, the working directory path, the hostname or your username. In `detailed` mode the excerpt is the agent's own last message, and that text can quote any of them; redaction of secrets in it is best-effort.

`detailed` mode must be chosen explicitly: the wizard asks for confirmation, or you run `cli-ping config set privacy detailed`. Configs from cli-ping 1.x had no privacy setting and sent message excerpts. They are migrated to `minimal`.

### Redaction is best effort

In `detailed` mode the excerpt goes through a redactor before it is truncated. The redactor removes the following:

- private-key blocks and `Authorization` headers
- bearer and basic credentials
- OpenAI, Anthropic, GitHub, GitLab, Slack, AWS, Google, npm, ntfy and Stripe keys
- JWTs and credentials embedded in URLs
- `key=value` pairs whose key names a secret: `api_key`, `token`, `password`, `secret` and similar

Redaction **cannot** recognise every secret format, so treat `detailed` mode as "may leak whatever the agent wrote". Use `minimal` or `standard` on repositories that hold sensitive material.

</details>

## Who can see your notifications

- **Public ntfy.sh**: a topic is not a private channel. Anyone who knows or guesses the topic name can read and publish messages on it. cli-ping generates `<prefix>-<16 random hex>`, which gives 64 bits of entropy. That is hard to guess, but the name is still a bearer secret. It appears in your config, in exports, and in the ntfy app on your phone. For real access control, use a self-hosted server with authentication, or an ntfy.sh account with reserved topics and an access token.
- **ntfy.sh operator**: the operator receives message content in transit. Read the [ntfy privacy policy](https://ntfy.sh/docs/privacy/).
- **Push relays**: Android (Google Play build) and iOS wake-ups go through Firebase Cloud Messaging and Apple Push Notification service. For a self-hosted server, iOS instant delivery needs `upstream-base-url`. With it, your server sends a **hash of the topic URL** (not the message) to ntfy.sh, and the phone then fetches the message from your server. cli-ping enables this only if you answer yes during Docker setup. The F-Droid Android build can use your server directly without Firebase.
- **Plain HTTP**: anyone on the network path sees the topic, the token and the message. cli-ping warns when you configure `http://` for a non-private host. Use `https://` for anything that leaves your LAN or VPN.

## What is stored locally

| Path | Content | Permissions |
|---|---|---|
| `~/.cli-ping/config.json` | server URL, topic, optional token, preferences | `0600` on macOS/Linux; verified protected Windows DACL for the current user, SYSTEM and Administrators; writing is refused if protection fails |
| `~/.cli-ping/notify.mjs` | the hook runtime (a copy of `src/notify-runtime.mjs`) | default |
| `~/.cli-ping/state/*.timer`, `*.sent` | start timestamps and dedup markers, keyed by `agent-sha256(session)[:16]` | `0600` |
| `~/.cli-ping/state/status.json` | time, agent and error category of the last delivery; no endpoint, topic, token or text | `0600` |
| `~/.cli-ping/state/history.jsonl` | **only if `history.enabled`**: time, agent, event, sent/skipped reason; never message text | `0600`, capped at `history.maxEntries` |
| `<agent config>.cli-ping.bak` | the agent config as it was just before cli-ping's most recent change to it (each change replaces the previous backup) | `0600` |

State files older than 24 hours are pruned on every hook event, and at most 500 are kept (a running turn's start-time file is never pruned by the count limit). `cli-ping --uninstall` removes every cli-ping hook entry, then `~/.cli-ping`; if any hook entry could not be removed it keeps `~/.cli-ping`, lists what remains and exits with status 1. The `.cli-ping.bak` backups are kept so that you can compare them against your config.

## Debugging

`CLI_PING_DEBUG=1` makes the hook runtime print a single reason word to stderr, such as `sent`, `quiet_hours` or `delivery_failed`. It never prints message content, the topic or the token. `cli-ping --doctor` masks the topic and token.

## Superseded wording

<details markdown="1">
<summary>Earlier wording retained for history; use the corrected guidance above</summary>

These excerpts are historical and do not describe current behavior.

````text
| `~/.cli-ping/config.json` | server URL, topic, optional token, preferences | `0600` on macOS/Linux; on Windows the user-profile ACL applies |
````

</details>
