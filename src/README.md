# src/

**Reading order:** `setup.mjs` builds plans, adapters describe edits, `fsutil.mjs` applies them, and `notify-runtime.mjs` handles agent events.

| Module | Role |
|---|---|
| `notify-runtime.mjs` | **Hook runtime.** Copied verbatim to `~/.cli-ping/notify.mjs` and run by agents on each event. It is self-contained (only `node:` imports), always exits 0 and writes nothing to stdout except `{}` with `--json-stdout`. Contents: config validation (`normalizeConfig`), event normalisation, session timers and dedup, the privacy modes in `buildMessage`, redaction, and the bounded transport (`sendNtfy`). |
| `runner.mjs` | Reads `notify-runtime.mjs` so setup can install it (`buildRunnerScript`). |
| `fsutil.mjs` | Atomic writes, symlink-aware targets, and file *plans* applied as one transaction with change detection, backups and rollback. Also the setup lock. |
| `winacl.mjs` | Windows private-file protection: resolves trusted system tools, applies a protected DACL, and verifies it before writing secrets. |
| `config.mjs` | Migration v1→v2, save (0600), masking, export/import (secrets excluded, token kept only for the same origin), and `config set` key rules. |
| `setup.mjs` | Setup wizard and `--dry-run`: builds every plan first, then applies them together. Includes the Docker branch (`chooseDockerServer`, with injectable dependencies). |
| `commands.mjs` | `--status`, `--doctor`, `--test`, `--uninstall`, `config`, `--export`/`--import`, `--history`, `notify`. |
| `docker.mjs` | Docker helpers: consent-gated install and daemon start, the pinned ntfy image, labelled containers and ownership checks, run arguments. |
| `ntfy.mjs` | Topic generation, server URL validation, private-host detection, LAN IP detection, `sendPush` (shares the runtime's transport). |
| `toml.mjs` | Codex `config.toml` `notify` merge/unmerge. Used only to migrate away from the 1.x integration. |
| `ui.mjs` | Prompts (works with piped stdin) and colours (respects `NO_COLOR`, `TERM=dumb` and non-TTY output). |
| `adapters/` | One module per agent, declared with `defineAdapter()` in `shared.mjs`. Each one returns plans for install and uninstall. |

Upstream references for each adapter: [docs/AGENT_COMPATIBILITY.md](../docs/AGENT_COMPATIBILITY.md).
