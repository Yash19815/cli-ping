# Open-source impact and Claude for Open Source eligibility

**Dated assessment:** eligibility, repository metrics and terms were checked on December 8, 2026. They are not a current eligibility guarantee. Recheck official terms before using the retained application draft.

Source: [Claude for Open Source Terms](https://www.anthropic.com/claude-for-oss-terms), read on 2026-12-08. The program page is [claude.com/open-source-max](https://claude.com/open-source-max). The terms decide; this file only summarises them.

## What the program offers (per the terms)

- Six months of a complimentary Claude subscription (the terms name the tier), for up to 10,000 recipients.
- Applications are reviewed on a rolling basis, at Anthropic's sole discretion. The window can close without notice.
- Recipients may be publicly identified by name, GitHub username and projects.

## Eligibility check, with evidence on 2026-12-08

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

### General requirements (§2.3)

| Requirement | Status | Evidence |
|---|---|---|
| GitHub account in good standing, ≥ 2 years old | ✓ likely | `Yash19815` was created 2022-10-14 |
| Public open-source activity in the last 90 days | ✓ | This repository, created 2026-12-07 |
| Contributes to a project under an OSI-approved licence | ✓ | cli-ping is MIT |
| Natural person, 18+, resident where Claude.ai is offered, not affiliated with Anthropic | maintainer to confirm | Not something a repository can show |

### Maintainer track (§2.1): needs one threshold

| Threshold | cli-ping today | Met? |
|---|---|---|
| 500+ dependent repos or 100+ dependent packages | 0 known | ✗ |
| 200,000+ monthly downloads | not yet reported (published 2026-12-07) | ✗ |
| Committer on a recognised foundation or language project | none known | ✗ |
| 100+ merged PRs to repos you don't own (12 months) | 1 (GitHub search, 2026-12-08) | ✗ |
| Repo with 20+ unique external contributors (12 months) | 1 contributor | ✗ |
| OpenSSF criticality score ≥ 0.4 | not computed; a 1-day-old repo scores low | ✗ |

### Ecosystem impact track (§2.2, discretionary)

This track requires maintaining a project that "the ecosystem meaningfully depends on", with a written justification. A two-day-old project with no measured users does not meet that today.

</details>

## Honest assessment

<details markdown="1">
<summary>Full explanation and supporting context</summary>

**Do not apply yet.** On current evidence cli-ping meets no Maintainer-track threshold, and claiming ecosystem dependence would be unsupported. An application now would most likely be declined. It would also have to rely on aspiration rather than evidence, and the terms allow trivial or duplicative activity to be discounted.

What would change this, in rough order of realism:

1. **Real external contributors.** Twenty unique contributors with merged PRs is the threshold most within reach for a small tool, and only through genuine contributions: compatibility reports turned into fixes, new providers, docs. Do not split PRs or solicit trivial ones; the terms discount that explicitly.
2. **Real usage.** Track it with `scripts/adoption-metrics.mjs`. 200k monthly downloads is far off for a CLI of this kind, so treat it as unlikely.
3. **Upstream contributions.** Merged PRs to the agents and tools cli-ping integrates with (ntfy, OpenCode, Gemini CLI …) also count toward the 100-PR route. They are worth doing only when there is a real bug or doc gap, each with maintainer approval.

Re-check this table when any number changes materially. The cap and the open-ended window mean timing matters, but a weak application does not help.

</details>

## Draft application (for when a threshold is genuinely met)

<details markdown="1">
<summary>Full explanation and supporting context</summary>

Fill in only verified numbers. Keep it under 500 words (§3.1).

> **Project:** cli-ping, https://github.com/Yash19815/cli-ping (MIT)
>
> **What it is:** a zero-dependency Node.js CLI that adds lifecycle hooks to eight AI coding agents (Claude Code, Codex CLI, Gemini CLI, Copilot CLI, Cursor, Qoder, OpenCode, Pi). It sends a phone notification through ntfy, public or self-hosted, when a task finishes, needs approval or fails. It makes no model calls, so it costs no tokens and adds nothing to the context.
>
> **Why it matters:** [verified evidence only, e.g. "N external contributors in the last 12 months", "N monthly downloads", "used by …" with links].
>
> **My role:** sole maintainer since December 2026. I designed the privacy-first defaults (agent name and event only), the transactional config editing with rollback, the digest-pinned and consent-gated Docker setup, and CI with CodeQL, Semgrep, Trivy, Scorecard and npm provenance.
>
> **How I would use Claude:** reviewing and live-testing integrations as agents change their hook APIs, triaging compatibility reports, hardening the redaction rules, and adding providers (Gotify, webhooks) under the same zero-dependency and privacy rules.

</details>

## Impact beyond the program

Whatever happens with the application, the project's value to users is:

- **Fewer wasted hours.** Agents that block on a permission prompt sit idle until someone notices; a notification fixes that.
- **Privacy-preserving by construction.** The default payload is safe to send to a public relay.
- **A reference for safe agent-config editing.** Plans, backups, rollback, refusal to overwrite malformed files, and token origin binding are reusable patterns for any tool that edits agent configs.
- **No lock-in.** Notifications go through ntfy, which is open source and self-hostable, with no account and no telemetry.
