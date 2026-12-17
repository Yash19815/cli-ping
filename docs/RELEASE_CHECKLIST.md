# Release checklist

| Gate | Requirement |
|---|---|
| Prepare | Matching SemVer tag/package version, dated changelog, approved commit on `main` |
| Verify | Tests, coverage, package checks; pack one tarball |
| Publish | Protected `npm` environment, trusted OIDC publishing, same verified artifact |
| Recover | Re-run only when the existing registry tarball is identical |

**Recorded completion:** 2.0.0 publication and provenance succeeded on December 11, 2026. Earlier status tables remain historical. Deployment restrictions and unqualified integrations still apply; see [current recorded decision](TARGETED_REMEDIATION.md).

<details markdown="1">
<summary>Background, original context, and recorded status</summary>

> **Current release status: December 11, 2026.**
>
> This update supersedes historical status statements below.
>
> - Core independently conditionally accepted at 821a95a.
> - Landing page accepted at 49d43d3.
> - PR #6 merged into main at 1447c0f.
> - Main CI, security scanning and Pages deployment passed.
> - Release rehearsal: 24/24 passed.
> - Real Docker qualification: 34/34 passed.
> - Claude and Codex completion and public iPhone delivery observed by the owner.
> - OpenCode Windows stub-model qualification completed; delivery remains best effort.
> - Five integrations remain pending live lifecycle qualification.
> - Restricted ntfy residual risk explicitly approved by the owner.
> - Six reviewed CodeQL alerts remain open; six historical alerts are fixed.
> - npm environment and trusted publishing successfully exercised during publication.
> - npm latest is 2.0.0; registry integrity matches the verified release tarball.
> - All release preparation changes must pass through a pull request.
> - OIDC publication succeeded in workflow 48735041486. SLSA v1 provenance metadata is present, and isolated Windows npx execution returned 2.0.0.

> **Update 2026-12-10.** The rows in the status table below were recorded earlier and are kept as recorded; this note supersedes them:
> - The `npm` environment (reviewer, `v*.*.*` tags) and the npm trusted publisher are configured (environment verified read-only; the trusted publisher can only be checked on npmjs.com), but they have never published.
> - The release path was rehearsed without publishing, 24/24 (`scripts/qualify/release-rehearsal.mjs`).
> - Live agent checks: OpenCode only (stub model); see [EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md).
>
> Before tagging:
> - set the 2.0.0 date in the CHANGELOG (verify refuses "Unreleased");
> - confirm CI is green on the final SHA;
> - make sure independent requalification is done.

Releases are cut by pushing a `vX.Y.Z` (or `vX.Y.Z-pre.N`) tag on a commit that is already on `main`. `.github/workflows/release.yml` then runs these jobs:

1. **verify**: `scripts/release-check.mjs verify` requires a strict SemVer tag equal to `package.json` and a *dated* `## [X.Y.Z]` section in `CHANGELOG.md` (an "Unreleased" heading fails). The tagged commit must be an ancestor of `origin/main`. Then tests, coverage gate and package check run, and the tarball is packed **once** and uploaded as an artifact with its sha256 and npm integrity.
2. **publish** (environment `npm`, waits for approval): re-checks that the tag still points at the verified commit, downloads the artifact, verifies its sha256, and publishes **that file** through trusted publishing (OIDC, no token, automatic provenance). Pre-releases go to the `next` dist-tag, others to `latest`.
3. **github-release**: creates the release (marked pre-release when applicable) with the changelog section as notes.

**Recovery.** Every job can be re-run from the Actions tab. If the version is already on npm with the identical tarball, publish succeeds without publishing again; if npm has *different* contents for that version, it fails and you release the next patch version. The GitHub release is created only if it does not exist yet.

**Validation of the workflow itself.** CI runs a pinned, checksum-verified `actionlint` on every PR, and `test/release.test.mjs` tests the release gates and rejects plain YAML scalars that contain `: `. A green PR check is not a release rehearsal: the publish path itself has not run (nothing has been published to test it).

Before the first release, complete the one-time setup in [MAINTAINER_SETUP.md](MAINTAINER_SETUP.md).

</details>

## 2.0.1 candidate status

