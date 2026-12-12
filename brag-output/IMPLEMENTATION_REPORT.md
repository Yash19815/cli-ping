# cli-ping launch commercial — implementation and validation

| Read | Purpose |
|---|---|
| Delivery | Exact files, formats, sizes and duration |
| Story / sound / visual checks | Approved content, technical choices and evidence |
| Website / repository checks | Recorded integration and isolation validation |
| Review limits | What this session did not verify |

**Dated report:** measurements belong to the December 12, 2026 production session; the film does not establish live delivery or universal agent support.

December 12, 2026. Baseline `main`/`origin/main`: `67afe00`. Feature branch: `feat/launch-video`. Full Brag 0.6.0 voice workflow, local Hyperframes 0.10.36, sequential production in one Codex session. No subagents, extra worktrees, publication, release tags, merge or deployment.

## Delivery

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Deliverable | Repository-relative local path | Actual size | Format |
| --- | --- | ---: | --- |
| Full-quality master, retained locally and ignored | `brag-output/brag.mp4` | 6,046,074 B | H.264/AAC, 1920 × 1080, 30 FPS, 39.500 s |
| Website MP4 | `docs/assets/launch/the-waiting-game.mp4` | 2,934,829 B | H.264 High / AAC, 1080p30; 39.509 s container including audio padding |
| Website WebM | `docs/assets/launch/the-waiting-game.webm` | 2,108,773 B | VP9 / Opus, 1080p30; 39.517 s container including audio padding |
| Website poster | `docs/assets/launch/poster.webp` | 49,768 B | 1920 × 1080 WebP |
| Captions | `docs/assets/launch/captions.en.vtt` | 701 B | Eight measured English cues |
| Narration transcript | `docs/assets/launch/transcript.txt` | 477 B | UTF-8; also retained at `brag-output/transcript.txt` |
| Editable production | `brag-output/composition/index.html` and `compositions/` | — | Eight scene templates, paused seekable GSAP timelines |

The picture contains exactly 1,185 frames over 39.5 seconds. Both MP4 files have `moov` before `mdat` (fast-start). The final install command completes at 36.25 seconds and remains visible for 3.25 seconds. The settled end card at 37 seconds supplies the JPG/WebP poster. Per full Brag's delivery contract, only frame zero is replaced with that poster; no frame is prepended.

WebM is 28.15% smaller than MP4, which justifies retaining both local formats. Both are comfortably below the requested 5–8 MB ceiling. Decoded optimized permission and end-card frames were inspected for legible text. MP4 versus master SSIM is 0.997606; this is supporting compression evidence, not a substitute for visual review.

</details>

## Story, identity and factual boundaries

<details markdown="1">
<summary>Approved scenes, product identity, and claim boundaries</summary>

All eight approved beats are present: delegation, scrolling, stalled permission prompt, cli-ping reveal, attention notification, coffee/completion, benefits/eight adapter names, and install end card. First-person vector hands, the same graphite phone/laptop, warm desk lighting, original cat/rock/duck feed art, perspective and camera moves supply the storytelling layer. Site charcoal/green/amber, local Inter/JetBrains Mono and actual terminal favicon/wordmark supply the product layer.

Runtime verification uses `buildMessage`, `LABELS` and the Claude adapter. Notifications faithfully show title `Claude Code` and bodies `Needs your input` / `Task finished`. The amber pathway is labelled `via ntfy`. Approval text and the developer's hand return to the terminal; there is no phone approval control. Simulated-event labels and the eight-agent qualification caveat remain visible. No promise of guaranteed delivery, exactly-once completion, universal lifecycle support or all-agent live qualification is introduced. The outstanding premature Claude background-completion issue is unchanged and is not presented as fixed.

`ATTRIBUTION.md` records original graphics/music/effects, retained OFL font notices, the GSAP Standard No Charge licence and Kokoro/Hyperframes sources. No stock footage, real feeds/profiles, commercial music, paid voice API or external generation upload was used.

</details>

## Voice and sound

<details markdown="1">
<summary>Full explanation and supporting context</summary>

Catalogue male voices `am_adam`, `am_michael` and `bm_george` were generated as local audition WAVs. The delivered voice is `am_michael`; eight scene segments were generated early and measured with FFprobe. Synthesis pronunciation input spells `C L I ping`; the public transcript/captions preserve `cli-ping`. No pitch shifting is used.

