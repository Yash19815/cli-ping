# Targeted review remediation — 2026-12-11

| Final recorded disposition | Limit |
|---|---|
| Owner approved restricted ntfy risk, December 11, 2026 | Vulnerabilities remain unpatched; every restriction still applies |
| Managed Docker | Loopback-only; no LAN/public exposure, forwarding, proxies or tunnels |
| Release | 2.0.0 published through OIDC; integrity and provenance recorded |
| Evidence | Owner observations and implementation-side checks are explicitly attributed |

**Read the final owner decision first.** Pending-approval wording in the earlier RR sections is retained as history, not the current recorded decision.

## Final owner decision and acceptance update

Recorded December 11, 2026.

The repository owner explicitly stated:

> I explicitly approve the restricted managed ntfy deployment risk for cli-ping v2.0.0, subject to all documented security restrictions.

This approval supersedes the historical pending-approval statements below. It does not remove any restriction or establish that the upstream vulnerabilities are patched.

- Managed Docker remains loopback-only.
- No LAN/public exposure, forwarding, proxies or tunnels.
- All documented authentication, trusted-client and outbound restrictions remain applicable.
- Existing installations are not automatically migrated.
- Upstream patch availability must be monitored.
- First real npm OIDC publication succeeded on December 11, 2026.

### Final security disposition

The owner authenticated against GitHub and retrieved the PR-specific CodeQL inventory.

- Alerts #1-#5: intentional network transmission to the configured endpoint, reviewed against the implementation and documented trust boundary.
- Alert #8: apparent false positive in an isolated, non-packaged OpenCode test fixture; the generated key is sanitized and serialized.
- Alerts #6, #7, #9, #10, #11 and #12: confirmed fixed.
- The six reviewed conversations were resolved with individual technical explanations. The underlying alerts remain open.
- OpenSSF Scorecard alerts #13-#17 concern branch protection, fuzzing, repository age, code review and the Best Practices badge. They remain open as improvement opportunities.
- No security alert was dismissed to obtain merge approval.

Independent core acceptance: CONDITIONALLY READY at 821a95a.
Landing integration: 49d43d3.
Production candidate merged into main: 1447c0f.
Main CI, Pages, CodeQL, Security scan and Scorecard workflows passed.
The owner verified HTTP 200 from the deployed website.

Release completion: final main CI passed at cae53fc. GitHub Actions run 48735041486 published 2.0.0 through trusted publishing. Registry integrity matched the verified tarball, SLSA v1 provenance metadata was present, and isolated Windows npx execution returned 2.0.0.

The original remediation record follows unchanged for historical traceability.

Base candidate: `47e6e4a928a36f628f46468fdd9970152feca7e4`. Scope: RR-01 through RR-05. Only `independent-review/CLAUDE_REQUALIFICATION_HANDOFF.md` was read from reviewer materials. Reviewer artifacts and social preview were not changed.

## RR-01 — release rehearsal

<details markdown="1">
<summary>Full explanation and supporting context</summary>

The NUL bytes were not Git record separators. On this Windows host `bash` resolves to `C:\windows\system32\bash.exe`. A minimal `bash -c` probe returned exit 1 and UTF-16LE text: `Access is denied`, `Bash/Service/CreateInstance/E_ACCESSDENIED`. Decoding those bytes as UTF-8 produced alternating NULs. The old rehearsal ignored Bash status and compared error text or empty output as tag SHAs. Empty output could falsely pass the deleted-tag check.

Rehearsal now runs `git ls-remote` directly with argument arrays. It validates status, SHA/ref lines, duplicate refs and peeled-tag consistency. It prefers the annotated tag's peeled commit. Successful empty output alone means absent; unavailable remotes, signals, spawn errors and malformed output fail closed. Production workflow tag/main ancestry, tag revalidation, tarball identity and registry gates are preserved.

`npm pack` status is checked before JSON/path access. One validated entry supports the npm <=11 array, npm 12 keyed object and single-entry forms. Error objects, multiple entries, unsafe filenames and missing integrity are rejected. Rehearsal additionally validates file inventory and sizes. Pack/install failures report the failed command instead of an undefined-path crash. All rehearsal/package-check npm calls use temporary caches, including the unreachable-registry control.

