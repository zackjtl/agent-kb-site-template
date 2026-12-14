# Vibe KB HTML 知識文件與內嵌元件規範

Vibe KB 採**漸進增強（Progressive Enhancement）**設計：任何標準 `.html` 放進 `projects/<project>/` 皆可由 Console 自動索引並顯示（自動從路徑推斷專案、從 `<h1>`／`<title>`／檔名推斷標題、從 `<body>` 擷取摘要）。若需統一排版或主題同步，可依情境選用 **Document Mode**、**Canvas Mode** 或 **Markdown 內嵌 Widget**。

## 1. 兩種 HTML 模式

### 模式 A：Document Mode（預設，適合技術報告、圖解說明、規格書）
在 `<head>` 引入共用樣式與執行腳本（位於 `projects/<slug>/<doc>.html` 時相對路徑為 `../../`）：

```html
<meta name="description" content="一句話文件摘要" />
<meta name="vibe-project" content="<project-slug>" />
<meta name="vibe-date" content="YYYY-MM-DD" />
<meta name="vibe-tags" content="tag1,tag2" />
<meta name="vibe-kb-root" content="../../" />
<link rel="stylesheet" href="../../design-system/vibe-theme.css" />
<script src="../../design-system/vibe-doc.js" defer></script>
```

- 結構骨架：`<body class="vibe-html-doc">` → `<main class="vibe-doc-shell">` → `<article class="vibe-prose">` → `<header class="vibe-doc-header">`。
- 自動享有 1600px 寬版面、亮／暗主題同步、右側自動 TOC、程式碼 Copy 按鈕與獨立分頁頂部列；禁止自行手寫重複的頂部導覽列。

### 模式 B：Canvas / Freeform Mode（自由畫布，適合儀表板、互動工具、簡報、UI 原型、視覺化實驗）
當文件不需要文章閱讀器骨架或右側 TOC 時，在 `<head>` 加入：

```html
<meta name="vibe-layout" content="canvas" />
<meta name="description" content="一句話文件摘要" />
<meta name="vibe-project" content="<project-slug>" />
<meta name="vibe-date" content="YYYY-MM-DD" />
<meta name="vibe-tags" content="dashboard,interactive" />
```

- Console 會將其以全幅沙盒方式渲染（頂部標示 `HTML · CANVAS`），`vibe-doc.js` 不會注入文章頂部列或右側 TOC。
- **若想與全站亮／暗主題同步，但保留 100% 版面與元件自由度**，可只引入輕量的 Design Tokens 檔與 `vibe-doc.js`：
  ```html
  <link rel="stylesheet" href="../../design-system/vibe-tokens.css" />
  <script src="../../design-system/vibe-doc.js" defer></script>
  ```
- 若完全自訂視覺風格（例如產品 UI 原型、簡報或外部工具匯出的 HTML），也可以不引入任何站內 CSS；Console 仍會透過 `postMessage({ type: 'vibe-theme', theme })` 傳遞主題變更，並自動更新 `<html data-theme="...">` 與派發 `vibe-theme-change` 事件。

## 2. Design Tokens（`vibe-tokens.css` 與 `vibe-theme.css` 共用）

- **表面色**：`var(--bg-canvas)`（`#0d0f12`）、`var(--bg-surface)`（`#161a21`）、`var(--bg-surface-2)`（`#1c212b`）
- **文字色**：`var(--text-primary)`、`var(--text-secondary)`、`var(--text-muted)`
- **點綴色**：Teal `var(--accent-teal)`（`#2dd4bf`）、Amber `var(--accent-amber)`（`#f59e0b`）、Green `var(--accent-green)`、Red `var(--accent-red)`、Blue `var(--accent-blue)`
- **字體**：`var(--font-sans)`（Inter + Noto Sans TC）、`var(--font-mono)`（JetBrains Mono）
- 在 Document Mode 下禁止硬編碼 `#ffffff` / `#000000` 背景與文字色，確保亮／暗模式切換正常。

