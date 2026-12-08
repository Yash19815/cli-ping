# Performance report

Measured with `scripts/bench.mjs` (no dependencies). Each scenario spawns a fresh `node` process. The figure for each run is the median of 20 iterations, and two interleaved runs per version were made on the same machine.

- **Machine**: Windows 11 Pro, Node v26.2.0, 2026-12-08
- **Baseline**: commit `6b9c973` (v1.1.0), exported with `git archive`
- **Current**: branch `feat/production-readiness`

Run-to-run noise on this workstation is large: the same baseline command measured 70–98 ms in different runs. The ranges below show both runs and should be read as rough figures, not precise ones.

| Scenario | Baseline v1.1.0 (ms) | Current v2 (ms) | Change |
|---|---|---|---|
| `cli-ping --version` | 74.8 – 98.5 | 59.7 – 59.8 | faster: command modules are lazy-loaded |
| `cli-ping --help` | 74.5 – 102.2 | 60.1 – 60.2 | faster: same reason |
| Hook `Start` (timer write) | 61.6 – 85.8 | 69.4 – 83.9 | within noise |
| Hook `Done` → local HTTP sink | 100.2 – 123.8 | 106.2 – 136.5 | within noise to +10 ms |
| Hook `Done` → closed port (server down) | 94.0 – 107.0 | 120.9 – 129.0 | ≈ +20 ms (status file write, state pruning) |
| `~/.cli-ping` size after the run | 7.4 KB | 30.1 KB | the runtime is now a full module (27 KB) instead of a 7 KB template |

## Worst case for the parent agent

- **Server down**: the hook exits about 0.1 s after start. A refused connection, an unknown host or a rejected request (for example a blocked port) is not retried.
- **Server hangs or the network is black-holed**: the hook is bounded by `timeoutMs`, which defaults to 5 s and can be at most 15 s, retries included. v1 used one attempt with a fixed 8 s timeout. The agent's own hook timeout (20 s, set by cli-ping) is a second safety net.
- **Transient errors** (connection reset, HTTP 429, HTTP 5xx) get at most `retries` retries (default 1, maximum 2), and only while time remains in the budget. Retry-After is honoured only if it fits in that budget.

## Regression found and fixed during this work

The first v2 measurement showed **≈ 700 ms** for the "server down" case. It had two causes:

1. Request errors without a socket cause, such as fetch's "bad port" rejection, were treated as transient and retried.
2. After the final failed attempt the code slept once more.

Both are fixed in `sendNtfy`, and `test/security.test.mjs` covers them.

The baseline bench also used port 1 as its "closed port". Fetch blocks port 1, so that scenario never opened a socket. The bench now uses a port that was just closed. It also sets `dedupSeconds: 0`, because v2's duplicate suppression would otherwise skip every send after the first.

## Package size

| | Baseline | Current |
|---|---|---|
| Files in tarball | 22 | 25 |
| Packed | 32.3 kB | 47.1 kB |
| Unpacked | 111.8 kB | 152.4 kB |
| Runtime dependencies | 0 | 0 |
| Dev dependencies | 0 | 0 |

The tarball no longer ships the per-folder developer READMEs. The size budget is 80 kB packed, enforced by `scripts/check-package.mjs` in CI.

Reproduce:

```sh
node scripts/bench.mjs . 20
node scripts/check-package.mjs
```
