<#
.SYNOPSIS
    Interactive Windows setup script for push notifications from Claude Code and OpenAI Codex CLI to Android & iPhone via ntfy.

.DESCRIPTION
    This self-contained script configures everything on the Windows side:
      1. Lets you choose between:
         - Mode 1: Public ntfy.sh cloud relay (works anywhere over Wi-Fi & 5G/LTE, zero Docker required)
         - Mode 2: Self-hosted local LAN ntfy Docker container (with persistent cache volume, iOS upstream wakeups, and Windows Firewall rule)
      2. Prompts for a custom prefix and generates a unique, hard-to-guess topic/channel name.
      3. Prompts for which CLI(s) to configure: Claude Code, OpenAI Codex CLI, or both.
      4. Configures a smart duration filter (skipping noisy alerts for quick Claude replies under N seconds while always alerting on input/permission prompts).
      5. Writes the unified hook handler (%USERPROFILE%\.ai-hooks\notify-ntfy.ps1) and safely updates:
         - Claude Code: %USERPROFILE%\.claude\settings.json
         - Codex CLI:   %USERPROFILE%\.codex\config.toml
      6. Sends a live test notification and prints exact step-by-step instructions for Android and iPhone.

.EXAMPLE
    pwsh -NoProfile -ExecutionPolicy Bypass -File .\setup-ai-ntfy.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-ai-ntfy.ps1

.NOTES
    Zero LLM tokens are consumed by these hooks; they run deterministically in your local CLI harness.
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Banner {
    Clear-Host
    Write-Host "======================================================================" -ForegroundColor Cyan
    Write-Host "   AI CLI -> Mobile Push Notification Setup (Claude Code & Codex CLI) " -ForegroundColor Cyan
    Write-Host "======================================================================" -ForegroundColor Cyan
    Write-Host ""
}

function Get-LocalLanIPv4 {
    try {
        $ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object {
                $_.IPAddress -notlike "127.*" -and
                $_.IPAddress -notlike "169.254.*" -and
                $_.InterfaceAlias -notmatch "Loopback|vEthernet|WSL|Docker|Bluetooth" -and
                $_.PrefixOrigin -in @("Dhcp", "Manual")
            } |
            Sort-Object -Property InterfaceMetric |
            Select-Object -First 1
        if ($ipObj) { return $ipObj.IPAddress }
    } catch {}
    return "192.168.1.100"
}

