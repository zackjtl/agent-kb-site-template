<#
.SYNOPSIS
  Vibe KB Cross-Project Sync Helper (Windows PowerShell)
  Auto-captures computer name + local working space and updates project.json lastPush metadata.
.EXAMPLE
  D:\Git\vibe-kb\scripts\kb-sync.ps1 -Project my-app -File .\architecture.md -Agent "Antigravity" -Summary "完成資料流架構定案"
#>
param(
  [Parameter(Mandatory = $true)][string]$Project,
  [Parameter(Mandatory = $true)][string]$File,
  [string]$TargetName = "",
  [string]$Message = "",
  [string]$Agent = "AI Agent",
  [ValidateSet("local", "cloud")][string]$Environment = "local",
  [string]$Machine = "",
  [string]$Workspace = "",
  [string]$Summary = ""
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $File -PathType Leaf)) {
  Write-Error "[vibe-kb] Source file not found: $File"
  exit 1
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$KbRoot = Split-Path -Parent $ScriptDir

if ([string]::IsNullOrWhiteSpace($TargetName)) {
  $TargetName = Split-Path -Leaf $File
}
if ([string]::IsNullOrWhiteSpace($Message)) {
  $Message = "docs($Project): sync $TargetName"
}
if ([string]::IsNullOrWhiteSpace($Summary)) {
  $Summary = "同步文件 $TargetName"
}

if ($Environment -eq "local") {
  if ([string]::IsNullOrWhiteSpace($Machine)) {
    $Machine = $env:COMPUTERNAME
  }
  if ([string]::IsNullOrWhiteSpace($Workspace)) {
    $Workspace = (Get-Location).Path
  }
} else {
  if ([string]::IsNullOrWhiteSpace($Machine)) {
    $Machine = "Cloud VM"
  }
}

$DestDir = Join-Path $KbRoot "projects\$Project"
$DestFile = Join-Path $DestDir $TargetName

Write-Host "[vibe-kb] Pulling latest changes..."
try {
  git -C $KbRoot pull --rebase --autostash origin main 2>$null | Out-Null
} catch {}

$DestParent = Split-Path -Parent $DestFile
if (-not (Test-Path -LiteralPath $DestParent)) {
  New-Item -ItemType Directory -Path $DestParent -Force | Out-Null
}

Copy-Item -LiteralPath $File -Destination $DestFile -Force

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$ReadmePath = Join-Path $DestDir "README.md"
if (-not (Test-Path -LiteralPath $ReadmePath)) {
  $Today = Get-Date -Format "yyyy-MM-dd"
  $BaseNoExt = [System.IO.Path]::GetFileNameWithoutExtension($TargetName)
  $ReadmeContent = @"
---
title: $Project
date: $Today
tags: [overview]
summary: $Project 專案知識文件總覽與索引
---

# $Project

## 專案簡介

- 待補充專案簡介。

## 文件索引

- [[$BaseNoExt]]
"@
  [System.IO.File]::WriteAllText($ReadmePath, $ReadmeContent, $Utf8NoBom)
}

# Upsert projects\<Project>\project.json with lastPush metadata
$ProjectJsonPath = Join-Path $DestDir "project.json"
$ProjObj = [ordered]@{
  name        = $Project
  description = "$Project 專案知識庫"
  repo        = ""
  status      = "active"
  tags        = @()
}

if (Test-Path -LiteralPath $ProjectJsonPath) {
  try {
    $Existing = Get-Content -LiteralPath $ProjectJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($prop in $Existing.PSObject.Properties) {
      $ProjObj[$prop.Name] = $prop.Value
    }
  } catch {}
}

$ProjObj["lastPush"] = [ordered]@{
  agent       = $Agent
  environment = $Environment
  machine     = $Machine
  workspace   = $Workspace
  summary     = $Summary
  pushedAt    = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
}

$JsonOut = ($ProjObj | ConvertTo-Json -Depth 6) + "`n"
[System.IO.File]::WriteAllText($ProjectJsonPath, $JsonOut, $Utf8NoBom)

if (Get-Command node -ErrorAction SilentlyContinue) {
  node (Join-Path $KbRoot "scripts\build.mjs") --check
}

git -C $KbRoot add "projects/$Project"
git -C $KbRoot diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
  Write-Host "[vibe-kb] No changes to commit (already up to date)."
  exit 0
}

git -C $KbRoot commit -m $Message
git -C $KbRoot push origin main
Write-Host "[vibe-kb] Synced -> projects/$Project/$TargetName (agent=$Agent, machine=$Machine)"
