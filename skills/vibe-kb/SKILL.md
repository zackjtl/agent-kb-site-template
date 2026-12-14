---
name: vibe-kb
description: Mandatory GitHub-based Vibe Coding Knowledge Base rules (<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>, replaces Obsidian). Use whenever developing ANY project and producing Markdown (.md) or HTML (.html) knowledge documents, architectural decisions, specs, debugging post-mortems, discussion summaries, or whenever reading/syncing project documentation. Enforces 1 directory = 1 project under projects/<project>/, smart auto-sync vs ask-user rules, and unified Developer Console styling for all HTML knowledge docs.
---
# Vibe Coding Knowledge Base (`<YOUR_KB_REPO>`) — AI Agents 同步與寫作規範

> 本規則取代舊版 Obsidian 筆記流程。無論你正在開發哪一個專案，**`<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>`** 是所有專案知識文件（`.md`、`.html` 與 PDF/Word/PPT）的唯一集中同步倉庫，並透過 Cloudflare Workers（GitHub OAuth）或 GitHub Pages 部署統一的 Developer Console 供瀏覽與站內編輯。

## 1. 倉庫與路徑

- **GitHub Repository（Private）**：`https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>`
- **各環境本機路徑**：
  - Windows：`D:\Git\<YOUR_KB_REPO>`（或 `%USERPROFILE%\Git\<YOUR_KB_REPO>`）
  - macOS / Linux：`~/Git/<YOUR_KB_REPO>`
  - 雲端 VM：`/home/antigravity/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>`（若該對話專案已掛載）

## 2. 目錄結構（硬性規定：每個目錄對應一個 Project）

```text
<YOUR_KB_REPO>/
└── projects/
    └── <project-slug>/             ← 一個資料夾對應一個專案
        ├── project.json            ← 必填：專案中繼資料與 lastPush 最後推送者資訊（詳見第 2.1 節）
        ├── README.md               ← 必填：專案 Overview 頁面與文件索引（詳見第 2.2 節）
        ├── <topic>.md              ← 常駐規格、架構、操作手冊
        ├── YYYY-MM-DD-<topic>.md   ← 時序性紀錄（討論結論、調查、除錯、ADR）
        ├── <topic>.html            ← 互動式或視覺化 HTML 知識文件（必須套用全站統一風格）
        └── <file>.(pdf|docx|pptx)  ← 簡報／文件檔（Console 統稱為 Others，僅提供下載不預覽）
```

### 專案目錄命名規則
1. 先檢查 `projects/` 底下是否已有對應目錄；名稱相近（大小寫、底線、連字號差異）時，優先沿用既有目錄，**絕不建立重複目錄**。
2. 開發既有 repo 時，直接使用該 repo 名稱作為 `<project-slug>`（例如 `my-web-app`、`my-mobile-app`）。
3. 不可含 `\ / : * ? " < > |`，且不刪除既有文件（除非使用者明確要求刪除）。

### 2.1 專案基本資訊與最後推送者資訊（`projects/<project-slug>/project.json`）
無論是在知識庫**新建專案**或是**推送／更新任何文件**，都必須建立或更新 `projects/<project-slug>/project.json`（保留既有欄位）：

```json
{
  "name": "<專案名稱>",
  "description": "一句話專案簡介",
  "status": "active",
  "tags": ["tag1", "tag2"],
  "repo": "https://github.com/<YOUR_GITHUB_USERNAME>/<repo>",
  "publishSite": "https://example.com",
  "deployPlatforms": ["Cloudflare Workers", "GitHub Pages"],
  "techStack": ["TypeScript", "Next.js", "Tailwind CSS", "Supabase"],
  "lastPush": {
    "agent": "Antigravity",
    "environment": "local",
    "machine": "My-MacBook-Pro",
    "workspace": "/Users/you/Projects/my-web-app",
    "summary": "1～2 句簡短描述這個專案目前的最新進度與這次推送重點。",
    "pushedAt": "2026-12-08T22:00:00Z"
  }
}
```

