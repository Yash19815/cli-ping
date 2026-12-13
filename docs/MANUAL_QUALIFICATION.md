# Manual qualification for v2.0.1

These are the checks that automation could not do: they need a signed-in agent, model quota, or an agent that is not installed on the qualification machine. Everything else is recorded in [AGENT_COMPATIBILITY.md](AGENT_COMPATIBILITY.md#v201-qualification-matrix).

## Ground rules

- Use the candidate from this branch, not `npx`: `git switch fix/v2.0.1-live-issues`, then run `node bin/cli-ping.mjs` from the checkout.
- Never use `cli-ping --uninstall` to undo a qualification run. It removes cli-ping from **every** agent and makes no backups.
- Do not stop or restart agent sessions you are using for real work. Open a separate terminal for each check.
- Record the agent version (`<agent> --version`), the OS and each result in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md#manual-verification-per-agent-fill-in-before-announcing-verified).

## Protect your setup

**Option A: Claude Code with a scratch profile. Nothing in your own config changes.**

Claude Code loads extra hooks from a file given with `--settings`, and `--setting-sources project,local` skips your user settings, including any cli-ping hooks you already have. Your sign-in is not a setting, so it keeps working. In a **new** PowerShell window:

```powershell
$q = New-Item -ItemType Directory "$env:TEMP\cli-ping-qual-$(Get-Random)"
$topic = "cli-ping-qual-$(Get-Random)"   # subscribe to this topic on your phone
# Install the candidate into the scratch folder only (a child process, so nothing leaks into this window).
pwsh -NoProfile -Command { param($q, $t) $env:USERPROFILE = "$q"; $env:HOME = "$q"; $env:CLI_PING_HOME = "$q"
  Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue
  node bin/cli-ping.mjs --yes --offline --agents claude --server https://ntfy.sh --topic $t } -args $q, $topic
$env:CLI_PING_HOME = "$q"               # this window only: the hooks read the scratch config
node bin/cli-ping.mjs config set history.enabled true
New-Item -ItemType Directory "$q\project" | Out-Null; Set-Location "$q\project"
claude --setting-sources project,local --settings "$q\.claude\settings.json"
```

Afterwards, close the window and delete `$q`. There is nothing to restore.

**Option B: any other agent, in your real profile.** Back up every file cli-ping could touch first. The list comes from cli-ping's own install and uninstall plans, so it honours `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME` and `PI_CODING_AGENT_DIR`. It also includes the OpenCode plugin, the Pi extension and setup's `*.cli-ping.bak` copies, and it records which files did not exist:

```powershell
$b = "$env:LOCALAPPDATA\cli-ping-qual-backup-$(Get-Date -Format yyyyMMddHHmmss)"
node scripts/qualify/agent-config-backup.mjs backup $b --agents codex   # list the agents you will test
# ... run setup for those agents and do the checks ...
node scripts/qualify/agent-config-backup.mjs restore $b                 # puts every file back, deletes new ones
node scripts/qualify/agent-config-backup.mjs verify $b                  # exit 0 = same content and permissions
Remove-Item -Recurse $b                                                 # the backup may contain your ntfy token
```

The backup copies and manifest are written owner-only before any byte lands; on a drive without permissions (FAT32, exFAT) the backup refuses to run. Each file's protection is recorded with its content: the Windows DACL, or the POSIX mode and owner. `restore` writes a private file such as `~/.cli-ping/config.json` owner-only before any byte lands, so it stays private. A file whose permissions came from its folder or the default for new files is recreated afresh, after an empty probe file confirms that a new file there gets exactly the recorded permissions. On POSIX each file is written owner-only, then gets its recorded mode and owner back. `verify` compares permissions as well as content, so a file whose protection was weakened is reported as `permissions differ`, never as restored.

`~/.cli-ping/state` is never captured or restored, so sessions running meanwhile are not disturbed. A backup interrupted before its manifest was written is refused (`incomplete backup`); nothing is changed. A failed or damaged file does not stop the restore: each is reported (`could not restore`, `backup copy is damaged`), the rest is restored, and the exit code is 1. A file with custom Windows permissions (explicit entries, or a protected DACL other than cli-ping's owner-only one) cannot be replayed without administrator rights. It is left owner-only, which is stricter, and reported. Fix any reported file by hand from `$b\files` (the manifest maps each copy to its path) before you delete the backup.

## 1. Claude Code background waits (#10). Needs Claude model quota.

Use Option A. The default configuration applies: `waitForBackgroundTasks: true`, `minSeconds: 10`. Read `node bin/cli-ping.mjs --history` after each check.

| # | Prompt to Claude | Expected on the phone and in `--history` |
|---|---|---|
| 1.1 | "Run `sleep 40 && echo ok` in the background, wait for it, then tell me the output." | **No** alert while it waits (`background_wait`). **One** *Task finished* after Claude reports the output. Its duration runs from your prompt to that report (about 40 s or more). |
| 1.2 | "Run `sleep 20` in the background and wait. When it finishes, run `sleep 20` in the background and wait again. Then summarise." | One *Task finished* at the very end, with the full duration. |
| 1.3 | "Start `sleep 15` and `sleep 45` in the background at the same time, wait for both, then summarise." | One *Task finished*, after the 45 s command has been processed. |
| 1.4 | "Run `sleep 600 && echo built` in the background as the build, and tell me when it is done." While it runs, ask once: "How is the build going?" | **No** alert after either answer while the build runs (`background_wait` both times). **One** *Task finished* after Claude reports "built", about 10 min or more after your first prompt. |
| 1.5 | Start a server that you own and that stops cleanly, then stop it. The command is in the box below. | No *Task finished* while the server runs, even if you leave it for longer than 10 minutes. Then ask "stop that server": one *Task finished* once it is gone, with the duration since the first prompt. |
| 1.6 | Repeat 1.1 in default permission mode, and ask for a second command that needs approval while the first runs. | *Needs your input* about 6 s after the prompt appears. *Task finished* still arrives once, at the end. |
| 1.7 | Repeat 1.1, but type `/exit` while it waits. Then run `claude --continue` with the same flags and ask a short question that takes more than 10 s. | Nothing on exit (`session_ended`). The new question's *Task finished* reports only its own duration. |
| 1.8 | Two Option A windows at once, each doing 1.1. | One alert per session, each with its own duration. |
| 1.9 | Check that setup registered `Interrupt` (Claude Code 2.1.335 or later): `$q\.claude\settings.json` has an `Interrupt` entry with `--event Cancel`. Repeat 1.1, and press Esc while Claude works on the result after the wait. Then ask a short unrelated question that takes more than 10 s. | Nothing on Esc (`cancelled` in `--history`). An interrupt ends the turn, not the task: the turn that processed the result never reached its `Stop`, so the unrelated question's *Task finished* reports the whole span since the 1.1 prompt (round 3; documented limit). No warning about an unknown hook event when Claude Code starts. |
| 1.10 | Repeat 1.1, and press Esc while the background command is still running (Claude idle at the prompt is not interruptible: start a short second prompt first, then press Esc during it). Let the background command finish. | Nothing on Esc (`cancelled`). The background command keeps running. When it wakes Claude, one *Task finished* reports the whole task, timed from the 1.1 prompt (round 3; live-verified with an SDK interrupt by `scripts/qualify/claude-live-interrupt.mjs`). |

The server for 1.5 runs on loopback only, in the scratch folder, and stops when its process stops:

```text
Run this in the background as the dev server and tell me when it is up:
node -e "require('http').createServer((q,r)=>r.end('ok')).listen(8765,'127.0.0.1')"
```

To capture a real `Stop` payload as evidence, add a recorder to the scratch settings file only. It writes to the scratch folder, which you delete afterwards:

```powershell
$s = Get-Content "$q\.claude\settings.json" -Raw | ConvertFrom-Json
$rec = @{ hooks = @(@{ type = "command"; command = "node -e `"process.stdin.pipe(require('fs').createWriteStream(process.env.CLI_PING_HOME+'/stop.jsonl',{flags:'a'}))`"" }) }
$s.hooks.Stop += $rec; $s | ConvertTo-Json -Depth 20 | Set-Content "$q\.claude\settings.json"
```

`stop.jsonl` holds your prompts' final answers and paths. Share only the `background_tasks` part, and delete `$q` when done.

## 2. Cursor CLI and Grok Build TUI (#3). Needs a Cursor/Grok Build account.

Use Option B with `--agents cursor`. The Grok TUI also reads `.claude/settings.json`, so back up `claude` too if you will run `grok`.

1. Record which binaries you have: `cursor-agent --version`, `grok --version`.
2. Run `node bin/cli-ping.mjs --yes --offline --agents cursor --server https://ntfy.sh --topic <your scratch topic>`, then `node bin/cli-ping.mjs config set minSeconds 0`, so a short turn is not filtered.
3. **Legacy CLI:** run `cursor-agent -p "say hi"`, then one interactive turn. Expected if the CLI calls hooks: one *Task finished* per turn (`stop`, `status: completed`). If nothing arrives, check `--history`: no entry means no hook ran. To confirm, temporarily add `"afterFileEdit": [{"command": "node -e \"require('fs').appendFileSync(require('os').tmpdir()+'/cursor-hook.log','x\\n')\""}]` to `~/.cursor/hooks.json`, ask for a file edit, look for `cursor-hook.log` in your temp folder, then delete it.
4. **Grok TUI:** run `grok` and complete one turn. Expected: at most one alert. If the Claude hooks are installed too, note whether you get **two** alerts (*Claude Code* and *Cursor CLI*): that is the documented duplicate risk.
5. **Desktop app (Agents Window):** one agent turn. Expected: one *Task finished*. Press Stop mid-turn: no alert (`aborted`).
6. Run `restore` and `verify`, then report the versions, OS and each result on issue #3.

## 3. Remaining agents (#1)

For each installed agent: take an Option B backup for that agent, run setup for that agent only, and restart only that agent's session. Then:

| Check | Expected |
|---|---|
| A task longer than 10 s | One *Task finished*, title names the agent |
| A shell command that needs approval | One *Needs your input* (Claude, Codex, Gemini, Copilot, Qoder, OpenCode, Pi; not Cursor) |
| A second turn in the same session | Delivered again, no duplicate |
| `agent-config-backup.mjs restore`, then `verify` | Exit 0: every tracked file identical to the backup |

Agent-specific notes:

- **Codex CLI 0.172.0** (installed locally): open `/hooks` and trust the cli-ping hooks first. Permission: ask for a command outside the sandbox.
- **Gemini CLI, GitHub Copilot CLI, Qoder CLI, Pi:** not installed on the qualification machine. Install them only if you choose to.
- **OpenCode:** live-qualified on Windows with a local stub model (see the matrix). A run with a real model is optional.
