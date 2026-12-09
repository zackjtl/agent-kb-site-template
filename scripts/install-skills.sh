#!/usr/bin/env bash
# Install Vibe KB skill across local AI coding agents (macOS / Linux)
# Supports: Antigravity, Claude Code, Codex, Cursor

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KB_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SKILL_SRC="${KB_ROOT}/skills/vibe-kb"

install_dir_skill() {
  local target="$1"
  local label="$2"
  mkdir -p "$target"
  cp -R "${SKILL_SRC}/." "$target/"
  echo "[vibe-kb] Installed ${label} skill -> ${target}"
}

install_dir_skill "${HOME}/.gemini/jetski/skills/vibe-kb" "Antigravity"
install_dir_skill "${HOME}/.claude/skills/vibe-kb" "Claude Code"
install_dir_skill "${HOME}/.codex/skills/vibe-kb" "OpenAI Codex"

mkdir -p "${HOME}/.cursor/rules"
cp "${KB_ROOT}/.cursor/rules/vibe-kb.mdc" "${HOME}/.cursor/rules/vibe-kb.mdc"
echo "[vibe-kb] Installed Cursor rule -> ${HOME}/.cursor/rules/vibe-kb.mdc"

echo ""
echo "[vibe-kb] Done! All local AI agents now share the vibe-kb rules."
