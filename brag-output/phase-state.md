# Production state

## Phase A — discovery

- Baseline main/origin main: `67afe00`; clean before work. Branch `feat/launch-video`. Existing production-readiness stash untouched.
- Full Brag with voice; eight approved beats, 38 seconds. No teams, delegation or additional worktrees.
- Node 26.2.0, Hyperframes 0.10.36, FFmpeg/FFprobe 7.1.1. Hyperframes doctor `ok: true`; optional local Kokoro installed separately in ignored `.voice-venv`. Headless Chrome prepared.
- Context Mode doctor all PASS. Installed routing instructions read from local server: large analysis via ctx_execute; grouped diagnostics via ctx_batch; indexed text via ctx_search. No ctx_execute_file in this version; use ctx_execute `file` instead. No Gateway or global configuration edits.
- Starting Context Mode: 15,685 B produced, 16,018 B returned, 0 B saved. Detailed report recorded at handoff.
- Baseline strict MkDocs and site checker pass. Initial desktop network: 7 resources, 103,338 transferred bytes. Full evidence stays in ignored `evidence/`.
- Website uses MkDocs custom landing template and local CSS/JS/fonts. Hero and separate interactive demo remain intact.
- Product titles/bodies verified from runtime; notification previews will use actual labels. Completion background issue remains outside scope.
- GitHub Pages current limits reviewed: published site 1 GB, deployment timeout 10 minutes, soft monthly bandwidth 100 GB. Optimized local video assets suit this static architecture; master excluded from site and Git.
- Next: measure male voice auditions and scene narration; implement composition; check and inspect draft before final render.
