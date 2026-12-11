# Recording a demo

There are no screenshots or recordings in this repository yet. Please don't add mock-ups of phone screens. Every image should come from a real run.

## Terminal recording (about 60 s)

Run the checkout itself, not `npx cli-ping`: until 2.0.0 is published, npx installs the older version from npm. Use `node bin/cli-ping.mjs` from the repository, or `npm pack` and `npm install -g ./cli-ping-2.0.0.tgz` in a disposable prefix.

`CLI_PING_HOME` only moves `~/.cli-ping`; agents find their own config through your real home directory. Point the home directory itself (and every agent's config-dir variable) at a throwaway folder, or record in a disposable OS user account:

```sh
export DEMO="$(mktemp -d)"
export HOME="$DEMO" USERPROFILE="$DEMO" CLI_PING_HOME="$DEMO"
unset CLAUDE_CONFIG_DIR CODEX_HOME GEMINI_CLI_HOME COPILOT_HOME XDG_CONFIG_HOME PI_CODING_AGENT_DIR
mkdir -p "$DEMO/.claude"                       # makes Claude Code "detected"
alias cli-ping="node $PWD/bin/cli-ping.mjs"
cli-ping --dry-run                             # 1. show the planned changes
cli-ping                                       # 2. run the wizard: public ntfy.sh, prefix "demo", minimal privacy
cli-ping --status                              # 3. topic and token masked
cli-ping --test                                # 4. phone buzzes
cli-ping notify --agent "Claude Code" --event start --session demo
sleep 12
cli-ping notify --agent "Claude Code" --event done --session demo   # 5. "Task finished"
cli-ping --uninstall --yes                     # 6. clean removal
```

On Windows PowerShell set `$env:USERPROFILE`, `$env:HOME` and `$env:CLI_PING_HOME` to the same new folder and clear the agent variables with `Remove-Item Env:CODEX_HOME` (and so on).

Suggested tools: [asciinema](https://asciinema.org/) or [VHS](https://github.com/charmbracelet/vhs) for the terminal, and the phone's built-in screen recorder for the notification. Before you publish, blur or crop the topic name. On public ntfy.sh the topic name is the only secret.

## Live agent check (also fills the compatibility matrix)

For each agent you have installed:

1. Run `node bin/cli-ping.mjs` from the checkout (or the installed candidate tarball) and select the agent. This edits your real agent config; `--uninstall` removes it again.
   For Codex, open `/hooks` and trust the cli-ping hooks.
2. Restart the agent, then give it a task that takes more than 10 s. Expect **Task finished**.
3. Ask it to run a shell command that needs approval. Expect **Needs your input**.
4. Press Esc or Stop in the middle of a turn. Expect no alert on Cursor (aborted turns are ignored); on the other agents, expect the agent's normal *Stop* behaviour.
5. Report the agent name, agent version, OS and results in a GitHub issue, using the *Agent compatibility report* template.
