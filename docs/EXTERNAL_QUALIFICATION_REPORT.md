# External qualification report: cli-ping 2.0.0

This is implementation-side qualification by the developer session (Claude Code, one session, no subagents), run on 2026-12-09 and 2026-12-10. **It is not independent acceptance.** An independent requalification (Codex) is still required, after any accepted contributor changes are merged.

| | |
| :--- | :--- |
| Starting commit | `df615b58fa1844c401b9b67b0f4093e3069c2337` (CI 23/23 green) |
| Ending commit | the head of `feat/production-readiness` that adds this file; see `git log` |
| Branch / PR | `feat/production-readiness`, draft PR #6 to `main` (not merged, no tag, nothing published) |

## 1. Environment

| Item | Version |
| :--- | :--- |
| OS | Windows 11 Pro 10.0.26300, x64 |
| Node.js / npm | v26.2.0 / 12.2.1 |
| Docker | Docker Desktop, client and server 29.10.1, API 1.57, linux/amd64, WSL2 kernel 6.18.33.2, context `desktop-linux` (`npipe:////./pipe/dockerDesktopLinuxEngine`) |
| ntfy image | `binwiederhier/ntfy:v2.38.4@sha256:921f9adcb8687d2e72904519b572f7dafdcba51fc37984d0df5466c88ec15559` (index digest; Alpine 3.25.0) |
| Trivy | 0.76.2, vulnerability DB v2 updated 2026-12-09 07:28 UTC |
| Semgrep | 1.187.0, the CI image `semgrep/semgrep:1.187.0@sha256:0c8dfa7a…`, run locally in Docker |
| OpenCode | `opencode-ai` 1.3.17 (installed) and 1.19.6; `@opencode/cli` 2.4.5 and 2.5.0 (temporary npm prefixes) |
| Claude Code / Codex CLI | 2.1.340 / 0.172.0 installed; not executed (see §4) |

## 2. Isolation of the real profile

- Every agent and CLI run used a temporary home. HOME, USERPROFILE, APPDATA, LOCALAPPDATA, all XDG directories, and PWD were set inside the temporary root, and the agent directory variables were removed. The harnesses refuse to start if any of these points outside the root.
- Before and after each run, SHA-256 hashes of 343 real configuration files were compared, without reading their contents. The files include the Claude, Codex, Gemini, Copilot, Cursor, Qoder, OpenCode and Pi configuration and hooks, `~/.cli-ping`, and `~/.docker`. Every comparison taken during qualification was unchanged.
- One comparison on 2026-12-10 did show changes, at 09:44:31. The owner had started an interactive `npm run start` and pressed Ctrl+C at the minimum-duration prompt. That run is the source of the Ctrl+C defect below (F-Q4), not a test leak. The baseline was retaken afterwards (344 files). The final runs left it unchanged.
- Docker: before and after each run, an inventory was taken of all containers (id, name, image, status, start time, labels), volumes, networks and contexts. The inventories were identical every time. The owner's own `cli-ping-ntfy` container and `cli-ping-ntfy-cache` volume were never touched.

## 3. Phase 1: real Docker qualification (IR-09, IR-10)

**Status: LIVE PASS.** The harness is `scripts/qualify/docker-live.mjs` and runs against the real engine with disposable, randomly named resources. Final run at `7bf9d05`: 33/33 checks passed, with 143 real Docker commands recorded (exit codes in the JSON report).

