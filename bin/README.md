# `bin/`

Executable entry point for the `cli-ping` command. `package.json` maps the `cli-ping` binary to `bin/cli-ping.mjs`, so `npx cli-ping`, `npm link`, and a global install all run this file.

## Files

| File | Purpose |
| :--- | :--- |
| `cli-ping.mjs` | Argument parsing, the interactive setup wizard, and the `--status`, `--test`, and `--uninstall` commands |

## Running it

```bash
# From a clone
node ./bin/cli-ping.mjs
npm start              # same thing, via the "start" script

# Published package
npx cli-ping
```

## Command dispatch

`main()` reads `process.argv.slice(2)` into a `Set` and checks flags in this order:

| Flag(s) | Action |
| :--- | :--- |
| `--help`, `-h` | Print usage and exit |
| `--version`, `-v` | Print `version` from `package.json` (falls back to `1.0.0` if unreadable) |
| `--status`, `status` | `runStatus()`: print saved config, runner path, and per-CLI detection/hook state |
| `--uninstall`, `uninstall` | `runUninstall()`: call every adapter's `uninstall()`, then delete `~/.cli-ping/` |
| `--test`, `test` | `runTest()`: send one high-priority push to the saved endpoint |
| _(none)_ | `runWizard()`: interactive setup |

`--yes` / `-y` combines with the wizard (accept all defaults) and with `--uninstall` (skip the confirmation prompt).

Exit codes:

- `0`: success.
- `1`: any thrown error, or `--test` without config or with a failed push.
- `130`: the user aborted a prompt (an error with message `ABORTED`).

`closePrompts()` from `src/ui.mjs` always runs in `finally`, so piped stdin readers never keep the process alive.

## Wizard steps (`runWizard`)

1. **Select CLIs.** `detectAdapters()` scans `PATH` and config directories. `multiSelect()` shows a numbered toggle list. Detected or already-configured CLIs start selected. With `--yes`, only detected CLIs are selected.
2. **Choose server.**
   - `[1]` public `https://ntfy.sh` (default unless the saved config points at a self-hosted server).
   - `[2]` self-hosted, with two sub-modes:
     - **Local Docker container.** Checks for Docker and offers to install it. Starts the daemon, polling 15 times at 2 s intervals, then asks you to start it by hand. Asks for a port (default `8085`, validated by `validatePort()`). Confirms the LAN IP. Runs `pullAndStartNtfyContainer()`, then `waitForNtfyHealth()`.
     - **Existing URL.** Prompts until `normalizeServerUrl()` accepts the input. Typing a full `http(s)://` URL at the sub-mode prompt skips this prompt.
   - Self-hosted mode then asks for an optional bearer access token.
3. **Topic.** Public mode: a prefix passed to `generateTopic()`, giving `<prefix>-<16-hex>`. Self-hosted mode also accepts `=exact-topic`. With `--yes`, the existing topic is reused or a new one is generated.
4. **Minimum duration.** Integer `>= 0`; invalid input keeps the previous value (default `10`).
5. **Apply.** `installRunner()` writes `~/.cli-ping/notify.mjs` (mode `0755` on non-Windows). `saveConfig()` writes `~/.cli-ping/config.json`. Then `adapter.install(home, runnerPath)` runs for each selected CLI. One adapter failing does not stop the others.
6. **Live test.** `sendPush()` with title `cli-ping Setup Complete`. A failure is printed but does not abort setup.
7. **Instructions.** Mobile subscription steps, a Windows Firewall rule hint when a local Docker port was used, and each configured adapter's `reloadHint`.

## Saved config shape

```json
{
  "version": 1,
  "serverUrl": "https://ntfy.sh",
  "topic": "cli-ping-a1b2c3d4e5f67890",
  "endpoint": "https://ntfy.sh/cli-ping-a1b2c3d4e5f67890",
  "minSeconds": 10,
  "authToken": "optional, only when provided",
  "agents": ["claude", "codex"],
  "updatedAt": "2026-12-07T10:30:00.000Z"
}
```

The legacy key `minDurationSec` is still read as a fallback for `minSeconds`.

## Home directory override

All paths resolve from `getHomeDir()`, which honors `CLI_PING_HOME`. Use it to try the wizard without touching your real config:

```bash
CLI_PING_HOME=/tmp/cli-ping-sandbox node ./bin/cli-ping.mjs
```

```powershell
$env:CLI_PING_HOME = "$env:TEMP\cli-ping-sandbox"; node .\bin\cli-ping.mjs
```

## Related

- [`../src/`](../src/README.md): modules this file imports.
- [`../src/adapters/`](../src/adapters/README.md): per-CLI install/uninstall logic.
- [`../test/cli.test.mjs`](../test/README.md): end-to-end tests that spawn this binary.
