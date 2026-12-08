# test/

Run with `npm test` (`node --test`). There is no install step and no dependencies. Every test uses a temporary `CLI_PING_HOME`, so the real home directory is never touched. Docker and network calls are faked or go to local `127.0.0.1` servers.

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
| `docker.test.mjs`, `ntfy.test.mjs`, `toml.test.mjs` | Helper modules |

Coverage gate: `npm run coverage` (at least 90 % lines and 85 % branches, using Node's built-in coverage).
