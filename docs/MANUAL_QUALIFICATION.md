# Manual qualification for v2.0.1

These are the checks that automation could not do: they need a signed-in agent, model quota, or an agent that is not installed on the qualification machine. Everything else is recorded in [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md#v201-qualification-matrix).

## Before you start

- Use the candidate from this branch, not `npx`: `git switch fix/v2.0.1-live-issues`, then run `node bin/cli-ping.mjs` from the checkout.
- These checks edit your **real** agent config, because the agent needs your sign-in. Back up first and restore afterwards. PowerShell:

  ```powershell
  $b = "$HOME\cli-ping-backup-$(Get-Date -Format yyyyMMddHHmm)"; New-Item -ItemType Directory $b | Out-Null
  foreach ($p in ".claude\settings.json", ".codex\hooks.json", ".gemini\settings.json", ".copilot\hooks", ".cursor\hooks.json", ".qoder\settings.json", ".cli-ping") {
    if (Test-Path "$HOME\$p") { Copy-Item -Recurse "$HOME\$p" "$b\$($p -replace '[\\/]','_')" } }
  ```

- Turn on local history so each result is visible without the phone: `node bin/cli-ping.mjs config set history.enabled true`, then read it with `node bin/cli-ping.mjs --history`.
- Record the agent version (`<agent> --version`), the OS, and the results in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md#manual-verification-per-agent-fill-in-before-announcing-verified).

## 1. Claude Code background waits (#10). Needs Claude model quota.

Setup: `node bin/cli-ping.mjs --yes --agents claude`, then restart Claude Code. Keep the default `backgroundWaitSeconds` of 300.

| # | Prompt to Claude | Expected on the phone and in `--history` |
|---|---|---|
| 1.1 | "Run `sleep 40 && echo ok` in the background, wait for it, then tell me the output." | **No** alert while it waits (`background_wait` in history). **One** *Task finished* after Claude reports the output, with a duration of about 40 s or more. |
| 1.2 | "Run `sleep 20` in the background and wait. When it finishes, run `sleep 20` in the background and wait again. Then summarise." | One *Task finished* at the very end, with the full duration. |
| 1.3 | "Start `sleep 15` and `sleep 45` in the background at the same time, wait for both, then summarise." | One *Task finished*, after the 45 s command has been processed. |
| 1.4 | "Start `npx http-server -p 8765` in the background and tell me when it's up." Then leave the session alone. | No alert when Claude says it is up. **One** *Task finished* about 5 min later (the `backgroundWaitSeconds` release), with the duration up to when Claude stopped. In a later task the server must not delay the alert. Stop the server afterwards. |
| 1.5 | Repeat 1.1, but approve a Bash permission prompt while the background command runs (in default permission mode, ask for a command that needs approval). | *Needs your input* arrives about 6 s after the prompt appears. *Task finished* still arrives once, at the end. |
| 1.6 | Repeat 1.1, but close Claude Code (`/exit`) while it waits. | One *Task finished* about 5 min later at most, or none if Claude Code killed the deferred sender. **Record which of the two happened**: this is the open sender-survival question. |
| 1.7 | Run two Claude sessions at once, each doing 1.1. | One alert per session, each with its own duration. |

Capture one real `Stop` payload as evidence by adding a temporary hook that appends stdin to a file, for example `node -e "process.stdin.pipe(require('fs').createWriteStream(process.env.USERPROFILE+'/stop.jsonl',{flags:'a'}))"`. Confirm that `background_tasks` lists the running shell task while Claude waits. Remove the hook afterwards.

## 2. Cursor CLI and Grok Build TUI (#3). Needs a Cursor/Grok Build account.

1. Record which binaries you have: `cursor-agent --version`, `grok --version`.
2. Run `node bin/cli-ping.mjs --yes --agents cursor`.
3. **Legacy CLI:** run `cursor-agent -p "say hi"`, and also run one interactive turn. Expected if the CLI calls hooks: one *Task finished* (`stop`, `status: completed`). If nothing arrives, check whether **any** hook runs: temporarily add `"afterFileEdit": [{"command": "node -e \"require('fs').appendFileSync(require('os').homedir()+'/cursor-hook.log','x\\n')\""}]` to `~/.cursor/hooks.json`, ask for a file edit, and look for `~/cursor-hook.log`.
4. **Grok TUI:** run `grok` and complete one turn. Expected: at most one alert. If you also have the Claude hooks installed, note whether you get **two** alerts (*Claude Code* and *Cursor CLI*): that is the documented duplicate risk.
5. **Desktop app (Agents Window):** one agent turn. Expected: one *Task finished*. Press Stop mid-turn: no alert (`aborted`).
6. Report the versions, OS and each result on issue #3.

## 3. Remaining agents (#1)

For each installed agent: run setup for that agent only, restart the agent, and then:

| Check | Expected |
|---|---|
| A task longer than 10 s | One *Task finished*, title names the agent |
| A shell command that needs approval | One *Needs your input* (Claude, Codex, Gemini, Copilot, Qoder, OpenCode, Pi; not Cursor) |
| A second turn in the same session | Delivered again, no duplicate |
| `node bin/cli-ping.mjs --uninstall --yes` | Agent config back to your backup, apart from formatting |

Agent-specific notes:

- **Codex CLI 0.172.0** (installed locally): open `/hooks` and trust the cli-ping hooks first. Permission: ask for a command outside the sandbox.
- **Gemini CLI, GitHub Copilot CLI, Qoder CLI, Pi:** not installed on the qualification machine. Install them only if you choose to.
- **OpenCode:** live-qualified on Windows with a local stub model (see the matrix). A run with a real model is optional.

## Restore

```powershell
node bin/cli-ping.mjs --uninstall --yes
# then copy the files back from $b if anything differs
```