| Item | Status |
|---|---|
| Branch | `fix/v2.0.1-live-issues` (draft PR; not tagged, not published, `package.json` still `2.0.0`) |
| Issues | #10: corrected after independent acceptance rounds 1 and 2 and the round 3 self-review (session lifecycle model with separate turn, hold and session ownership; owner-checked lock; version-aware `Interrupt`); live-qualified with a stub model, including `Interrupt` delivery through an Agent SDK interrupt; strict persistent-server policy approved. Real-model checks and terminal Esc pending; independent round 3 acceptance pending. #3: documented (live check pending). #1: partially qualified. |
| Live agent checks | Claude Code 2.1.346 and OpenCode 1.3.17 (stub model, Windows); see the [v2.0.1 matrix](AGENT_COMPATIBILITY.md#v201-qualification-matrix) |
| Manual checks still required | [MANUAL_QUALIFICATION.md](MANUAL_QUALIFICATION.md) |
| Before tagging | Set the version to `2.0.1`, date the CHANGELOG, and follow the steps below with `2.0.1` |

## 2.0.0 status

| Item | Status |
|---|---|
| `package.json` version | `2.0.0` (not tagged, not published) |
| CHANGELOG | `## [2.0.0] — Unreleased`; the release gate fails until you set the date |
| Tests and coverage on the Windows dev machine | see [FINAL_VALIDATION_REPORT.md](FINAL_VALIDATION_REPORT.md) for the exact SHA, counts and coverage |
| CI on Linux, macOS and Windows | runs on PR #6; check every workflow (not only the required checks) before you tag |
| Release workflow | parses (PyYAML) and is linted by actionlint in CI; never executed end to end |
| Package check | 26 files, about 55 kB packed, 0 dependencies, installs and runs from the tarball |
| npm trusted publisher and `npm` environment | **manual: not configured yet** |
| Live agent checks | **none yet**; see the table below |
| Independent requalification | **pending**: see [REQUALIFICATION_HANDOFF.md](REQUALIFICATION_HANDOFF.md) |
| npm `latest` today | `1.0.3`; 1.1.0 was tagged but never published |

## Steps

```sh
git switch main && git pull                 # after the PR is merged
npm test && npm run coverage && npm run check:package
# edit CHANGELOG.md: "## [2.0.0] — 2026-MM-DD"
# Commit release preparation on a feature branch, open a PR, and merge after CI.
# Synchronize local main to the approved merge commit before tagging.
git tag -s v2.0.0 -m "v2.0.0"               # -a if you do not sign tags
git push origin v2.0.0
# approve the "npm" deployment in the Actions tab
```

Afterwards:

- `npm view cli-ping@2.0.0 dist.attestations` shows the provenance attestation.
- `npm view cli-ping@2.0.0 dist.integrity` equals the `integrity` output of the verify job.
- `npx cli-ping@2.0.0 --version` prints `2.0.0`.
- Announce the release only after these checks succeed (see [LAUNCH_PLAN.md](https://github.com/Yash19815/cli-ping/blob/main/docs/LAUNCH_PLAN.md)).

**Never** move or re-push an existing tag (publish refuses a moved tag). If a release is broken, publish `2.0.1`. Use `npm deprecate` instead of `npm unpublish`.

## Manual verification per agent (fill in before announcing "verified")

Test the candidate from the checkout or its tarball, not `npx`. A throwaway `CLI_PING_HOME` alone does not isolate agent configs; the steps are in [DEMO.md](DEMO.md#live-agent-check-also-fills-the-compatibility-matrix).

| Agent | Version | OS | Done | Input/permission | No duplicates | Tester |
|---|---|---|---|---|---|---|
| Claude Code | 2.1.346 | Windows 11 | ✓ Live (stub model), including background waits (ordering and duration checked) | Synthetic only (`-p` has no prompts) | ✓ one alert per finite logical task. A running server: no *Done* (strict policy). `Interrupt` registered, no warning; delivered live (SDK interrupt), held background work survives it. | v2.0.1 candidate, round 3 remediation, 2026-12-13 |
| OpenAI Codex CLI | 0.172.0 (installed, not run) | | Synthetic | Synthetic | | |
| Gemini CLI | | | Synthetic | Synthetic | | |
| GitHub Copilot CLI | | | Synthetic | Synthetic | | |
| Cursor CLI | | | Synthetic (desktop schema; CLI unconfirmed, #3) | — | | |
| Qoder CLI | | | Synthetic | Synthetic | | |
| OpenCode | 1.3.17 | Windows 11 | ✓ Live (stub model) 14/14 | ✓ Live (permission) | ✓ | v2.0.1 candidate qualification, 2026-12-13 |
| Pi Coding Agent | | | Mock | Mock | | |

"Synthetic" means `scripts/qualify/agents-synthetic.mjs` ran the installed hook commands with documented payloads. It does not count as a live check. Real-model and missing-agent steps are in [MANUAL_QUALIFICATION.md](MANUAL_QUALIFICATION.md).

Copy the completed rows into the *Level* column of [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md).

## Distribution channels

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Channel | Evaluation | Recommendation |
|---|---|---|
| **npm / npx** | Already the primary channel. Works on every OS that has Node 20+ and needs no extra packaging. Trusted publishing adds provenance. | Keep as the primary channel. |
| **Homebrew** | A personal tap (`Yash19815/homebrew-tap`) with a formula that `depends_on "node"` and installs the npm tarball is straightforward. homebrew-core would need notability (stars and usage) that the project does not have yet. Each release needs a formula bump, which a workflow could automate. | Optional later, once there is demand. Not worth the maintenance yet. |
| **Scoop** | A bucket manifest that depends on `nodejs` and shims `bin/cli-ping.mjs` is simple; the update can be automated with `checkver`/`autoupdate` from the npm registry. | Optional later, Windows-only. Lower priority than Homebrew. |
| **WinGet** | Expects an installer or a portable executable. A Node script package would need a Node single-executable build (SEA) per architecture, plus code signing to avoid SmartScreen warnings. | Not recommended until there is a reason to ship a standalone binary. |

None of these channels removes the dependency on Node.js, which is required in any case to run the hook runtime.

</details>
