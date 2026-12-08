# Release checklist

Releases are cut by pushing a `vX.Y.Z` tag. `.github/workflows/release.yml` then runs these steps:

1. Verifies that the tag matches `package.json` and that `CHANGELOG.md` has a `## [X.Y.Z]` section.
2. Runs the tests, the coverage gate and the package check.
3. Waits for approval in the `npm` environment.
4. Runs `npm publish` through trusted publishing (OIDC, no token), with automatic provenance.
5. Creates the GitHub release with the changelog section as its notes.

Before the first release, complete the one-time setup in [MAINTAINER_SETUP.md](MAINTAINER_SETUP.md).

## 2.0.0 status

| Item | Status |
|---|---|
| `package.json` version | `2.0.0` (not tagged, not published) |
| CHANGELOG | `## [2.0.0] — Unreleased`; set the date when you tag |
| Tests and coverage on the Windows dev machine | 100 tests (99 pass, 1 POSIX-only skip); 96.85 % lines / 86.30 % branches |
| CI on Linux and macOS | runs on the PR; check the results before you tag |
| Package check | 25 files, 45.3 kB packed (145.3 kB unpacked), 0 dependencies, installs and runs from the tarball |
| npm trusted publisher and `npm` environment | **manual: not configured yet** |
| Live agent checks | **none yet**; see the table below |
| npm `latest` today | `1.0.3`; 1.1.0 was tagged but never published |

## Steps

```sh
git switch main && git pull                 # after the PR is merged
npm test && npm run coverage && npm run check:package
# edit CHANGELOG.md: "## [2.0.0] — 2026-MM-DD"
git commit -am "chore(release): v2.0.0"
git tag -s v2.0.0 -m "v2.0.0"               # -a if you do not sign tags
git push origin main v2.0.0
# approve the "npm" deployment in the Actions tab
```

Afterwards:

- `npm view cli-ping@2.0.0 dist.attestations` shows the provenance attestation.
- `npx cli-ping@2.0.0 --version` prints `2.0.0`.
- Announce the release only after both checks succeed (see [LAUNCH_PLAN.md](LAUNCH_PLAN.md)).

**Never** move or re-push an existing tag. If a release is broken, publish `2.0.1`. Use `npm deprecate` instead of `npm unpublish`.

## Manual verification per agent (fill in before announcing "verified")

Use a throwaway `CLI_PING_HOME` if you prefer; the steps are in [DEMO.md](DEMO.md#live-agent-check-also-fills-the-compatibility-matrix).

| Agent | Version | OS | Done | Input/permission | No duplicates | Tester |
|---|---|---|---|---|---|---|
| Claude Code | | | | | | |
| OpenAI Codex CLI | | | | | | |
| Gemini CLI | | | | | | |
| GitHub Copilot CLI | | | | | | |
| Cursor CLI | | | | | | |
| Qoder CLI | | | | | | |
| OpenCode | | | | | | |
| Pi Coding Agent | | | | | | |

Copy the completed rows into the *Level* column of [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md).

## Distribution channels

| Channel | Evaluation | Recommendation |
|---|---|---|
| **npm / npx** | Already the primary channel. Works on every OS that has Node 20+ and needs no extra packaging. Trusted publishing adds provenance. | Keep as the primary channel. |
| **Homebrew** | A personal tap (`Yash19815/homebrew-tap`) with a formula that `depends_on "node"` and installs the npm tarball is straightforward. homebrew-core would need notability (stars and usage) that the project does not have yet. Each release needs a formula bump, which a workflow could automate. | Optional later, once there is demand. Not worth the maintenance yet. |
| **Scoop** | A bucket manifest that depends on `nodejs` and shims `bin/cli-ping.mjs` is simple; the update can be automated with `checkver`/`autoupdate` from the npm registry. | Optional later, Windows-only. Lower priority than Homebrew. |
| **WinGet** | Expects an installer or a portable executable. A Node script package would need a Node single-executable build (SEA) per architecture, plus code signing to avoid SmartScreen warnings. | Not recommended until there is a reason to ship a standalone binary. |

None of these channels removes the dependency on Node.js, which is required in any case to run the hook runtime.