## 3. Document Mode 內建元件

| 元件 | HTML Class | 用途 |
| --- | --- | --- |
| 文件容器 | `body.vibe-html-doc` > `main.vibe-doc-shell` > `article.vibe-prose` | 1600px 寬版雙欄（內文 + 右側自動 TOC） |
| 文件表頭 | `header.vibe-doc-header` + `.vibe-doc-meta` + `h1.vibe-doc-title` + `p.vibe-doc-subtitle` | 標題、日期、專案與副標 |
| 指標列 | `.vibe-kpi-row` > `.vibe-kpi` | 關鍵指標與統計數據 |
| 提示框 | `.vibe-callout` + `.info` / `.tip` / `.warning` / `.danger` | 注意事項與決策結論 |
| 兩欄卡片 | `.vibe-grid-2` > `.vibe-card` | 模組對比、優缺點分析 |
| 互動分頁 | `.vibe-tabs` > `.vibe-tab-list` + `.vibe-tab-panel` | 多方案切換（`vibe-doc.js` 自動綁定事件） |
| 步驟清單 | `ol.vibe-steps` > `li.vibe-step` | SOP 與執行流程 |
| 圖表容器 | `.vibe-diagram` + `.vibe-diagram-caption` | 內嵌 SVG 架構圖或互動視覺化 |
| 寬表格容器 | `.vibe-table-wrap` > `table` | 寬表格水平捲動保護 |
| 標籤徽章 | `.vibe-badge` + `.teal` / `.amber` / `.green` / `.red` / `.blue` | 狀態與分類標記 |

## 4. 相對路徑靜態資源與跨文件連結

- 可直接把圖片、SVG、JSON、附屬 CSS／JS 放在同專案目錄下（例如 `projects/<slug>/assets/arch.png`），並在 Markdown（`![架構](./assets/arch.png)`）或 HTML（`<img src="./assets/arch.png">`、`url('./assets/bg.png')`）以相對路徑引用。
- 在 Cloudflare Workers OAuth 私有模式下，Console 會自動把專案相對路徑改寫為受 OAuth Cookie 保護的 `/api/kb/asset?path=projects/<slug>/...`（支援最大 100 MB 串流）。
- HTML 內的同頁錨點（`href="#section"`）與同專案相對文件連結（`href="./other.html"` 或 `./spec.md`）在內嵌檢視時會由 `vibe-doc.js` 與 Console 攔截處理，直接平滑捲動或切換至對應文件頁。

## 5. 互動腳本規範

- 自訂 `<script>` 建議以 IIFE（`(() => { ... })()`）包覆避免污染全域變數。
- 若需回應 Console 亮／暗模式切換（例如 Canvas / ECharts / SVG 重繪），可監聽 `window.addEventListener('vibe-theme-change', (e) => { /* e.detail.theme */ })`。

## 6. Markdown 內嵌互動 Widget（減少整篇改寫成 HTML）

若文章主體為文字與表格、僅局部需要互動元件（模擬器、計算器、圖表），建議保留為 `.md` 並在段落中直接嵌入：

1. **行內片段（```` ```html-embed ```` 或 ```` ```html-widget ````）**：
   - Console 會自動包成自適應高度的沙盒 iframe，並自動注入 `vibe-tokens.css` 與亮／暗主題同步（站內編輯器即時預覽亦支援）。
   - 第一行可選填註解指定標題與固定高度：`<!-- vibe-widget: title=延遲試算; height=260 -->`（未指定高度時自動依內容撐開）。
2. **外部檔嵌入（`![[widget.html]]` 或 `![[_widgets/calc.html|320]]`）**：
   - 可嵌入同專案既有 `.html` 檔（附 `Open ↗` 切換全頁連結），或將純輔助小元件放在 `projects/<slug>/_widgets/*.html`（或命名為 `*.widget.html`），不會干擾左側欄文件清單。

