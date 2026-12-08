# Recording a demo

There are no screenshots or recordings in this repository yet. Please don't add mock-ups of phone screens. Every image should come from a real run.

## Terminal recording (about 60 s)

Use a throwaway home directory so that your real agent configs are not touched:

```sh
export CLI_PING_HOME="$(mktemp -d)"     # PowerShell: $env:CLI_PING_HOME = (New-Item -ItemType Directory -Path "$env:TEMP\cli-ping-demo").FullName
mkdir -p "$CLI_PING_HOME/.claude"       # makes Claude Code "detected"
npx cli-ping --dry-run                  # 1. show the planned changes
npx cli-ping                            # 2. run the wizard: public ntfy.sh, prefix "demo", minimal privacy
npx cli-ping --status                   # 3. topic and token masked
npx cli-ping --test                     # 4. phone buzzes
npx cli-ping notify --agent "Claude Code" --event start --session demo
sleep 12
npx cli-ping notify --agent "Claude Code" --event done --session demo   # 5. "Task finished"
npx cli-ping --uninstall --yes          # 6. clean removal
```

Suggested tools: [asciinema](https://asciinema.org/) or [VHS](https://github.com/charmbracelet/vhs) for the terminal, and the phone's built-in screen recorder for the notification. Before you publish, blur or crop the topic name. On public ntfy.sh the topic name is the only secret.

## Live agent check (also fills the compatibility matrix)

For each agent you have installed:

1. Run `npx cli-ping` and select the agent.
2. Restart the agent, then give it a task that takes more than 10 s. Expect **Task finished**.
3. Ask it to run a shell command that needs approval. Expect **Needs your input**.
4. Press Esc or Stop in the middle of a turn. Expect no alert on Cursor (aborted turns are ignored); on the other agents, expect the agent's normal *Stop* behaviour.
5. Report the agent name, agent version, OS and results in a GitHub issue, using the *Agent compatibility report* template.