| Area | Result |
| :--- | :--- |
| Engine | The current context resolves to a local endpoint. `tcp://` and `ssh://` DOCKER_HOST values are classed remote. An unknown context is refused, never guessed. Setup refuses a remote engine. |
| Pinning | With `DOCKER_HOST` pinned, a conflicting `DOCKER_CONTEXT=default` reaches the same engine ID. The unpinned counterfactual was recorded. |
| Image | The pinned digest was pulled, not `latest`. `Config.Image` equals `NTFY_IMAGE`, and the image ID equals the digest (ntfy 2.38.4). |
| Install | Labelled container, loopback-only binding, its own named volumes, and `/v1/health` reported healthy. |
| Access control | `deny-all`: anonymous publish and subscribe return 403 and an unknown token returns 401. A user and a `tk_` token were created with the ntfy CLI. |
| Publish/subscribe | cli-ping's transport published with the token, and a live NDJSON subscriber received the message. |
| CLI end to end | Setup sent its test push, `notify` delivered, detailed mode redacted a fake `ghp_` token before it reached the server, `--doctor` reported OK, and uninstall exited 0. |
| Persistence | The token and cached messages survived both a restart and a replacement. |
| Replace / reuse | A changed configuration replaced the container by staged swap. An identical configuration reused the running container. |
| LAN | An explicit `0.0.0.0` binding answered on the LAN address. After switching back to `127.0.0.1`, the LAN address was refused. |
| Rollback | Each of three failures left the previous container running, healthy, holding the same messages, with nothing left over: a failed pull (bad digest), a container that cannot start (bind to 192.0.2.7), and a failed health check. |
| Identity | A parked container that was renamed during the swap is not removed. |
| Foreign resources | An unlabeled container, an unlabeled volume, and another installation's container are each refused, and are unchanged afterwards. |
| Cleanup | Nothing named for the run is left. The inventory of everything else is unchanged. |

Defects found in this phase, each with its root cause, fix and regression test:

- **F-Q1 Same-port replacement failed on Docker Desktop** (`bda1873`).
  - Cause: Docker Desktop frees a stopped container's host port 0.5–0.8 s after `docker stop` returns. That was measured in 4 of 4 variants, with and without a restart policy or traffic. The staged swap ran `docker run` about 100 ms after the stop, so every `0.0.0.0` → `127.0.0.1` replacement failed (6/6) and was rolled back.
  - Fix: replacement and rollback wait, at most 10 s, until the port can be bound on both 127.0.0.1 and 0.0.0.0. Afterwards, 12/12 alternating real replacements succeeded.
  - Tests: two in `test/docker.test.mjs`, covering the wait before `docker run` and the wait before rollback restarts the previous container.
- **F-Q2 Volumes did not follow the container name** (`bda1873`). A container with a custom name mounted the default `cli-ping-ntfy-cache` and `-auth` volumes, so two installations could share data. Volumes are now `<name>-cache` and `<name>-auth`. The default name keeps the 1.x volume names.
- **F-Q3 Misleading refusal for 1.x resources** (`bda1873`). cli-ping 1.x created its container and volume without labels, and 2.0 said they were "not created by cli-ping". The messages now explain this and give the removal commands. The CHANGELOG has an upgrade note.

## 4. Phase 2: live agent qualification

Statuses use these terms:

| Status | Meaning |
| :--- | :--- |
| LIVE PASS / LIVE FAIL | The real agent binary was run |
| MOCK VERIFIED | Simulated payloads in tests |
| SOURCE VERIFIED | Compared against published source or docs |
| BLOCKED | Could not be run here |

OpenCode was run with a local OpenAI-compatible stub model (SSE, zero tokens) and a local HTTP sink. That is real OpenCode execution with real plugin loading and events, but not an authenticated model.