The original script already assigned `process.exitCode = report.ok ? 0 : 1`; no source defect explaining the owner's later `$LASTEXITCODE = 0` was established. Shell state can be overwritten by subsequent commands. Parent-process verification is authoritative: the corrected full rehearsal returns 0, and a deliberately missing-package fixture returns 1 with `ok: false`. The regression suite checks that exit code directly, plus negative tag/status/pack controls. It does not use PowerShell's later session status as evidence.

</details>

## RR-02 — owner-verified current security inventory

Owner supplied authenticated terminal observations on December 11, 2026:

- CodeQL: open 0, dismissed 0, fixed 0.
- Dependabot: open 0.
- Secret scanning #1: resolved, resolution `used_in_tests`.
- PR #6: open, draft, at the base candidate SHA above when queried.

These are owner-verified observations, not independently repeated authenticated queries. A zero current inventory does not establish how historical CodeQL #1–#5, #8 or #9 were classified or resolved. No alerts were dismissed and no settings were changed.

## RR-03 and RR-04 — compatibility evidence

Owner-verified on the existing installation: Claude Code completion, Codex completion, Codex hook trust prompt, and physical iPhone delivery through public ntfy.sh. Actual permission-request delivery and self-hosted iPhone delivery remain unconfirmed.

Implementation-side OpenCode qualification: 14/14 on each of 1.3.17, 1.19.6, 2.4.5 and 2.5.0; Windows only, local stub model. No new live agent runs were performed here. Gemini and Copilot are detected but lack live lifecycle qualification; Cursor, Qoder and Pi also remain unqualified live. Adapters and mock coverage are retained.

OpenCode delivery is best effort and bounded by the HTTP delivery budget once the sender runs, plus process startup/scheduling time. The second process must escape before OpenCode kills its tree. Heavy scheduling delays can lose a notification before escape. This patch changes documentation, not sender design. Existing installations must rerun setup for previously implemented sender changes. Linux/macOS live OpenCode evidence remains absent.

## RR-05 — restricted managed deployment; approval pending

<details markdown="1">
<summary>Full explanation and supporting context</summary>

Official GitHub release metadata still identifies v2.38.4 as latest. Docker Hub `latest` still resolves to `sha256:921f9adcb8687d2e72904519b572f7dafdcba51fc37984d0df5466c88ec15559` (updated December 8). Its linux/amd64 manifest is `sha256:109bdc09ada118b9664f1c768b005501ba35a40d7989f26b51751ef5f16e542f`; linux/arm64 is `sha256:0299917e9bd5728fbffc2610d53b67159dc536a281509f94286ebbda32ed829d`. No newer patched official release/latest image was found, so the pin is unchanged and no replacement image scan was necessary.

Owner's latest Trivy evidence reports eight UNKNOWN entries representing six unique CVEs per architecture, with no HIGH/CRITICAL results: CVE-2026-97044, -97047, -97048, -97049, -97050 and -97053. Affected Go 1.27.4 and x/net 0.63.0; reported fixes Go 1.27.5 and x/net 0.64.0. UNKNOWN does not establish low severity or exploitability.

The wizard and low-level Docker builder previously defaulted to `0.0.0.0` with optional authentication. They now permit only `127.0.0.1`; explicit network binds fail before any Docker command. No LAN/public deployment option remains in managed setup. Authentication and iOS relay remain opt-in for local use. Tests cover public/private/wildcard binds, including authenticated requests, without touching Docker. Existing installations are not automatically migrated, and no existing container was changed. The live qualification harness now expects network-bind refusal; it was not rerun.

Restrictions requiring owner approval:

- Keep the vulnerable managed image loopback-only. Do not expose it via port forwarding, reverse proxies, tunnels or LAN firewall openings.
- Local untrusted processes can still reach loopback. Use deny-anonymous authentication when local clients are not fully trusted; loopback is containment, not a patch.
- Outbound HTTP clients, relays, redirects and HTTPS proxies can encounter malicious responses. Leave relay disabled unless needed and reviewed; restrict outbound destinations and avoid untrusted proxy/relay configuration.
- Externally managed ntfy servers bypass these managed controls. Use a patched image or explicitly approve a restricted trusted-client deployment with deny-anonymous access, HTTPS, firewall allowlists and resource/request limits. Authentication alone does not fix parser/connection vulnerabilities. Public anonymous deployment remains unsupported while these CVEs are unresolved.
- Phones cannot directly access the computer's loopback URL. Use public ntfy.sh or a separately secured server for mobile delivery. Self-hosted iPhone delivery remains unverified.

