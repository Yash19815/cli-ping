# Independent audit remediation

| Read first | Why |
|---|---|
| [Final recorded decision](TARGETED_REMEDIATION.md) | Supersedes earlier release and risk-approval status |
| Findings | Root cause, correction, files, regression tests, commit and remaining limits |
| Test-safety incident | Explains the full-home isolation requirement |

**Historical evidence:** this report records implementation-side remediation, not independent acceptance. Later owner approval does not patch ntfy or remove restrictions.

<details markdown="1">
<summary>Background, original context, and recorded status</summary>

**Targeted update, 2026-12-11:** [TARGETED_REMEDIATION.md](TARGETED_REMEDIATION.md) supersedes historical external-status claims below. Owner verified Claude/Codex completion, Codex trust and public iPhone delivery. ntfy residual risk is **pending owner approval**, not accepted. Managed Docker is now loopback-only; the previous default was LAN despite earlier documentation. Current zero CodeQL inventory does not establish individual historical alert resolution.

| | |
|---|---|
| Reviewed candidate | `9b03d8fe25b6f3c89ff644ad619a25ec6be8d3fc` (verdict: **NOT READY FOR RELEASE**) |
| Remediation range | `9b03d8f..cdd0422` on `feat/production-readiness` (PR #6). Later commits change documentation only |
| Date, platform | 2026-12-09, Windows 11 Pro, Node v26.2.0, npm 12.2.1 |
| Inputs used | `independent-review/CLAUDE_FIX_HANDOFF.md`, `REVIEW_SUMMARY.md`, and, for IR-20, `DOCUMENTATION_REVIEW.md`. The reviewer's holdout fixtures, scripts and evidence were not opened |

**Status vocabulary.** *Fixed and locally verified* means implemented, with new regression tests passing on this machine. *Partially resolved* means part of the requirement is still open. *Externally blocked* means the remaining verification needs an action outside this repository (a live agent, a real Docker engine, npm account setup). **Every finding is pending independent requalification**: these results are the implementer's own and are not acceptance.

**Red check.** The new tests were not run against `9b03d8f` as a batch (that run was declined during the session). Individual tests were watched failing on the defect before the fix where noted, for example IR-01 (the guard failed at `release.yml:79`) and IR-20 (endpoint query accepted). The handoff's reproductions were checked against the source before each change.

</details>

## Findings

<details markdown="1">
<summary>Every finding, correction, regression test, commit, and status</summary>

| ID | Sev | Blocker | Root cause | Correction | Files | Regression tests | Commit | Status / limitations |
|---|---|---|---|---|---|---|---|---|
| IR-01 | P1 | yes | Plain YAML scalars in `run:` contained `: `, so the workflow did not parse | Every `run` is a block scalar; inline logic moved to `scripts/release-check.mjs`; actionlint (pinned v1.7.12, sha256-verified) in CI | `.github/workflows/release.yml`, `ci.yml`, `scripts/release-check.mjs` | `release.test.mjs`: *IR-01: workflow run commands use block scalars…*, *IR-01/17: release notes…* | `f4b08b3` | Fixed and locally verified (PyYAML parses all 6 workflows). actionlint was **not** run locally (downloading it was not permitted in this session); it runs in CI |
| IR-02 | P1 | yes | Token files relied on inherited profile ACLs; atomic replace and custom `CLI_PING_HOME` lost restrictions | Protected DACL (current SID, SYSTEM, Administrators by SID) applied to the temp file before content, verified via SDDL; write refused if protection fails; `icacls`/`whoami` only from an absolute `SystemRoot` | `src/winacl.mjs`, `src/fsutil.mjs`, `src/config.mjs` | `integrity.test.mjs`: 8 × *IR-02 …* (incl. NTFS custom home, refusal paths, POSIX 0600) | `2c30d79`, `95d1cbc` | Fixed and locally verified on Windows NTFS. Non-NTFS refusal tested with simulated failures |
| IR-03 | P1 | yes | Rollback rewrote every planned file from memory, erasing concurrent user edits | Rollback restores only files still holding cli-ping's bytes; otherwise keeps the user's file and writes `<file>.cli-ping-recovery-<ts>`; symlink swaps and planted backup dirs abort | `src/fsutil.mjs` | `integrity.test.mjs`: 7 × *IR-03 …* | `2c30d79` | Fixed and locally verified (caught errors; power loss is not journalled) |
| IR-04 | P1 | yes | Plugin exported a V1 function; OpenCode V2 loader rejects it, V1 ≥ 1.18.29 detects object entrypoints | One dependency-free default object `{id, setup, server}`: V2 `ctx.event.subscribe` + abort cleanup; V1 `server` hook | `src/adapters/opencode.mjs` | `opencode.test.mjs` (4): V1 loader port, V2 subscribe/cleanup, throwing stream, XDG path | `5119940` | Fixed (source-verified against V2 2.4.5 and V1 1.18.29 loader, mock-tested). **Externally blocked**: no live OpenCode run |
| IR-05 | P1 | yes | Dedup key was session + kind only, so distinct approvals and post-completion input were dropped | Identity = session, kind, turn start, upstream request ids, and input content; none without a session id; `wx` marker + in-flight claim; failed sends do not mark | `src/notify-runtime.mjs` | `delivery.test.mjs`: 6 × *IR-05 …* | `74f631f` | Fixed and locally verified |
| IR-06 | P2 | no | Completion deleted the timer, so a repeated Done had no start and bypassed `minSeconds` | Completion renames the timer to `.last`; repeats measure from it; inclusive boundary | `src/notify-runtime.mjs` | `delivery.test.mjs`: 2 × *IR-06 …*; `security.test.mjs` expectation updated | `74f631f` | Fixed and locally verified |
| IR-07 | P2 | yes | Adapters hard-coded `~/.agent` paths | Each adapter honours its documented override (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME`, `PI_CODING_AGENT_DIR` with `~`); installed runtime reads config next to itself | `src/adapters/*.mjs`, `src/notify-runtime.mjs` | `agent-dirs.test.mjs` (4) | `5119940` | Fixed and locally verified. Overlaps issue #4 (see below) |
| IR-08 | P1 | yes | Codex migration restored a stale `notify` backup over a newer user value | Restore only when removing cli-ping's own `notify`; refuse duplicates, tables, malformed spans | `src/toml.mjs` | `toml.test.mjs`: 7 × *IR-08 …* | `2c30d79` | Fixed and locally verified |
| IR-09 | P1 | yes | Replacement removed the working container before the new one ran | Pull → stop → rename (park) → run → health check → remove parked by id after re-verifying; restore on any failure; identical config reused; owner label | `src/docker.mjs` | `docker.test.mjs`: 5 × *IR-09 …* (stateful engine simulator) | `b082aee` | Fixed (simulated engine). **Externally blocked**: real Docker run needs consent |
| IR-10 | P2 | yes | Commands followed whatever `DOCKER_CONTEXT`/`DOCKER_HOST` selected, possibly a remote engine | Engine identified once (`docker context inspect`), non-local refused, every command pinned via `DOCKER_HOST` | `src/docker.mjs`, `src/setup.mjs` | `docker.test.mjs`: 2 × *IR-10 …*; `setup-docker.test.mjs`: 2 × *IR-10 …* | `b082aee` | Fixed (simulated). Endpoint parsing checked against local Docker 29.10.1 output |
| IR-11 | P2 | no | Default export included the topic/endpoint, a bearer capability | Default export keeps only the server origin; `--include-secrets` includes topic and token with a warning; redacted files import only onto the same server | `src/config.mjs`, `src/commands.mjs`, `bin/cli-ping.mjs` | `security.test.mjs`: 2 × *IR-11 …* | `2a2638f` | Fixed and locally verified |
| IR-12 | P2 | no | Only Start pruned state | Pruning on every event; running timers and in-flight claims exempt from the count cap | `src/notify-runtime.mjs` | `delivery.test.mjs`: *IR-12 …* | `74f631f` | Fixed and locally verified |
| IR-13 | P2 | no | Retry-After parsed only delta-seconds | `parseRetryAfter` handles delta-seconds and HTTP-dates; past dates mean now; beyond the deadline stops | `src/notify-runtime.mjs` | `delivery.test.mjs`: 2 × *IR-13 …* | `74f631f` | Fixed and locally verified |
| IR-14 | P3 | no | HTTP 429/5xx branch slept 500 ms after the final attempt | Loop breaks before sleeping on the last attempt | `src/notify-runtime.mjs` | `delivery.test.mjs`: *IR-14 …* (retries 0, 1, 2) | `74f631f` | Fixed and locally verified |
| IR-15 | P2 | yes | Uninstall removed `~/.cli-ping` even when some hooks could not be removed | Residual-hook scan after uninstall; runtime kept, residuals listed, exit 1 | `src/commands.mjs` | `commands.test.mjs`: 2 × *IR-15 …* | `2c30d79` | Fixed and locally verified |
| IR-16 | P2 | no | A failed write/fsync left a secret-bearing temp file | One cleanup scope over open/write/fsync/close/rename | `src/fsutil.mjs` | `integrity.test.mjs`: *IR-16: failure in {step}…* | `2c30d79` | Fixed and locally verified |
| IR-17 | P2 | yes | Publish rebuilt from source, no artifact identity, no tag-move or partial-failure handling | Strict SemVer gate, dated changelog, tag must be on `main`; pack once → artifact + sha256; publish re-checks tag SHA and artifact hash, publishes that file (`next` for pre-releases); idempotent re-runs; GitHub release only if missing | `release.yml`, `scripts/release-check.mjs` | `release.test.mjs`: 4 × *IR-17 …* | `f4b08b3` | Fixed locally (gates tested). **Externally blocked**: npm trusted publisher and `npm` environment not configured; publish path never executed (nothing may be published to test it) |
| IR-18 | P2 | no | Unexpected per-event hook shapes were replaced instead of refused | `assertHookList` on install and uninstall for every touched event; unknown fields preserved | `src/adapters/shared.mjs` | `integrity.test.mjs`: 2 × *IR-18 …* | `5119940` | Fixed and locally verified |
| IR-19 | P2 | yes | Setup did not tell users Codex skips untrusted hooks | Codex reload hint requires trusting hooks in `/hooks`; documented | `src/adapters/codex.mjs`, docs | `cli.test.mjs` (IR-19 assertion in the wizard test) | `5119940` | Fixed. **Externally blocked**: trust flow not checked in a live Codex |
| IR-20 | P3 | no | Docs overstated guarantees; demos used `npx` (registry 1.0.3) | README/PRIVACY/DEMO/compat/perf/security/release docs qualified; endpoint query/fragment now rejected as documented; malformed-JSON hint fixed; DEMO run against the packed tarball | docs, `src/notify-runtime.mjs`, `src/setup.mjs` | `security.test.mjs`: *IR-20 …*; tarball smoke (FINAL_VALIDATION_REPORT) | `cdd0422` + docs commit | Partially resolved: Trivy image HIGH findings not re-triaged; no Scorecard result for this candidate |

</details>

## Release blockers (12)

<details markdown="1">
<summary>Full explanation and supporting context</summary>

**Update 2026-12-11 (`e32d494`).** IR-04: the residual loss of alerts when `opencode run` exits (R-1) is fixed in `737c8b1`; live 14/14 on the four builds, Windows only, stub model. IR-09, IR-10 and IR-17 evidence is unchanged. IR-19 stays open. Details: [EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md).

**Update 2026-12-10 (external qualification; [EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md)).** Implementation-side, not independent acceptance:

- **IR-09 / IR-10:** LIVE PASS on a real Docker Desktop 29.10.1 engine (33/33 checks). Two defects were found and fixed (`bda1873`):
  - a same-port replacement always failed and was rolled back, because Docker Desktop frees the port late;
  - volumes did not follow the container name.
- **IR-04:** LIVE PASS with a stub model on OpenCode 1.3.17, 1.19.6, 2.4.5 and 2.5.0, after three fixes (`dd91539`). Before them, V2 never sent *Task finished*, and V1 sent two alerts for a failed turn. One residual remains: `opencode run` can exit before a slow send finishes (R-1).
- **IR-17:** the release rehearsal passed 24/24, and npm 12 output-format defects were fixed (`ec920ad`). The `npm` environment and trusted publisher are configured (verified read-only), but the first trusted publication has not happened, so IR-17 stays **externally open**.
- **IR-19:** still open. The live Codex `/hooks` trust step needs the owner (manual procedure in the report).
- **IR-20:** the ntfy image was re-triaged. v2.38.4 has 0 HIGH/CRITICAL, but 6 UNKNOWN-severity Go CVEs, accepted pending an upstream rebuild (S-1). Scorecard has no result yet: the repo has never been scored.

IR-01, 02, 03, 04, 05, 07, 08, 09, 10, 15, 17, 19: all implemented with regression tests. External verification remains for IR-04 (live OpenCode), IR-09/10 (real Docker), IR-17 (npm trusted publishing setup; a publish rehearsal is not permitted) and IR-19 (live Codex trust prompt). No blocker has an unresolved implementation defect known to the implementer.

</details>

## Original 28 audit findings (implementation-side)

The independent review scored them 17 pass, 7 partial, 4 fail. Its per-item list was not used here. The remediation touches these items: F-04 (IR-09/10), F-06/F-07 (IR-03, IR-16), F-08 (IR-02, Windows now covered), F-13 (IR-05), F-14 (IR-13/14), F-17 (IR-08, IR-19), F-19 (IR-11), F-21 (IR-01/17; trusted publishing still to be configured), F-23 (IR-04; issue #2). [SECURITY_REPORT.md](SECURITY_REPORT.md) lists all 28 with their current status. All 28 now have an implementation, and F-21 and F-23 still need external verification. Their independent status is pending requalification.

## Overlap with issue #4 (COPILOT_HOME / CODEX_HOME)

IR-07 is a release blocker and names `codex.mjs` and `copilot.mjs`, and IR-19 needs a custom `CODEX_HOME`. Commit `5119940` therefore already resolves `CODEX_HOME` and `COPILOT_HOME` in setup, detection, `--status`, `--doctor` and `--uninstall`, through `agentDir()` in `src/adapters/shared.mjs`, with tests in `test/agent-dirs.test.mjs`. What is left for the contributor: `--doctor` reporting which directory is in use and whether an environment variable selected it, plus any further documentation they planned. The issue was not assigned, commented on or otherwise changed.

## Test-safety incident during remediation

During the IR-07 work, six spawned tests still assumed that `CLI_PING_HOME` relocated agent folders. On 2026-12-09 they installed and then uninstalled hooks in the developer's real profile. That removed the real cli-ping v1 Claude hooks and Codex `notify` line and left four `.cli-ping.bak` files. With the owner's approval, the Codex file was restored byte-for-byte from its backup, the three Claude hooks were rebuilt, and the backups were deleted. To prevent a repeat, `scripts/test-env.mjs` is preloaded by `npm test` and `npm run coverage`. It points `HOME`/`USERPROFILE`/`CLI_PING_HOME` at a temp folder and clears every agent config-dir variable, and every spawn site uses `homeEnv()`. A hash snapshot of the real profile was compared before and after every later test run and showed no change.
