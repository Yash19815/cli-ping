# Requalification handoff

| Use this handoff for | Reference |
|---|---|
| Map original issues | Findings summary and named regression tests |
| Reproduce checks | Commands and external verification limits |
| Read later outcomes | [Targeted remediation and final owner decision](TARGETED_REMEDIATION.md) |

**Historical handoff:** candidate hashes, pending-review statements and implementation-side evidence remain as recorded. Independent-review holdout material remains untouched.

## Targeted RR-01–RR-05 update (2026-12-11)

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

See [TARGETED_REMEDIATION.md](TARGETED_REMEDIATION.md) for current remediation, evidence attribution, limits and final gate results. This update supersedes historical pending/status statements below. RR-01 removes Bash/WSL dependence and validates Git/npm subprocess status before parsing. RR-02 records the owner's authenticated current inventory without claiming historical CodeQL resolutions. RR-03/04 correct compatibility claims and document best-effort OpenCode delivery. RR-05 restricts managed Docker to loopback while upstream CVEs and owner risk approval remain open. Independent-review artifacts remain untouched; only the requested Claude handoff was read.

This hands the corrected 2.0.0 candidate to an independent reviewer. It is the implementer's account only; please verify it against the code rather than relying on it.

| | |
|---|---|
| Original candidate | `9b03d8fe25b6f3c89ff644ad619a25ec6be8d3fc` |
| Corrected candidate | the head of `feat/production-readiness` on PR #6 (`git rev-parse origin/feat/production-readiness`). The last code-changing commit is `cdd0422`; later commits touch only `docs/`, `progress.md` and `test/README.md` |
| Remediation map | [AUDIT_REMEDIATION.md](AUDIT_REMEDIATION.md): root cause, fix, files, tests, commit and status per finding |
| Local results | [FINAL_VALIDATION_REPORT.md](FINAL_VALIDATION_REPORT.md) |
| Unchanged | the reviewer's `independent-review/` folder (local, untracked, holdouts unopened) |

</details>

## Findings summary

20 findings (P1 × 7, P2 × 11, P3 × 2), all with an implementation and regression tests. Implementation-side: 14 are fixed and locally verified. IR-04, IR-09, IR-10, IR-17 and IR-19 are fixed, but their last verification step is external. IR-20 is partially resolved (Trivy image triage and a candidate Scorecard result are open). The release blockers IR-01, 02, 03, 04, 05, 07, 08, 09, 10, 15, 17 and 19 are all implemented.

## Tests added (new files and named tests)

- `test/integrity.test.mjs`: IR-02, IR-03, IR-16, IR-18 (Windows DACL, conditional rollback, temp cleanup, hook-shape refusal)
- `test/delivery.test.mjs`: IR-05, IR-06, IR-12, IR-13, IR-14 (local HTTP sink, isolated state)
- `test/opencode.test.mjs`: IR-04 (ports of the V1 1.18.29 loader detection and the V2 2.4.5 subscribe contract)
- `test/agent-dirs.test.mjs`: IR-07 (every adapter at its relocated folder; CLI status/uninstall with overrides)
- `test/release.test.mjs`: IR-01, IR-17
- additions in `docker.test.mjs` (stateful engine simulator) and `setup-docker.test.mjs` for IR-09/10; `toml.test.mjs` for IR-08; `commands.test.mjs` for IR-15; `security.test.mjs` for IR-11, IR-20; `cli.test.mjs` for IR-19
- `scripts/test-env.mjs`: a preload that isolates every test from the real profile

## Known limitations and remaining external verification

<details markdown="1">
<summary>Full explanation and supporting context</summary>

