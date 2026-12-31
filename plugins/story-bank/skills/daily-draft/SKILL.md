---
name: daily-draft
description: 當使用者要啟用或更改 Story Bank 每日自動起草排程時使用。在目前電腦註冊每日工作。
---

使用目前專案的 Git 根目錄與 git config user.email。若專案或作者不明先詢問。以使用者指定的本機時間執行，未指定時用 18:00。每台電腦只有一份 Story Bank 每日排程，若已有其他專案的排程，先說明會取代並取得同意。可讀取 ~/.story-bank/schedule.json 的 repo 欄位判斷。

在 Windows 或 macOS 上，從本 SKILL.md 所在目錄定位 ../../scripts/setup-schedule.mjs，使用 node 執行該檔案，依序傳入 repo、作者信箱和 HH:MM 三個獨立參數。請實際執行並檢查結束狀態。若 Codex 尚未取得 Story Bank OAuth，請使用 codex mcp login story-bank 協助使用者登入再重試。系統可能要求允許建立排程。僅在腳本成功時回報已啟用，說明每天整理指定作者近 24 小時提交標題，草稿仍須使用者核准。

若使用者指定 Orca 決策記錄，啟用排程時在三個參數後加 --orca，並指出 Codex 會每日分析該專案在啟用後的使用者訊息和助理最終回覆，只提交待審摘要。檢查外掛 Stop hook 是否受信任；若尚未信任，請使用者於 Codex /hooks 或桌面 Settings > Hooks 選擇 Story Bank 的 Stop hook 並信任。Orca 必須載入這個外掛，新開對話後才會套用。啟用時若使用者有指定工作目錄，使用該目錄；不要自行擴大到整個 Home。若使用者要停用對話擷取，可用原專案、作者和時間重跑，不加 --orca。
