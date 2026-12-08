# Security report: 2.0.0 (feat/production-readiness)

Baseline: `6b9c973` (1.1.0 source). Findings refer to [AUDIT.md](AUDIT.md). Regression tests are in `test/security.test.mjs`, unless another file is named.

## Audit findings

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| F-01 | P0 | Model output sent to ntfy by default | **Fixed.** `privacy: minimal` is the default; `detailed` is opt-in and redacted (best effort) | privacy and redaction tests |
| F-02 | P1 | `curl get.docker.com \| sh`, `sudo` install | **Fixed.** Official package-manager commands only, shown before running, consent required, default No; manual instructions on Linux | `docker.test.mjs`, `setup-docker.test.mjs` |
| F-03 | P1 | Daemon started without asking | **Fixed.** Consent prompt; hint only on Linux | `setup-docker.test.mjs` |
| F-04 | P1 | `docker rm -f` on any same-named container | **Fixed.** Label ownership check; foreign containers are refused | `docker.test.mjs` |
| F-05 | P1 | Legacy `setup-ai-ntfy.ps1` | **Fixed.** Removed | — |
| F-06 | P1 | Non-atomic, unbacked config writes | **Fixed.** Temp file and rename, `.cli-ping.bak` | transactional-write tests |
| F-07 | P1 | Partial installs | **Fixed.** Plan everything, then apply in one transaction with rollback | rollback test |
| F-08 | P1 | Token file world-readable | **Fixed on POSIX** (0600). Windows relies on the profile ACL (issue #5) | mode test (skipped on Windows) |
| F-09 | P1 | Claude `Notification` hook without matcher | **Fixed.** Permission and question matcher | `adapters.test.mjs` |
| F-10 | P1 | Copilot `sessionEnd` | **Fixed.** `agentStop` | `adapters.test.mjs` |
| F-11 | P1 | Unpinned image, all interfaces, silent upstream | **Fixed.** Digest pin, explicit bind choice, auth and upstream opt-in | `docker.test.mjs` |
| F-12 | P2 | Session key collisions | **Fixed.** `agent-sha256(sid)[:16]` | session isolation tests |
| F-13 | P2 | No dedup | **Fixed.** `wx` marker window | dedup tests |
| F-14 | P2 | Fixed timeout, no retry, no diagnostics | **Fixed.** Total deadline, bounded retries, `status.json` | transport tests |
| F-15 | P2 | Redirects followed | **Fixed.** `redirect: "error"` | transport tests |
| F-16 | P2 | Cursor aborted turns, shared session | **Fixed** | `security.test.mjs` (aborted skip) |
| F-17 | P2 | Codex completion-only `notify` | **Fixed.** Lifecycle hooks with migration | `adapters.test.mjs` |
| F-18 | P2 | Runner is a template string | **Fixed.** Real module, linted and covered | coverage |
| F-19 | P2 | Topic printed by `--status`/`--test` | **Fixed.** Masked. The setup wizard still prints the topic on purpose, because the user needs it to subscribe | `cli.test.mjs` |
| F-20 | P2 | CI hygiene | **Fixed.** SHA pins, `permissions:`, concurrency, Node 20–26 | workflows |
| F-21 | P2 | Laptop publishing with OTP on the command line | **Superseded** by `release.yml` (OIDC with provenance). `update-package.ps1` is kept until trusted publishing is configured ([MAINTAINER_SETUP.md](MAINTAINER_SETUP.md)) | — |
| F-22 | P2 | No community or security files | **Fixed** | repo tree |
| F-23 | P2 | OpenCode V1 plugin API | **Open.** Issue #2 | — |
| F-24 | P3 | `"` in runner path | **Fixed.** Rejected with guidance | `buildHookCommand` |
| F-25 | P3 | 250 ms stdin window | **Fixed.** 1 s or end of input, 1 MiB cap | runtime |
| F-26 | P3 | Pi timer reset, no input event | **Fixed.** `preserve_existing`, `ui_prompt_start` | `runtime.test.mjs` |
| F-27 | P3 | CHANGELOG gap, old origin URL | **Changelog fixed.** The local `origin` remote still uses the old repository name, which GitHub redirects. To fix it: `git remote set-url origin https://github.com/Yash19815/cli-ping.git` | — |
| F-28 | P3 | Missing management features | **Fixed** (Phase 3) | `commands.test.mjs` |

## Findings from review during this work (all fixed)

Automated security reviews of the commits on this branch raised four medium findings. All are fixed and covered by regression tests.

1. **Token sent to a changed server during setup.** A stored token was reused after the server URL changed. It is now reused only for the same origin (`sameOrigin`) (commit `e1cbe68`).
2. **Token kept across import to a different server.** Fixed in `prepareImport` (commit `e1cbe68`).
3. **Doctor probed `/v1/account` with the token on a mismatched base.** Doctor now derives its base from the configured endpoint (commit `e1cbe68`).
4. **Fetch error text in `status.json`.** `err.message` can contain the endpoint URL, and therefore the topic. Only the socket error code or error name is stored now (commit `a26a6cf`).

## Static analysis and supply chain

| Tool | Where | Result |
|---|---|---|
| Dependency audit | `scripts/check-package.mjs` | 0 runtime and 0 dev dependencies, no install scripts, runtime imports only `node:` modules |
| CodeQL (`security-extended`) | `codeql.yml` | Runs in CI on push; see the run linked in [FINAL_VALIDATION_REPORT.md](FINAL_VALIDATION_REPORT.md) |
| Semgrep (pinned image) | `security.yml` | Same |
| Trivy fs + ntfy image | `security.yml` | Same |
| OpenSSF Scorecard | `scorecard.yml` | Publishes after the first run on `main` |

**CodeQL on PR #6** raised one high alert in a test assertion, not in shipped code. The alert was `js/regex/missing-regexp-anchor`, and after a first fix it became `js/incomplete-url-substring-sanitization`. The assertion now compares against the exact error message.

It also raised five medium `js/file-access-to-http` alerts, in `src/notify-runtime.mjs` (`sendNtfy`) and `src/commands.mjs` (doctor probes). These are **by design**: the ntfy endpoint and token come from the user's own `~/.cli-ping/config.json`, and sending to that endpoint is the product's purpose. Mitigations:

- the endpoint URL is validated (http or https only; no credentials, query string or fragment)
- the token is sent only to the configured origin
- redirects are refused
- message text is governed by the privacy mode

They are left open for the maintainer to triage, and are not dismissed automatically.

**Not run locally.** The Semgrep and Trivy MCP servers failed to connect in this session. Running their containers locally was deliberately skipped, because the brief forbids starting containers to execute tests. The scanners therefore run only in CI, and their results are recorded only once CI completes.

## Residual risks (accepted, documented)

- **Public ntfy.sh topics** can be read by anyone who knows the name; the documentation says so. For real confidentiality, use a self-hosted server with authentication.
- **Redaction** in `detailed` mode is best effort.
- **Windows ACL** for `config.json` is not tightened (issue #5).
- **No integration is live-verified yet** (issue #1). Hook formats follow the upstream documentation as of 2026-12, and agents can change them.