| Agent | Version | OS | Status | Done | Input | Dedup | Privacy | Uninstall | Evidence | Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| OpenCode V2 | 2.5.0 | Windows | LIVE PASS (stub model), except `run` exit | ✓ once per turn, including a continued session | ✓ `permission.asked` (detail `shell`) | ✓ second turn delivered; short turn filtered | ✓ minimal by default; fake token never sent | ✓ plugin removed, other files untouched | `scripts/qualify/opencode-live.mjs` | `opencode run` exits before a slow send completes |
| OpenCode V2 | 2.4.5 | Windows | LIVE PASS (stub model), except `run` exit | ✓ | ✓ | ✓ | ✓ | ✓ | same | same |
| OpenCode V1 | 1.19.6 | Windows | LIVE PASS (stub model), except `run` exit | ✓ | ✓ (detail `bash`) | ✓ | ✓ | ✓ | same | same |
| OpenCode V1 | 1.3.17 | Windows | LIVE PASS (stub model), except `run` exit | ✓ | ✓ | ✓ | ✓ | ✓ | same | same; it loads the plugin, although the source-based minimum was 1.18.29 |
| Claude Code | 2.1.340 (installed) | Windows | MOCK + SOURCE VERIFIED; manual live test prepared | — | — | — | — | — | §4.2 | Not run: running it needs an authenticated second agent session |
| Codex CLI | 0.172.0 (installed) | Windows | MOCK + SOURCE VERIFIED; manual live test prepared (IR-19) | — | — | — | — | — | §4.2 | Same; hook trust via `/hooks` needs a person |
| Gemini CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |
| Copilot CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised; needs a GitHub Copilot login |
| Cursor CLI (Issue #3) | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised; needs a Cursor login |
| Qoder CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |
| Pi | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |

Final run at `7bf9d05`: **12/13 checks per OpenCode build**. The failing check on every build is the slow-endpoint check (R-1).

**Live agents verified: 1 of 8** (OpenCode, across V1 and V2, with a stub model). Issue #1 stays open for the other seven.

Per OpenCode build, the harness checked:
- install, and idempotent reinstall (plugin bytes unchanged);
- exactly one *Task finished* per turn, and a second turn in the same session (`--continue`);
- an input alert on a real shell permission request;
- the minimal privacy default, and redaction of a random fake token in detailed mode;
- min-duration filtering, a failed turn, a slow endpoint (2 s), and the endpoint down (the turn still completes normally);
- uninstall.

Defects found and fixed (`dd91539`):

- **F-Q5 OpenCode V2 never sent Done or Start.** Live 2.4.5 and 2.5.0 run a turn as `session.execution.started` … `succeeded|failed`. They never emitted `session.status` or `session.idle`, which the plugin relied on from source reading. As a result, *Task finished* and min-duration never worked on V2 (IR-04).
- **F-Q6 OpenCode V1 sent two alerts for a failed turn.** 1.3.17 and 1.19.6 emit `session.error` followed by two `session.idle` events. Done is now suppressed until the session is busy again.
- **F-Q7 Empty input detail.** The fields the plugin read (`title`, `message`) do not exist in either API. Detail is now the permission name (`bash` or `shell`), never the command.

**Residual limitation R-1: `opencode run` exits about 25–100 ms after the turn without awaiting plugin work.**
- With a slow (2 s) endpoint, the request reached the sink, but the process exited before the response, so no history entry was written.
- On a remote HTTPS server, the TLS handshake may not finish in time. The *Task finished* alert can then be lost in one-shot `run` mode.
- The interactive TUI and `opencode serve` keep running and are not affected.
- I tried making the V2 cleanup await in-flight sends; it had no effect, so I removed it. A fix would mean sending from a detached process. That needs an owner decision; it is not implemented.

### 4.1 Hook stdout and exit behaviour

Covered for every adapter by MOCK tests: hooks print nothing to stdout and exit 0, including when the endpoint is down. For OpenCode, live runs confirmed that the turn completes normally (exit 0, under 30 s) with the endpoint down.

### 4.2 Manual live tests the owner must run

Use a throwaway topic. To keep your real hooks untouched, use the relocated directories shown below. Then report back the exact notification titles and bodies.

**Claude Code** (Windows PowerShell, from the repository root):

```powershell
$q = "$env:TEMP\cli-ping-manual"; Remove-Item $q -Recurse -Force -ErrorAction SilentlyContinue
$env:CLAUDE_CONFIG_DIR = "$q\claude"; $env:HOME = "$q\home"; $env:USERPROFILE = "$q\home"
node bin/cli-ping.mjs --yes --agents claude --server https://ntfy.sh --topic cli-ping-manual-<random> --min-seconds 0
claude   # log in if asked; ask: "Reply with the word ok."  -> expect "Task finished"
         # then ask: "Run the shell command: echo hi"     -> expect "Needs your input" at the permission prompt
node bin/cli-ping.mjs --uninstall --yes
```

**Codex CLI (IR-19)**:

```powershell
$q = "$env:TEMP\cli-ping-manual"; $env:CODEX_HOME = "$q\codex"; $env:HOME = "$q\home"; $env:USERPROFILE = "$q\home"
node bin/cli-ping.mjs --yes --agents codex --server https://ntfy.sh --topic cli-ping-manual-<random> --min-seconds 0
codex    # log in; run /hooks and trust the three cli-ping hooks (record whether Codex asks)
         # ask "Reply with the word ok." -> expect "Task finished"; ask to run "echo hi" -> expect "Needs your input"
node bin/cli-ping.mjs --uninstall --yes
```

Record whether `/hooks` lists `UserPromptSubmit`, `Stop` and `PermissionRequest` as untrusted before you trust them.

### 4.3 Phone delivery (manual; not verified)

1. Install the ntfy app (Android: Google Play or F-Droid; iPhone: App Store). Subscribe to a new random topic on `https://ntfy.sh`.
2. In an isolated setup, as in §4.2, run: `node bin/cli-ping.mjs notify --event done` (and `--event input`).
3. Confirm that both notifications arrive with the phone locked. On iPhone, also check how long delivery takes.
4. Self-hosted Docker server in LAN mode: subscribe to `http://<LAN IP>:<port>/<topic>`. On iPhone, enable the relay through ntfy.sh during setup.

Physical delivery is **not verified** until the owner confirms receipt.

## 5. Phase 3: security assessment

### 5.1 Scanners

| Tool | Scope | Result |
| :--- | :--- | :--- |
| Semgrep 1.187.0 (the CI image and rules: `p/javascript`, `p/nodejs`, `p/secrets`, `p/github-actions`) | Candidate tree, excluding the reviewer's private folder | **0 findings** (116 rules, 75 files); one parser warning on `.github/ISSUE_TEMPLATE/agent_compat.yml` (not code) |
| Trivy 0.76.2 fs (vuln, secret, misconfig; MEDIUM+) | Same tree | **0 findings** |
| Trivy image, pinned digest, linux/amd64 and linux/arm64 | Alpine 3.25.0 and `usr/bin/ntfy` | **0 HIGH/CRITICAL**; **8 UNKNOWN-severity** findings (6 CVEs, listed below) |
| CodeQL (CI, PR #6 merge ref) | Repository | 6 open alerts (classified below) |
| GitHub secret scanning | Repository | 1 open alert (classified below) |
| Dependabot | Repository | 0 open alerts (no dependencies) |
| OpenSSF Scorecard | — | **BLOCKED**: the public API returns 404 because the repo has never been scored. `scorecard.yml` runs on `main` after merge. Running it locally would mean handing your GitHub token to the tool, which was not done. |

### 5.2 Findings and dispositions

| ID | Finding | Disposition | Justification |
| :--- | :--- | :--- | :--- |
| S-1 | CVE-2026-97044, -97047, -97048, -97049, -97050, -97053 (UNKNOWN severity) in the ntfy binary: Go stdlib 1.27.4 (fixed 1.27.5) and `golang.org/x/net` 0.63.0 (fixed 0.64.0). These are resource exhaustion in IDNA, media-type and multipart parsing and JSON errors, plus an HTTPS-proxy HTTP/2 issue. | **Accepted residual risk, requires owner approval** | No fixed ntfy build exists yet: v2.38.4 is the newest tag, and `latest` has the same digest as of 2026-12-10. The server binds to loopback by default, and LAN exposure is opt-in. Re-pin when ntfy ships a rebuilt binary. The earlier claim "0 HIGH/CRITICAL" is correct but incomplete: it does not mean "no known vulnerabilities". |
| S-2 | CodeQL `js/file-access-to-http` ×5: `notify-runtime.mjs:583-586` and `commands.mjs:174-175` | **Not applicable (intended behaviour, mitigated)** | Sending to the endpoint in the user's own private config file is the product's function. The config is written with an owner-only ACL or mode. Endpoints with a query string or a fragment are rejected, and a token is never sent to a different server. |
| S-3 | CodeQL `js/bad-code-sanitization`: `test/opencode.test.mjs:19` | **False positive** | Test-only code. The interpolated key is limited to `[A-Za-z0-9_]` (`\W` is replaced) and passed through `JSON.stringify`. It is not in the npm package. |
| S-4 | Secret scanning alert #1 ("Google API Key"): `test/security.test.mjs` | **False positive (test fixture)** | A synthetic value: `AIzaSyA`, then the digits `1234567890` and an alphabet run, in a list of fake redaction samples. `test/` is not published. The owner should dismiss it as "used in tests". |
| S-5 | `npm` environment `can_admins_bypass: true` | **Accepted residual risk, requires owner approval** | An admin can deploy without the reviewer gate. It is acceptable for a sole maintainer; turn it off for defence in depth. |
| S-6 | No tag ruleset, so `v*` tags can be moved or deleted | **Mitigated** | The publish job re-checks that the tag still points at the verified commit (rehearsed below). A tag ruleset is still recommended. |
| S-7 | The `main` ruleset has no required status checks | **Unresolved (owner setting)** | It has deletion, non-fast-forward and pull-request rules, but CI is not required before merge. Add the CI checks as required. |
| S-8 | Actions allows all actions and does not require SHA pinning | **Mitigated** | Every `uses:` in the five workflows is pinned to a full SHA (verified). Enable "require SHA pinning" and an allow-list to enforce it. |
| S-9 | The owner's running 1.x `cli-ping-ntfy` container uses `binwiederhier/ntfy` v2.38.3 (`latest` when it was created) on `0.0.0.0:8085` | **Owner action** | This is the image with the 7 HIGH findings. Recreate it with 2.0 setup, after removing the 1.x container (CHANGELOG upgrade note). |

### 5.3 Settings verified read-only (`gh api`)

Each item is ✓ if configured as expected, ✗ if not:

- ✓ Dependabot alerts and security updates, secret scanning, push protection, and private vulnerability reporting are enabled.
- ✓ Default workflow token is `read`, and workflows cannot approve PRs.
- ✓ The `npm` environment requires the reviewer `Yash19815`, allows self-review, and deploys only from tags matching `v*.*.*`. Admins can bypass it (S-5).
- ✓ The "Protect main" ruleset is active, with deletion, non-fast-forward and pull-request rules (0 approvals; review threads must be resolved). There are no required checks (S-7).
- ✗ No tag ruleset exists, and the branch-protection API reports `main` as unprotected; the ruleset applies instead.
- npm: `cli-ping` already exists with versions 0.0.0-stage, 1.0.0–1.0.3 (`latest` 1.0.3). **1.1.0, listed in the CHANGELOG, was never published.**
- The trusted publisher cannot be read with the npm CLI; check it on npmjs.com. **IR-17 is not externally verified until the first trusted publication succeeds.**

### 5.4 Workflow permissions and pinning

All workflows start with `contents: read` (Scorecard: `read-all`). Write scopes are job-level only:

| Workflow | Job | Write scopes |
| :--- | :--- | :--- |
| CodeQL, Semgrep, Trivy, Scorecard | analysis jobs | `security-events: write` |
| Scorecard | analysis | `id-token: write` |
| release | `publish` | `id-token: write` (with `contents: read`), environment `npm` |
| release | `github-release` | `contents: write` |

Every third-party action is pinned to a commit SHA. The Semgrep container and the ntfy image are pinned by digest.

## 6. Release rehearsal (non-publishing)

`scripts/qualify/release-rehearsal.mjs`: **24/24 PASS**. It uses disposable fixtures, a local bare Git origin, and read-only `npm view`.

- **SemVer and changelog**
  - The real tree is refused while the CHANGELOG marks 2.0.0 "Unreleased".
  - A dated stable release passes and gets dist-tag `latest`. `v2.1.0-rc.1` gets `next`.
  - 9/9 malformed or mismatched tags are refused (`2.0.0`, `v2.0`, `v02.0.0`, `v2.0.0+build.1`, `v2.0.0-`, `v2.0.0-rc.01`, `v1.9.9`, a trailing space, `refs/tags/…`).
  - An empty section is refused. Release notes come from the section.
- **Ancestry**: the workflow's exact `merge-base --is-ancestor` check accepts a commit on `main` and refuses one on a side branch.
- **Tags**: lightweight and annotated tags resolve to the verified commit. A force-moved tag and a deleted tag are both detected by the workflow's exact `ls-remote` pipeline.
- **Artifact**
  - One tarball: 26 files, 56.8 kB, 179.9 kB unpacked.
  - The sha256 and sha512 integrity outputs match its bytes, and a single changed byte fails the check.
  - Contents are `bin/`, `src/`, README, LICENSE, CHANGELOG (added by npm) and `package.json`: no tests, scripts, docs or dot-files. Zero dependencies, and `check:package` passes.
- **Install**: the actual tarball installs into an isolated prefix with nothing else pulled in. `--version` and `--help` run and write nothing to the isolated home.
- **Registry state**
  - `cli-ping@2.0.0` is absent, so it would be published.
  - An existing version (1.0.3) with different contents is refused.
  - Re-running for the identical tarball is a no-op.
  - An unreachable registry fails closed.

Defect found and fixed (`ec920ad`):

- **F-Q8 npm 12 output formats.** `npm pack --json` became an object keyed by package name, and `npm view --json` wraps values in an array. Under npm 12:
  - the verify job's `pack-outputs` step crashed;
  - `state` called an identical published tarball "different", so a re-run after a successful publish was refused.

  CI uses Node 24 with npm 11, so the problem was latent.

Still to do by the owner before the first release: set the 2.0.0 date in the CHANGELOG, then do the real tagged release with environment approval. That is the only path that exercises OIDC publishing and provenance.

## 7. Defect found from the owner's own run

- **F-Q4 Ctrl+C at a setup prompt did not cancel** (`48be034`).
  - Cause: `promptLine` caught the readline abort and returned the default, so setup carried on and wrote hooks and config. The `ABORTED` handler in `bin/cli-ping.mjs` was unreachable.
  - Effect: on 2026-12-10, this partly rewrote the owner's real Claude and Codex hooks. `npm` then ended the process mid-write, leaving a 0-byte `.codex/.config.toml.cli-ping.bak.<pid>.<id>.tmp` and its `.acl`.
  - Fix: Ctrl+C now throws `ABORTED`, so the command exits 130. Every prompt runs before the first write.
  - Test: `test/ui.test.mjs`.

## 8. Measurements

| | Start (`df615b5`) | End |
| :--- | :--- | :--- |
| Tests | 166 (164 pass, 2 skip) | 172 (170 pass, 2 skip, 0 fail) |
| Coverage, lines / branches / functions | 97.29 / 87.93 / 98.43 % | 97.61 / 88.23 / 98.45 % |
| Package | 26 files, 55.0 kB, 174.3 kB unpacked | 26 files, 56.2 kB, 177.6 kB unpacked (npm 12 rounding) |
| Dependencies | 0 | 0 |
| `npm run bench` (median of 25, ms) | version 81–90, help 86–172, hook start 99–107, done 120–147, refused 104–126 | version 66–69, help 68–69, hook start 71–72, done 108–109, refused 100–127 |

The baseline and the candidate were benchmarked alternately on the same machine. The differences are within run-to-run noise, and the notification hot path was not changed.

## 9. Remaining blockers and owner actions

1. Run the manual Claude Code and Codex live tests (§4.2) and the phone-delivery test (§4.3), and report the results.
2. Authorise installing, or install yourself, Gemini, Copilot, Cursor, Qoder and Pi, for live runs. Until then they stay BLOCKED (Issue #1, Issue #3).
3. Decide on R-1 (`opencode run` may lose a slow Done send).
4. Approve S-1 (re-pin when ntfy rebuilds), and consider S-5, S-6, S-7 and S-8 (repository settings).
5. Dismiss secret-scanning alert #1 and CodeQL S-2 and S-3 with the reasons above.
6. Your real profile:
   - Re-run `npm run start` to completion, or remove cli-ping's hooks with `node bin/cli-ping.mjs --uninstall`. The pre-setup files are kept as `.cli-ping.bak`.
   - Delete the two leftover `.codex/.config.toml.cli-ping.bak.*.tmp*` files.
   - Remove the 1.x container before using Docker setup.
7. Contributor PR #7 (Issue #4) targets this branch and changes some of the same files (`src/adapters/opencode.mjs`, `docs/AGENT_COMPATIBILITY.md`, `src/adapters/README.md`, `CHANGELOG.md`). It was not reviewed or merged here. It will probably need a rebase.
8. Set the release date, tag, and approve the `npm` environment. IR-17 stays open until the trusted publication succeeds.
9. Independent requalification (Codex) of the final candidate.
