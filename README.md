# AI CLI Mobile Push Notifications (Claude Code & OpenAI Codex CLI)

Get instant, zero-token mobile push notifications on **Android** and **iPhone** whenever **Claude Code** or **OpenAI Codex CLI** finishes a long task or pauses for permission/input.

---

## Features

* **Zero LLM Token Cost:** Runs deterministically via native CLI lifecycle hooks (`UserPromptSubmit`, `Stop`, `Notification` for Claude Code; `notify` for Codex CLI) outside the model's context window.
* **Works Anywhere or 100% Local:** Choose between the free **ntfy.sh** cloud relay (works over Wi-Fi and 5G/LTE anywhere) or a self-hosted **Docker** server on your local LAN.
* **Smart Duration Filter:** Skips noisy phone alerts when Claude replies quickly (under 10 seconds by default) while alerting immediately on longer tasks and all permission/input prompts.
* **Interactive Setup:** A single PowerShell script generates a unique private channel name, writes the unified hook handler, and safely updates your CLI configuration files without overwriting existing settings.

---

## Prerequisites

* **Windows 10 / 11** with PowerShell 7+ (`pwsh`) or Windows PowerShell 5.1 (`powershell`)
* **Claude Code** (`claude`) and/or **OpenAI Codex CLI** (`codex`) installed
* **ntfy** mobile app installed on your phone:
  * [ntfy for Android (Google Play)](https://play.google.com/store/apps/details?id=io.heckel.ntfy) / [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)
  * [ntfy for iOS (Apple App Store)](https://apps.apple.com/app/ntfy/id1625396347)
* *(Optional)* **Docker Desktop** — only required if you choose Mode 2 (Local LAN Docker Server).

---

## Quick Start

### 1. Run the Interactive Setup Script on Windows

Open Windows Terminal in the directory containing `setup-ai-ntfy.ps1` and run:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\setup-ai-ntfy.ps1
```

*(If you are using built-in Windows PowerShell 5.1 instead of PowerShell 7, run:)*

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-ai-ntfy.ps1
```

Follow the interactive prompts:
1. **Server Mode:** Choose **`1`** for `ntfy.sh` (works anywhere over cellular/Wi-Fi) or **`2`** for a local LAN Docker container.
2. **Prefix Name:** Enter a short prefix (e.g., `dev` or `work`). The script automatically appends a 16-character random hex suffix (`<prefix>-<random-hex>`) to keep your channel private.
3. **CLI Selection:** Choose **Claude Code**, **OpenAI Codex CLI**, or **Both**.
4. **Duration Filter:** Set the minimum task duration in seconds before Claude triggers a completion alert (default: `10` seconds).

---

### 2. Subscribe on Your Mobile Phone (Android & iPhone)

1. Open the **ntfy** app on your phone and tap **`+`** (Subscribe to topic).
2. Enter the exact **Topic / Channel Name** printed by the setup script (for example, `dev-a1b2c3d4e5f67890`).
   * **If you chose Mode 1 (`ntfy.sh`):** Leave **Use another server** toggled **OFF**.
   * **If you chose Mode 2 (Local LAN Docker):** Toggle **Use another server** **ON** and enter the `http://<your-pc-ip>:8085` URL printed by the script.
3. Tap **Subscribe**.

> **Security Tip:** Treat your generated topic name like a password—anyone who knows the exact topic string on `ntfy.sh` can publish or subscribe to it.

---

### 3. Reload Already-Open CLI Sessions

Both CLIs load their configuration files at startup. If you already had sessions running before running `setup-ai-ntfy.ps1`, reload them without losing your conversation history:

* **Claude Code:** Type `/exit`, then run:
  ```powershell
  claude --continue
  ```
* **OpenAI Codex CLI:** Type `/quit`, then run:
  ```powershell
  codex resume --last
  ```

---

## Files Created & Modified

| Path | Purpose |
| :--- | :--- |
| `%USERPROFILE%\.ai-hooks\notify-ntfy.ps1` | Unified PowerShell hook handler that parses JSON payloads from Claude Code (`stdin`) and Codex CLI (CLI argument) and posts alerts via HTTP. |
| `%USERPROFILE%\.ai-hooks\timers\` | Stores per-session start timestamps used to filter out quick replies under your configured threshold. |
| `%USERPROFILE%\.claude\settings.json` | Registers `UserPromptSubmit`, `Stop`, and `Notification` command hooks for Claude Code. |
| `%USERPROFILE%\.codex\config.toml` | Registers the top-level `notify` command array for OpenAI Codex CLI. |

---

## Troubleshooting

* **Not receiving alerts from an active session:** Restart the CLI session (`claude --continue` or `codex resume --last`) so it loads the updated config file.
* **No alerts on iPhone in Local LAN Docker mode:** Ensure both your PC and iPhone are on the same Wi-Fi subnet, Windows Firewall allows inbound TCP traffic on port `8085`, and your router does not have AP/Client isolation enabled.
* **Re-running setup:** You can safely run `setup-ai-ntfy.ps1` again at any time to rotate your topic name, switch between `ntfy.sh` and local Docker, or adjust the duration threshold.

---

## Credits & Acknowledgments

* **ntfy:** Built and maintained by **Philipp C. Heckel** ([`binwiederhier/ntfy`](https://github.com/binwiederhier/ntfy)). Special thanks for creating a simple, open-source, HTTP-based pub-sub notification service and mobile apps that make self-hosted and zero-friction push alerts possible.