The benefits narration measures 6.336 seconds. To preserve the approved narration at a natural rate, the benefits scene extends to 35.5 seconds and the end card ends at 39.5 seconds. This is the principal timing deviation from the 38-second target and remains inside the 30–40-second hard limit.

`sound-design.py` synthesizes the restrained electronic bed, keys/swipes, reveal impact, amber double ping, ascending completion chime and final sonic signature. A seeded generator keeps it reproducible. The score ducks beneath speech and withdraws at 9–14 seconds for the punchline. Build-time RMS data modulates the reveal ring subtly. FFmpeg 7.1.1 measures the final PCM mix at **−16.8 LUFS integrated**, **4.6 LU range**, **−1.5 dBFS true peak**. No clipping was detected. Silence detection found only the deliberate realization/punchline pauses: 8.941–9.310, 12.197–12.605 and 13.263–14.000 seconds.

This host cannot consume audio input. Therefore an auditory ranking of the three voices, the claim that the selected voice is the deepest natural-sounding option, final pronunciation and subjective mix intelligibility remain unverified by listening. The owner should listen to the rendered film before approving deployment. The actual narration and mix are present and pass timing/level checks.

</details>

## Visual production checks

<details markdown="1">
<summary>Full explanation and supporting context</summary>

- Hyperframes doctor: `ok: true`; Node, FFmpeg/FFprobe and headless Chrome available. Local Kokoro installed in ignored `.voice-venv`, separate from both production npm and the MkDocs environment.
- Draft render: 1080p, 15 FPS, 39.5 seconds. Decoded frames inspected at 2 FPS through the complete story, followed by full-resolution approval/end-card inspection and refined typing/swipe snapshots.
- Final Hyperframes check: zero errors; runtime, layout and audio pass; 48/48 sampled contrast checks pass. No contrast bypass used.
- Remaining reviewed craft warnings concern small/transient secondary UI text. A static negative-z-index lint warning refers to an earlier declaration overridden by the explicit phone stacking order; inspected phone/hand pixels are present. No runtime/layout error remains.
- Final master and both optimized formats were decoded. FFmpeg black detection reports no black intervals of 0.08 seconds or longer. The intentionally dark visual design remains populated with the scene content.
- Original render, draft, JPG poster, stems, premix, snapshots and complete diagnostics stay in ignored local storage. None of the model/tool installations, waveform caches, renderer cache or Context Mode database is committed.

</details>

## Website checks

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

The dedicated section immediately follows the hero and precedes integrations. Existing hero text/install/copy controls, terminal/phone preview and separate interactive demo are preserved. Native video provides volume, fullscreen, keyboard controls and mobile inline playback. The optional play button is a small enhancement; native controls and the descriptive transcript work without JavaScript. Explicit 16:9 sizing and poster dimensions reserve the player space. No surrounding decorative animation was added.

| Check | Result |
| --- | --- |
| 360, 390, 768, 1024, 1440, 1920 px; light and dark | All 12 cases pass; no horizontal overflow or console/page errors |
| Final content ratio | 16:9 at all six widths |
| Keyboard play/focus | Enter starts playback; native video receives focus; custom button focus ring visible |
| WebM and MP4 | Both actually play at 1920 × 1080 |
| Captions | Eight English cues loaded; correct permission narration active at 19.7 seconds |
| Volume / fullscreen / replay | Volume 0.4 round-trip; fullscreen enters/exits; replay control returns after actual end |
| Existing functions | Hero permission preview, status demonstration and actual clipboard copy pass |
| JavaScript disabled | Native controls, poster, download links and expandable transcript remain usable |
| Reduced motion | Preference detected, zero running section animations, video stays paused |
| Initial media requests | Zero MP4/WebM requests before explicit playback in every layout case |
| axe-core 4.11.0 | Whole-page 360-light and 1440-dark audits: zero violations, 43 checks passed, no incomplete checks |

The ordinary Python/MkDocs preview servers returned HTTP 200 for Range requests, so MP4 seek tests initially failed against those local servers. The range-capable static preview returns **HTTP 206** and actual seeking, captions, end/replay and fullscreen tests pass there. This was a test-server limitation, not an encoding workaround or a production player change.

</details>

## Relative performance

<details markdown="1">
<summary>Full explanation and supporting context</summary>

Three cold browser contexts per viewport/site compared the original main CSS/JS and pre-video HTML against the integrated page. The baseline fixture was reconstructed in ignored evidence without creating a Git checkout/worktree. Both tests use local HTTP, with no network throttling; timings are diagnostic, not a production performance promise.

