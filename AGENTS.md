# AGENTS.md — Vibe KB Repository & Cross-Project Knowledge Rules

All AI coding agents operating on this repository or syncing documentation from other projects MUST follow `skills/vibe-kb/SKILL.md`.

## Quick Rules

1. **1 Directory = 1 Project**: All project documentation lives under `projects/<project-slug>/`. Never place project notes at the repository root.
2. **Project Metadata & Mandatory `lastPush` in `projects/<project-slug>/project.json`**:
   - **Optional Project Overview fields (submit ONLY if applicable — omit if a task-only project does not have them; never put `"N/A"` or empty strings)**:
     - `repo`: Remote Git repository URL (if any).
     - `publishSite`: Published website URL (string or string array, if any).
     - `deployPlatforms`: Multi-select string array of deployment platforms (e.g. `["GitHub Pages", "Cloudflare Workers", "Vercel", "Railway", "Spaceship"]`, if any).
     - `techStack`: Multi-select string array of core technologies (if any).
   - **Mandatory `lastPush`** (whenever creating a new project OR pushing/updating any file; displayed on the Project Overview page):
     - `agent`: Which AI Agent pushed (e.g. `"Antigravity"`, `"Claude Code"`, `"Cursor"`, `"OpenAI Codex"`).
     - `environment`: `"local"` or `"cloud"`.
     - `machine`: Computer hostname if local (`hostname -s` / `$env:COMPUTERNAME`), or `"Cloud VM"` if cloud.
     - `workspace`: Local project Working Space directory path if local (e.g. `D:\Git\MyApp` or `/Users/you/Projects/MyApp`).
     - `summary`: 1–2 concise sentences describing the project's latest status and what was just pushed.
     - `pushedAt`: ISO 8601 timestamp.
3. **Mandatory Project Overview (`projects/<project-slug>/README.md`)**:
   - **New project**: ALWAYS create `projects/<project-slug>/README.md` as the Project Overview page (goals, architecture/stack, document index, current status; template in `projects/_template/README.md`).
   - **Existing project**: Before pushing, check if `projects/<project-slug>/README.md` exists. If the project already exists **without** a `README.md`, proactively create one covering its existing docs and current state and commit it together.
4. **Smart Sync Policy**:
   - **Auto-sync directly (no need to ask)** when the user explicitly requests documentation, or when producing durable engineering artifacts (ADRs, specs, API/DB schemas, post-mortems, milestone summaries, runbooks, or updating existing `vibe-kb` docs).
   - **Ask once in one sentence** for exploratory drafts, brainstorms, or temporary discussion notes.
   - **Never sync** secrets, API keys, tokens, `.env` values, or personal sensitive data.
5. **HTML Knowledge Docs, Embedded Widgets & Static Assets (Progressive Enhancement)**:
   - Any standard `.html` under `projects/<project-slug>/` is accepted without hard errors (project/title/summary are auto-inferred).
   - **Prefer Markdown + Embedded Widgets** when prose dominates and only a section needs interactivity: use fenced ```` ```html-embed ```` blocks or `![[widget.html]]` / `![[_widgets/name.html]]` (auto-resizing, theme-synced; `_widgets/` and `*.widget.html` stay hidden from the sidebar).
   - **Document Mode (default)**: For long-form technical reports/guides, follow `design-system/STYLE_GUIDE.md`, link `../../design-system/vibe-theme.css` + `../../design-system/vibe-doc.js`, use CSS tokens, and omit duplicate top navbars.
   - **Canvas / Freeform Mode**: For dashboards, slides, prototypes, or bespoke visualizations, add `<meta name="vibe-layout" content="canvas" />` (optionally link `../../design-system/vibe-tokens.css` + `vibe-doc.js` for dark/light theme tokens only).
   - **Relative Assets**: Images/SVGs/JSON/companion files under `projects/<project-slug>/assets/` work via `./assets/...` in both Markdown and HTML (proxied via OAuth `/api/kb/asset`).
6. **Build & Verify**:
   - Run `node scripts/build.mjs --check` before committing to verify JSON validity and design-system linkage.
