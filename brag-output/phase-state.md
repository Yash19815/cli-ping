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

## Phase B — production

- Three catalogue male auditions generated locally. Selected `am_michael`; the host cannot accept audio input, so final naturalness/pronunciation listening review remains with the owner. No pitch shifting, cloning, paid services or uploads.
- Measured benefits narration takes 6.336 seconds. Film extended to 39.5 seconds, within the approved hard limit. Eight story beats retained; final command is complete at 36.25 and holds until 39.5.
- Eight scene templates, original vector desk/phone/hands/feed/coffee, site fonts/logo, deterministic camera/UI timelines and original synthesized music/effects implemented.
- Root audio uses a measured, ducked mix. FFmpeg 7.1.1 analysis: -16.8 LUFS integrated, 4.6 LU range, -1.5 dBFS true peak. Deliberate score withdrawal at 9–14 seconds.
- Hyperframes full check passes, including nonzero contrast coverage. Fixed a real scroll-scene text collision and enlarged essential text. Refined cursor tracking and foreground swipe thumb after draft review.
- Draft `preview.mp4` rendered successfully: 39.5 seconds, 15 FPS, 1080p. Actual decoded storyboard frames reviewed at 2 FPS; no missing scenes, blank footage or broken mounts found.
- Editable background preview answers HTTP 200 at `http://localhost:3002/#project/composition`.
- Full 1080p/30 delivery render in progress. Next: verify decoded master, export optimized assets/poster/captions, then integrate website.

## Phase B completed / Phase C — website integration

- Delivery render completed: 1185 frames, 39.500 seconds, H.264/AAC, 1920 × 1080, 30 FPS. Decoded full-resolution approval and end-card frames inspected.
- Poster-baked master: `brag-output/brag.mp4`, 6,046,074 bytes. Website MP4: 2,934,829 bytes; VP9/Opus WebM: 2,108,773 bytes; WebP poster: 49,768 bytes. Both formats retained because WebM is materially smaller and MP4 provides broad fallback.
- Eight WebVTT cues use actual narration starts/ends; verbatim text transcript retained. Original JPG poster is a settled end card at 37 seconds. Only frame zero is replaced; duration/frame count are retained.
- Native video section added immediately after hero. Native controls, inline playback, explicit dimensions, English captions, custom keyboard-operable play enhancement, no autoplay, `preload=none`, and a no-JavaScript transcript/fallback are present.
- Existing hero, copy controls, event previews and interactive demo preserved. Surrounding section has no animation to disable under reduced motion.
- Strict MkDocs, enhanced site checker, npm package check and diff whitespace check pass. Changelog records unreleased 2.0.1 documentation/UI change; package version unchanged.
- Next: browser matrix, playback/caption/keyboard/fallback checks, relative performance, final media inspection, package path comparison, review commit and draft PR.
