# Post-delivery design-hook triage

**Historical triage:** each exception below records its own evidence and scope. Later landing-page fixes do not change what this delivery review observed.

<details markdown="1">
<summary>Original background, scope, and supporting context</summary>

The stop-hook findings were reviewed against the approved brief, `67afe00`, existing styles, rendered screenshots and raw targeted detector output. No visual or product-code change was warranted. The user explicitly required existing fonts, product identity, copy and historical security/qualification evidence to be preserved.

Narrow, file-scoped `ignore-value` entries were persisted through the installed Impeccable CLI in `.impeccable/config.json`. No `ignore-file`, `ignore-rule`, hook disable, global configuration change or manual config edit was used.

</details>

| File / finding | Disposition and evidence |
| --- | --- |
| `brag-output/composition/assets/film.css`: overused Inter | Suppressed for this file. Existing brand typography is required by the user. |
| Same file: side-tab | Suppressed for this file. Raw detector identifies `border-left:5px solid #f4eee32e` on the coffee **steam curve**. This is literal illustrated steam, not a card accent. Earlier preliminary attribution to list separators was corrected after inspecting the raw detector's matched declaration. |
| `docs/assets/landing/landing.css`: overused Inter | Suppressed for this file. Font declaration is unchanged from main and preserving it is required. |
| `overrides/landing.html`: flat hierarchy | Suppressed for this template. Raw detector says it cannot resolve the Jinja stylesheet URL and defaults body/h1/h2/h3 to 16px. Actual CSS uses mobile h1 32px, h2 26px, body 15px, and larger desktop headings; twelve rendered cases were inspected. |
| Same template: aphoristic cadence | Suppressed for this template. Existing product copy is preserved; transcript mirrors the user's approved narration verbatim. |
| `site/index.html`: overused Inter / aphoristic cadence | Same approved brand/copy exceptions, scoped separately to the generated homepage. |
| Same generated homepage: section padding | Suppressed only for this generated file. Existing `.section` uses `padding-block:48px` and larger desktop spacing. Actual rendered insets are present; static findings miss logical padding. |
| Same generated homepage: hover contrast | Left standing. Static theme/hover resolution is not established by this finding; palette/hover source predates this assignment. No speculative palette change or suppression. |
| Same generated homepage: 10px hero labels and 11px integration metadata | Left standing. These inherited sizes predate the video section. Changing the preserved hero/integrations would expand the approved scope. New player controls and caption text are unaffected. |
| Template/homepage em-dash advisory | Left standing. Existing factual copy and the approved transcript were preserved; the advisory is not a functional failure. |

The following generated documentation files were each triaged as **left standing, attribution unknown**. Their documentation sources were not modified by this assignment. No generated artifact was edited and no blanket ignore was added. The video work does not authorize redesigning these documents or altering historical security/qualification evidence.

| Generated file | Hook findings |
| --- | ---: |
| `site/guide/index.html` | 49 |
| `site/TARGETED_REMEDIATION/index.html` | 26 |
| `site/SECURITY_REPORT/index.html` | 218 |
| `site/REQUALIFICATION_HANDOFF/index.html` | 21 |
| `site/RELEASE_CHECKLIST/index.html` | 85 |
| `site/PRIVACY/index.html` | 62 |
| `site/PERFORMANCE_REPORT/index.html` | 66 |
| `site/MAINTAINER_SETUP/index.html` | 39 |
| `site/INTEGRATIONS/index.html` | 23 |
| `site/FINAL_VALIDATION_REPORT/index.html` | 178 |
| `site/EXTERNAL_QUALIFICATION_REPORT/index.html` | 370 |
| `site/DEMO/index.html` | 8 |
| `site/CONFIGURATION/index.html` | 99 |
| `site/AUDIT_REMEDIATION/index.html` | 267 |
| `site/AGENT_COMPATIBILITY/index.html` | 101 |

Raw targeted output and filtered confirmations are retained locally under ignored `brag-output/evidence/hook-*.log`. Production checks, rendered media and website behavior remain as recorded in `IMPLEMENTATION_REPORT.md`; no rerender or unrelated regression suite is necessary for detector configuration and documentation alone.
