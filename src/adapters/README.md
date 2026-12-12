# `src/adapters/`

| Task | Reference |
|---|---|
| Find an agent file | [Files](#files) |
| Understand the contract | [Adapter interface](#adapter-interface) |
| Add an integration | [Adding a new CLI](#adding-a-new-cli) |
| Check live support and overrides | [Compatibility](../../docs/AGENT_COMPATIBILITY.md) |

**Current architecture:** adapters return install/uninstall plans; setup applies them transactionally. Codex uses `hooks.json`; TOML handling is legacy migration only.

One module per supported AI coding CLI. Each adapter knows where its CLI keeps config, how to detect it, and how to add or remove cli-ping's hooks without touching anything else in the file.

`index.mjs` is also the package's public entry (`exports["."]` in `package.json`):

```js
import { CLI_ADAPTERS, detectAdapters } from "cli-ping";
```

## Files

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| File | CLI | Target file | Detection binaries | Config dir |
| :--- | :--- | :--- | :--- | :--- |
| `claude.mjs` | Claude Code | `~/.claude/settings.json` | `claude` | `~/.claude` |
| `codex.mjs` | OpenAI Codex CLI | `~/.codex/hooks.json` (legacy TOML migration only) | `codex` | `~/.codex` or `CODEX_HOME` |
| `gemini.mjs` | Gemini CLI | `~/.gemini/settings.json` | `gemini` | `~/.gemini` |
| `copilot.mjs` | GitHub Copilot CLI | `~/.copilot/hooks/cli-ping.json` | `copilot` | `~/.copilot` |
| `cursor.mjs` | Cursor CLI | `~/.cursor/hooks.json` | `cursor-agent`, `cursor` | `~/.cursor` |
| `qoder.mjs` | Qoder CLI | `~/.qoder/settings.json` | `qoder`, `qodercli` | `~/.qoder` |
| `opencode.mjs` | OpenCode | `~/.config/opencode/plugins/cli-ping.js` | `opencode` | `~/.config/opencode` |
| `pi.mjs` | Pi Coding Agent | `~/.pi/agent/extensions/cli-ping.js` | `pi` | `~/.pi` |
| `index.mjs` | — | Registry (`CLI_ADAPTERS`) and `detectAdapters()` | | |
| `shared.mjs` | — | JSON read/write, hook builders, `PATH` lookup, Claude-style hook merge | | |

`~` means the actual home supplied to `getHomeDir()`, otherwise `os.homedir()`. Agent-specific overrides resolve each agent folder. `CLI_PING_HOME` relocates only cli-ping runtime/config/state, not agent folders.

</details>

## Adapter interface

<details markdown="1">
<summary>Exported contract and detection order</summary>

Every default export has this shape. `test/adapters.test.mjs` asserts it for all eight adapters.

```js
export default {
  id: "claude",                          // stable key, stored in config.json "agents"
  name: "Claude Code",                   // passed as --agent, shown as push title prefix
  configDisplay: "~/.claude/settings.json",
  configDirEnv: "CLAUDE_CONFIG_DIR",      // optional override used in doctor diagnostics
  configDirInfo(homeDir) {},               // { path, source }, resolved by this adapter
  reloadHint: "Run `/exit`, then `claude --continue`",
  planInstall(homeDir, notifyScriptPath) {}, // file plans; setup applies the transaction
  planUninstall(homeDir) {},                // removal plans; no writes here
  targetPath(homeDir) {},                // absolute path of the file this adapter writes
  isConfigured(homeDir) {},              // true if a cli-ping hook is present
  detect(homeDir, envPath) {},           // boolean
  detectDetail(homeDir, envPath) {},     // { detected, via: "binary" | "config" | "hook" | null }
  install(homeDir, notifyScriptPath) {}, // writes hooks, returns target path
  uninstall(homeDir) {},                 // removes hooks, returns true if anything changed
};
```

Detection (`detectByBinaryOrDir`) tries these in order:

1. Any listed binary on `PATH`. On Windows, each `PATHEXT` extension is tried.
2. The config directory exists.
3. A cli-ping hook is already installed.

</details>

## Integration styles

<details markdown="1">
<summary>Nested hooks, flat hooks, Codex migration, and JS plugins</summary>

### 1. Nested `settings.json` hooks (Claude, Gemini, Qoder)

These use `mergeNestedSettingsHooks()` / `unmergeNestedSettingsHooks()` from `shared.mjs`. Resulting shape:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node \"/home/u/.cli-ping/notify.mjs\" --agent \"Claude Code\" --event Done" }] }
    ]
  }
}
```

| Adapter | Event map |
| :--- | :--- |
| Claude | `UserPromptSubmit` → `Start`, `Stop` → `Done`, `Notification` → `Input` |
| Gemini | `BeforeAgent` → `Start`, `AfterAgent` → `Done`, `Notification` → `Input` |
| Qoder | `UserPromptSubmit` → `Start`, `Stop` → `Done`, `Notification` → `Input` |

On merge, cli-ping entries are removed first and then re-added, so re-running setup never duplicates them. Other top-level keys, other events, and other hooks in the same event are kept. On uninstall, empty event arrays are deleted, and `hooks` is deleted if it ends up empty.

Gemini passes `{ includeMatcher: true, jsonStdout: true }`. Each Gemini entry becomes `{ matcher: "*", hooks: [{ name: "cli-ping-<event>", type: "command", command }] }`, and the command ends in `--json-stdout`, so it always prints `{}`. Claude and Qoder use the plain shape shown above.

### 2. Flat hook arrays (Copilot, Cursor)

Hook entries sit directly in `hooks.<event>[]`. A missing `version` is set to `1`. Every command gets `--json-stdout`, so the hook always prints `{}`.

| Adapter | Event map | Entry shape |
| :--- | :--- | :--- |
| Copilot | `userPromptSubmitted` → `Start`, `agentStop` → `Done`, `notification` → `Input`, `errorOccurred` → `Error` | `{ type: "command", bash, powershell, timeoutSec: 20 }`. `bash` uses forward slashes; legacy `sessionEnd` entries are removed |
| Cursor | `beforeSubmitPrompt` → `Start`, `stop` → `Done` | `{ command }` |

Copilot's file belongs to cli-ping alone, so uninstall deletes it once no hooks remain. Cursor's `hooks.json` is shared, so uninstall only rewrites it.

### 3. TOML `notify` (Codex)

**Legacy heading:** retained for existing links; the active integration is JSON lifecycle hooks.

Codex 2.x integration uses `hooks.json`: `UserPromptSubmit` → `Start`, `Stop` → `Done`, `PermissionRequest` → `Input`. Commands return `{}` with `--json-stdout` and use a 20-second hook timeout. Trust new or changed hooks in `/hooks`. [TOML handling](../toml.mjs) only removes legacy cli-ping `notify` entries and restores a saved user command during migration.

### 4. Generated JS plugins (OpenCode, Pi)

These CLIs load generated JS modules. Pi imports `notifyEvent()` from the installed runtime by `file://` URL and handles events in-process. OpenCode exports V2 `setup` and V1 `server` functions and dispatches through a short-lived detached Node sender. Process-tree termination can still race delivery. Both swallow delivery errors; runtime per-request identity deduplicates repeated events. Managed markers identify owned plugin files, and uninstall removes only managed files.