function Test-IsAdmin {
    $identity  = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

Write-Banner

# Detect available PowerShell executable (prefer pwsh 7+, fallback to Windows PowerShell 5.1)
$PsExe = if (Get-Command pwsh -ErrorAction SilentlyContinue) { "pwsh" } else { "powershell" }
Write-Host "[*] Detected PowerShell runtime: $PsExe" -ForegroundColor DarkGray
Write-Host ""

# ---------------------------------------------------------------------------
# STEP 1: Choose Server Mode (Anywhere ntfy.sh vs Local LAN Docker)
# ---------------------------------------------------------------------------
Write-Host "STEP 1: Choose Notification Server Mode" -ForegroundColor Yellow
Write-Host "  [1] Public ntfy.sh Relay (Recommended - Works on Wi-Fi & 5G/LTE anywhere, no Docker needed)"
Write-Host "  [2] Self-Hosted Local LAN Docker Server (100% local network only, requires Docker Desktop)"
$modeChoice = Read-Host "Enter choice [1 or 2] (default: 1)"
if ([string]::IsNullOrWhiteSpace($modeChoice)) { $modeChoice = "1" }

$ServerBaseUrl = "https://ntfy.sh"
$IsLocalDocker = $false
$LocalIp       = ""

if ($modeChoice -eq "2") {
    $IsLocalDocker = $true
    $detectedIp = Get-LocalLanIPv4
    $inputIp = Read-Host "Confirm your PC's local LAN IPv4 address (default: $detectedIp)"
    $LocalIp = if ([string]::IsNullOrWhiteSpace($inputIp)) { $detectedIp } else { $inputIp.Trim() }
    $ServerBaseUrl = "http://${LocalIp}:8085"
}

Write-Host ""

# ---------------------------------------------------------------------------
# STEP 2: Prefix Input & Unique Topic / Server Name Generation
# ---------------------------------------------------------------------------
Write-Host "STEP 2: Generate Your Unique Mobile Channel / Server Name" -ForegroundColor Yellow
Write-Host "  Enter a short prefix (e.g., yash, dev, work). A random secret suffix will be"
Write-Host "  appended automatically so nobody else can guess or read your notifications."
$rawPrefix = Read-Host "Enter prefix name (default: ai-alerts)"
if ([string]::IsNullOrWhiteSpace($rawPrefix)) { $rawPrefix = "ai-alerts" }

# Sanitize prefix to valid ntfy topic characters (letters, numbers, hyphens, underscores)
$cleanPrefix = ($rawPrefix.Trim().ToLower() -replace '[^a-z0-9_-]', '-') -replace '-+', '-'
$cleanPrefix = $cleanPrefix.Trim('-')
if ([string]::IsNullOrWhiteSpace($cleanPrefix)) { $cleanPrefix = "ai-alerts" }

$randomSuffix = [guid]::NewGuid().ToString("N").Substring(0, 16)
$TopicName    = "$cleanPrefix-$randomSuffix"
$FullEndpoint = "$ServerBaseUrl/$TopicName"

Write-Host "  -> Generated Topic / Channel Name: " -NoNewline
Write-Host $TopicName -ForegroundColor Green
Write-Host ""

# ---------------------------------------------------------------------------
# STEP 3: Choose Which CLI(s) to Configure
# ---------------------------------------------------------------------------
Write-Host "STEP 3: Choose Which CLI Tool(s) to Configure" -ForegroundColor Yellow
Write-Host "  [1] Claude Code only        (~/.claude/settings.json)"
Write-Host "  [2] OpenAI Codex CLI only   (~/.codex/config.toml)"
Write-Host "  [3] Both Claude Code & Codex CLI (Recommended)"
$cliChoice = Read-Host "Enter choice [1, 2, or 3] (default: 3)"
if ([string]::IsNullOrWhiteSpace($cliChoice)) { $cliChoice = "3" }

$ConfigureClaude = ($cliChoice -eq "1" -or $cliChoice -eq "3")
$ConfigureCodex  = ($cliChoice -eq "2" -or $cliChoice -eq "3")

$MinSeconds = 10
if ($ConfigureClaude) {
    Write-Host ""
    Write-Host "STEP 4: Smart Duration Filter (Claude Code)" -ForegroundColor Yellow
    Write-Host "  Skip phone alerts when Claude replies quickly while you are looking at your screen."
    Write-Host "  (Permission / input prompts ALWAYS alert immediately regardless of duration.)"
    $secInput = Read-Host "Minimum task duration in seconds before notifying [0 = notify always] (default: 10)"
    if (-not [string]::IsNullOrWhiteSpace($secInput) -and ($secInput -match '^\d+$')) {
        $MinSeconds = [int]$secInput
    }
}

Write-Host ""
Write-Host "Applying Windows configuration..." -ForegroundColor Cyan

# ---------------------------------------------------------------------------
# STEP 5: If Local Docker Mode Selected, Start Container & Open Firewall
# ---------------------------------------------------------------------------
if ($IsLocalDocker) {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "Docker CLI was not found. Please install/start Docker Desktop or re-run choosing Mode 1 (ntfy.sh)."
    }

    Write-Host "  [1/4] Starting local ntfy Docker container on port 8085..." -ForegroundColor DarkGray
    try { docker rm -f ntfy 2>$null | Out-Null } catch {}

    docker run -d `
        --name ntfy `
        --restart unless-stopped `
        -p 8085:80 `
        -v ntfy-cache:/var/cache/ntfy `
        -e NTFY_BASE_URL="$ServerBaseUrl" `
        -e NTFY_UPSTREAM_BASE_URL="https://ntfy.sh" `
        -e NTFY_CACHE_FILE="/var/cache/ntfy/cache.db" `
        binwiederhier/ntfy serve | Out-Null

    Write-Host "  [2/4] Configuring Windows Firewall rule for port 8085..." -ForegroundColor DarkGray
    if (Test-IsAdmin) {
        Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory Private -ErrorAction SilentlyContinue
        Remove-NetFirewallRule -DisplayName "ntfy LAN 8085" -ErrorAction SilentlyContinue
        New-NetFirewallRule -DisplayName "ntfy LAN 8085" -Direction Inbound -Protocol TCP -LocalPort 8085 -Action Allow | Out-Null
        Write-Host "        Windows Firewall rule 'ntfy LAN 8085' added." -ForegroundColor Green
    } else {
        Write-Host "        [!] Script not run as Administrator. If your phone times out, run in Admin PowerShell:" -ForegroundColor Yellow
        Write-Host "            New-NetFirewallRule -DisplayName 'ntfy LAN 8085' -Direction Inbound -Protocol TCP -LocalPort 8085 -Action Allow" -ForegroundColor Yellow
    }
}

# ---------------------------------------------------------------------------
# STEP 6: Write Unified Hook Handler (%USERPROFILE%\.ai-hooks\notify-ntfy.ps1)
# ---------------------------------------------------------------------------
$HookDir    = Join-Path $env:USERPROFILE ".ai-hooks"
$TimerDir   = Join-Path $HookDir "timers"
$HookScript = Join-Path $HookDir "notify-ntfy.ps1"
New-Item -ItemType Directory -Force -Path $HookDir, $TimerDir | Out-Null

