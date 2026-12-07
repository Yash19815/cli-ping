# `.github/workflows/`

GitHub Actions workflows.

> This file lives in `workflows/` on purpose. GitHub shows a `README.md` in `.github/` on the repository home page instead of the root `README.md`.

## `ci.yml`: CI

| Setting | Value |
| :--- | :--- |
| Triggers | `push` to `main`, `pull_request` targeting `main` |
| OS matrix | `ubuntu-latest`, `windows-latest`, `macos-latest` |
| Node matrix | `18`, `20`, `22` |
| `fail-fast` | `false`: all 9 jobs run even if one fails |
| Job name | `Node <version> on <os>` |

Steps:

1. `actions/checkout@v4`
2. `actions/setup-node@v4` with the matrix Node version
3. `npm test` (`node --test`)

There is no `npm install` step. The package has no dependencies, so none is needed.

## Reproducing a CI failure locally

```bash
npm test
```

To match a specific Node version, use a version manager:

```bash
# nvm (macOS/Linux)
nvm install 18 && nvm use 18 && npm test

# fnm (any OS)
fnm use 18 && npm test
```

Common platform-specific causes:

- **Windows-only failure.** Look for path separators, `PATHEXT` binary lookup, or `\r\n` line endings in TOML/JSON fixtures.
- **Node 18-only failure.** Look for ESM loading of `.js` plugin files that lack a `"type": "module"` `package.json`, or for APIs newer than Node 18.
- **macOS-only failure.** Look for symlinked temp directories (`/var` → `/private/var`). The runner resolves `argv[1]` with `fs.realpathSync()` for this reason.

## Publishing

No workflow publishes to npm. Releases are manual through `update-package.ps1` in the repository root. See the root [README](../../README.md#updating-and-publishing-releases).
