# Asset ledger and licences

**Keep with editable sources:** original notices, source links and redistribution limits in this ledger. GSAP and model assets are not relicensed as project MIT.

This production uses no stock video, commercial music, social-media clips, external generation services or real user records.

| Material | Source | Licence / handling |
| --- | --- | --- |
| cli-ping favicon, wordmark treatment, palette and existing product copy | This repository: `docs/assets/landing/`, `overrides/landing.html` | MIT, cli-ping contributors. Existing logo file copied without redrawing. |
| Desk, laptop, phone, stylized first-person hands, coffee, cat/rock/duck illustrations | Original SVG/HTML/CSS in `build-composition.py` and `composition/assets/film.css` | MIT, cli-ping contributors. Original fictional imagery; no platform interface or third-party footage. |
| Inter and JetBrains Mono Latin WOFF2 files | Existing repository fonts; original sources in `composition/assets/fonts/SOURCES.txt` | SIL Open Font License 1.1. Original notices retained in adjacent `Inter-OFL.txt` and `JetBrainsMono-OFL.txt`. Fonts are unmodified and served locally. |
| Narration | Local Kokoro-82M through Hyperframes 0.10.36; voice catalogue ID `am_michael` | Kokoro model weights: Apache-2.0, [official model card](https://huggingface.co/hexgrad/Kokoro-82M). Local [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) runtime. No cloned or impersonated voice; model weights are not distributed here. |
| Score, typing, swipes, reveal impact, attention double ping, completion chime, sonic signature | Original deterministic NumPy synthesis in `sound-design.py` | MIT, cli-ping contributors. No sampled or imitated commercial notification sound. |
| GSAP 3.15.0 vendored runtime | npm `gsap@3.15.0`, `dist/gsap.min.js` | [GSAP Standard No Charge Licence](https://gsap.com/standard-license/). Original copyright/licence header retained. This is an authored commercial, not an animation-building product. GSAP is not relicensed as MIT. |
| Hyperframes CLI 0.10.36 and registry typewriter recipe | `hyperframes` npm package; `hyperframes add typewriter` | Apache-2.0. Registry source retained under `composition/compositions/components/typewriter.html`; deterministic clip-path/stepped-reveal approach adapted for these terminals. |

Agent names appear as plain text to identify integrations. No third-party agent logos are used. No endorsement is implied.

The compiled film may be displayed with the project's existing MIT credit. Keep the font notices and this ledger with editable sources. Tool installations, model downloads, caches and diagnostic logs are excluded from Git and the published npm package.

Licence sources checked December 12, 2026. Additional model-card contributor acknowledgements remain at the linked official model card; model and voice weights themselves are not redistributed.