| Plugin | Start | Done | Input |
| :--- | :--- | :--- | :--- |
| OpenCode V2 (`setup`, `ctx.event.subscribe`) | `session.execution.started` | `session.execution.succeeded` (Error: `session.execution.failed`; `interrupted` is ignored) | `permission.asked` |
| OpenCode V1 (`server` hook; live: 1.3.17, 1.19.6) | user `message.updated`, or `session.status` busy | `session.idle`, except after `session.error` until the next busy (Error: `session.error`) | `permission.asked`, or `permission.updated` while pending |
| Pi | `agent_start` | `agent_settled` | — |

Older Node versions treat a `.js` file as CommonJS unless a nearby `package.json` says `"type": "module"`. The generated files use `export`, so the host CLI must load them as ESM. The tests create that `package.json` before importing them.

</details>

## How cli-ping recognises its own hooks

`isCliPingCommand(str)` is true when the string contains both `.cli-ping` and `notify.mjs`, or starts with `cli-ping-`. `isCliPingHookItem()` checks `command`, `bash`, `powershell`, and `name`, and recurses into nested `hooks`. Anything else is treated as user-owned and never touched.

## Safety rules

- `readJsonSafe()` strips a UTF-8 BOM. A missing or empty file counts as `{}`.
- Malformed JSON throws `Invalid JSON in <path>: ...`, and the file is **not** overwritten. A non-object root throws the same way.
- `writeJsonPretty()` creates parent directories and writes 2-space JSON with a trailing newline.

## Adding a new CLI

1. Create `src/adapters/<id>.mjs` exporting the interface above. Reuse `shared.mjs` helpers where the config format matches.
2. Import it in `index.mjs`. Add it to `CLI_ADAPTERS` and to the named exports.
3. Add install, idempotency, merge, and uninstall cases to `test/adapters.test.mjs`. Update the "All 8 adapters" count.
4. Update the supported-CLI tables in the root [`README.md`](../../README.md), in this file, and in the `--help` text in `bin/cli-ping.mjs`.

## Superseded wording

<details markdown="1">
<summary>Earlier wording retained for history; use the corrected guidance above</summary>

These excerpts are historical and do not describe current behavior.

````text
| `codex.mjs` | OpenAI Codex CLI | `~/.codex/config.toml` | `codex` | `~/.codex` |
````

````text
`~` means `getHomeDir()`, which is `CLI_PING_HOME` if set, otherwise `os.homedir()`.
````

````text
| Copilot | `userPromptSubmitted` → `Start`, `sessionEnd` → `Done` | `{ type: "command", bash, powershell, timeoutSec: 10 }`. `bash` uses forward slashes |
````

````text
Codex runs one top-level `notify` command after each turn, so only `Done` is wired. All TOML editing lives in [`../toml.mjs`](../README.md#tomlmjs). An existing user `notify` is commented out as `# [cli-ping backup] ...` and restored on uninstall.
````

````text
These CLIs load JS modules instead of shell hooks. The adapter writes a small ESM file that imports `notifyEvent()` from `~/.cli-ping/notify.mjs` by `file://` URL. It calls `notifyEvent()` in-process and swallows every error. The OpenCode file default-exports one object with both a V2 `setup` and a V1 `server` function; repeated events are deduplicated by the runtime's per-request identity, not by the plugin. Uninstall deletes the file. Detection of "configured" is the file existing.
````

</details>
