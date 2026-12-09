#!/usr/bin/env bash
# Vibe KB Cross-Project Sync Helper (macOS / Linux)
# Usage:
#   ./scripts/kb-sync.sh <project-slug> <source-file> [target-rel-path] [commit-message] \
#     [--agent "Antigravity"] [--summary "簡短描述專案最新進度"] [--machine "<host>"] [--workspace "<pwd>"] [--env local|cloud]
#
# Environment variables (optional): VIBE_AGENT, VIBE_MACHINE, VIBE_WORKSPACE, VIBE_SUMMARY, VIBE_ENV

set -euo pipefail

POSITIONAL=()
AGENT="${VIBE_AGENT:-AI Agent}"
ENV_KIND="${VIBE_ENV:-local}"
MACHINE="${VIBE_MACHINE:-}"
WORKSPACE="${VIBE_WORKSPACE:-}"
SUMMARY="${VIBE_SUMMARY:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --agent) AGENT="$2"; shift 2 ;;
    --machine) MACHINE="$2"; shift 2 ;;
    --workspace) WORKSPACE="$2"; shift 2 ;;
    --summary) SUMMARY="$2"; shift 2 ;;
    --env) ENV_KIND="$2"; shift 2 ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done

if [ "${#POSITIONAL[@]}" -lt 2 ]; then
  echo "Usage: $0 <project-slug> <source-file> [target-rel-path] [commit-message] [--agent NAME] [--summary TEXT] [--workspace DIR]" >&2
  exit 1
fi

PROJECT_SLUG="${POSITIONAL[0]}"
SOURCE_FILE="${POSITIONAL[1]}"
TARGET_REL="${POSITIONAL[2]:-$(basename "$SOURCE_FILE")}"
COMMIT_MSG="${POSITIONAL[3]:-docs(${PROJECT_SLUG}): sync ${TARGET_REL}}"

if [ ! -f "$SOURCE_FILE" ]; then
  echo "[vibe-kb] Error: source file not found: $SOURCE_FILE" >&2
  exit 1
fi

# Auto-detect local machine hostname and working space directory
if [ "$ENV_KIND" = "local" ]; then
  if [ -z "$MACHINE" ]; then
    MACHINE="$(hostname -s 2>/dev/null || hostname 2>/dev/null || echo 'local')"
  fi
  if [ -z "$WORKSPACE" ]; then
    WORKSPACE="$(pwd)"
  fi
else
  if [ -z "$MACHINE" ]; then
    MACHINE="Cloud VM"
  fi
fi

if [ -z "$SUMMARY" ]; then
  SUMMARY="同步文件 ${TARGET_REL}"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KB_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DEST_DIR="${KB_ROOT}/projects/${PROJECT_SLUG}"
DEST_FILE="${DEST_DIR}/${TARGET_REL}"

echo "[vibe-kb] Pulling latest changes..."
git -C "$KB_ROOT" pull --rebase --autostash origin main 2>/dev/null || true

mkdir -p "$(dirname "$DEST_FILE")"
cp "$SOURCE_FILE" "$DEST_FILE"

if [ ! -f "${DEST_DIR}/README.md" ]; then
  cat > "${DEST_DIR}/README.md" <<EOF
---
title: ${PROJECT_SLUG}
date: $(date +%Y-%m-%d)
tags: [overview]
summary: ${PROJECT_SLUG} 專案知識文件總覽與索引
---

# ${PROJECT_SLUG}

## 專案簡介

- 待補充專案簡介。

## 文件索引

- [[${TARGET_REL%.*}]]
EOF
fi

# Upsert projects/<slug>/project.json with lastPush metadata
if command -v node >/dev/null 2>&1; then
  PROJECT_JSON="${DEST_DIR}/project.json" \
  V_SLUG="$PROJECT_SLUG" \
  V_AGENT="$AGENT" \
  V_ENV="$ENV_KIND" \
  V_MACHINE="$MACHINE" \
  V_WORKSPACE="$WORKSPACE" \
  V_SUMMARY="$SUMMARY" \
  node -e '
    const fs = require("node:fs");
    const p = process.env.PROJECT_JSON;
    let data = {
      name: process.env.V_SLUG,
      description: `${process.env.V_SLUG} 專案知識庫`,
      repo: "",
      status: "active",
      tags: []
    };
    if (fs.existsSync(p)) {
      try { data = { ...data, ...JSON.parse(fs.readFileSync(p, "utf8")) }; } catch (_) {}
    }
    data.lastPush = {
      agent: process.env.V_AGENT,
      environment: process.env.V_ENV,
      machine: process.env.V_MACHINE,
      workspace: process.env.V_WORKSPACE,
      summary: process.env.V_SUMMARY,
      pushedAt: new Date().toISOString()
    };
    fs.writeFileSync(p, JSON.stringify(data, null, 2) + "\n", "utf8");
  '
  node "${KB_ROOT}/scripts/build.mjs" --check
fi

git -C "$KB_ROOT" add "projects/${PROJECT_SLUG}"

if git -C "$KB_ROOT" diff --cached --quiet; then
  echo "[vibe-kb] No changes to commit (already up to date)."
  exit 0
fi

git -C "$KB_ROOT" commit -m "$COMMIT_MSG"
git -C "$KB_ROOT" push origin main
echo "[vibe-kb] Synced -> projects/${PROJECT_SLUG}/${TARGET_REL} (agent=${AGENT}, machine=${MACHINE})"
