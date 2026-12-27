---
name: daily-draft
description: 當使用者要啟用或更改 Story Bank 每日自動起草排程時使用。在目前電腦註冊每日工作。
---

使用目前專案的 Git 根目錄與 git config user.email。若專案或作者不明先詢問。以使用者指定的本機時間執行，未指定時用 18:00。每台電腦只有一份 Story Bank 每日排程，若已有其他專案的排程，先說明會取代並取得同意。可讀取 ~/.story-bank/schedule.json 的 repo 欄位判斷。

在 Windows 或 macOS 上，從本 SKILL.md 所在目錄定位 ../../scripts/setup-schedule.mjs，使用 node 執行該檔案，依序傳入 repo、作者信箱和 HH:MM 三個獨立參數。請實際執行並檢查結束狀態。若 Codex 尚未取得 Story Bank OAuth，請使用 codex mcp login story-bank 協助使用者登入再重試。系統可能要求允許建立排程。僅在腳本成功時回報已啟用，說明每天整理指定作者近 24 小時提交標題，草稿仍須使用者核准。
