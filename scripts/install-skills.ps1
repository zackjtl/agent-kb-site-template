<#
.SYNOPSIS
  Install Vibe KB skill across local AI coding agents (Windows PowerShell)
  Supports: Antigravity, Claude Code, Codex, Cursor
#>
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$KbRoot = Split-Path -Parent $ScriptDir
$SkillSrc = Join-Path $KbRoot "skills\vibe-kb"

function Install-SkillDir([string]$Target, [string]$Label) {
  if (-not (Test-Path -LiteralPath $Target)) {
    New-Item -ItemType Directory -Path $Target -Force | Out-Null
  }
  Copy-Item -Path (Join-Path $SkillSrc "*") -Destination $Target -Recurse -Force
  Write-Host "[vibe-kb] Installed $Label skill -> $Target"
}

Install-SkillDir (Join-Path $env:USERPROFILE ".gemini\jetski\skills\vibe-kb") "Antigravity"
Install-SkillDir (Join-Path $env:USERPROFILE ".claude\skills\vibe-kb") "Claude Code"
Install-SkillDir (Join-Path $env:USERPROFILE ".codex\skills\vibe-kb") "OpenAI Codex"

$CursorRules = Join-Path $env:USERPROFILE ".cursor\rules"
if (-not (Test-Path -LiteralPath $CursorRules)) {
  New-Item -ItemType Directory -Path $CursorRules -Force | Out-Null
}
Copy-Item -LiteralPath (Join-Path $KbRoot ".cursor\rules\vibe-kb.mdc") -Destination (Join-Path $CursorRules "vibe-kb.mdc") -Force
Write-Host "[vibe-kb] Installed Cursor rule -> $CursorRules\vibe-kb.mdc"

Write-Host ""
Write-Host "[vibe-kb] Done! All local AI agents now share the vibe-kb rules."
