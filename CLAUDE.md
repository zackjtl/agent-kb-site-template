# CLAUDE.md — Vibe KB Rules for Claude Code

Follow the complete specification in `skills/vibe-kb/SKILL.md`.

## Core Directives

- **Knowledge Base Repo**: `<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>` (`projects/<project-slug>/`, one directory per project).
- **Optional Project Metadata in `projects/<project-slug>/project.json` (include ONLY when applicable; omit if none)**:
  - `repo`: Remote repository URL
  - `publishSite`: Published website URL (string or string array)
  - `deployPlatforms`: String array (e.g. `["GitHub Pages", "Cloudflare Workers", "Vercel", "Railway", "Spaceship"]`)
  - `techStack`: String array of tech stack items
- **Mandatory `lastPush` Metadata (`projects/<project-slug>/project.json`)**:
  - On EVERY new project creation or document push, update `project.json` → `lastPush`:
    - `agent`: `"Claude Code"` (or current agent name)
    - `environment`: `"local"` or `"cloud"`
    - `machine`: local hostname (`hostname -s` / `$env:COMPUTERNAME`) if local, or `"Cloud VM"`
    - `workspace`: local project Working Space path (`pwd`) if local
    - `summary`: 1–2 concise Traditional Chinese sentences describing the project's latest status (rendered on the Project Overview page)
    - `pushedAt`: current ISO 8601 timestamp
- **Mandatory Project Overview (`projects/<project-slug>/README.md`)**:
  - When creating a new project, ALWAYS create a `README.md` Project Overview page (goals, stack/architecture, doc index, current status).
  - When syncing to an existing project that does NOT yet have a `README.md`, proactively create one for it and commit it together.
- **Auto-Sync vs Ask**:
  - Directly sync high-value docs (ADRs, specs, architecture notes, post-mortems, runbooks, user-requested `.md`/`.html` docs) without asking, and report the synced path in 1–2 sentences.
  - For exploratory discussion `.md` drafts, ask once in one sentence whether to sync to `vibe-kb`.
  - Never sync credentials, tokens, `.env`, or secrets.
- **HTML Knowledge Docs, Embedded Widgets & Relative Assets (Progressive Enhancement)**:
  - Any standard `.html` works out of the box (project/title/excerpt auto-inferred).
  - **Markdown Embedded Widgets**: When an article is mostly prose with an interactive snippet, keep it in `.md` and use ```` ```html-embed ```` or `![[_widgets/name.html]]` (`_widgets/` & `*.widget.html` won't clutter the sidebar).
  - **Document Mode (default)**: Use `design-system/vibe-theme.css` + `design-system/vibe-doc.js` following `design-system/STYLE_GUIDE.md`.
  - **Canvas / Freeform Mode**: Add `<meta name="vibe-layout" content="canvas" />` for dashboards, slides, UI prototypes, or freeform visuals (optionally link `design-system/vibe-tokens.css` for theme tokens only).
  - **Relative Assets**: Store images/diagrams/data under `projects/<project-slug>/assets/` and link via `./assets/...` in Markdown or HTML (proxied through OAuth `/api/kb/asset` automatically).
- **Verification**:
  - Validate with `node scripts/build.mjs --check` before pushing to `main`.
