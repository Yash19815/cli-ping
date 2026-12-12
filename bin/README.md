# bin/

**Entry point:** argument parsing and command dispatch. Use `node bin/cli-ping.mjs --help` when running from source.

<details markdown="1">
<summary>Argument parsing, lazy loading, and exit codes</summary>

`cli-ping.mjs` is the npm `bin` entry. It parses arguments (`--flag`, `--flag value`, `--flag=value`, positionals), prints `--help`/`--version` without loading anything else, and lazily imports `src/setup.mjs` and `src/commands.mjs` for the other commands.

Exit codes: `0` for success; `1` for an error or a failed check (for example `--doctor` finding a problem, or `--test` failing to deliver); `130` when interrupted.

All commands: `cli-ping --help`, or the [README](../README.md#commands).

</details>
