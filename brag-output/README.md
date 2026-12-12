# The Waiting Game — reproducible production

| Need | Start here |
|---|---|
| Reproduce | Pinned prerequisites and PowerShell commands below |
| Edit story / visuals | `brag-plan.md`, `composition-brief.md`, then `composition/` |
| Check claims and outputs | [Implementation report](IMPLEMENTATION_REPORT.md) |
| Check licences | [Asset ledger](ATTRIBUTION.md) |

**Separation:** video tooling stays outside the production npm package. The film is a labeled simulation, not live-agent qualification.

Full Brag `--voice` production, using local Hyperframes and Kokoro. See `brag-plan.md`, `composition-brief.md`, `ATTRIBUTION.md` and `IMPLEMENTATION_REPORT.md`.

## Files

- `composition/index.html`: editable 39.5-second, 1920 × 1080, 30 FPS root timeline.
- `composition/compositions/*.html`: eight editable scene templates.
- `composition/assets/film.css`: shared brand, environment and device design.
- `composition/assets/audio/voice-*.wav`: measured local Kokoro narration segments.
- `composition/assets/audio/final-mix.wav`: narration, original score and sound effects.
- `narration.json`, `voice-timing.json`: approved text, pronunciation input and measured placements.
- `build-composition.py`: regenerate the checked-in scene HTML from the source storyboard.
- `sound-design.py`: reproduce original score, effects, ducking and mix.
- `brag.mp4`: ignored full-quality master; `preview.mp4`: ignored low-cost review render.
- `evidence/`: ignored full command logs, browser results and inspected frames.
- `../docs/assets/launch/`: optimized website video, poster, captions and transcript.

Production tools are isolated from the root npm package. No production dependency, release workflow or CLI code changes are needed.

## Prerequisites

Node.js 22+, Python 3.12, FFmpeg/FFprobe, and the pinned local CLI `hyperframes@0.10.36`. Network is needed once for CLI/runtime/model/browser downloads; generation and rendering then run locally. Do not install these tools into the root package. This run used Node 26.2.0 and FFmpeg 7.1.1.

From the repository root, PowerShell:

```powershell
python3.12 -m venv brag-output/.voice-venv
brag-output/.voice-venv/Scripts/python.exe -m pip install kokoro-onnx==0.6.1 soundfile==0.14.0 numpy==2.5.5
npx --yes hyperframes@0.10.36 doctor --json
npx --yes hyperframes@0.10.36 browser ensure
pwsh -NoProfile -File brag-output/generate-voice.ps1
brag-output/.voice-venv/Scripts/python.exe brag-output/sound-design.py
```

The narration script sets `HYPERFRAMES_PYTHON` to the isolated environment. Local Kokoro model downloads stay in the CLI's normal user cache and are not committed. Audition files can be regenerated with `hyperframes tts --voice am_adam`, `am_michael` and `bm_george`. No paid provider or upload is involved.

The retained `music-energy.json` was generated from the original synthesized music with the installed `media-use/audio/scripts/extract-audio-data.py` helper, `--fps 30 --bands 8`. It contains only frequency/RMS envelope data. To change the score, regenerate it with that helper at its actual installed path before rebuilding scene HTML. The reveal reads these values at build time.

```powershell
python brag-output/build-composition.py
Set-Location brag-output/composition
npx --yes hyperframes@0.10.36 check --json
npx --yes hyperframes@0.10.36 snapshot --at 2,6.7,11.5,16,20,26.8,33.8,37
npx --yes hyperframes@0.10.36 preview --background
npx --yes hyperframes@0.10.36 render --quality draft --fps 15 --workers 2 -o ../preview.mp4
# Inspect the preview and decoded scene/seam frames before the delivery render.
npx --yes hyperframes@0.10.36 render --quality delivery --fps 30 --workers 2 -o ../master-render.mp4
```

Preview URL is printed by Hyperframes; this run uses `http://localhost:3002/#project/composition`. The editable preview can also be opened in the HyperFrames desktop app. The separate website preview is described in the implementation report.

The root composition and scene files use only local assets, including a vendored GSAP runtime. No CDN is contacted during rendering or website playback. Preserve the GSAP header and font notices.

## Delivery and website exports

Run `finish-video.ps1` from the repository root after the delivery render. It selects the inspected end-card poster, replaces frame zero (without adding a frame), creates fast-start MP4 and optional VP9 WebM, and generates WebP/JPG posters and measured captions. Inspect final decoded frames after export.

The master, preview, stems, premix, rendered frame cache and evidence are retained locally but ignored. The optimized website files and editable source/narration/mix are committed. Do not commit `.voice-venv`, `node_modules`, model weights, diagnostic personal paths or Context Mode databases.

## Targeted checks

```powershell
.venv/Scripts/python.exe -m mkdocs build --strict
.venv/Scripts/python.exe scripts/check-site.py
npm run check:package
git diff --check
```

The root `package.json` and published file paths remain unchanged. `CHANGELOG.md` records the documentation/media addition without changing the npm version.

For a website preview with working media seeking, build first and use a range-capable static server:

```powershell
.venv/Scripts/python.exe -m mkdocs build --strict
npx --yes http-server@14.1.1 site -a 127.0.0.1 -p 8767 -c-1
```

Open `http://127.0.0.1:8767/`. The existing MkDocs live server remains useful for documentation edits, but its HTTP 200 responses to Range requests prevented MP4 seeking in this environment. The range-capable preview returns HTTP 206. `http-server` is an ephemeral development tool, not a package dependency.

`validate-layout.js`, `validate-playback.js` and `validate-performance.js` are Playwright tool functions. Run with the Playwright MCP `browser_run_code_unsafe` tool's `filename` argument. Layout tests expect the static build at port 8765; playback tests expect the range-capable server at 8767. Performance tests additionally use a reconstructed pre-change static fixture at 8766. The fixtures and full reports remain in ignored `evidence/`. Install `axe-core@4.11.0` only under ignored `brag-output/validation` for the two whole-page accessibility audits. Do not add it to the root package.

Run `python brag-output/validate-media.py` and `python brag-output/validate-repository.py` for final file/container checks and the original-baseline package comparison. These checks use the locally retained evidence files from this production session; they do not send notifications or run CLI regression tests.
