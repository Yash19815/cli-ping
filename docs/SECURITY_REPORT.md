# Security report: 2.0.0 (feat/production-readiness)

| Reference | Content |
|---|---|
| Audit findings | Original defects, fixes and regression coverage |
| Static analysis | Recorded tooling and supply-chain checks |
| Residual risks | Unpatched upstream vulnerabilities and operational limits |
| [Final owner decision](TARGETED_REMEDIATION.md) | Later restricted-risk approval and alert-by-alert disposition |

**Keep the distinction:** owner risk acceptance is not a vulnerability fix; passing scans are not a guarantee. Earlier pending approval statements are historical.

<details markdown="1">
<summary>Original background, scope, and supporting context</summary>

Baseline: `6b9c973` (1.1.0 source). Findings refer to [AUDIT.md](https://github.com/Yash19815/cli-ping/blob/main/docs/AUDIT.md). Regression tests are in `test/security.test.mjs`, unless another file is named.

An independent review of candidate `9b03d8f` found that several entries below were only partly true (IR-01 … IR-20). The table is updated with the remediation; [AUDIT_REMEDIATION.md](AUDIT_REMEDIATION.md) maps every independent finding to its fix, tests and commit. All statuses here are **implementation-side** results and await independent requalification.

</details>

## Audit findings

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| F-01 | P0 | Model output sent to ntfy by default | **Fixed.** `privacy: minimal` is the default; `detailed` is opt-in and redacted (best effort) | privacy and redaction tests |
| F-02 | P1 | `curl get.docker.com \| sh`, `sudo` install | **Fixed.** Official package-manager commands only, shown before running, consent required, default No; manual instructions on Linux | `docker.test.mjs`, `setup-docker.test.mjs` |
| F-03 | P1 | Daemon started without asking | **Fixed.** Consent prompt; hint only on Linux | `setup-docker.test.mjs` |
| F-04 | P1 | `docker rm -f` on any same-named container | **Fixed.** Label and owner check; foreign containers and volumes are refused; replacement is staged and restored on failure (IR-09); remote Docker contexts are refused (IR-10) | `docker.test.mjs`, `setup-docker.test.mjs` |
| F-05 | P1 | Legacy `setup-ai-ntfy.ps1` | **Fixed.** Removed | — |
| F-06 | P1 | Non-atomic, unbacked config writes | **Fixed** for agent config files: temp file and rename, `.cli-ping.bak` (most recent pre-edit copy), temp file removed on any failure (IR-16). Recovery covers caught errors, not power loss | `integrity.test.mjs` |
| F-07 | P1 | Partial installs | **Fixed.** Plan everything, then apply; rollback restores only files that still hold cli-ping's content and saves a recovery copy otherwise (IR-03) | `integrity.test.mjs` |
| F-08 | P1 | Token file world-readable | **Fixed.** POSIX 0600; on Windows a protected DACL (current user SID, SYSTEM, Administrators) is set on the temp file before content is written and verified, or the write is refused (IR-02) | `integrity.test.mjs` |
| F-09 | P1 | Claude `Notification` hook without matcher | **Fixed.** Permission and question matcher | `adapters.test.mjs` |
| F-10 | P1 | Copilot `sessionEnd` | **Fixed.** `agentStop` | `adapters.test.mjs` |
| F-11 | P1 | Unpinned image, all interfaces, silent upstream | **Fixed.** Digest pin, explicit bind choice, auth and upstream opt-in | `docker.test.mjs` |
| F-12 | P2 | Session key collisions | **Fixed.** `agent-sha256(sid)[:16]` | session isolation tests |
| F-13 | P2 | No dedup | **Fixed.** Per-request identity plus `wx` marker window and in-flight claim; distinct requests are no longer merged (IR-05) | `delivery.test.mjs` |
| F-14 | P2 | Fixed timeout, no retry, no diagnostics | **Fixed.** Total deadline, bounded retries, `status.json` | transport tests |
| F-15 | P2 | Redirects followed | **Fixed.** `redirect: "error"` | transport tests |
| F-16 | P2 | Cursor aborted turns, shared session | **Fixed** | `security.test.mjs` (aborted skip) |
| F-17 | P2 | Codex completion-only `notify` | **Fixed.** Lifecycle hooks with migration | `adapters.test.mjs` |
| F-18 | P2 | Runner is a template string | **Fixed.** Real module, linted and covered | coverage |
| F-19 | P2 | Topic printed by `--status`/`--test` | **Fixed.** Masked. The setup wizard still prints the topic on purpose, because the user needs it to subscribe | `cli.test.mjs` |
| F-20 | P2 | CI hygiene | **Fixed.** SHA pins, `permissions:`, concurrency, Node 20–26 | workflows |
| F-21 | P2 | Laptop publishing with OTP on the command line | **Superseded** by `release.yml` (OIDC with provenance). `update-package.ps1` is kept until trusted publishing is configured ([MAINTAINER_SETUP.md](MAINTAINER_SETUP.md)) | — |
| F-22 | P2 | No community or security files | **Fixed** | repo tree |
| F-23 | P2 | OpenCode V1 plugin API | **Fixed (mock and source level).** One object with V2 `setup` and V1 `server` (V1 ≥ 1.18.29); not live-verified (IR-04, issue #2) | `opencode.test.mjs` |
| F-24 | P3 | `"` in runner path | **Fixed.** Rejected with guidance | `buildHookCommand` |
| F-25 | P3 | 250 ms stdin window | **Fixed.** 1 s or end of input, 1 MiB cap | runtime |
| F-26 | P3 | Pi timer reset, no input event | **Fixed.** `preserve_existing`, `ui_prompt_start` | `runtime.test.mjs` |
| F-27 | P3 | CHANGELOG gap, old origin URL | **Fixed.** Changelog gap closed; `origin` already points to `cli-ping.git`. | — |
| F-28 | P3 | Missing management features | **Fixed** (Phase 3) | `commands.test.mjs` |

</details>

## Findings from review during this work (all fixed)

Automated security reviews of the commits on this branch raised four medium findings. All are fixed and covered by regression tests.

1. **Token sent to a changed server during setup.** A stored token was reused after the server URL changed. It is now reused only for the same origin (`sameOrigin`) (commit `e1cbe68`).
2. **Token kept across import to a different server.** Fixed in `prepareImport` (commit `e1cbe68`).
3. **Doctor probed `/v1/account` with the token on a mismatched base.** Doctor now derives its base from the configured endpoint (commit `e1cbe68`).
4. **Fetch error text in `status.json`.** `err.message` can contain the endpoint URL, and therefore the topic. Only the socket error code or error name is stored now (commit `a26a6cf`).

## Static analysis and supply chain

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Tool | Where | Result |
|---|---|---|
| Dependency audit | `scripts/check-package.mjs` | 0 runtime and 0 dev dependencies, no install scripts, runtime imports only `node:` modules |
| CodeQL (`security-extended`) | `codeql.yml` | Runs in CI on push; see the run linked in [FINAL_VALIDATION_REPORT.md](FINAL_VALIDATION_REPORT.md) |
| Semgrep (pinned image) | `security.yml` | Same |
| Trivy fs + ntfy image | `security.yml` | Same |
| OpenSSF Scorecard | `scorecard.yml` | Publishes after the first run on `main` |

**CodeQL on PR #6** raised one high alert in a test assertion, not in shipped code. The alert was `js/regex/missing-regexp-anchor`, and after a first fix it became `js/incomplete-url-substring-sanitization`. The assertion now compares against the exact error message.

It also raised five medium `js/file-access-to-http` alerts, in `src/notify-runtime.mjs` (`sendNtfy`) and `src/commands.mjs` (doctor probes). Reassessed after the IR-02 remediation, each flow reads the endpoint, topic or token from `config.json` and sends it to that endpoint. They remain **intentional**, under this trust boundary:

- **Source is protected.** `config.json` is written 0600 on POSIX and with a verified private DACL on Windows (current user, SYSTEM, Administrators); a write whose protection fails is refused rather than stored readable. A process that can still write it already runs as the user.
- **Sink is constrained.** Only `http:`/`https:` endpoints without credentials, query string or fragment are accepted (enforced in `resolveEndpoint` since IR-20; it was previously documented but not enforced). The token is sent only to the configured origin, and never follows a server change on setup or import. Redirects are refused.
- **Payload is governed** by the privacy mode (`minimal` by default); `status.json` stores only error codes, never URLs.

The alerts stay open for the maintainer to triage; none was dismissed or suppressed.

**Not run locally.** The Semgrep and Trivy CLIs are not installed on the development machine, and their MCP servers failed to connect in this session. Their containers were not started, because the brief forbids starting containers without authorization. The scanners run in CI (`security.yml`). The independent review reported that the informational ntfy-image Trivy job lists seven HIGH package findings in the pinned `binwiederhier/ntfy` image. They were not re-triaged here: reachability and an image update still have to be assessed, and they are not counted as seven exploitable vulnerabilities. The image job does not gate the release.

</details>

## Residual risks (documented; owner acceptance pending)

- **Public ntfy.sh topics** can be read by anyone who knows the name; the documentation says so. For real confidentiality, use a self-hosted server with authentication.
- **Redaction** in `detailed` mode is best effort.
- **Windows ACL** protection needs NTFS (or another filesystem that supports DACLs). On a filesystem without them, cli-ping refuses to store a token instead of storing it readable (IR-02).
- **Durability** covers caught errors. A power loss mid-write is not journalled.
- **Integration evidence:** owner-verified Claude/Codex completion and Codex hook trust; implementation-side Windows OpenCode stub-model qualification. Other five agents lack live lifecycle qualification.
- **Docker:** implementation-side real-engine qualification was reported previously. Targeted remediation uses simulated Docker tests and does not mutate existing resources. Managed binds are now restricted to `127.0.0.1`; six ntfy dependency CVEs remain, requiring owner risk approval. See [TARGETED_REMEDIATION.md](TARGETED_REMEDIATION.md).
