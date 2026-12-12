# Launch plan (drafts; nothing here has been posted)

**Drafts only:** this file does not prove that any post was sent. Check every launch precondition and the [recorded release status](TARGETED_REMEDIATION.md) before publishing or making compatibility claims.

Every post below is a **draft for the maintainer to review and post personally**. Nothing is scheduled or automated, and no community member has been contacted.

## Preconditions: do not launch before all of these are true

1. 2.0.0 is published through `release.yml` with provenance ([RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)).
2. At least **Claude Code** and one other agent have been live-checked and recorded in [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md). Posts may call an agent "tested" only once this is done.
3. A real recording from [DEMO.md](DEMO.md) exists: terminal plus phone, with the topic blurred.
4. CI is green on all three operating systems and the Scorecard badge resolves.
5. The social preview PNG is uploaded ([MAINTAINER_SETUP.md](MAINTAINER_SETUP.md#social-preview)).

## Channels, in order

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| # | Channel | Why it fits | Rules to respect |
|---|---|---|---|
| 1 | GitHub release notes + README demo | The source of truth that every other post links to | — |
| 2 | Show HN | Developer tools with a clear "why" do well. A self-hosted, zero-dependency tool is a fit | Post as yourself, link the repo rather than a landing page, and stay in the thread to answer questions |
| 3 | r/ClaudeAI, r/commandline, r/selfhosted | Claude Code users, CLI users, ntfy and self-hosting users | Read each subreddit's self-promotion rules first. One subreddit per day, with a different angle for each |
| 4 | ntfy community (Discord or GitHub Discussions "Show and tell") | The people most likely to use self-hosted mode | Present it as an integration, not an advertisement |
| 5 | X / Bluesky / Mastodon / LinkedIn | Personal network | One post with the recording |
| 6 | Agent communities (Gemini CLI, OpenCode, Pi discussions) | Users of agents other than Claude | Only where a "show your extension" space exists. Never open upstream issues or PRs just to promote |

Awesome lists, such as awesome-claude-code and awesome-ntfy: open a PR **only after** real users exist and the list's criteria are met. These PRs need maintainer approval each time.

</details>

## Drafts

<details markdown="1">
<summary>Full explanation and supporting context</summary>

### Show HN

> **Show HN: cli-ping – phone notifications when your AI coding agent finishes or needs approval**
>
> I kept tabbing back to check whether Claude Code was done, or worse, finding it had sat waiting for a permission prompt for 20 minutes. cli-ping registers small lifecycle hooks with the agents you have (Claude Code, Codex, Gemini CLI, Copilot CLI, Cursor, Qoder, OpenCode, Pi) and posts a short notification to ntfy, either public ntfy.sh or your own server.
>
> Design constraints I cared about: no model calls (so no tokens and no context pollution), zero npm dependencies, no background process, and by default the notification says only "Claude Code: Task finished". Message excerpts are opt-in and redacted. Agent configs are planned, backed up and applied as one transaction, and `--uninstall` removes everything.
>
> `npx cli-ping` to try it; `--dry-run` shows what it would change. Feedback on agents I haven't been able to test live would be very welcome.

### Reddit (r/selfhosted angle)

> **Self-hosted ntfy + AI coding agents: get a push when the agent is done or waiting for you**
>
> Small MIT tool I've been building: `npx cli-ping` sets up hooks for Claude Code, Codex, Gemini CLI and others to post to your ntfy server. Optional Docker setup uses the official image pinned by digest, asks before it installs or starts anything, lets you choose LAN or localhost binding, and can turn on deny-all plus a token. No telemetry and no account. Nothing leaves your network unless you point it at ntfy.sh or turn on the optional upstream relay for instant iOS delivery. Repo: https://github.com/Yash19815/cli-ping

### Short post (X / Bluesky / Mastodon)

> Stop watching your terminal. `npx cli-ping` sends a phone notification when Claude Code, Codex, Gemini CLI, Copilot, Cursor, Qoder, OpenCode or Pi finishes or needs approval. Zero tokens, zero dependencies, self-hostable via ntfy. [recording] https://github.com/Yash19815/cli-ping

</details>

## Measuring (no telemetry)

The CLI never reports usage. Run `node scripts/adoption-metrics.mjs`, which reads only the public npm and GitHub APIs, weekly, and record the output by hand. Signals worth more than raw counts:

- issues that come from real setups, especially agent compatibility reports
- external PRs
- people answering each other in Discussions

## Goals (aspirational, not commitments or predictions)

| Horizon | Goal |
|---|---|
| Launch + 1 month | All 8 agents live-checked by someone; first external contributor; a median issue response under 3 days |
| + 3 months | 5+ external contributors; a Gotify or webhook provider if users ask for one; OpenCode V2 support |
| + 6 months | Listed in the relevant awesome lists on merit; a steady flow of compatibility reports for new agent versions |

Baseline on 2026-12-08: 3 stars, 0 forks, 1 contributor. npm downloads are not yet reported, because 1.0.3 was published on 2026-12-07.
