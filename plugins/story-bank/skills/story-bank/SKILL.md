---
name: story-bank
description: 使用者要求「記一下這次工作」、把工作記到 Story Bank，或執行 Story Bank 排程時使用。使用已連線的 story-bank MCP。
---

只處理使用者允許的工作內容，預設只用目前對話。移除密鑰、客戶識別資料及未獲准的公司細節。
先以主題搜尋 search_stories，並以 list_drafts 檢查待審重複。用繁體中文填寫 title、context、action、decision、result；缺資料寫「待補」或「待驗證」。
產生 UUID 作為 draftId，每次新的提交使用新 UUID，網路重試沿用同一 UUID 與內容。更新既有正式故事時填 storyId 和 baseVersion。
以 submit_draft 送審，呈現草稿全文、ID、revision 與新增或更新的理由。若使用者修正，使用 revise_draft 並呈現新版。只有使用者明確確認這份內容才以 review_draft 對該 draftId 和 revision 送 approved。明確要求略過時送 skipped。
排程只建立或更新待審草稿，不做審核決策。若來源已經處理或沒有可用資訊，跳過。遇到版本衝突重新搜尋並呈現差異，請使用者重新確認。

使用 list_projects 對照已存在的專案名稱。content.project 填使用者指定或從目前工作區可確認的專案；更新沿用原專案，歸屬不明先放「未分類」，送審時讓使用者修正。每個故事綁定一個主要專案。