#### 選填專案欄位（有才填，沒有就直接省略，切勿填 `無` / `N/A`）
部分專案屬於任務型、調研或企劃專案，不一定有部署網站或技術堆疊；**以下 4 個欄位僅在專案確實存在時提交**，若無則直接省略該 key（Console 的專案 Overview 頁會自動只顯示有值的欄位，不會出現空白列）：
- **`repo`**（選填，字串）：Remote Git Repository URL（例如 `https://github.com/<YOUR_GITHUB_USERNAME>/<repo>`）。
- **`publishSite`**（選填，字串或字串陣列）：發佈網站 URL（例如正式站、Demo 網址；若有多個可傳陣列）。
- **`deployPlatforms`**（選填，字串陣列／多選）：佈署平台清單，例如 `["GitHub Pages"]`、`["Cloudflare Workers", "Vercel"]`、`["Railway", "Spaceship"]` 等。
- **`techStack`**（選填，字串陣列／多選）：主要技術堆疊清單，例如 `["Next.js", "TypeScript", "Supabase", "Tauri"]`。

#### `lastPush` 必填欄位（每次新建專案或推送文件都必須更新）
1. **`agent`（必填）**：明確標示你是哪一個 AI Agent（例如 `Antigravity`、`Claude Code`、`Cursor`、`OpenAI Codex`）。
2. **`environment` + `machine` + `workspace`（必填）**：
   - **本機開發（`environment: "local"`）**：必須同時填入**電腦名稱**（macOS/Linux 用 `hostname -s`，Windows 用 `$env:COMPUTERNAME`）與**本地目錄 Working Space**（你目前正在開發的專案本機絕對路徑，例如 `D:\Git\my-web-app` 或 `/Users/you/Projects/my-web-app`）。
   - **雲端環境（`environment: "cloud"`）**：`machine` 填 `Cloud VM`（或對應雲端執行環境），`workspace` 可填雲端工作目錄或留空 `""`。
3. **`summary`（必填）**：用 1～2 句精煉文字總結**這個專案目前的最新情況與本次同步的重點**（會顯示在**該專案的 Project Overview 頁頂部**；總 Overview 頁的專案卡片只顯示最後更新日期）。
4. **`pushedAt`（必填）**：本次推送的 ISO 8601 時間戳。

### 2.2 專案 Overview 頁面（硬性規定：`README.md` 必備）
每個專案目錄都**必須**擁有一份專屬的 **Project Overview 頁面**（即 `projects/<project-slug>/README.md`），讓使用者在專案 Overview 頁一眼掌握專案全貌與文件索引：
1. **新建專案時（強制）**：Agent 在 `projects/<project-slug>/` 建立新專案時，必須一併建立 `README.md`（範本見 `projects/_template/README.md`），內容應包含：
   - 專案目標與背景簡介
   - 技術棧／系統架構概覽
   - 文件索引（使用 `[[檔名]]` 或相對連結列出該專案內的 `.md` / `.html` / Others 文件）
   - 目前狀態與待辦事項
2. **同步至既有專案時（自動補建）**：每次往既有專案推送或更新文件前，Agent **必須先檢查 `projects/<project-slug>/README.md` 是否存在**：
   - **若尚未存在**：請主動依該專案現有文件與最新進度**補建一份完整的 `README.md` Overview 頁面**並一併提交推送。
   - **若已存在**：每新增重要文件時，順手在 `README.md` 的文件索引區補上一行。

## 3. 同步判斷矩陣（何時直接同步 vs 何時詢問）

當你與使用者討論或開發過程中產生了 `.md` 或 `.html` 知識文件時，依以下分級執行：

