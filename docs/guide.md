---
title: Getting started
---

<p align="center">
  <img src="../assets/banner.svg" alt="cli-ping: a phone notification when your AI coding agent finishes or needs you" width="720">
</p>

# Getting started

| Step | Action |
|---|---|
| 1 | Install the ntfy phone app |
| 2 | Run `npx cli-ping`, or `node bin/cli-ping.mjs` from a checkout |
| 3 | Subscribe to the printed topic and restart agent sessions |
| Codex | Review and trust the new hooks in `/hooks` |
| Need help? | Run `cli-ping --doctor`; see [configuration](CONFIGURATION.md) and [compatibility](AGENT_COMPATIBILITY.md) |

**Privacy and reachability:** public topics are bearer secrets. Managed Docker is loopback-only and cannot be reached directly by a phone.

<details markdown="1">
<summary>Original background, scope, and supporting context</summary>

**Stop watching your terminal.** cli-ping sends a push notification to your phone when your AI coding agent finishes a task, hits an error, or is waiting for your approval. It works with Claude Code, Codex, Gemini CLI, Copilot CLI, Cursor, Qoder, OpenCode and Pi.

[Get started](#quick-start){ .md-button .md-button--primary }
[Configuration](CONFIGURATION.md){ .md-button }
[GitHub](https://github.com/Yash19815/cli-ping){ .md-button }

</details>

## Why cli-ping

<details markdown="1">
<summary>Full explanation and supporting context</summary>

<div class="grid cards" markdown>

-   :material-currency-usd-off: **Zero tokens**

    ---

    Notifications come from the agents' own lifecycle hooks. cli-ping makes no model call and adds no prompt text.

-   :material-package-variant-closed: **Zero dependencies**

    ---

    It uses only Node.js built-ins (Node 20+). There is no account and no background process.

-   :material-shield-lock-outline: **Minimal by default**

    ---

    A notification says *which agent* and *what happened*. Message excerpts are opt-in and redacted on a best-effort basis. [Privacy](PRIVACY.md)

-   :material-server-network: **Your server or ntfy.sh**

    ---

    Use public [ntfy.sh](https://ntfy.sh) or a separately secured ntfy server. Managed Docker is loopback-only while dependency CVEs remain unresolved; it is not directly reachable by a phone. [Deployment restrictions](TARGETED_REMEDIATION.md).

-   :material-backup-restore: **Safe to try**

    ---

    Agent configs are backed up and replaced atomically. `--dry-run` shows every change first, and `--uninstall` removes it all again.

-   :material-filter-outline: **No noise**

    ---

    Minimum duration, quiet hours, per-agent and per-event switches, and duplicate suppression mean you are pinged only when it matters.

</div>

</details>

## How it works

```mermaid
flowchart LR
  A[AI coding agent] -- lifecycle hook --> R["~/.cli-ping/notify.mjs<br/>filter · dedup · privacy"]
  R -- HTTPS POST --> N[(ntfy server)]
  N -- push --> P[ntfy app on your phone]
```

1. The setup wizard detects your agents and adds one hook entry per event to each agent's own config file. Your other settings are left alone.
2. When you submit a prompt, the hook records a start time. When the agent stops, asks for approval or fails, the hook decides whether to notify you and posts one short message.
3. The hook always exits `0` and never makes the agent fail. An unreachable server delays the agent by at most the delivery timeout (5 s by default).

## Quick start

1. Install the **ntfy** app: [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) · [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/) · [iOS](https://apps.apple.com/app/ntfy/id1625396347).
2. Run the wizard, then answer the prompts: agents, server, topic, minimum duration and privacy.

    === "npm"

        ```sh
        npx cli-ping
        ```

    === "From source"

        ```sh
        git clone --branch main https://github.com/Yash19815/cli-ping.git
        cd cli-ping
        node bin/cli-ping.mjs
        ```

3. In the ntfy app, subscribe to the topic the wizard prints.
4. Restart your agent sessions. The wizard prints the exact command for each agent.

!!! note "Version"
    `npx cli-ping` runs the latest published release. Version 2.0.0 was published on December 11, 2026. Use `npx cli-ping@2.0.0` for that exact version.

### Run from source

To run cli-ping directly from its source repository:

```sh
git clone --branch main https://github.com/Yash19815/cli-ping.git
cd cli-ping
node bin/cli-ping.mjs
```

Use `node bin/cli-ping.mjs` in place of `cli-ping` for the commands below when running from this checkout. Restart agent sessions after setup. Review and trust Codex hooks in `/hooks`.

### Common commands

```sh
cli-ping --dry-run                       # show every file that would change, write nothing
cli-ping --yes --agents claude,codex     # set up without prompts
cli-ping --doctor                        # check server, auth and the last delivery
cli-ping config set minSeconds 30        # ignore turns shorter than 30 s
cli-ping config set privacy detailed     # include redacted message excerpts
cli-ping notify --agent my-tool --event done             # send one from any script or tool
cli-ping --uninstall                     # remove every hook cli-ping added
```

## Supported agents

| Agent | Done | Needs input / permission | Error |
| :--- | :---: | :---: | :---: |
| Claude Code | ✓ | ✓ | ✓ |
| OpenAI Codex CLI | ✓ | ✓ permission | — |
| Gemini CLI | ✓ | ✓ | — |
| GitHub Copilot CLI | ✓ | ✓ | ✓ |
| Cursor (desktop agent; CLI unconfirmed) | ✓ | — | ✓ |
| Qoder CLI | ✓ | ✓ | — |
| OpenCode (V1 and V2) | ✓ | ✓ permission | ✓ |
| Pi Coding Agent | ✓ | ✓ | — |
| Anything else | ✓ | ✓ | ✓ |

For anything else, use [`cli-ping notify`](INTEGRATIONS.md). [Agent compatibility](AGENT_COMPATIBILITY.md) records how each integration was verified. OpenCode has Windows live stub-model evidence on four builds; its delivery remains best effort. Claude Code and Codex completion were owner-observed on an existing installation, not independently fresh-installed. Other adapters have mock coverage, not live qualification.

## Where to start

| I want to… | Read |
| :--- | :--- |
| Try it in two minutes | [Demo](DEMO.md) |
| Tune noise, quiet hours and privacy | [Configuration](CONFIGURATION.md) |
| Run my own ntfy server in Docker | [README → Self-hosting ntfy](https://github.com/Yash19815/cli-ping#self-hosting-ntfy) |
| Notify from a script or another tool | [Custom integrations](INTEGRATIONS.md) |
| Know what leaves my machine | [Privacy](PRIVACY.md) |
| Check how it was tested | [External qualification](EXTERNAL_QUALIFICATION_REPORT.md) · [Security](SECURITY_REPORT.md) |

## Status

Version **2.0.0** is published on npm with signed provenance and verified package integrity. Remaining deployment and qualification limits are recorded in [targeted remediation](TARGETED_REMEDIATION.md). cli-ping is open source under the [MIT License](https://github.com/Yash19815/cli-ping/blob/main/LICENSE). [Report an issue](https://github.com/Yash19815/cli-ping/issues).
