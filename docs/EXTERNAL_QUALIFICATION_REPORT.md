# External qualification report: cli-ping 2.0.0

| Evidence here | Boundary |
|---|---|
| Real Docker and agent runs | Apply to the recorded platform, versions and candidate |
| Security checks and release rehearsal | Retain commands, scan results and limitations |
| Owner runbook | Instructions are not evidence that those actions ran |

**Historical report:** later publication, owner acceptance and observations are recorded in [targeted remediation](TARGETED_REMEDIATION.md). Earlier pending/accepted-risk contradictions below are superseded by that final decision.

<details markdown="1">
<summary>Background, original context, and recorded status</summary>

**Real Docker follow-up, 2026-12-11:** all emitted checks passed after replacing the obsolete non-loopback startup-failure trigger with a real missing-entrypoint Docker failure (exit 127). Parking, failed replacement cleanup, original identity, health, authentication and exact cached messages were verified; existing resource inventory was unchanged. See [TARGETED_REMEDIATION.md](TARGETED_REMEDIATION.md#real-docker-rollback-follow-up) for the recorded run and targeted regressions.

**Current correction, 2026-12-11:** [TARGETED_REMEDIATION.md](TARGETED_REMEDIATION.md) supersedes historical status below. Owner verified Claude/Codex completion, Codex trust and public ntfy.sh iPhone delivery. Other five integrations lack live lifecycle qualification; Gemini/Copilot detection is not lifecycle evidence. OpenCode's four Windows stub-model runs are implementation-side evidence; delivery remains best effort with a process-tree escape scheduling window. Managed Docker now permits loopback only. Owner has not accepted the ntfy residual risk. Historical statements below describing it as accepted or saying loopback was already the default were incorrect; the wizard and builder previously defaulted to LAN.

This is implementation-side qualification by the developer session (Claude Code, one session, no subagents), run on 2026-12-09 and 2026-12-10. **It is not independent acceptance.** An independent requalification (Codex) is still required, after any accepted contributor changes are merged.

| | |
| :--- | :--- |
| Starting commit | `df615b58fa1844c401b9b67b0f4093e3069c2337` (CI 23/23 green) |
| Last code commit | `e32d494`; test-only fix `65ca638` (CI 24 pass, deploy skipped, 2026-12-11) |
| Branch / PR | `feat/production-readiness`, draft PR #6 to `main` (not merged, no tag, nothing published) |

</details>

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

<details markdown="1">
<summary>Full isolation setup and verification evidence</summary>

- Every agent and CLI run used a temporary home. HOME, USERPROFILE, APPDATA, LOCALAPPDATA, all XDG directories, and PWD were set inside the temporary root, and the agent directory variables were removed. The harnesses refuse to start if any of these points outside the root.
- Before and after each run, SHA-256 hashes of 343 real configuration files were compared, without reading their contents. The files include the Claude, Codex, Gemini, Copilot, Cursor, Qoder, OpenCode and Pi configuration and hooks, `~/.cli-ping`, and `~/.docker`. Every comparison taken during qualification was unchanged.
- One comparison on 2026-12-10 did show changes, at 09:44:31. The owner had started an interactive `npm run start` and pressed Ctrl+C at the minimum-duration prompt. That run is the source of the Ctrl+C defect below (F-Q4), not a test leak. The baseline was retaken afterwards (344 files). The final runs left it unchanged.
- Docker: before and after each run, an inventory was taken of all containers (id, name, image, status, start time, labels), volumes, networks and contexts. The inventories were identical every time. The owner's own `cli-ping-ntfy` container and `cli-ping-ntfy-cache` volume were never touched.

- 2026-12-11 runs: the snapshot tool was called without its compare option, so it recorded hashes but compared nothing. Modification times were used instead: none of the 344 real files changed during these runs (03:30–04:30 UTC). `.claude/settings.json` and `.codex/config.toml` had last changed on 2026-12-10 at 06:31 and 09:29 UTC, when no test was running.

</details>

## 3. Phase 1: real Docker qualification (IR-09, IR-10)

<details markdown="1">
<summary>Docker commands, checks, results, and limitations</summary>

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

</details>

## 4. Phase 2: live agent qualification

<details markdown="1">
<summary>Per-agent runs, events, versions, and evidence</summary>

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
| OpenCode V2 | 2.5.0 | Windows | LIVE PASS (stub model) | ✓ once per turn, including a continued session | ✓ `permission.asked` (detail `shell`) | ✓ second turn delivered; short turn filtered | ✓ minimal by default; fake token never sent | ✓ plugin removed, other files untouched | `scripts/qualify/opencode-live.mjs` | Windows only; see R-1 below |
| OpenCode V2 | 2.4.5 | Windows | LIVE PASS (stub model) | ✓ | ✓ | ✓ | ✓ | ✓ | same | same |
| OpenCode V1 | 1.19.6 | Windows | LIVE PASS (stub model) | ✓ | ✓ (detail `bash`) | ✓ | ✓ | ✓ | same | same |
| OpenCode V1 | 1.3.17 | Windows | LIVE PASS (stub model) | ✓ | ✓ | ✓ | ✓ | ✓ | same | same; it loads the plugin, although the source-based minimum was 1.18.29 |
| Claude Code | 2.1.340 (installed) | Windows | MOCK + SOURCE VERIFIED; manual live test prepared | — | — | — | — | — | §4.2 | Not run: running it needs an authenticated second agent session |
| Codex CLI | 0.172.0 (installed) | Windows | MOCK + SOURCE VERIFIED; manual live test prepared (IR-19) | — | — | — | — | — | §4.2 | Same; hook trust via `/hooks` needs a person |
| Gemini CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |
| Copilot CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised; needs a GitHub Copilot login |
| Cursor CLI (Issue #3) | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised; needs a Cursor login |
| Qoder CLI | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |
| Pi | not installed | — | BLOCKED (MOCK + SOURCE VERIFIED) | — | — | — | — | — | — | Install not authorised |

Final run on 2026-12-11 (code `e32d494`): **14/14 checks on all four builds**, with the 344 real configuration files hash-compared unchanged. In an earlier run at `737c8b1`, one 1.3.17 run scored 13/14: the endpoint-down turn took 34.7 s against a 30 s limit. Turns on that build ran 25 to 35 s with the endpoint up or down, so the limit was left unchanged and the build was run again (14/14).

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

**R-1 fixed (`737c8b1`): notifications were lost when `opencode run` exited before a slow server answered.** The first run at `7bf9d05` scored 12/13 on every build for this reason. Three separate causes, each reproduced on real binaries:

1. The request was made inside the OpenCode process, which exits without awaiting plugins. Sends now go to a short-lived Node process.
2. A payload piped to that process was lost: OpenCode's Bun runtime exits before the pipe is flushed (the child read 0 bytes on 1.3.17 and 2.5.0). The payload now travels in the `CLI_PING_PAYLOAD` environment variable.
3. V2 `run` kills its process tree on exit, detached children included (probe on 2.5.0: a detached child died with the host; a child of an already exited parent lived on). The sender now re-spawns itself and exits (`--detach`).

The new check requires the slow server (2 s) to answer **after** OpenCode has exited and the delivery to be recorded. A second new check requires that no sender process is left behind.

CI at `737c8b1` then failed on four jobs and exposed a race that the live runs had not hit, fixed in `e32d494`:

- The sender claimed the turn timer when it ran. If the next turn had already started (a queued prompt, or a slow machine), that turn kept the old timer and its Done was dropped as a duplicate. The plugin now ends the turn when the event arrives.
- Two senders started at the same instant could both take the in-flight claim, sending twice. Claim age is now judged in both time directions, and an empty claim by file time.

Both have deterministic tests that failed before the fix.

Properties and limits:

- The payload is never on the command line. Other processes of the same user can read a process environment.
- The sender deliberately outlives OpenCode, for at most the delivery timeout (default 5 s, maximum 15 s). It is not a daemon.
- Start events stay in-process, so a turn's timer is written before its Done is sent.
- On V2 the sender must start and re-spawn before the tree is killed, about 300 ms after the event on this machine. A heavily loaded machine could still lose it.
- The plugin records the Node path used at setup. If that Node is gone, it sends in-process, with the old limitation. Existing installs must run setup again.
- **Live runs are Windows only.** On Linux and macOS the same code is covered by tests with a Node host (CI), not by a live OpenCode. The tree-kill test runs on Windows only.
- A slow connection setup was tested with a delaying TCP proxy, not a remote HTTPS server.

### 4.1 Hook stdout and exit behaviour

Covered for every adapter by MOCK tests: hooks print nothing to stdout and exit 0, including when the endpoint is down. For OpenCode, live runs confirmed that the turn completes normally (exit 0, under 30 s) with the endpoint down.

### 4.2 Manual live tests the owner must run

All commands are PowerShell 7, from the repository root. The test runs in a **child shell**, so every environment change disappears when you type `exit`.

**1. Record your real files (normal shell), then open the child shell:**

```powershell
function Get-RealHashes {
  ".claude\settings.json", ".claude\settings.local.json", ".codex\hooks.json", ".codex\config.toml", ".cli-ping\config.json", ".cli-ping\notify.mjs" |
    ForEach-Object { $p = Join-Path $HOME $_; "$_ " + $(if (Test-Path $p) { (Get-FileHash $p).Hash } else { "absent" }) }
}
$before = Get-RealHashes
$env:CLIPING_REPO = (Get-Location).Path
pwsh -NoProfile
```

**2. Isolate (child shell).** Do not continue if any line fails.

```powershell
$q = Join-Path $env:TEMP ("cli-ping-manual-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory "$q\home", "$q\work", "$q\claude", "$q\codex" | Out-Null
$env:HOME = "$q\home"; $env:USERPROFILE = "$q\home"
$env:APPDATA = "$q\home\AppData\Roaming"; $env:LOCALAPPDATA = "$q\home\AppData\Local"
$env:CLAUDE_CONFIG_DIR = "$q\claude"; $env:CODEX_HOME = "$q\codex"
Remove-Item Env:CLI_PING_HOME, Env:CLI_PING_TOKEN, Env:XDG_CONFIG_HOME -ErrorAction SilentlyContinue
$topic = "cli-ping-" + [guid]::NewGuid().ToString("N")
$cli = "$env:CLIPING_REPO\bin\cli-ping.mjs"
node $cli --yes --agents claude,codex --server https://ntfy.sh --topic $topic --min-seconds 0
"Subscribe your phone to: $topic"
Set-Location "$q\work"
```

**3. Claude Code.** Run `claude` and log in when asked.

- Ask "Reply with the word ok." Expect **Task finished**.
- Ask "Run the shell command: echo hi". Expect **Needs your input** at the permission prompt.

**4. Codex (IR-19).** Run `codex` and log in when asked.

- Before trusting anything, ask "Reply with the word ok." Record whether a notification arrives (expected: none).
- Run `/hooks`. Record whether the three cli-ping hooks show as untrusted, then trust them.
- Ask again. Expect **Task finished**. Ask it to run `echo hi`. Expect **Needs your input**.

**5. Phone delivery.** Install the ntfy app (Google Play, F-Droid or App Store) and subscribe to `$topic`. Lock the phone, then run `node $cli notify --event done` and `node $cli notify --event input`. Record both arrivals and the delay.

**6. Self-hosted server** (optional; plain HTTP without access control, for your LAN only):

```powershell
$ip = "<your PC's LAN IPv4>"
docker run -d --rm --name cli-ping-manual -p "${ip}:8095:80" binwiederhier/ntfy:v2.38.4@sha256:921f9adcb8687d2e72904519b572f7dafdcba51fc37984d0df5466c88ec15559 serve
node $cli --yes --agents claude --server "http://${ip}:8095" --topic $topic --min-seconds 0
node $cli notify --event done   # subscribe the phone to http://<ip>:8095/<topic> first
docker stop cli-ping-manual
```

An iPhone gets instant delivery from a self-hosted server only with the ntfy.sh relay (`upstream-base-url`), so expect delay there.

**7. Clean up and verify.** The temporary folder holds the Claude and Codex logins from this test, so delete it.

```powershell
exit                                  # leaves the child shell
Remove-Item (Join-Path $env:TEMP "cli-ping-manual-*") -Recurse -Force
Compare-Object $before (Get-RealHashes)   # no output = your real files are unchanged
```

Report the exact notification titles and bodies. Nothing here is LIVE PASS until you do. Physical delivery is **not verified** until you confirm receipt.

### 4.3 The five agents that are not installed

None was installed. Package names and endpoint settings come from vendor documentation; none was run.

| Agent | Install | Authentication | Local stub instead of a paid model? |
| :--- | :--- | :--- | :--- |
| Pi | `npm i -g @earendil-works/pi-coding-agent` | none for a local provider | **Yes, expected**: `models.json` with `"api": "openai-completions"` and a local `baseUrl`, under `PI_CODING_AGENT_DIR`. Best next candidate. |
| Gemini CLI | `npm i -g @google/gemini-cli` | `GEMINI_API_KEY` or Google login | Possible: `GOOGLE_GEMINI_BASE_URL` may be `http://127.0.0.1` with API-key authentication. Needs a stub that speaks the Gemini API, which does not exist here. |
| Copilot CLI | `npm i -g @github/copilot` | GitHub token with Copilot access | Possible: `COPILOT_PROVIDER_TYPE=openai` and `COPILOT_PROVIDER_BASE_URL`. Whether GitHub sign-in is still needed was not verified. |
| Cursor CLI | installer from cursor.com | Cursor account | Not verified; plan for a real account. |
| Qoder CLI | installer from qoder.com | Qoder account | Not verified; plan for a real account. |

</details>

## 5. Phase 3: security assessment

<details markdown="1">
<summary>Security checks, findings, triage, and caveats</summary>

### 5.1 Scanners

| Tool | Scope | Result |
| :--- | :--- | :--- |
| Semgrep 1.187.0 (the CI image and rules: `p/javascript`, `p/nodejs`, `p/secrets`, `p/github-actions`) | Candidate tree, excluding the reviewer's private folder | **0 findings** (116 rules, 75 files); one parser warning on `.github/ISSUE_TEMPLATE/agent_compat.yml` (not code) |
| Trivy 0.76.2 fs (vuln, secret, misconfig; MEDIUM+) | Same tree | **0 findings** |
| Trivy image, pinned digest, linux/amd64 and linux/arm64 | Alpine 3.25.0 and `usr/bin/ntfy` | **0 HIGH/CRITICAL**; **8 UNKNOWN-severity** findings (6 CVEs, listed below) |
| CodeQL (CI, PR #6 merge ref) | Repository | 6 open alerts at `65ca638` (#1–#5, #8; §10). #9 to #12 are closed |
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

</details>

## 6. Release rehearsal (non-publishing)

<details markdown="1">
<summary>Full explanation and supporting context</summary>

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

</details>

## 7. Defect found from the owner's own run

- **F-Q4 Ctrl+C at a setup prompt did not cancel** (`48be034`).
  - Cause: `promptLine` caught the readline abort and returned the default, so setup carried on and wrote hooks and config. The `ABORTED` handler in `bin/cli-ping.mjs` was unreachable.
  - Effect: on 2026-12-10, this partly rewrote the owner's real Claude and Codex hooks. `npm` then ended the process mid-write, leaving a 0-byte `.codex/.config.toml.cli-ping.bak.<pid>.<id>.tmp` and its `.acl`.
  - Fix: Ctrl+C now throws `ABORTED`, so the command exits 130. Every prompt runs before the first write.
  - Test: `test/ui.test.mjs`.

## 8. Measurements

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| | Start (`df615b5`) | End |
| :--- | :--- | :--- |
| Tests | 166 (164 pass, 2 skip) | 172 (170 pass, 2 skip, 0 fail) |
| Coverage, lines / branches / functions | 97.29 / 87.93 / 98.43 % | 97.61 / 88.23 / 98.45 % |
| Package | 26 files, 55.0 kB, 174.3 kB unpacked | 26 files, 56.2 kB, 177.6 kB unpacked (npm 12 rounding) |
| Dependencies | 0 | 0 |
| `npm run bench` (median of 25, ms) | version 81–90, help 86–172, hook start 99–107, done 120–147, refused 104–126 | version 66–69, help 68–69, hook start 71–72, done 108–109, refused 100–127 |

The baseline and the candidate were benchmarked alternately on the same machine. The differences are within run-to-run noise, and the notification hot path was not changed.

Update 2026-12-11 (code `e32d494`, with contributor PR #7): 183 tests (181 pass, 2 skip, 0 fail); coverage 97.37 % lines, 88.16 % branches, 97.85 % functions; package 26 files, 57.9 kB packed, 182.7 kB unpacked, 0 dependencies; release rehearsal 24/24. Coverage is slightly below the 12-10 figures; the gates are 90 % and 85 %. Docker qualification was not repeated: no Docker code changed. The benchmark was not repeated: the hook path for the other agents is unchanged.

</details>

## 9. Remaining blockers and owner actions

<details markdown="1">
<summary>Full explanation and supporting context</summary>

1. Run the manual Claude Code and Codex live tests (§4.2) and the phone-delivery test (§4.3), and report the results.
2. Authorise installing, or install yourself, Gemini, Copilot, Cursor, Qoder and Pi, for live runs. Until then they stay BLOCKED (Issue #1, Issue #3).
3. Re-run setup after updating, so an installed OpenCode plugin gets the R-1 fix.
4. Approve S-1 (re-pin when ntfy rebuilds), and consider S-5, S-6, S-7 and S-8 (repository settings).
5. Dismiss secret-scanning alert #1 and CodeQL S-2 and S-3 with the reasons above.
6. Your real profile:
   - Re-run `npm run start` to completion, or remove cli-ping's hooks with `node bin/cli-ping.mjs --uninstall`. The pre-setup files are kept as `.cli-ping.bak`.
   - Delete the two leftover `.codex/.config.toml.cli-ping.bak.*.tmp*` files.
   - Remove the 1.x container before using Docker setup.
7. (Superseded: PR #7 was merged into this branch as `fe726f8` and its tests pass with these changes.) Contributor PR #7 (Issue #4) targets this branch and changes some of the same files (`src/adapters/opencode.mjs`, `docs/AGENT_COMPATIBILITY.md`, `src/adapters/README.md`, `CHANGELOG.md`). It was not reviewed or merged here. It will probably need a rebase.
8. Set the release date, tag, and approve the `npm` environment. IR-17 stays open until the trusted publication succeeds.
9. Independent requalification (Codex) of the final candidate.

</details>

## 10. Owner runbook (nothing here was executed)

<details markdown="1">
<summary>Unexecuted owner commands and rollback instructions</summary>

PowerShell 7. Settings were read on 2026-12-11; re-read before changing anything.

### S-1: ntfy image CVEs (rechecked)

The newest upstream release is still v2.38.4, and `latest`, `v2` and `v2.38` point to the pinned digest. No fixed image exists. **The risk is not accepted until you accept it**: either accept it (loopback by default) or hold the release. Recheck with `gh api repos/binwiederhier/ntfy/releases/latest --jq .tag_name`.

### S-2, S-3, S-4: alerts (verified against source; none dismissed)

- CodeQL #1–#5 `js/file-access-to-http` (`commands.mjs:174-175`, `notify-runtime.mjs:583-586`): the request goes to the endpoint in the user's own config. Intended behaviour.
- CodeQL #8 `js/bad-code-sanitization` (`test/opencode.test.mjs`): test-only; the interpolated key is `\W`-sanitised and `JSON.stringify`-quoted. False positive.
- CodeQL #9 `js/shell-command-injection-from-environment` (`scripts/qualify/release-rehearsal.mjs`): **real** (a path with shell characters would be parsed by the Windows shell). Fixed by running npm without a shell.
- Secret scanning #1 (`test/security.test.mjs`): synthetic. It is a 39-character value made of the `AIza` prefix, the digits 1234567890 and an alphabet run.

### S-5: administrator bypass of the `npm` environment

Repository → Settings → Environments → `npm` → clear **Allow administrators to bypass configured protection rules**. Verify: `gh api repos/Yash19815/cli-ping/environments/npm --jq .can_admins_bypass` prints `false`.

### S-6: protect release tags (no deletion, no move)

```powershell
@'
{ "name": "Protect release tags", "target": "tag", "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "rules": [ { "type": "deletion" }, { "type": "update" } ] }
'@ | gh api -X POST repos/Yash19815/cli-ping/rulesets --input -
# Rollback: gh api -X DELETE repos/Yash19815/cli-ping/rulesets/<id printed above>
```

### S-7: require CI before merging to main

Adds one rule to "Protect main" (id 29082732) and keeps the existing three. The Pages jobs are left out: they are path-filtered and would block other PRs.

```powershell
$u = "repos/Yash19815/cli-ping/rulesets/29082732"
gh api $u > ruleset-main-backup.json
$rs = Get-Content ruleset-main-backup.json -Raw | ConvertFrom-Json
$names = @("Coverage (lines >= 90 %, branches >= 85 %)", "Workflow lint (actionlint)",
  "Package and install from tarball (ubuntu-latest)", "Package and install from tarball (windows-latest)",
  "analyze", "semgrep", "trivy", "Trivy scan of the pinned ntfy image")
$names += foreach ($n in 20, 22, 24, 26) { foreach ($os in "ubuntu", "macos", "windows") { "Node $n on $os-latest" } }
$checks = @{ type = "required_status_checks"; parameters = @{ strict_required_status_checks_policy = $false
  required_status_checks = @($names | ForEach-Object { @{ context = $_; integration_id = 15368 } }) } }
@{ rules = @($rs.rules) + $checks } | ConvertTo-Json -Depth 10 | gh api -X PUT $u --input -
# Rollback: @{ rules = @($rs.rules) } | ConvertTo-Json -Depth 10 | gh api -X PUT $u --input -
```

### S-8: require full-SHA pinning for actions

```powershell
gh api -X PUT repos/Yash19815/cli-ping/actions/permissions -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
# Rollback: the same command with -F sha_pinning_required=false
```

All `uses:` lines are already pinned. If a run then fails on an action nested inside a third-party action, roll back.

### npm trusted publisher

It needs your npm login, so it was not read here: `npm trust list cli-ping` (or npmjs.com → `cli-ping` → Settings). Expect GitHub, `Yash19815/cli-ping`, `release.yml`, environment `npm`. It has never published.

### S-9: move your ntfy v2.38.3 container to the pinned image, keeping its data

This replaces the image only and reuses the same volume. Inventory first, and keep the old container until the phone receives a message.

```powershell
$c = "cli-ping-ntfy"; $img = "binwiederhier/ntfy:v2.38.4@sha256:921f9adcb8687d2e72904519b572f7dafdcba51fc37984d0df5466c88ec15559"
docker inspect $c --format 'image={{.Config.Image}} restart={{.HostConfig.RestartPolicy.Name}} ports={{json .HostConfig.PortBindings}} mounts={{json .Mounts}} cmd={{json .Config.Cmd}}'
docker inspect $c --format '{{range .Config.Env}}{{println .}}{{end}}'   # may hold secrets; do not paste it anywhere

$b = "$HOME\ntfy-backup-$(Get-Date -f yyyyMMdd-HHmm)"; New-Item -ItemType Directory $b | Out-Null
docker inspect $c > "$b\inspect.json"
docker stop $c
docker run --rm --entrypoint sh -v cli-ping-ntfy-cache:/data:ro -v "${b}:/backup" $img -c "tar czf /backup/cache.tgz -C /data ."
Get-Item "$b\cache.tgz"        # must exist before you continue
```

Replace it only after filling in the four values from the inventory. Add one `-e` or `-v` for every other environment setting and mount listed there.

```powershell
$restart = "unless-stopped"; $publish = "<hostip:hostport:80>"; $dest = "<cache mount destination>"; $port = "<hostport>"
if ("$publish$dest$port" -match "<") { throw "Fill in the values first." }
docker rename $c "$c-v1"
docker run -d --name $c --restart $restart -p $publish -v "cli-ping-ntfy-cache:${dest}" $img serve
curl.exe -fsS "http://127.0.0.1:${port}/v1/health"

# Rollback: docker rm -f $c; docker rename "$c-v1" $c; docker start $c
# Only after the phone receives a message: docker rm "$c-v1"
```

`cli-ping` 2.0 will still refuse to manage this container (no label). Use it as an existing server (`--server`). To let 2.0 manage one instead, you must remove both the 1.x container and its volume after the backup.

### Your partly modified agent configuration

```powershell
Get-ChildItem "$HOME\.claude", "$HOME\.codex" -Force -Filter "*cli-ping*" | Select-Object FullName, Length, LastWriteTime
$b = "$HOME\cli-ping-recovery-$(Get-Date -f yyyyMMdd-HHmm)"; New-Item -ItemType Directory $b | Out-Null
foreach ($f in ".claude\settings.json", ".codex\hooks.json", ".codex\config.toml", ".cli-ping\config.json") {
  if (Test-Path "$HOME\$f") { Copy-Item "$HOME\$f" (Join-Path $b ($f -replace '\\', '_')) }
}
git diff --no-index "$HOME\.codex\hooks.json.cli-ping.bak" "$HOME\.codex\hooks.json"   # shows your own config; do not paste it
node bin/cli-ping.mjs --uninstall --dry-run
```

Then choose one: finish setup (`npm run start`) or remove it (`node bin/cli-ping.mjs --uninstall`). Rollback is copying the files back from `$b`. Do not copy a `.cli-ping.bak` over a live file without reading the diff: it is only the copy from before the latest edit. Delete the two leftover `*.tmp*` files only if the listing shows they are the ones named in §7.

</details>