### Tier 1 — AI 判斷「應該同步」→ **無需詢問使用者，直接同步並簡短回報**
符合以下任一情況，直接寫入 `projects/<project-slug>/`、更新 `project.json` 的 `lastPush`，並 commit + push：
- 使用者明確要求記錄、整理、產出知識文件（`.md` 或 `.html`）或同步到知識庫。
- 開發過程產出高價值長期文件：**架構決策（ADR）、系統設計規格、API / DB Schema、PRD、里程碑總結、重大 Bug 根因與解法（Post-mortem）、可複用 SOP / Runbook**。
- 更新已經存在於 `projects/<project-slug>/` 的既有文件。

### Tier 2 — 邊界情境 → **用一句話簡短詢問是否同步**
符合以下情況時，在工作段落結束時用**一句話**問使用者（不要每輪反覆詢問）：
- 探索性討論草稿、臨時比較表、腦力激盪筆記，或你不確定使用者是否想永久留存的 `.md` 檔。
- 範例問法：「這份 `<檔名>.md` 要同步到 `<YOUR_KB_REPO>/projects/<project>/` 嗎？」

### Tier 3 — 嚴禁同步（Never Sync）
- 任何密碼、API Key、Token、`.env` 內容、私鑰、個人敏感隱私資料。
- 毫無留存價值的暫存 log、閒聊或過大二進位檔。

## 4. Markdown 文件格式規範

- 編碼 UTF-8（無 BOM），建議加上精簡 YAML Frontmatter 讓 Console 索引與搜尋更精準：

```markdown
---
title: <文件標題>
date: YYYY-MM-DD
tags: [architecture, spec]
summary: 一句話摘要此文件核心內容
---

# <文件標題>

## 背景與目標

## 核心結論

## 詳細設計 / 內容

## 待辦 / 下一步
- [ ] ...

## 相關文件
- [[其他文件名稱]]
```

- 支援 GitHub Callouts（`> [!NOTE]`、`> [!TIP]`、`> [!WARNING]`、`> [!CAUTION]`）、Mermaid 圖表（```` ```mermaid ````）與 `[[wikilinks]]`（同專案用 `[[檔名]]`，跨專案用 `[[project-slug/檔名]]`）。
- **內嵌互動 HTML Widget**：若文章以文字為主、僅局部需要互動圖表或計算器，**優先留在 `.md`**，直接在段落插入：
  - 行內區塊：```` ```html-embed ````（或 ```` ```html-widget ````，自動繼承 `vibe-tokens.css`、同步亮／暗模式並自動調整高度；首行可選填 `<!-- vibe-widget: title=標題; height=280 -->`）。
  - 外部檔嵌入：`![[widget.html]]` 或 `![[_widgets/calc.html]]`（放在 `_widgets/` 或命名 `*.widget.html` 不會出現在左側欄文件樹）。
- 更新既有文件時，先讀取原檔並在原結構上增補；追加歷程時新增 `## YYYY-MM-DD 更新` 小節，不隨意覆蓋使用者手寫內容。
- 每新增重要文件，順手在該專案 `README.md` 的索引列加上一行。

## 5. HTML 類型知識文件與靜態資源規範（漸進增強）

Console 寬容接收 `projects/<slug>/` 下任何標準 `.html`（自動推斷專案、標題與摘要，無強制報錯門檻）。產出新 HTML 時依內容性質選用以下模式（詳見 `design-system/STYLE_GUIDE.md`）：

### 模式 A：Document Mode（預設，適合技術報告、圖解說明、規格書）
1. 在 `<head>` 引入共用樣式與執行腳本（位於 `projects/<slug>/<doc>.html` 時固定為 `../../`）：
   ```html
   <meta name="description" content="一句話文件摘要" />
   <meta name="vibe-project" content="<project-slug>" />
   <meta name="vibe-date" content="YYYY-MM-DD" />
   <meta name="vibe-tags" content="guide,interactive" />
   <meta name="vibe-kb-root" content="../../" />
   <link rel="stylesheet" href="../../design-system/vibe-theme.css" />
   <script src="../../design-system/vibe-doc.js" defer></script>
   ```
