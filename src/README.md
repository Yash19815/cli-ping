# `src/`

Library modules used by [`bin/cli-ping.mjs`](../bin/README.md). Every module is plain ESM and uses only Node.js built-ins. There are no npm dependencies.

## Files

| File | Purpose |
| :--- | :--- |
| [`adapters/`](adapters/README.md) | One module per supported AI CLI, plus the registry and shared JSON/PATH helpers |
| `docker.mjs` | Detect, install, and start Docker. Run the local `binwiederhier/ntfy` container |
| `ntfy.mjs` | Topic generation, server URL normalization, LAN IPv4 detection, and the `sendPush()` HTTP client |
| `runner.mjs` | Source template for `~/.cli-ping/notify.mjs`, the script every hook runs. Also `loadConfig()` |
| `toml.mjs` | Line-based merge/unmerge of the top-level `notify` key in `~/.codex/config.toml` |
| `ui.mjs` | ANSI colors, TTY and piped-stdin prompts, and the numbered multi-select list |

The package entry (`exports["."]` in `package.json`) is `adapters/index.mjs`, not this folder.

## `docker.mjs`

Constants: `NTFY_IMAGE = "binwiederhier/ntfy"`, `DEFAULT_NTFY_PORT = 8085`, `DEFAULT_CONTAINER_NAME = "cli-ping-ntfy"`.

| Export | Behavior |
| :--- | :--- |
| `validatePort(input)` | Returns an integer in `1..65535`, or `null` |
| `isDockerInstalled()` | `docker` on `PATH`, or `docker --version` exits `0` |
| `isDockerDaemonRunning()` | `docker info` exits `0` |
| `getDockerInstallPlan(platform)` | Returns `{ cmd, args, manualUrl }`. `cmd` is `null` when no installer is available |
| `installDocker(platform)` | Runs the plan with inherited stdio. Returns `{ installed, reason, exitCode, manualUrl }` |
| `tryStartDockerDaemon(platform)` | Windows: launches `Docker Desktop.exe`. macOS: `open -a Docker`. Linux: `sudo systemctl start docker` |
| `pullAndStartNtfyContainer({ port, baseUrl })` | `docker pull`, `docker rm -f` the old container, then `docker run` (see below) |
| `waitForNtfyHealth(baseUrl)` | Polls `<baseUrl>/v1/health` every 500 ms, for up to 10 s |

Install plan per platform:

| Platform | First choice | Fallback |
| :--- | :--- | :--- |
| `win32` | `winget install -e --id Docker.DockerDesktop` | `choco install docker-desktop -y` |
| `darwin` | `brew install --cask docker` | none (manual URL) |
| `linux` | `curl -fsSL https://get.docker.com \| sh` | `sudo apt-get install -y docker.io` |

Container started by `pullAndStartNtfyContainer()`:

```bash
docker run -d --name cli-ping-ntfy --restart unless-stopped \
  -p <port>:80 \
  -v cli-ping-ntfy-cache:/var/cache/ntfy \
  -e NTFY_BASE_URL=<baseUrl> \
  -e NTFY_UPSTREAM_BASE_URL=https://ntfy.sh \
  -e NTFY_CACHE_FILE=/var/cache/ntfy/cache.db \
  binwiederhier/ntfy serve
```

`NTFY_UPSTREAM_BASE_URL` lets the iOS app receive instant pushes through ntfy.sh's upstream relay. Every function takes injectable `spawnSyncImpl` / `spawnImpl` / `findBinaryImpl` / `fetchImpl` options so tests never run real Docker.

## `ntfy.mjs`

| Export | Behavior |
| :--- | :--- |
| `PUBLIC_NTFY_URL` | `"https://ntfy.sh"` |
| `detectLocalLanIpv4(interfaces?)` | Scores non-internal IPv4 addresses and returns the best one, or `null` |
| `sanitizeTopicPrefix(prefix, fallback)` | Lowercase, `[a-z0-9_-]` only, collapsed dashes, falls back to `cli-ping` |
| `generateTopic(prefix)` | `<sanitized-prefix>-<16 hex chars>` from `crypto.randomBytes(8)` |
| `normalizeServerUrl(input)` | Adds `http://` when the scheme is missing. Accepts only `http:`/`https:`. Strips trailing slashes. Returns `null` when invalid |
| `sendPush({ endpoint, title, message, priority, tags, authToken })` | `POST` with `Title`/`Priority`/`Tags` headers. Adds a bearer token if set. 10 s timeout. Throws on non-2xx |

