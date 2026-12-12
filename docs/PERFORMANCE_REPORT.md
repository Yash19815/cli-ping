# Performance report

| Interpretation | Rule |
|---|---|
| Benchmarks | Historical Windows/Node measurements; ranges include workstation noise |
| Runtime timeout | One total `timeoutMs` budget, including retries, plus process startup |
| Comparison | Use the same machine, scenarios and candidate boundaries |

**No new benchmark claim:** all timings and package sizes below retain their original dates and scope.

<details markdown="1">
<summary>Original background, scope, and supporting context</summary>

Measured with `scripts/bench.mjs` (no dependencies). Each scenario spawns a fresh `node` process. The figure for each run is the median of 20 iterations, and two interleaved runs per version were made on the same machine.

- **Machine**: Windows 11 Pro, Node v26.2.0, 2026-12-08
- **Baseline**: commit `6b9c973` (v1.1.0), exported with `git archive`
- **Current**: branch `feat/production-readiness`. The *Remediated* column was measured on 2026-12-09 at the independent-audit remediation (code at `cdd0422`), two runs of 20 iterations, same machine and Node version.

Run-to-run noise on this workstation is large: the same baseline command measured 70–98 ms in different runs. The ranges below show both runs and should be read as rough figures, not precise ones.

</details>

| Scenario | Baseline v1.1.0 (ms) | v2 at `9b03d8f` (ms) | Remediated (ms) | Change |
|---|---|---|---|---|
| `cli-ping --version` | 74.8 – 98.5 | 59.7 – 59.8 | 57.5 – 59.0 | faster: command modules are lazy-loaded |
| `cli-ping --help` | 74.5 – 102.2 | 60.1 – 60.2 | 57.4 – 60.4 | faster: same reason |
| Hook `Start` (timer write) | 61.6 – 85.8 | 69.4 – 83.9 | 66.0 – 73.5 | within noise |
| Hook `Done` → local HTTP sink | 100.2 – 123.8 | 106.2 – 136.5 | 103.3 – 130.4 | within noise to +10 ms |
| Hook `Done` → closed port (server down) | 94.0 – 107.0 | 120.9 – 129.0 | 95.0 – 128.1 | ≈ +20 ms (status file write, state pruning) |
| `~/.cli-ping` size after the run | 7.4 KB | 30.1 KB | 33.5 KB | the runtime is now a full module (27 KB) instead of a 7 KB template |

## Worst case for the parent agent

- **Server down**: the hook exits about 0.1 s after start. A refused connection, an unknown host or a rejected request (for example a blocked port) is not retried.
- **Server hangs or the network is black-holed**: the hook is bounded by `timeoutMs`, which defaults to 5 s and can be at most 15 s, retries included, plus process start-up. The independent review measured about 5.1 s with the default and 15.1 s with the maximum. v1 used one attempt with a fixed 8 s timeout. For Claude Code, Codex, Gemini and Copilot the agent's own hook timeout (20 s, set by cli-ping) is a second safety net; Cursor, Qoder and the in-process OpenCode/Pi plugins have no separate timeout from cli-ping (see [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md)).
- **Transient errors** (connection reset, HTTP 429, HTTP 5xx) get at most `retries` retries (default 1, maximum 2), and only while time remains in the budget. Retry-After (delta-seconds or an HTTP-date) is honoured only if it fits in that budget. No backoff sleep follows the final attempt, for network errors and for 429/5xx responses alike (IR-14).

## Regression found and fixed during this work

<details markdown="1">
<summary>Full explanation and supporting context</summary>

The first v2 measurement showed **≈ 700 ms** for the "server down" case. It had two causes:

1. Request errors without a socket cause, such as fetch's "bad port" rejection, were treated as transient and retried.
2. After the final failed attempt the code slept once more.

Both are fixed in `sendNtfy`, and `test/security.test.mjs` covers them. The independent review then found the same final sleep in the HTTP-*response* branch (429/5xx); it was removed in the remediation (`74f631f`) and `test/delivery.test.mjs` covers retries 0, 1 and 2.

The remediation also prunes state on every event (IR-12) and hashes a per-request identity for duplicates (IR-05). The closed-port and local-sink figures overlap the earlier v2 runs; any added cost is below this machine's run-to-run noise and was not separately attributed.

The baseline bench also used port 1 as its "closed port". Fetch blocks port 1, so that scenario never opened a socket. The bench now uses a port that was just closed. It also sets `dedupSeconds: 0`, because v2's duplicate suppression would otherwise skip every send after the first.

</details>

## Package size

| | Baseline | v2 at `9b03d8f` | Remediated |
|---|---|---|---|
| Files in tarball | 22 | 25 | 26 |
| Packed | 32.3 kB | 46,213 B | 55,817 B |
| Unpacked | 111.8 kB | 148,349 B | 177,290 B |
| Runtime dependencies | 0 | 0 | 0 |
| Dev dependencies | 0 | 0 | 0 |

The remediation adds about 9.6 kB packed. It comes from the Windows ACL module (`src/winacl.mjs`, the new file), the V1+V2 OpenCode plugin, staged Docker replacement with endpoint pinning, conditional rollback, and per-request deduplication. Release scripts and tests are not packaged. Remediated sizes were measured from `npm pack` of the working tree on Windows (CRLF working files can shift byte counts slightly).

The tarball no longer ships the per-folder developer READMEs. The size budget is 80 kB packed, enforced by `scripts/check-package.mjs` in CI.

Reproduce:

```sh
node scripts/bench.mjs . 20
node scripts/check-package.mjs
```