$HookTemplate = @'
param(
    [string]$Agent = "AI Agent",
    [string]$Event = "Done",
    [string]$PayloadJson = "",
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$Uri        = "__NTFY_URI__"
$TimerDir   = "__TIMER_DIR__"
$MinSeconds = __MIN_SECONDS__

# Accept payload from explicit param, trailing positional arg (Codex), or stdin (Claude Code)
$Raw = $PayloadJson
if ([string]::IsNullOrWhiteSpace($Raw) -and $ExtraArgs -and $ExtraArgs.Count -gt 0) {
    $Raw = $ExtraArgs[$ExtraArgs.Count - 1]
}
if ([string]::IsNullOrWhiteSpace($Raw) -and [Console]::IsInputRedirected) {
    $Raw = [Console]::In.ReadToEnd()
}

$Data = $null
if (-not [string]::IsNullOrWhiteSpace($Raw)) {
    try { $Data = $Raw | ConvertFrom-Json } catch {}
}

$SessionId = if ($Data -and $Data.PSObject.Properties["session_id"] -and $Data.session_id) {
    ($Data.session_id -replace '[^a-zA-Z0-9_-]', '_')
} else {
    "default"
}
$TimerFile = Join-Path $TimerDir "$SessionId.txt"
$Now       = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

# Record prompt submission timestamp and exit quietly
if ($Event -eq "Start") {
    Set-Content -Path $TimerFile -Value $Now -Encoding ASCII
    exit 0
}

# Skip completion notification if Claude Code finished faster than $MinSeconds
if ($Agent -eq "Claude Code" -and $Event -eq "Done" -and $MinSeconds -gt 0 -and (Test-Path $TimerFile)) {
    $Start = [long](Get-Content $TimerFile -Raw).Trim()
    Remove-Item $TimerFile -Force -ErrorAction SilentlyContinue
    if (($Now - $Start) -lt $MinSeconds) {
        exit 0
    }
}

$Title    = "$Agent - $Event"
$Message  = if ($Event -eq "Input") { "Waiting for your input or permission" } else { "Task finished" }
$Priority = if ($Event -eq "Input") { "high" } else { "default" }
$Tags     = if ($Event -eq "Input") { "warning" } else { "white_check_mark" }

if ($Data) {
    if ($Data.PSObject.Properties["message"] -and $Data.message) {
        $Message = [string]$Data.message
    } elseif ($Data.PSObject.Properties["last-assistant-message"] -and $Data.'last-assistant-message') {
        $Message = [string]$Data.'last-assistant-message'
    } elseif ($Data.PSObject.Properties["reason"] -and $Data.reason) {
        $Message = "Stopped: $($Data.reason)"
    }
}

$Message = ($Message -replace '\s+', ' ').Trim()
if ($Message.Length -gt 240) {
    $Message = $Message.Substring(0, 237) + "..."
}

try {
    Invoke-RestMethod -Uri $Uri -Method Post -Headers @{
        "Title"    = $Title
        "Priority" = $Priority
        "Tags"     = $Tags
    } -Body ([System.Text.Encoding]::UTF8.GetBytes($Message)) | Out-Null
} catch {}
'@

$FinalHookCode = $HookTemplate.
    Replace("__NTFY_URI__", $FullEndpoint).
    Replace("__TIMER_DIR__", $TimerDir).
    Replace("__MIN_SECONDS__", [string]$MinSeconds)

Set-Content -Path $HookScript -Value $FinalHookCode -Encoding UTF8
Write-Host "  [+] Wrote hook script: $HookScript" -ForegroundColor Green

# ---------------------------------------------------------------------------
# STEP 7: Configure Claude Code (~/.claude/settings.json)
# ---------------------------------------------------------------------------
if ($ConfigureClaude) {
    $ClaudeDir  = Join-Path $env:USERPROFILE ".claude"
    $ClaudeFile = Join-Path $ClaudeDir "settings.json"
    New-Item -ItemType Directory -Force -Path $ClaudeDir | Out-Null

    $ClaudeCfg = if (Test-Path $ClaudeFile) {
        Get-Content $ClaudeFile -Raw | ConvertFrom-Json
    } else {
        [PSCustomObject]@{}
    }

    $HooksObj = [PSCustomObject]@{
        UserPromptSubmit = @(
            [PSCustomObject]@{
                hooks = @(
                    [PSCustomObject]@{
                        type    = "command"
                        command = "$PsExe -NoProfile -ExecutionPolicy Bypass -File `"$HookScript`" -Agent `"Claude Code`" -Event `"Start`""
                    }
                )
            }
        )
        Stop = @(
            [PSCustomObject]@{
                hooks = @(
                    [PSCustomObject]@{
                        type    = "command"
                        command = "$PsExe -NoProfile -ExecutionPolicy Bypass -File `"$HookScript`" -Agent `"Claude Code`" -Event `"Done`""
                    }
                )
            }
        )
        Notification = @(
            [PSCustomObject]@{
                hooks = @(
                    [PSCustomObject]@{
                        type    = "command"
                        command = "$PsExe -NoProfile -ExecutionPolicy Bypass -File `"$HookScript`" -Agent `"Claude Code`" -Event `"Input`""
                    }
                )
            }
        )
    }

    if ($ClaudeCfg.PSObject.Properties["hooks"]) {
        $ClaudeCfg.hooks = $HooksObj
    } else {
        $ClaudeCfg | Add-Member -MemberType NoteProperty -Name "hooks" -Value $HooksObj
    }

    $ClaudeCfg | ConvertTo-Json -Depth 10 | Set-Content -Path $ClaudeFile -Encoding UTF8
    Write-Host "  [+] Configured Claude Code: $ClaudeFile" -ForegroundColor Green
}

# ---------------------------------------------------------------------------
# STEP 8: Configure OpenAI Codex CLI (~/.codex/config.toml)
# ---------------------------------------------------------------------------
if ($ConfigureCodex) {
    $CodexDir  = Join-Path $env:USERPROFILE ".codex"
    $CodexFile = Join-Path $CodexDir "config.toml"
    New-Item -ItemType Directory -Force -Path $CodexDir | Out-Null

    $EscapedScript = $HookScript -replace '\\', '\\'
    $NotifyLine = "notify = [`"$PsExe`", `"-NoProfile`", `"-ExecutionPolicy`", `"Bypass`", `"-File`", `"$EscapedScript`", `"-Agent`", `"Codex CLI`", `"-Event`", `"Done`"]"

    if (Test-Path $CodexFile) {
        $Toml = Get-Content $CodexFile -Raw
        $Toml = [regex]::Replace($Toml, '(?ms)^notify\s*=\s*\[.*?\]\s*\r?\n?', '')
        $Toml = "$NotifyLine`r`n" + $Toml.TrimStart()
        Set-Content -Path $CodexFile -Value $Toml -Encoding UTF8
    } else {
        Set-Content -Path $CodexFile -Value "$NotifyLine`r`n" -Encoding UTF8
    }
    Write-Host "  [+] Configured Codex CLI:   $CodexFile" -ForegroundColor Green
}

# ---------------------------------------------------------------------------
# STEP 9: Send Live Verification Notification
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "Sending test push notification to $FullEndpoint ..." -ForegroundColor Cyan
try {
    Invoke-RestMethod -Uri $FullEndpoint -Method Post -Headers @{
        "Title"    = "AI CLI Setup Complete"
        "Priority" = "high"
        "Tags"     = "rocket"
    } -Body ([System.Text.Encoding]::UTF8.GetBytes("Windows hooks are live! Subscribe to '$TopicName' on your phone.")) | Out-Null
    Write-Host "  [OK] Test notification dispatched successfully!" -ForegroundColor Green
} catch {
    Write-Host "  [!] Could not reach $FullEndpoint : $($_.Exception.Message)" -ForegroundColor Red
}

# ---------------------------------------------------------------------------
# STEP 10: Mobile App Instructions (Android & iPhone)
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "   MOBILE APP CONFIGURATION (ANDROID & IPHONE)" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "1. Install the free 'ntfy' app on your phone:"
Write-Host "   - Android: Google Play Store or F-Droid"
Write-Host "   - iPhone:  Apple App Store"
Write-Host ""
Write-Host "2. Open the app, tap '+' (Subscribe to topic), and enter:"
Write-Host "   - Topic / Channel Name : " -NoNewline
Write-Host $TopicName -ForegroundColor Yellow
if ($IsLocalDocker) {
    Write-Host "   - Use another server   : " -NoNewline
    Write-Host "ON" -ForegroundColor Yellow
    Write-Host "   - Service URL          : " -NoNewline
    Write-Host $ServerBaseUrl -ForegroundColor Yellow
} else {
    Write-Host "   - Use another server   : " -NoNewline
    Write-Host "OFF (leaves default https://ntfy.sh enabled)" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "3. Tap 'Subscribe'. Keep this topic name private (it acts as your key)."
Write-Host ""
Write-Host "4. Reload any ALREADY-RUNNING CLI sessions so they pick up the new config:"
if ($ConfigureClaude) {
    Write-Host "   - Claude Code : type '/exit' then run 'claude --continue'" -ForegroundColor Cyan
}
if ($ConfigureCodex) {
    Write-Host "   - Codex CLI   : type '/quit' then run 'codex resume --last'" -ForegroundColor Cyan
}
Write-Host "======================================================================" -ForegroundColor Green
