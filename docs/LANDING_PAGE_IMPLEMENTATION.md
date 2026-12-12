# Landing page implementation

| Need | Reference |
|---|---|
| Understand the site | Architecture and changed files |
| Build and inspect locally | [Local preview](#local-preview) |
| Review original delivery | Dated verification and known limitations |

**Historical implementation report:** prototype versions, deployment state and validation counts below describe the original session. Current source and [release record](TARGETED_REMEDIATION.md) take precedence.

Date: December 11, 2026. Accepted core: `821a95ab15b0cc107f7f859ca6709ab715363f90`. Branch: `feat/production-readiness`.

## Design and reference fidelity

<details markdown="1">
<summary>Original design choices, deviations, assets, and hashes</summary>

Both original `reference/` HTML exports were inspected and rendered locally at their intended 1440px and 390px widths. The directory contains no separate image exports. Original files remain unchanged, verified by SHA-256.

The direction is the references' industrial, utilitarian developer interface: zinc surfaces, green notification signals, restrained borders, a terminal-to-phone hero, monogram integrations, feature grid, event flow, command preview, hosting choices, privacy, community, FAQ and footer. Inter and JetBrains Mono are preserved despite general skill preferences for other fonts. Both are served locally as licensed, unmodified variable WOFF2 files. Spacing follows the references' 8/16/24/32px rhythm and 48/72/96px sections. The desktop container remains 1200px; hero type transitions from 32/38px to 56/62px.

DFII: **15** (impact 4, fit 5, feasibility 4, performance 4, consistency risk 2). The distinctive anchor is the green signal connecting the terminal and phone, rather than additional decorative effects.

Intentional deviations:

- Corrected stale prototype versions, Codex paths, commands, fabricated terminal output and delivery implications. All command previews are labeled simulations; they never contact ntfy.
- Added published **1.0.3** versus unreleased **2.0.0** labels, checkout instructions, qualification levels, Codex hook trust instructions and explicit Docker/CVE limits. npm registry lookup confirmed 1.0.3 during this session.
- Removed live repository statistics, placeholder adoption figures, Tailwind CDN, Google Fonts requests and continuous decorative motion. Simple original SVG strokes and text monograms avoid third-party logo licensing dependencies.
- Increased muted-text contrast and control borders, enlarged touch controls, wrapped terminal text and added focus/skip-link behavior. Desktop and mobile share one HTML tree. Mobile hides optional adapter descriptions and feature samples while retaining qualification labels and evidence links.
- Kept privacy/community information on mobile, native FAQ disclosures and a complete footer. These are more complete than the shortened mobile export.
- Reused `assets/social-preview.png` byte-for-byte in `docs/assets/social-preview.png`. Original image SHA-256: `6ae0d70fca09c799104d9aba68a62e19e2863123d2f0e49996b5c4b9464b3e76`.

</details>

## Architecture and changed files

<details markdown="1">
<summary>Complete file-by-file implementation map</summary>

- `mkdocs.yml`: selects `overrides/`, disables external theme fonts, adds the getting-started/remediation navigation entries and excludes this report from publication.
- `overrides/landing.html`: single landing template, shared sections, semantic structure and deployment-derived canonical/Open Graph/social metadata. Only `docs/index.md` selects it; documentation retains Material navigation and search.
- `docs/index.md`, `docs/guide.md`: new entry point and preserved former home content, with corrected candidate instructions and qualification/deployment notes. Documentation search indexes both.
- `docs/assets/landing/landing.css`, `landing.js`, `theme.js`, `favicon.svg`: local responsive styling, theme selection, menu, command/event previews, clipboard feedback and matching favicon. Navigation and all command content remain available without JavaScript. Storage and clipboard errors have fallbacks.
- `docs/assets/fonts/`: `inter-latin.woff2`, `jetbrains-mono-latin.woff2`, both OFL license files and `SOURCES.txt`.
- `docs/assets/social-preview.png`, `docs/robots.txt`: local social image and sitemap pointer. MkDocs continues generating `sitemap.xml` and its compressed variant.
- `.github/workflows/pages.yml`: includes override/checker paths and runs `scripts/check-site.py` after strict build. All pinned action SHAs, permissions, main-only deployment conditions and environment restrictions are preserved.
- `scripts/check-site.py`: standard-library gate for HTML language/IDs/attributes, assets, CSS URLs, fragments, SEO/social images, sitemap, project subpaths and source/private-file isolation. It validates every generated HTML page; independent HTML5 validation additionally covered the custom landing page.
- `README.md`, `CHANGELOG.md`, this report: website preview/build information and one entry in the active unreleased 2.0.0 block.

All asset/navigation URLs work under `/cli-ping/`. No frontend framework, package dependency, build pipeline, custom domain or administrative setting was added.

</details>

## Verification

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

Windows; Python **3.15.2**, Node **26.2.0**, npm **12.2.1**. Installed the unchanged requirements using `--require-hashes --only-binary=:all:`: MkDocs **1.6.1**, Material **9.8.2**. CI retains Python **3.13**.

| Check | Actual result |
|---|---|
| `python -m mkdocs build --strict` in the pinned environment | Exit 0; 17 HTML pages, no build warnings |
| `python scripts/check-site.py` | Exit 0; 870 local links/assets, fragments, CSS assets, sitemap and isolation pass |
| Checker negative assertions | Path escapes, invalid root-relative URLs, duplicate IDs and missing alt rejected |
| HTML Validate 9.7.1 on `site/index.html` | Exit 0; no findings |
| `node --check` on both landing scripts | Exit 0 |
| Chromium visual/overflow checks | 360, 390, 768, 1024, 1440 and 1920px; light and dark; no horizontal page overflow |
| axe-core 4.10.3 | All 12 width/theme combinations: zero violations and zero incomplete checks |
| Keyboard | Skip link, mobile menu/first-link focus/Escape return, command/event buttons and native FAQ activation pass; desktop Tab sweep covered 66 stops with no hidden or obscured focus |
| Clipboard | All 3 copy buttons copied `npx cli-ping`; denied-access feedback passed |
| Progressive behavior | Saved theme survives reload; blocked storage handled; no-JavaScript navigation and all 4 command examples accessible |
| Reduced motion / forced colors | Browser emulation passed; visible keyboard focus retained |
| Reflow | Additional 720 CSS-pixel check passed (200% viewport equivalent, not native browser zoom) |
| Existing documentation | Mobile and desktop navigation pass; typing `privacy` returns 10 search results at 390 and 1440px |
| External landing links | GitHub, candidate files, ntfy and phone-app URLs return 200. npm website HEAD returns 403; registry lookup confirms the package/version |
| `npm run check:package` | Exit 0; 26 files, 58.6 KiB packed, 184.3 KiB unpacked, zero dependencies |
| `git diff --check` | Exit 0 |

Lighthouse **12.8.2** navigation reports at the real `/cli-ping/` subpath, headless Chrome 158:

| Profile | Performance | Accessibility | Best practices | SEO | FCP | LCP | CLS | Blocking time |
|---|---|---|---|---|---|---|---|---|
| Mobile | 100 | 100 | 100 | 100 | 1.1 s | 1.8 s | 0 | 0 ms |
| Desktop | 100 | 100 | 100 | 100 | 0.3 s | 0.4 s | 0 | 0 ms |

These are local simulated scores, not production measurements or WCAG certification. Both final JSON reports completed without runtime errors or warnings. The Windows Lighthouse CLI remained alive during browser cleanup and was interrupted after its complete reports were independently parsed; an uninterrupted CLI exit is not claimed. Audit utilities were isolated in ignored `.venv/`, with no project manifest or lockfile changes.

Local screenshots are retained under ignored `.playwright-mcp/`: `reference-desktop-top.png`, `reference-mobile-top.png`, `landing-{width}-{theme}.png` for all 12 combinations, and documentation search, no-JavaScript and forced-colors captures. Lighthouse JSON reports are in `.venv/lighthouse-{mobile,desktop}-final.json`. These local artifacts are neither committed nor published.

</details>

## Package and accepted-core isolation

Compared actual tarballs from a `git archive` of `821a95a` and the final working tree. Both inventories contain exactly the same **26 paths**, with no additions or removals. Only **README.md** (website/preview paragraph) and **CHANGELOG.md** (landing-page entry) differ in bytes. Every other packaged file has the same SHA-256. Baseline: **59,791 packed / 188,111 unpacked bytes**; website change: **60,030 packed / 188,686 unpacked bytes**. The package is not byte-identical because those two documents changed.

The existing `package.json` allowlist already excludes `docs/`, `overrides/`, `reference/`, screenshots, fonts, generated site, validation scripts and private artifacts. No `.npmignore` or dependency change was needed. Production `src/`, `bin/`, existing `test/`, configuration, adapters, notification/security/Docker logic, pinned requirements and non-website workflows are unchanged against `821a95a`. The full core suite was deliberately not repeated. The backup stash remains present and untouched.

## Remaining limitations and deployment

<details markdown="1">
<summary>Full explanation and supporting context</summary>

- Real devices, NVDA/other screen readers, native OS high contrast, native browser zoom and non-Chromium browsers were not tested.
- GitHub Pages deployment is still restricted to main. This branch does not deploy. No Pages/admin setting, release tag, npm publication or PR readiness change is authorized or performed. PR #6 must remain open and draft.
- At report authoring, remote CI for this website commit has not run yet. The pushed commit's Pages build and existing CI are the final remote gates; check PR #6 for their actual status.
- Public npm web access is bot-restricted on this host. Existing Material documentation may request GitHub's unavailable `releases/latest` API (404); search and navigation still pass. The custom landing makes no external runtime requests.
- Project-level `/cli-ping/robots.txt` cannot control the account host's root `/robots.txt`. Crawling remains allowed by default; no account-level settings were changed.
- Product qualification and unresolved upstream ntfy risks remain exactly those of the accepted baseline. The landing documents them rather than changing or accepting them.

</details>

## Local preview

PowerShell, from the repository root:

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install --require-hashes --only-binary=:all: -r .github/pages-requirements.txt
$env:NO_MKDOCS_2_WARNING = '1'
.venv/Scripts/python -m mkdocs build --strict
.venv/Scripts/python scripts/check-site.py
.venv/Scripts/python -m mkdocs serve
```

Open the `/cli-ping/` URL printed by MkDocs. On macOS/Linux, use `.venv/bin/python` and set `NO_MKDOCS_2_WARNING=1` in the shell instead.