LAN IP scoring in `detectLocalLanIpv4()`:

- Skipped: loopback (`127.*`), link-local (`169.254.*`), and internal addresses.
- `+100`: interface name does not match virtual adapters (Docker, WSL, Hyper-V, VMware, VirtualBox, Tailscale, ZeroTier, `tun`/`tap`, and others).
- `+50`: RFC 1918 address (`10.*`, `172.16-31.*`, `192.168.*`).
- `+20`: name looks physical (`Wi-Fi`, `wlan*`, `en*`, `eth*`, `Ethernet`).

## `runner.mjs`

`RUNNER_TEMPLATE` is the full source of `~/.cli-ping/notify.mjs`, stored as a string. `buildRunnerScript()` returns it, and the wizard writes it to disk. Hooks never import from the npm cache, so they keep working after `npx` clears it.

The generated runner:

- **Reads input.** Parses `--agent`, `--event`, `--payload`, and `--json-stdout`. If no payload is given, it uses the last positional argument, then stdin. Stdin is read for at most 250 ms and is skipped on a TTY.
- **`Start`.** Writes `Date.now()` to `~/.cli-ping/timers/<session>.txt` and prunes timer files older than 24 h. `preserve_existing: true` keeps an existing timer.
- **`Done`.** Reads and deletes the timer. Skips the push if elapsed time `< minSeconds`.
- **`Input`.** Always sends immediately with `Priority: high`, `Tags: warning`. The timer is left intact.
- **Message.** Picks the first of `message`, `last-assistant-message`, `last_assistant_message`, `prompt_response`, `summary`, `permission`, `title`, `reason`, `notification_type`. Collapses whitespace and truncates to 240 characters.
- **Errors.** `main()` swallows all errors so a hook never breaks the parent CLI. With `--json-stdout`, it always prints `{}`.
- **Exports.** `notifyEvent()`, `extractMessage()`, `loadConfig()`, and `resolveHomeDir()`. The OpenCode and Pi plugins `import()` `notifyEvent()` directly.
- **Main check.** It runs `main()` only when `process.argv[1]` resolves (through symlinks) to the script itself.

The session key comes from `session_id`, `sessionId`, or `sessionID` in the payload. Otherwise it is `<agent>_default`. Non `[A-Za-z0-9_-]` characters become `_`.

`runner.mjs` also exports its own `resolveHomeDir()` and `loadConfig()` for the CLI. Keep them in sync with the copies inside the template.

## `toml.mjs`

Codex keeps settings in TOML, and the package has no TOML parser dependency. So this module edits only the top-level region, meaning the lines before the first `[table]` header.

| Export | Behavior |
| :--- | :--- |
| `tomlEscape(str)` | Escapes `\` and `"` for a basic string |
| `buildCodexNotifyLine(path)` | `notify = ["node", "<path>", "--agent", "Codex CLI", "--event", "Done"]` |
| `hasCodexCliPingNotify(content)` | `true` if the top-level `notify` references `.cli-ping` and `notify.mjs` |
| `mergeCodexToml(content, path)` | Replaces an existing cli-ping `notify`. Otherwise it comments out a user `notify` as `# [cli-ping backup] ...` and inserts ours. With no `notify`, it inserts ours on line 1 |
| `unmergeCodexToml(content)` | Removes the cli-ping `notify` and uncomments `# [cli-ping backup]` lines. Returns `{ changed, content }` |

The span finder tracks bracket depth and string escapes, so multi-line arrays are handled. A UTF-8 BOM is stripped. The original line ending (`\r\n` or `\n`) is kept.

## `ui.mjs`

| Export | Behavior |
| :--- | :--- |
| `c` | `bold`, `dim`, `cyan`, `green`, `yellow`, `red`. ANSI codes apply only when stdout is a TTY, `NO_COLOR` is unset, and `TERM` is not `dumb` |
| `promptLine(question, default)` | TTY: a fresh `readline` per question. Piped: one shared line queue, so tests can feed answers on stdin. Returns the default on empty input or EOF |
| `promptConfirm(question, defaultYes)` | `y`/`yes` (case-insensitive) is yes. Empty input returns the default |
| `multiSelect(title, items)` | Numbered toggle list. Accepts `1,3`, `a` (detected), `all`, `none`, and empty Enter to confirm. Returns the selected `value`s |
| `closePrompts()` | Closes the shared piped reader |

## Related

- [`adapters/README.md`](adapters/README.md): how hooks are written into each CLI's config.
- [`../test/README.md`](../test/README.md): which test file covers which module.
