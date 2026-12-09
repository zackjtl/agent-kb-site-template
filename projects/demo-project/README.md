---
title: Demo Project Overview
date: 2026-12-09
tags: [overview, demo, getting-started]
summary: Agent Knowledge Base Site Template 示範專案總覽，展示 Markdown、Callouts、Mermaid 圖表、Wikilinks 與統一風格 HTML 文件整合效果。
---

# Demo Project Overview

> [!TIP]
> 這是 **Agent Knowledge Base Site Template** 內建的公開示範專案。執行 `npm run init` 初始化完成後，你可以保留參考，或直接刪除整個 `projects/demo-project/` 目錄開始同步自己的專案。

## 系統運作流程

```mermaid
flowchart LR
  A["AI Agents<br/>(Antigravity / Claude / Cursor / Codex)"] -->|讀 SKILL.md & 同步| B["Private GitHub Repo<br/>projects/&lt;slug&gt;/"]
  B -->|自動建置 --oauth| C["Cloudflare Workers<br/>GitHub OAuth + 單人白名單"]
  C -->|加密 Session Cookie| D["Developer Console SPA<br/>MD 編輯 / 統一 HTML / Others 下載"]
```

## 本示範專案包含

- **Markdown 總覽**：即本頁（`README.md`），支援 GFM 表格、Callouts、程式碼區塊、Mermaid 與 `[[wikilinks]]`。
- **統一風格互動 HTML 文件**：點此檢視 [[architecture-walkthrough]]（採用 `design-system/vibe-theme.css` + `vibe-doc.js`，自動同步亮／暗模式與寬版面）。
- **專案中繼資料**：查看本頁頂部的 Remote Repo、Deploy Platforms、Tech Stack（選填，有才顯示）與 `lastPush` 推送紀錄。

## 下一步清單

- [ ] 執行 `npm run init` 填入你的 GitHub 帳號與知識庫倉庫名稱
- [ ] 在本機執行 `npm run dev` 測試瀏覽與站內 Markdown 編輯器
- [ ] 部署至 Cloudflare Workers 並設定 GitHub OAuth Secrets
- [ ] 點選頂部右側 **`Prompts ▾`** 複製提示詞貼給你的 AI Agent 開始同步
