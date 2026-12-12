# Final validation report

| Read | Purpose |
|---|---|
| Dated result sections | Exact candidate, environment, commands and measurements |
| Acceptance criteria / Not verified | Boundaries of each historical run |
| [Final recorded disposition](TARGETED_REMEDIATION.md) | Later owner decision, main integration and publication |

**Historical measurements:** retained results are not fresh checks of the present working tree. Earlier pending publication and qualification statements must be read with the later updates.

## External qualification (2026-12-10)

Full evidence: [EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md).

| Check | Result |
| :--- | :--- |
| Tests | 172 tests: 170 pass, 0 fail, 2 skipped |
| Coverage | 97.61 % lines, 88.23 % branches, 98.45 % functions |
| Package | 26 files, 56.2 kB packed, 177.6 kB unpacked, 0 dependencies |
| `git diff --check` | clean |
| Real Docker (IR-09/10) | LIVE PASS 33/33, Docker Desktop 29.10.1 |
| Live agents | OpenCode V1 1.3.17 and 1.19.6, V2 2.4.5 and 2.5.0 (stub model). The other 7 agents: not run |
| Semgrep 1.187.0, CI rules | 0 findings |
| Trivy fs | 0 findings |
| Trivy image (amd64, arm64) | 0 HIGH/CRITICAL, 8 UNKNOWN |
| Release rehearsal | 24/24, non-publishing |

Still not verified: phone delivery, live Claude Code, Codex, Gemini, Copilot, Cursor, Qoder and Pi, and npm trusted publication.

The 2026-12-09 statements below are kept as recorded. Where they say "not run locally" (Semgrep, Trivy) or "a real Docker engine" is not verified, the table above supersedes them.

## Remediation candidate (2026-12-09)

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

These checks were run after the independent-audit remediation, at code commit `cdd0422` on `feat/production-readiness`, on Windows 11 Pro with Node v26.2.0 and npm 12.2.1. Linux and macOS are covered only by CI on PR #6. These are the implementer's results, **not independent acceptance**. Requalification is pending ([REQUALIFICATION_HANDOFF.md](REQUALIFICATION_HANDOFF.md)).

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **166 tests: 164 pass, 0 fail, 2 skipped** (POSIX-only file-mode tests) |
| Coverage gate (≥ 90 % lines, ≥ 85 % branches) | `npm run coverage` | **97.29 % lines, 87.93 % branches, 98.43 % functions**: pass (no coverage exclusions changed) |
| Package | `npm run check:package` | 26 files, 55,817 B packed, 177,290 B unpacked, **0 runtime and 0 dev dependencies**, installs and runs from the tarball |
| Workflow syntax | PyYAML `safe_load` on all 6 workflows | all parse (the `9b03d8f` `release.yml` failed at line 79, column 265) |
| actionlint | CI job `workflows` (v1.7.12, sha256-pinned) | **not run locally**; result comes from CI |
| Static analysis | Semgrep, Trivy, CodeQL | **not run locally** (CLIs not installed, MCP servers unavailable); CI `security.yml`/`codeql.yml` |
| Tarball smoke (DEMO commands) | `npm pack` → install into a temp prefix → throwaway `HOME`/`USERPROFILE`/`CLI_PING_HOME`, agent variables cleared, server `127.0.0.1:9` | `--version` 2.0.0, `--dry-run`, setup, `--status`, `notify` start/done (`below_min_duration`), `--export` (no topic/endpoint/token), `--uninstall --yes` (Claude hooks removed): all exit 0 |
| Performance | `node scripts/bench.mjs . 20` × 2 | see [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md); within noise of the previous candidate |
| Real-profile guard | hash snapshot of the developer's agent configs before/after every run | unchanged |

Not verified: live agents, physical phone delivery, a real Docker engine, npm trusted publishing (not configured; nothing was published).

---

</details>

## Previous candidate `9b03d8f` (superseded)

The branch is `feat/production-readiness`, and the baseline is `6b9c973` (1.1.0 source). The checks below were run on 2026-12-08 on Windows 11 with Node v26.2.0 and npm 12.2.1. Linux and macOS are covered only by CI.

