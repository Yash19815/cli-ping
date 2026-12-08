# Progress — feat/production-readiness

## Current phase

Phase 1 complete. Next: Phase 2.

## Baseline

- Commit: `6b9c9733276dfa935fb756698502b8c2f115b9c4`
- Tests: 26 pass / 0 fail
- Coverage: 86.41 % lines, 75.22 % branches (hook runner not measurable: template string)
- Package: 22 files, 32.3 kB packed, 111.8 kB unpacked
- Dependencies: 0 runtime, 0 dev

## Completed

- [x] Phase 0 — audit (`docs/AUDIT.md`), plan (`docs/IMPLEMENTATION_PLAN.md`), baseline bench (`scripts/bench.mjs`)
- [x] Phase 1 — security, privacy, config integrity
  - Hook runtime moved to a real module (`src/notify-runtime.mjs`), copied verbatim at install
  - Privacy modes minimal (default) / standard / detailed + best-effort redaction (F-01)
  - Plan-based transactional writes, backups, rollback, change detection, setup lock, symlink handling (F-06, F-07, F-20)
  - Config 0600, schema validation, v1→v2 migration, malformed files never overwritten (F-08)
  - Docker: no curl|sh, no sudo, consent required, pinned digest, labelled containers, ownership check, explicit bind address, opt-in auth/upstream (F-02..F-05, F-11)
  - Hashed agent-scoped session keys, claim-once timers, dedup markers, bounded state (F-12..F-15)
  - Bounded transport: total deadline, ≤2 retries, redirect refused, auth not retried, RFC 2047 titles (F-16..F-19)
  - Claude Notification matcher; Codex lifecycle hooks; Copilot agentStop (F-09, F-10)
  - Legacy `setup-ai-ntfy.ps1` removed; `docs/PRIVACY.md`
  - Tests: 61 (60 pass, 1 skipped on Windows: POSIX file mode)

## Pending

- [ ] Phase 2 — agent compatibility, generic integration
- [ ] Phase 3 — user features
- [ ] Phase 4 — tests, coverage, CI, security tooling, performance
- [ ] Phases 5–6 — presentation, community
- [ ] Phase 7 — release infrastructure
- [ ] Phases 8–9 — launch plan, impact evidence
- [ ] Phase 10 — acceptance

## Continuation

Work in the `feat/production-readiness` worktree. Run `npm test` before each commit.