- Initial baseline: 131,864 transferred bytes and 8 requests. Final cold byte spot-check: 188,964 bytes and 10 requests. Increase: **57,100 bytes**, mostly the 49,768-byte poster plus captions/markup/styles. No full video is fetched.
- CLS is **0** in all twelve cold runs.
- Median LCP: mobile 132 → 120 ms; desktop 116 → 120 ms. The first baseline mobile run had a cold-start outlier. Timing medians were taken before the final border-only aspect-ratio refinement; final byte count and all layout/accessibility cases were reconfirmed afterward.
- No absolute Lighthouse score is claimed. Browser/resource/CLS evidence was used instead of running an additional Lighthouse suite.

The generated site is **8,653,432 bytes**. Current [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) allow a published site up to 1 GB, a 10-minute deployment timeout and a soft 100 GB/month bandwidth allowance. The master/editable production stays outside `docs/`; only compact website assets enter Pages. The existing Pages workflow remains unchanged and deploys only from main, not this feature branch.

</details>

## Repository verification

<details markdown="1">
<summary>Commands, examples, and supporting notes</summary>

All required commands pass with actual exit code 0:

```text
python -m mkdocs build --strict
python scripts/check-site.py
npm run check:package
git diff --check
```

The existing `.venv/Scripts/python.exe` was used for both Python commands. The site checker validates 17 pages and 884 local links/assets, including the native player contract and preserved hero/demo. Package check confirms 26 published files and zero dependencies. Original and final `npm pack --dry-run --json` inventories have identical paths; only README/changelog documentation bytes change. Installed npm emits a package-name-keyed JSON object, which the comparison script reads explicitly.

Diff against `67afe00` confirms no changes to `src/`, `bin/`, `test/`, root `package.json`, `.github/`, security policy, compatibility/qualification reports or independent review evidence. Existing backup stash remains intact. The added-text credential/private-path scan passes. No unrelated full CLI regression suite was run.

Full local evidence: `brag-output/evidence/` (ignored). Important records: `check-final.json`, `render-preview.log`, `render-master.log`, `media-validation.json`, `browser-layout-final.json`, `browser-playback.json`, `browser-performance.json`, `repository-validation.json`, `audio-analysis.log`, `silence-analysis.log`, `blackdetect.log`, `compression-ssim.log`, `final-mkdocs.log`, `final-site.log`, `final-package-check.log` and both context-stat reports.

</details>

## Preview and reproduction

See `README.md` in this directory for the complete voice, build, render, caption and export commands. From repository root:

```powershell
.venv/Scripts/python.exe -m mkdocs build --strict
npx --yes http-server@14.1.1 site -a 127.0.0.1 -p 8767 -c-1
```

Website: `http://127.0.0.1:8767/`. Editable Hyperframes preview: `http://localhost:3002/#project/composition`. The full-quality master remains local; reviewers can play it directly or inspect the compact assets through the website. No external hosting, CDN, analytics or player framework was added.

## Context Mode measurement

Local plugin only; doctor passed, routing instructions were read, and the actual installed `ctx_execute`, `ctx_batch`, `ctx_index`, `ctx_search`, `ctx_resume`, `ctx_stats` tools were used/discovered. This version has no separate `ctx_execute_file`; large-file processing uses the `file` argument. No Gateway, extra service, global plugin change or agent session was created.

Starting checkpoint: **15,685 B produced, 16,018 B returned, 0 B saved**. End-of-validation checkpoint: **833,715 B produced, 345,524 B returned, 488,191 B kept out (58.6%)**. Tool breakdown: execute saved 269.8 KB, index/search 119.8 KB, batch 87.3 KB. These are plugin-reported byte measurements; token estimates are not treated as exact. Complete unchanged reports are retained locally in `evidence/context-stats-start.md` and `evidence/context-stats-end.md`. Final Git/PR handoff calls occur after this checkpoint.

## Review limits

Post-delivery design-hook findings and the narrowly scoped exceptions are documented in `HOOK_REVIEW.md`. No visual changes were made during that triage. Historical/generated documentation findings remain standing rather than being treated as new regressions.

The rendered film and website are ready for owner review, not deployed. Subjective audio naturalness/pronunciation and physical iOS/Safari, Android and Firefox playback were not personally verified; browser automation used Chromium with responsive viewports. No real notifications were sent and no agent lifecycle was newly live-qualified. The requested 38-second target became 39.5 seconds to fit measured narration. The underlying Claude background completion issue remains outside scope.
