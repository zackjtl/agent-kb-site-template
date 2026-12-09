# Vibe KB Unified Style Guide (Developer Console Design System)

所有放進 `vibe-kb/projects/<project>/` 的 **HTML 類型知識文件**，都必須嚴格遵守本規範，確保全站與 Console 擁有一致的視覺語言、排版質感與亮／暗主題同步能力。

## 1. 必備引用（禁止自行重寫全局 Reset 或衝突配色）

每一份位於 `projects/<project>/<file>.html` 的 HTML 文件，在 `<head>` 必須包含：

```html
<meta name="description" content="一句話文件摘要" />
<meta name="vibe-project" content="<project-slug>" />
<meta name="vibe-date" content="YYYY-MM-DD" />
<meta name="vibe-tags" content="tag1,tag2" />
<meta name="vibe-kb-root" content="../../" />
<link rel="stylesheet" href="../../design-system/vibe-theme.css" />
<script src="../../design-system/vibe-doc.js" defer></script>
```

> 若文件在更深層子目錄（例如 `projects/<project>/guides/doc.html`），請調整相對路徑為 `../../../`，建置腳本也會自動協助驗證與注入。

## 2. Developer Console 視覺規範

- **主色調（Dark Default）**：
  - 畫布底色：`var(--bg-canvas)` (`#0d0f12`)
  - 面板表面：`var(--bg-surface)` (`#161a21`)、`var(--bg-surface-2)` (`#1c212b`)
  - 主要點綴色：**Teal** `var(--accent-teal)` (`#2dd4bf`) — 連結、焦點、Markdown／一般高亮
  - 次要點綴色：**Amber** `var(--accent-amber)` (`#f59e0b`) — HTML 徽章、關鍵數據、警告、強調提示
  - 語意色：`var(--accent-green)`、`var(--accent-red)`、`var(--accent-blue)`
- **字體**：
  - 內文：`var(--font-sans)`（Inter + Noto Sans TC）
  - 程式碼、數據、路徑、標籤：`var(--font-mono)`（JetBrains Mono）
- **禁止事項**：
  - 禁止硬編碼 `#ffffff` 或 `#000000` 背景與文字色（務必使用 CSS 變數，確保亮／暗模式切換正常）。
  - 禁止紫黑賽博龐克配色、霓虹發光邊框、背景網格線、標題漸層文字、過度巢狀卡片。
  - 禁止自己再做一個頂部導覽列（`vibe-doc.js` 會在獨立開啟時自動注入頂部列，並在 Console iframe 內嵌時自動隱藏）。

## 3. 標準內建元件（開箱即用）

| 元件 | HTML Class | 用途 |
| --- | --- | --- |
| 文件容器 | `body.vibe-html-doc` > `main.vibe-doc-shell` > `article.vibe-prose` | 自動啟用雙欄（內文 + 右側自動 TOC） |
| 文件表頭 | `header.vibe-doc-header` + `.vibe-doc-meta` + `h1.vibe-doc-title` + `p.vibe-doc-subtitle` | 統一標題、日期、專案與副標樣式 |
| 指標列 | `.vibe-kpi-row` > `.vibe-kpi` | 呈現關鍵指標、效能數字、統計數據 |
| 提示框 | `.vibe-callout` + `.info` / `.tip` / `.warning` / `.danger` | 系統注意事項與決策結論 |
| 兩欄卡片 | `.vibe-grid-2` > `.vibe-card` | 模組對比、優缺點分析 |
| 互動分頁 | `.vibe-tabs` > `.vibe-tab-list` + `.vibe-tab-panel` | 多平台指令、多方案切換（`vibe-doc.js` 自動綁定事件） |
| 步驟清單 | `ol.vibe-steps` > `li.vibe-step` | SOP 與執行流程 |
| 圖表容器 | `.vibe-diagram` + `.vibe-diagram-caption` | 內嵌自訂 SVG 架構圖或互動視覺化 |
| 標籤徽章 | `.vibe-badge` + `.teal` / `.amber` / `.green` / `.red` / `.blue` | 狀態與分類標記 |

## 4. 互動腳本規範

- 若 HTML 文件包含自訂 `<script>`（例如互動模擬器、SVG 動畫、計算器、篩選表格），請使用 IIFE 包覆避免污染全域變數，並使用 `var(--...)` 讀取主題色（SVG 亦可使用 `currentColor` 或 CSS 變數）。
