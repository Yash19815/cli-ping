# test/

**Run:** `npm test` or `npm run coverage`. Both preload the full throwaway-home isolation helper; Docker and network tests use fakes or localhost.

<details markdown="1">
<summary>Full test isolation and scratch-home requirements</summary>

Run with `npm test` (`node --test`). There is no install step and no dependencies. `npm test` and `npm run coverage` preload `scripts/test-env.mjs`, which points `HOME`, `USERPROFILE` and `CLI_PING_HOME` at a temporary folder and clears every agent config-dir variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME`, `PI_CODING_AGENT_DIR`). Every spawned CLI gets `homeEnv(home)` for its own temp home. `CLI_PING_HOME` alone is not enough: it moves only `~/.cli-ping`, not the agents' folders. Docker and network calls are faked or go to local `127.0.0.1` servers.

</details>

| File | Covers |
|---|---|
| `security.test.mjs` | Regression tests for the audit findings: privacy default, redaction, session isolation, dedup, quiet hours, transport bounds, transactional writes, symlinks, lock, malformed configs, secret masking, token origin binding |
| `compat.test.mjs` | Contract test run for every adapter: idempotent install, user hooks preserved, clean uninstall, stdout mode; generic `notify` end to end |
| `adapters.test.mjs` | Per-adapter merge details (Codex migration, Copilot events, plugin sources) |
| `runtime.test.mjs` | Runtime helpers: config validation, argument parsing, pruning, templates, debug output |
| `notify.test.mjs` | Duration filter and message content through the installed runtime |
| `commands.test.mjs` | `config`, `--history`, `--import`/`--export`, `--uninstall`, `--doctor`, `--test`, `--help` |
| `cli.test.mjs` | Wizard end to end with piped answers, live HTTP delivery |
| `setup-docker.test.mjs` | Docker wizard branch with injected fakes (consent, conflicts, dry-run) |
| `docker.test.mjs`, `ntfy.test.mjs`, `toml.test.mjs` | Helper modules; `docker.test.mjs` uses a stateful fake engine for staged replacement and endpoint pinning |
| `integrity.test.mjs` | Windows DACL / POSIX 0600, conditional rollback, temp cleanup, hook-shape refusal (IR-02/03/16/18) |
| `delivery.test.mjs` | Dedup identity, duration filter, pruning, Retry-After, final-retry sleep (IR-05/06/12/13/14) |
| `opencode.test.mjs` | OpenCode V1 loader and V2 subscribe contracts (IR-04) |
| `agent-dirs.test.mjs` | Agent config-dir overrides across install, status and uninstall (IR-07) |
| `release.test.mjs` | Release gates and workflow YAML shape (IR-01/17) |

Coverage gate: `npm run coverage` (at least 90 % lines and 85 % branches, using Node's built-in coverage).
