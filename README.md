# Agent Knowledge Base Site Template (`agent-kb-site-template`)

> **GitHub-native Vibe Coding Knowledge Base & Developer Console** — 專為多 AI Agent（Antigravity / Claude Code / Cursor / OpenAI Codex）協作打造的私有知識庫與統一視覺網站模板（可取代 Obsidian）。

## 核心特色

- **一個目錄對應一個 Project**：所有專案文件集中在 `projects/<project-slug>/`，每個專案獨立擁有 Overview 頁面（`README.md`）與 `project.json` 中繼資料。
- **Developer Console 單頁前端（零外部建置依賴）**：
  - 深色炭黑 + Teal / Amber 開發者主控台風格，支援一鍵亮／暗主題切換。
  - 左側可收折專案樹、`⌘K` 全文檢索、專案 Overview 與所有文件總覽。
  - 內建 **Split-Pane 即時預覽 Markdown 編輯器**（支援 GFM、Callouts、Mermaid 圖表、`[[wikilinks]]`，本機直接寫檔、線上透過 OAuth／PAT 直接 Commit 回 GitHub）。
  - 支援 **Others 文件下載**（`.pdf`、`.doc`、`.docx`、`.ppt`、`.pptx` 不預覽、直接串流下載，最高支援 100 MB）。
  - 頂部右側精簡 **`Prompts ▾` 彈出選單**：一鍵複製 4 階段 AI Agent 提示詞（首次安裝 Skill、日常同步、統一風格 HTML、完整整合版）。
- **全站統一 HTML 知識文件風格**：所有 AI 產出的互動式 HTML 圖解共用 [design-system/vibe-theme.css](design-system/vibe-theme.css) 與 [design-system/vibe-doc.js](design-system/vibe-doc.js)，自動同步亮／暗模式、生成右側 TOC，並具備 `1600px` 寬版面支援。
- **專案遙測與選填中繼資料**：
  - 必填 `lastPush`：記錄最後推送的 AI Agent、本機電腦名稱 + Working Space 與最新進度摘要（顯示於專案 Overview）。
  - 選填專案欄位（有才顯示、無則省略）：`repo`、`publishSite`、`deployPlatforms`、`techStack`。
- **零資料外洩 GitHub OAuth 部署（Cloudflare Workers + Static Assets）**：
  - `npm run build:oauth` 產出的公開靜態殼層**不包含任何 `projects/` 內容**。
  - 透過 Cloudflare Workers 進行 GitHub OAuth 登入 + AES-256-GCM 加密 `HttpOnly` Cookie + `ALLOWED_GITHUB_USER` 單人白名單驗證，只有你本人登入 GitHub 後才能瀏覽與編輯。
  - 內建 SHA-256 內容雜湊防快取（`?v=<hash>`）與 `_headers`，確保每次部署前端永遠同步。

---

## 快速開始（3 分鐘擁有自己的私人知識庫）

### Step 1. 從 Template 建立你的 **Private** 倉庫
1. 點選本頁右上角的 **`Use this template` → `Create a new repository`**。
2. 建議將新倉庫設為 **`Private`**（例如 `<your-username>/my-vibe-kb`），確保所有個人與工作筆記不對外公開。
3. Clone 到本機：
   ```bash
   git clone https://github.com/<your-username>/<your-kb-repo>.git
   cd <your-kb-repo>
   ```

### Step 2. 執行一鍵初始化
```bash
npm run init
```
此腳本會自動偵測你的 GitHub 帳號與倉庫名稱（也可互動修改），一次替換 `wrangler.toml`、`skills/vibe-kb/SKILL.md`、`AGENTS.md`、`CLAUDE.md`、`.cursor/rules/vibe-kb.mdc` 與 Console 設定，並順手產生一組高強度 `SESSION_SECRET`。

> 若想在本機立即預覽與編輯：
> ```bash
> npm run dev
> # 瀏覽 http://localhost:4173
> ```

### Step 3. 部署到 Cloudflare Workers（GitHub OAuth 私人認證）
1. 在 GitHub 前往 **Settings → Developer settings → OAuth Apps → New OAuth App**：
   - **Homepage URL**：`https://<your-worker>.workers.dev`
   - **Authorization callback URL**：`https://<your-worker>.workers.dev/api/auth/callback`
   - 記下 **Client ID** 並產生 **Client Secret**。
2. 在 Cloudflare Dashboard 建立 **Workers** 並連接你的 Private GitHub Repo：
   - **Build command**：`npm run build:oauth`
   - **Deploy command**：`npx wrangler deploy`
3. 在 Cloudflare Worker 的 **Settings → Variables and Secrets** 新增 3 組 **Secret**：
   - `GITHUB_CLIENT_ID`
   - `GITHUB_CLIENT_SECRET`
   - `SESSION_SECRET`（貼上 `npm run init` 產生的隨機字串）
4. 重新部署後開啟網站，點選「使用 GitHub 登入」即可安全瀏覽與編輯你的私有知識庫！

> **替代部署（GitHub Pages + Fine-grained PAT）**：本模板也內建 `.github/workflows/deploy-pages.yml`（使用 `npm run build:private` 零外洩模式），可在瀏覽器輸入單倉 Fine-grained PAT 解鎖。

---

## 安裝跨 AI Agent Skill 規則

在你的知識庫本機目錄執行一次即可安裝至 Antigravity、Claude Code、Codex 與 Cursor：

```bash
# macOS / Linux
bash scripts/install-skills.sh

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File scripts/install-skills.ps1
```

也可以直接點選 Console 頂部右側的 **`Prompts ▾`** 按鈕，複製對應階段的短提示詞貼給任何 AI Agent，Agent 就會自動閱讀倉庫內的 `skills/vibe-kb/SKILL.md` 並依規則同步文件。

---

## 專案目錄結構

```text
.
├── console/                 # Developer Console SPA (HTML / CSS / JS / MD Editor)
├── design-system/           # 全站統一風格 CSS / JS / STYLE_GUIDE / HTML 範本
├── cf-lib/ & functions/     # Cloudflare Workers GitHub OAuth & Private Repo Proxy API
├── worker.js & wrangler.toml# Cloudflare Workers + Static Assets 入口與設定
├── scripts/
│   ├── init.mjs             # 一鍵初始化設定腳本 (npm run init)
│   ├── build.mjs            # 零依賴建置器 (local / --oauth / --private-shell / --check)
│   ├── dev.mjs              # 本機預覽與即時存檔伺服器 (npm run dev)
│   ├── install-skills.*     # 跨 AI Agent Skill 安裝腳本
│   └── kb-sync.*            # 跨專案單指令同步腳本 (自動帶入電腦名稱與工作區)
├── skills/vibe-kb/SKILL.md  # AI Agent 完整規範 (Single Source of Truth)
├── AGENTS.md / CLAUDE.md / .cursor/rules/vibe-kb.mdc
└── projects/
    ├── _template/           # 新專案範本 (project.json + README.md)
    └── demo-project/        # 公開示範專案（初始化後可自由刪除）
```

## License

[MIT](./LICENSE)
