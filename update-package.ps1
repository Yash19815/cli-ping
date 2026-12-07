<#
.SYNOPSIS
    Tests, bumps version, and publishes the latest cli-ping code to npm.

.DESCRIPTION
    Automates updating an already-published npm package from the latest code:
      1. Verifies git, node, and npm authentication (npm whoami).
      2. Pulls latest changes from origin when the git working tree is clean.
      3. Runs `npm test` and aborts if any test fails.
      4. Bumps the SemVer version in package.json (patch by default, or minor/major).
      5. Publishes to npm (`npm publish --access public`), restoring package.json on failure.
      6. Commits, tags (vX.Y.Z), and pushes to git remote (unless -SkipPush is specified).

.EXAMPLE
    .\update-package.ps1
    .\update-package.ps1 -Bump minor
    .\update-package.ps1 -Bump patch -Otp 123456
    .\update-package.ps1 -DryRun
#>

[CmdletBinding()]
param(
    [ValidateSet("patch", "minor", "major")]
    [string]$Bump = "patch",

    [string]$Tag = "latest",

    [string]$Otp = "",

    [switch]$SkipPull,

    [switch]$SkipPush,

    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
Push-Location $RepoRoot

$PkgPath = Join-Path $RepoRoot "package.json"
$OriginalPkgRaw = $null
$VersionBumped = $false

try {
    Write-Output "======================================================================"
    Write-Output "  cli-ping -- Package Update & npm Publish"
    Write-Output "======================================================================"

    foreach ($cmdName in @("node", "npm", "git")) {
        if (-not (Get-Command $cmdName -ErrorAction SilentlyContinue)) {
            throw "Required tool '$cmdName' was not found on PATH."
        }
    }

    if (-not (Test-Path $PkgPath)) {
        throw "package.json not found in $RepoRoot"
    }

    # Verify npm authentication
    Write-Output "[*] Checking npm login status..."
    $npmUser = (& npm whoami 2>$null)
    if (($LASTEXITCODE -ne 0) -or ([string]::IsNullOrWhiteSpace($npmUser))) {
        Write-Output "[!] Not logged in to npm. Launching 'npm login'..."
        & npm login
        if ($LASTEXITCODE -ne 0) {
            throw "npm login failed."
        }
        $npmUser = (& npm whoami 2>$null)
    }
    Write-Output "[OK] Logged in to npm as: $npmUser"

    # Pull latest code from git if clean
    $hasGit = (Test-Path (Join-Path $RepoRoot ".git"))
    if ($hasGit -and (-not $SkipPull)) {
        $dirty = (& git status --porcelain)
        if ($LASTEXITCODE -eq 0) {
            if ([string]::IsNullOrWhiteSpace(($dirty -join ""))) {
                Write-Output "[*] Working tree is clean. Pulling latest code..."
                & git pull --ff-only
                if ($LASTEXITCODE -ne 0) {
                    throw "git pull --ff-only failed. Resolve git state or pass -SkipPull."
                }
            } else {
                Write-Output "[i] Uncommitted local changes detected; skipping git pull and using current workspace."
            }
        }
    }

    # Read current package metadata
    $OriginalPkgRaw = Get-Content -Path $PkgPath -Raw -Encoding UTF8
    $pkgObj = $OriginalPkgRaw | ConvertFrom-Json
    $pkgName = $pkgObj.name
    $currentVer = $pkgObj.version
    Write-Output "[i] Package: $pkgName (current version: $currentVer)"

    # Run full test suite before bumping or publishing
    Write-Output "[*] Running test suite (npm test)..."
    & npm test
    if ($LASTEXITCODE -ne 0) {
        throw "Tests failed. Aborting publish."
    }
    Write-Output "[OK] All tests passed."

    if ($DryRun) {
        Write-Output "[*] DryRun enabled. Previewing package contents..."
        & npm pack --dry-run
        if ($LASTEXITCODE -ne 0) {
            throw "npm pack --dry-run failed."
        }
        Write-Output "[OK] DryRun complete. No version bumped and nothing published."
        exit 0
    }

    # Bump version in package.json
    Write-Output "[*] Bumping version ($Bump)..."
    & npm version $Bump --no-git-tag-version | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "npm version $Bump failed."
    }
    $VersionBumped = $true

    $updatedObj = (Get-Content -Path $PkgPath -Raw -Encoding UTF8) | ConvertFrom-Json
    $newVer = $updatedObj.version
    Write-Output "[+] New version: $newVer"

    # Publish to npm
    Write-Output "[*] Publishing $pkgName@$newVer to npm (tag: $Tag)..."
    $publishArgs = @("publish", "--access", "public", "--tag", $Tag)
    if (-not [string]::IsNullOrWhiteSpace($Otp)) {
        $publishArgs += "--otp=$Otp"
    }
    & npm @publishArgs
    if ($LASTEXITCODE -ne 0) {
        throw "npm publish failed."
    }
    Write-Output "[OK] Published $pkgName@$newVer to npm!"

    # Commit, tag, and push release to git
    if ($hasGit -and (-not $SkipPush)) {
        Write-Output "[*] Committing and pushing release v$newVer to git..."
        & git add -A
        if ($LASTEXITCODE -ne 0) { throw "git add failed." }

        & git commit -m "chore(release): v$newVer"
        if ($LASTEXITCODE -ne 0) { throw "git commit failed." }

        & git tag "v$newVer"
        if ($LASTEXITCODE -ne 0) { throw "git tag failed." }

        & git push
        if ($LASTEXITCODE -ne 0) { throw "git push failed." }

        & git push --tags
        if ($LASTEXITCODE -ne 0) { throw "git push --tags failed." }

        Write-Output "[OK] Pushed commit and tag v$newVer to remote."
    }

    Write-Output ""
    Write-Output "[OK] Update complete! Users can run latest via:"
    Write-Output "     npx $pkgName@latest"
}
catch {
    if ($VersionBumped -and ($null -ne $OriginalPkgRaw)) {
        Set-Content -Path $PkgPath -Value $OriginalPkgRaw -NoNewline -Encoding UTF8
        Write-Warning "Restored package.json to previous version after error."
    }
    Write-Warning "Error: $_"
    exit 1
}
finally {
    Pop-Location
}