## Local results (fresh run)

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Check | Command | Result |
|---|---|---|
| Unit and integration tests | `npm test` | **100 tests: 99 pass, 0 fail, 1 skipped** (POSIX file mode, not applicable on Windows) |
| Coverage gate (≥ 90 % lines, ≥ 85 % branches) | `npm run coverage` | **96.85 % lines, 86.30 % branches, 98.14 % functions**: pass |
| Package | `npm run check:package` | 25 files, 45.3 kB packed, 145.3 kB unpacked, **0 dependencies**, no install scripts, installs and runs from the tarball |
| End-to-end smoke | isolated `CLI_PING_HOME` + local HTTP sink, real `bin/cli-ping.mjs` | 10 of 10 checks passed (listed below) |
| Public metrics | `node scripts/adoption-metrics.mjs` | Works. Downloads are reported as `n/a` because the npm API has no data yet |

The smoke checks were:

1. `--version` prints 2.0.0.
2. `--dry-run` writes nothing.
3. Setup succeeds.
4. Setup sends the test push.
5. Claude hooks are registered.
6. `--status` masks the topic.
7. `--doctor` passes and does not leak the topic.
8. A task shorter than `minSeconds` is filtered.
9. The input alert is delivered, and minimal privacy hides the message.
10. `--uninstall` removes all hooks and state.

</details>

## Before and after

| Metric | Baseline (1.1.0) | 2.0.0 |
|---|---|---|
| Tests | 26 | 100 |
| Coverage lines / branches | 86.41 % / 75.22 % (runner not measurable) | 96.85 % / 86.30 % (runner included) |
| Packed size | 32.3 kB | 45.3 kB (budget 80 kB) |
| Dependencies | 0 / 0 | 0 / 0 |
| `--version` start-up | 74.8–98.5 ms | 59.7–59.8 ms |
| Hook overhead, `done` to local sink | 100.2–123.8 ms | 106.2–136.5 ms |

The full method is in [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Acceptance criteria

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Area | Status |
|---|---|
| Nothing sensitive is sent by default | ✓ `minimal` is the default and is covered by tests and the smoke run |
| Recoverable installation, unrelated config preserved | ✓ transaction with rollback; the contract test runs for every adapter |
| No unrelated Docker containers removed | ✓ label ownership check, with fakes in the tests (no real Docker used) |
| Session isolation, dedup, bounded transport | ✓ security tests |
| The hook never breaks the agent | ✓ exits 0, bounded deadline, stdout contract tested |
| Each of the 8 adapters traceable to upstream docs | ✓ [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md) |
| Live agent verification | ✗ **not done.** No agent was installed or authenticated without approval. Tracked in issue #1 |
| CI on 3 operating systems, CodeQL, Semgrep, Trivy, Scorecard | Workflows committed. Results are pending the first run on the pushed branch; see below |
| Release infrastructure | ✓ `release.yml` with OIDC and provenance. Nothing tagged or published |
| Community files, templates, labels, Discussions, private vulnerability reporting | ✓ |

</details>

## CI on the pushed branch

A plain branch push triggers no workflow; all of them are limited to `main`, PRs, schedules or tags. CI (the 3-OS × 4-Node matrix, coverage, package check), CodeQL and Semgrep/Trivy therefore run on the draft PR from this branch to `main`. Scorecard publishes only after a merge to `main`.

**Result on PR #6 (commit `78e070e`): all 22 checks pass.** They cover:

- Node 20, 22, 24 and 26 on Ubuntu, Windows and macOS
- coverage
- the tarball check on Ubuntu and Windows
- CodeQL
- Semgrep (×2)
- Trivy (×3)

The first run failed in two places, and both were fixed:

- **Node 20/22.** A test fake let the event loop drain; details in commit `fcdb4c1`.
- **CodeQL.** One high alert in a test assertion.

Five medium CodeQL `js/file-access-to-http` alerts remain open by design; see [SECURITY_REPORT.md](SECURITY_REPORT.md#static-analysis-and-supply-chain).

## Not verified

- **Live behaviour of any agent.** See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md#manual-verification-per-agent-fill-in-before-announcing-verified).
- **Real Docker install or start, and real iOS/Android delivery.** Covered by fakes and a local HTTP sink only.
- **Windows ACL on `config.json`** (issue #5).
- **Local Semgrep and Trivy scans**, which only run in CI. The MCP servers failed to connect, and starting containers locally was not allowed.
