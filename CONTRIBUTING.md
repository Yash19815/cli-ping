# Contributing to cli-ping

| Task | Command or reference |
|---|---|
| Test | `npm test` |
| Check coverage | `npm run coverage` |
| Check distributable | `npm run check:package` |
| Add an adapter | [Adapter steps](#adding-or-updating-an-agent-adapter) |
| Publish | [Maintainer release process](docs/RELEASE_CHECKLIST.md) |

**Isolation:** `CLI_PING_HOME` alone does not isolate agent settings. Use the complete scratch-home example below.

Thanks for helping. Live compatibility reports, bug reports with steps to reproduce, and small focused pull requests are the most useful contributions.

## Ground rules

- **Zero dependencies.** The package uses only Node.js built-ins, both at runtime and in development. A PR that adds a dependency, even a dev dependency, needs a maintainer's agreement in an issue first.
- **The hook runtime (`src/notify-runtime.mjs`) stays self-contained.** It may import only `node:` modules, because it is copied to `~/.cli-ping/notify.mjs` and must keep working after npx clears its cache. `scripts/check-package.mjs` enforces this.
- **The runtime must never break the agent.** It always exits `0`, writes nothing to stdout except `{}` with `--json-stdout`, and finishes within the configured time budget.
- **Privacy by default.** Nothing from the agent's payload beyond the event type may reach the network unless the user chose `privacy: detailed`.
- **Do not modify user files you cannot parse.** Adapters return *plans* (see `src/fsutil.mjs`), and setup applies them as one transaction.

## Development

```sh
git clone https://github.com/Yash19815/cli-ping.git
cd cli-ping
npm test                 # node --test, no install step
npm run coverage         # fails below 90 % lines / 85 % branches
npm run check:package    # tarball contents, size budget, install from tarball
node scripts/bench.mjs . 20
```

`npm test` and `npm run coverage` preload `scripts/test-env.mjs`. It isolates `HOME`, `USERPROFILE` and cli-ping's home, and clears agent-specific config overrides. Spawned CLIs use `homeEnv(home)`. Docker uses fakes; tests install or start nothing.

To try your working copy against a scratch home:

```sh
export SCRATCH_HOME="$(mktemp -d)"
export HOME="$SCRATCH_HOME" USERPROFILE="$SCRATCH_HOME" CLI_PING_HOME="$SCRATCH_HOME"
unset CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME COPILOT_HOME XDG_CONFIG_HOME PI_CODING_AGENT_DIR
node bin/cli-ping.mjs --dry-run
```

On PowerShell, set `$env:HOME`, `$env:USERPROFILE` and `$env:CLI_PING_HOME` to the same scratch folder and clear the same agent overrides. See the [demo isolation example](docs/DEMO.md).

## Adding or updating an agent adapter

1. Link the agent's official hook or plugin documentation in `docs/AGENT_COMPATIBILITY.md`, including the date you read it. Do not guess event names.
2. Add `src/adapters/<id>.mjs` using `defineAdapter()` with `planInstall`/`planUninstall`, and register it in `src/adapters/index.mjs`. Add the display name to `AGENT_IDS` in the runtime.
3. Only register events that mean *finished*, *needs the user* or *failed*. Avoid events that fire mid-turn or duplicate one another.
4. If the agent adds plain hook stdout to the model context, do **not** pass `jsonStdout`. If it requires JSON output, pass it.
5. Tests: `test/compat.test.mjs` already runs the contract (idempotent install, user config preserved, clean uninstall) for every adapter in `CLI_ADAPTERS`. Add payload tests for any new fields.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `ci:` …). Mark breaking changes with `!`.
- Keep each PR to one topic. Include tests for behaviour changes, and update `CHANGELOG.md` under *Unreleased*.
- CI must pass on all platforms. Never weaken an assertion to make a test pass.

## Releasing (maintainers)

Releases are published from GitHub Actions with npm trusted publishing and provenance. See [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md). Once trusted publishing is configured, do not publish from a local machine.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).

## Superseded wording

<details markdown="1">
<summary>Earlier wording retained for history; use the corrected guidance above</summary>

These excerpts are historical and do not describe current behavior.

````text
Tests never touch your real home directory: they set `CLI_PING_HOME` to a temp folder. Docker is replaced by fakes in the tests, so nothing is installed or started.
````

````text
CLI_PING_HOME=$(mktemp -d) node bin/cli-ping.mjs --dry-run
````

</details>