2. 結構骨架使用 `<body class="vibe-html-doc">` → `<main class="vibe-doc-shell">` → `<article class="vibe-prose">` → `<header class="vibe-doc-header">`。
3. 禁止自行手寫頂部導覽列：`vibe-doc.js` 會自動處理獨立分頁頂部列、亮／暗主題同步與右側 TOC。
4. 自訂 CSS 顏色使用 CSS 變數（`var(--bg-canvas)`、`var(--bg-surface)`、`var(--text-primary)`、`var(--accent-teal)`、`var(--accent-amber)` 等），禁止硬編碼純白／純黑底色。

### 模式 B：Canvas / Freeform Mode（自由畫布，適合儀表板、互動工具、簡報、UI 原型、高自由度視覺化）
1. 在 `<head>` 標記 `<meta name="vibe-layout" content="canvas" />`（並填寫 `description`、`vibe-project`、`vibe-date`、`vibe-tags` 供索引）。
2. 不需套用 `.vibe-doc-shell` 骨架或右側 TOC，版面與元件 100% 自由：
   - 若想沿用全站亮／暗色系與字體變數，可只引入輕量 Token 檔：`<link rel="stylesheet" href="../../design-system/vibe-tokens.css" />` + `<script src="../../design-system/vibe-doc.js" defer></script>`（可監聽 `vibe-theme-change` 事件重繪圖表）。
   - 若需完全獨立風格（如產品原型、簡報或外部匯出報告），也可不引入任何站內 CSS。

### 專案內靜態資源（Markdown 與 HTML 皆適用）
- 圖片、截圖、SVG、JSON 或附屬資產可直接放進同專案目錄（例如 `projects/<slug>/assets/arch.png`），以相對路徑（`./assets/arch.png`）引用；OAuth 私有模式下 Console 會自動轉向受保護的 `/api/kb/asset` 串流載入。

## 6. 跨環境同步 SOP

### A. 本機環境（可直接存取本機 `<YOUR_KB_REPO>` clone）
1. 在**目前開發專案的根目錄**執行內建同步腳本（會自動偵測電腦名稱 + 本機 Working Space 路徑並寫入 `project.json` 的 `lastPush`，再 `pull` → 檢查 → `commit` → `push`）：
   - macOS / Linux：
     `~/Git/<YOUR_KB_REPO>/scripts/kb-sync.sh <project-slug> <source-file> [target-name] --agent "<AgentName>" --summary "<專案最新情況簡述>"`
   - Windows PowerShell：
     `powershell -ExecutionPolicy Bypass -File D:\Git\<YOUR_KB_REPO>\scripts\kb-sync.ps1 -Project <project-slug> -File <source-file> -Agent "<AgentName>" -Summary "<專案最新情況簡述>"`
2. 若手動操作倉庫：`git pull --rebase` → 寫入文件並**同步更新 `projects/<project-slug>/project.json` 的 `lastPush`** → `node scripts/build.mjs --check` → `git add` → `git commit -m "docs(<project>): ..."` → `git push origin main`。

### B. 雲端環境（Remote VM）
1. 檢查掛載路徑是否存在；若存在則 `git pull --rebase` → 寫入文件並更新 `projects/<project-slug>/project.json` 的 `lastPush`（`environment: "cloud"`、`machine: "Cloud VM"`）→ `commit` → `push`。
2. 若本對話未掛載 `<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>`（無法推送）：
   - 仍將文件完整產出在目前工作區或對話中，並明確提供目標路徑 `projects/<project-slug>/<file>` 與一行含 `--agent`、`--summary` 的本機 `kb-sync` 同步指令，提醒使用者同步。

### C. 回報格式
同步完成後用 1～2 句簡短回報：
- 寫入／更新了哪個檔案：`projects/<project-slug>/<filename>`（含 `project.json` 最新狀態摘要）
- 是否已 push 至 `<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>`（push 後 Console 重整即可看到最新內容）。