No residual risk is accepted by this patch. Owner must approve the restricted deployment risk or hold self-hosted deployment until upstream provides a patched image. First real npm OIDC publication remains an external acceptance item.

Sources: [official release metadata](https://api.github.com/repos/binwiederhier/ntfy/releases/latest), [Docker Hub latest metadata](https://hub.docker.com/v2/repositories/binwiederhier/ntfy/tags/latest).

</details>

## Verification

Targeted release/Docker tests: 38 passed. Final local gate on Windows, Node 26.2.0, npm 12.2.1:

| Check | Result |
|---|---|
| `node scripts/qualify/release-rehearsal.mjs` | 24/24, `ok: true`; parent observed process status 0 |
| Induced missing-package rehearsal failure | Regression parent observed status 1 and `ok: false` |
| `npm test` | 187 total, 185 passed, 2 expected skips, 0 failures; exit 0 |
| `npm run coverage` | 97.37% lines, 88.02% branches, 97.85% functions; exit 0 |
| `npm run check:package` | 26 files, 58.3 kB packed, 183.4 kB unpacked, zero dependencies; exit 0 |
| `git diff --check` | exit 0 |
| `node --check scripts/qualify/docker-live.mjs` | exit 0; no real Docker run |

Tests and package checks used isolated profiles/caches. No new runtime or development dependencies. No live agents, publication, settings changes or existing Docker operations occurred. Backup stash was retained. CI results for the pushed commit must be checked separately from this local gate.

## Real Docker rollback follow-up

<details markdown="1">
<summary>Full explanation and supporting context</summary>

The owner reported 32/33 on `e3f420f`: the old `192.0.2.7` failure trigger was rejected by the new loopback policy before Docker could park the original. The harness now keeps `127.0.0.1` and passes a run-specific nonexistent executable through Docker's `--entrypoint` option. Every Docker command still executes against the real daemon and pinned image; no command result or failure is mocked. Production code and exposure restrictions are unchanged.

Fresh live run: December 11, 2026, 05:43:32–05:44:15 UTC; `desktop-linux`, `npipe:////./pipe/dockerDesktopLinuxEngine`, pinned ntfy 2.38.4, linux/amd64. All **34/34** emitted checks passed; harness exit 0 and `ok: true`. This host took the LAN-present branch, which emits two reachability checks instead of the single no-LAN check; no assertion was removed to meet a numeric target.

Evidence for run `cli-ping-qual-84112ce6`:

- Original container `35a272fe4f884c8ab16da5b2dac8dd4b701b1a0387baf2eaf818581059facef1` was stopped and renamed to `cli-ping-qual-84112ce6-previous-1796967831529`. A live inspect immediately before replacement confirmed it was parked and stopped, with the original name vacant.
- Real `docker run` retained `127.0.0.1:24018:80` and failed with exit **127**: the OCI runtime could not execute `/cli-ping-qual-84112ce6-missing` because it does not exist. Docker created a distinct stopped replacement, `3a81261f63a83b48a69fc314f3cd444f7a988d3474ddd5922845d3a0377e544f`.
- Rollback removed that failed replacement, renamed the original back, and started the same original ID. Inspect of the failed replacement then reported it absent; no parked name remained.
- Recovery assertions require healthy HTTP 200 with `healthy: true`, successful authenticated polling with the original token, anonymous read/write HTTP 403, unknown-token HTTP 401, and all four cached message records byte-for-byte equal to their pre-failure JSON snapshot. These stronger assertions also cover failed-pull and failed-health recovery.
- Cleanup left no run-specific container or volume. All 18 inventory records for pre-existing containers, volumes, networks and contexts matched the baseline (baseline SHA-256 prefix `e0e2469ede464577`). Only disposable qualification resources were removed; existing resources were not mutated.

Relevant targeted regression tests: 29 passed, 0 failed. Script syntax and `git diff --check` passed. No full regression gate, broad audit or live agent qualification was repeated for this harness-only change.

</details>