**Update 2026-12-11. Candidate code: `e32d494`** (test-only fix `65ca638`; CI green) on `feat/production-readiness` (includes contributor PR #7, merged as `fe726f8`).

- R-1 (OpenCode alerts lost on `run` exit) is fixed in `737c8b1`. Please test it independently: slow and silent endpoints, process-tree kill, Linux and macOS (not run live), and the new `--payload-env` and `--detach` flags in `notify-runtime.mjs`.
- `e32d494` fixes two races found by CI: the late turn-timer claim (`endTurn`, `turn_started_ms`) and concurrent in-flight claims. Please attack both.
- Live OpenCode: 14/14 on 1.3.17, 1.19.6, 2.4.5 and 2.5.0 (Windows, stub model).
- 183 tests (181 pass, 2 skip); coverage 97.37 / 88.16 / 97.85 %; release rehearsal 24/24.
- Still open: manual Claude Code, Codex and phone tests, the five uninstalled agents, owner settings and the first trusted publication (report §4.2, §4.3, §10).

**Update 2026-12-10:** [EXTERNAL_QUALIFICATION_REPORT.md](EXTERNAL_QUALIFICATION_REPORT.md) supersedes several items in the list below:

- **Docker:** now qualified on a real engine.
- **OpenCode:** now run live (stub model).
- **Semgrep and Trivy:** run locally.
- **ntfy image:** re-triaged.
- **`npm` environment and trusted publisher:** configured.

Still open: live Claude Code, Codex and the other five agents; the Codex `/hooks` trust step; phone delivery; the first trusted publication; R-1 (`opencode run` exit); Scorecard. To reproduce, run from the repository root:

- `node scripts/qualify/docker-live.mjs` (needs a local Docker engine)
- `node scripts/qualify/opencode-live.mjs <opencode binary> <v1|v2>`
- `node scripts/qualify/release-rehearsal.mjs`

Contributor PR #7 (Issue #4) targets this branch and was not reviewed here. Include it in requalification if it is accepted.

- No coding agent was run live. OpenCode is source- and mock-verified only, Cursor's start event is unverified for the CLI, and the Codex `/hooks` trust step is untested live.
- Docker: only a simulated engine. No real container was pulled, started, replaced or restored.
- Release: the workflow parses and its gates are unit-tested, but the publish path has never run. The npm trusted publisher and the `npm` environment are not configured. actionlint runs in CI; it was not run locally.
- No real phone delivery was checked.
- Semgrep and Trivy were not run locally (CI only). The seven HIGH findings in the pinned ntfy image are not re-triaged.
- Durability covers caught errors, not power loss.
- Some tests were not run against `9b03d8f` to show them failing first (see AUDIT_REMEDIATION.md).

</details>

## Commands

<details markdown="1">
<summary>Commands, examples, and supporting notes</summary>

```sh
git fetch origin feat/production-readiness
git checkout --detach origin/feat/production-readiness && git rev-parse HEAD

npm test                       # preloads scripts/test-env.mjs; never touches the real profile
npm run coverage               # gate: >= 90 % lines, >= 85 % branches
npm run check:package          # 0 deps, size budget, installs from the tarball

# workflow syntax
python -I -c "import sys,yaml; [yaml.safe_load(open(f)) for f in sys.argv[1:]]" .github/workflows/*.yml
actionlint                     # v1.7.12, as pinned in ci.yml

# candidate from its tarball (never npx before publication), with a throwaway home
npm pack --pack-destination "$TMP"
npm install --prefix "$TMP/prefix" "$TMP"/cli-ping-2.0.0.tgz
export HOME="$TMP/home" USERPROFILE="$TMP/home" CLI_PING_HOME="$TMP/home"
unset CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME COPILOT_HOME XDG_CONFIG_HOME PI_CODING_AGENT_DIR
mkdir -p "$HOME/.claude"
node "$TMP/prefix/node_modules/cli-ping/bin/cli-ping.mjs" --yes --agents claude --server http://127.0.0.1:9
node "$TMP/prefix/node_modules/cli-ping/bin/cli-ping.mjs" --status
node "$TMP/prefix/node_modules/cli-ping/bin/cli-ping.mjs" --uninstall --yes

node scripts/bench.mjs . 20    # performance
```

The release verdict belongs to the independent reviewer. Do not publish, tag or merge on the basis of this document.

</details>
