# Progress — feat/production-readiness

**Dated work log:** earlier "pending" items describe their original sessions. The later [final owner decision and release completion](docs/TARGETED_REMEDIATION.md) supersede those status statements without removing restrictions.

## Current phase

Targeted RR-01–RR-05 remediation (2026-12-11): rehearsal 24/24; tests 185 passed, 2 expected skips; coverage 97.37/88.02/97.85; package/diff checks pass. Managed Docker is now loopback-only; ntfy residual risk awaits owner approval. Owner security inventory and Claude/Codex/iPhone observations are recorded with attribution. See [TARGETED_REMEDIATION.md](docs/TARGETED_REMEDIATION.md). Independent-review artifacts remain unchanged.

Independent audit of `9b03d8f`: **NOT READY** (20 findings, 12 blockers). Remediation implemented on this branch (`9b03d8f..cdd0422` plus docs). Implementation-side results are in `docs/AUDIT_REMEDIATION.md`, and **independent requalification is pending** (`docs/REQUALIFICATION_HANDOFF.md`). At `9b03d8f`, 22 check runs were green, but the release workflow did not parse; check every workflow, not only the PR checks.

## Baseline

- Commit: `6b9c9733276dfa935fb756698502b8c2f115b9c4`
- Tests: 26 pass / 0 fail
- Coverage: 86.41 % lines, 75.22 % branches (the hook runner could not be measured because it was a template string)
- Package: 22 files, 32.3 kB packed, 111.8 kB unpacked
- Dependencies: 0 runtime, 0 dev

## Final (2026-12-08, Windows 11, Node 26.2.0)

- Tests: 100 (99 pass, 0 fail, 1 POSIX-only skip)
- Coverage: 96.85 % lines, 86.30 % branches
- Package: 25 files, 45.3 kB packed, 145.3 kB unpacked, 0 dependencies
- Smoke: 10/10 (see `docs/FINAL_VALIDATION_REPORT.md`)

## Remediation (2026-12-09, Windows 11, Node 26.2.0)

- Tests: 166 (164 pass, 0 fail, 2 POSIX-only skips)
- Coverage: 97.29 % lines, 87.93 % branches, 98.43 % functions
- Package: 26 files, 55,817 B packed, 177,290 B unpacked, 0 dependencies
- Tarball smoke of the DEMO commands: pass; release workflow parses (PyYAML)
- [x] IR-01…IR-20 implemented (14 fixed and locally verified, 5 with an external verification step, IR-20 partial)

## Completed

<details markdown="1">
<summary>Full explanation and supporting context</summary>

- [x] Phase 0: `docs/AUDIT.md`, `docs/IMPLEMENTATION_PLAN.md`, baseline benchmark
- [x] Phase 1: privacy modes, transactional config, Docker safety, session isolation, bounded transport (F-01…F-20)
- [x] Phase 2: adapters re-verified against upstream, `docs/AGENT_COMPATIBILITY.md`, generic `cli-ping notify`
- [x] Phase 3: `--doctor`, `--dry-run`, config get/set/reset, quiet hours, priorities, export/import, history
- [x] Phase 4: CI on 3 OS × Node 20–26, coverage gate, CodeQL, Semgrep, Trivy, Scorecard, Dependabot, package check, `docs/PERFORMANCE_REPORT.md`
- [x] Phase 5: README redesign, SVG logo, banner and social preview, `docs/DEMO.md`; repo description and topics set
- [x] Phase 6: CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, SUPPORT, ROADMAP, CHANGELOG (Keep a Changelog, history corrected to match the tags), issue and PR templates, `.gitattributes`. Discussions, private vulnerability reporting and labels enabled. Issues #1–#5 filed
- [x] Phase 7: `release.yml` (OIDC trusted publishing with provenance), version 2.0.0 prepared (not tagged), `docs/RELEASE_CHECKLIST.md`, `docs/MAINTAINER_SETUP.md`
- [x] Phase 8: `docs/LAUNCH_PLAN.md` (drafts only), `scripts/adoption-metrics.mjs`
- [x] Phase 9: `docs/OPEN_SOURCE_IMPACT.md`. On verified numbers, no eligibility threshold is met yet
- [x] Phase 10: fresh tests, coverage, package check and smoke run; `docs/FINAL_VALIDATION_REPORT.md`, `docs/SECURITY_REPORT.md`

</details>

## Maintainer actions (manual)

<details markdown="1">
<summary>Full explanation and supporting context</summary>

**Update 2026-12-11:** PR #7 is merged into the branch. R-1 is fixed (`737c8b1`, races in `e32d494`), so "decide on R-1" below is done, and "PR #7 needs review and a rebase" is done. Owner commands for the security settings, the container and the manual tests are in [docs/EXTERNAL_QUALIFICATION_REPORT.md](docs/EXTERNAL_QUALIFICATION_REPORT.md) §4.2 and §10. Next: manual tests, settings, then independent requalification of the head of the branch.

**Update 2026-12-10:** see [docs/EXTERNAL_QUALIFICATION_REPORT.md](docs/EXTERNAL_QUALIFICATION_REPORT.md).

Items 2 and 6 below are partly done:
- The `npm` environment and trusted publisher are configured but have never published.
- The "Protect main" ruleset exists, without required checks.

Item 5 needs owner risk approval: ntfy v2.38.4 has 0 HIGH/CRITICAL in owner scans and eight UNKNOWN entries representing six unique CVEs per architecture. Targeted remediation enforces loopback-only managed Docker; residual risk has not been accepted. See docs/TARGETED_REMEDIATION.md.

Item 3 is partly done: OpenCode was run live with a stub model, and manual procedures are written for Claude Code and Codex.

New:
- run the manual Claude/Codex/phone tests;
- decide on R-1;
- dismiss the false-positive alerts;
- PR #7 needs review and a rebase.

1. Review the draft PR, then merge it when satisfied.
2. Configure the npm trusted publisher and the `npm` environment (`docs/MAINTAINER_SETUP.md`).
3. Live-check the agents (issue #1), including the Codex `/hooks` trust step and OpenCode V2.
4. Have the corrected candidate independently requalified. Tag `v2.0.0` only after that (`docs/RELEASE_CHECKLIST.md`).
5. Triage the Trivy HIGH findings in the pinned ntfy image.
6. Upload the social preview PNG, and optionally add a branch ruleset.

</details>

## Continuation

Work directly in the repository on `feat/production-readiness` (no extra worktrees or branches). Run `npm test` before each commit; it preloads `scripts/test-env.mjs` so tests never touch the real profile. Issue #4 (COPILOT_HOME/CODEX_HOME) is left to an external contributor; see the overlap note in `docs/AUDIT_REMEDIATION.md`.
