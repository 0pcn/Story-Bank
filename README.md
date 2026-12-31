# Story Bank

在 Codex 或 Claude Code 的開發對話說「把這次工作記到 Story Bank」。Agent 查重、提交草稿並呈現內容。回覆「確認」後，指定版本會成為正式故事。網頁也能修改、略過、確認與搜尋。單人故事庫，所有入口共用 Cloudflare Worker 的 MCP 和 D1。

## Repository 結構

同一份 main 分支管理 web/ 的 Vue 3 與 TypeScript 前端、rust/ 的 MCP JSON-RPC 與 D1 故事邏輯、src/ 的 Cloudflare Worker 入口與 OAuth 整合、migrations/ 的 D1 SQLite 結構，以及 skills/ 與 scripts/ 的 Agent 工作流程。正式故事由 D1 保存。GitHub Pages 透過 Actions 發布建置後的靜態檔。

## 本機試用

後端使用 Rust stable、wasm32-unknown-unknown 與 wasm-bindgen CLI 0.2.114。先執行 `rustup target add wasm32-unknown-unknown` 和 `cargo install wasm-bindgen-cli --version 0.2.114 --locked`。Wrangler 會在開發和部署時編譯 Rust。

使用 Node 22.12 以上的 22.x，在本目錄執行：

```sh
npm ci
npm run db
npm run dev
```

另一個終端執行 `npm run web`，開啟 http://localhost:5173/ 。本機 MCP 位於 http://localhost:8787/mcp 。此工作區已建立僅限本機使用的 .dev.vars，登入頁可使用其中的 OWNER_SECRET。在全新 checkout，先用以下指令產生本機測試設定，再啟動 Worker：

```sh
node -e "require('fs').writeFileSync('.dev.vars','LOCAL_TEST_LOGIN=1\nOWNER_SECRET='+require('crypto').randomBytes(32).toString('hex')+'\n',{mode:0o600,flag:'wx'})"
```

啟動本機 Worker 後執行 `npm test`，測試會寫入標題為「流程測試」的合成紀錄。前端正式版以 `npm run build` 產生在 dist。

## 部署 Worker 和 Google 登入

1. 執行 `npx wrangler login`。以 `npx wrangler d1 create story-bank` 建立資料庫，將回傳的 database_id 加入 wrangler.jsonc 的 DB 綁定。以 `npx wrangler kv namespace create OAUTH_KV` 建立 OAuth 儲存空間，將回傳的 id 加入 OAUTH_KV 綁定。
2. 執行 `npx wrangler d1 migrations apply story-bank --remote` 和 `npx wrangler deploy`，取得 Worker 的 HTTPS 網址。
3. 到 Google Auth Platform 建立 Web application OAuth client，設定同意畫面。將 Worker 網址加上 `/auth/google/callback` 登記為 Authorized redirect URI。測試模式下把自己的帳號列為測試使用者。
4. 依序執行以下指令，按提示輸入值。OWNER_EMAIL 是唯一可登入的 Gmail 或 Google Workspace 信箱。其他 Google 帳號須另設 OWNER_GOOGLE_SUB。只要求 openid 和 email。

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put OWNER_EMAIL
```

## GitHub Pages 和公司電腦

推送到 `main` 後，GitHub Actions 會平行執行兩項部署。Pages 工作建置前端並發布 `dist/`。Worker 工作使用 repository secret `CLOUDFLARE_API_TOKEN` 套用 D1 migrations，成功後部署 MCP Worker。也可以在 Actions 選擇「Deploy Story Bank Pages and Worker」手動執行。

### 從 Codex 介面安裝外掛

[開啟 MCP 連線頁](https://0pcn.github.io/Story-Bank/mcp/)，複製安裝提示詞到 Codex。外掛 v1.1 起也能在專案對話說「啟用 Story Bank 每日排程」，不需要另裝 ZIP。

在公司電腦執行 `codex plugin marketplace add 0pcn/Story-Bank --ref main` 加入來源。啟動 Codex CLI，輸入 `/plugins`，在 story-bank-tools 來源選 Story Bank 並安裝。也可以執行 `codex plugin add story-bank@story-bank-tools`。若尚未授權，執行 `codex mcp login story-bank` 完成 Google 登入。在新對話說「用 Story Bank 查詢我的專案」驗證，再於工作對話說「把這次工作記到 Story Bank」。

### 公司電腦安裝 Codex 整合與每日排程

1. 確認公司電腦的終端機可以執行 `codex --version`。
2. [下載 Codex 安裝包](https://0pcn.github.io/Story-Bank/story-bank-codex.zip)，完整解壓縮。Windows 雙擊 `Install.cmd`；macOS 雙擊 `Install.command`。Linux 可以在解壓後的目錄執行 `sh Install.command`。
3. 依 Codex 提示，在瀏覽器用故事庫擁有者的 Google 帳號授權。如終端機只顯示授權網址，點開該網址。
4. 在工作專案開啟新的互動式 Codex 對話。完成一段工作後說「把這次工作記到 Story Bank」，核對草稿後回覆「確認」。

安裝程式會將 skill 複製到使用者的 `~/.agents/skills/story-bank/`，並設定正式 MCP。重跑會更新 skill 並重新登入。若同名 MCP 指向其他網址或已停用，安裝程式會停下來保留現有設定。

Claude Code 可執行 `claude mcp add --transport http --scope user story-bank https://story-bank.story-bank.workers.dev/mcp`，在 Claude Code 內以 `/mcp` 完成登入，並將 `skills/story-bank` 複製到 `~/.claude/skills/`。

## 定時送審

Windows 和 macOS 的一鍵安裝程式會設定每日排程。請先在公司電腦安裝 Node.js 18 以上、Git 和已登入的 Codex CLI。完成 Google 授權後，輸入允許整理的 Git 專案路徑、作者信箱和本機時間（預設每天 18:00）。安裝程式會先實測非互動 MCP 連線，成功後才註冊排程。重跑可更改設定。

登入電腦且可以連網時，排程從指定專案目前分支讀取最近 24 小時內符合作者的提交標題，查重後最多送一份草稿。沒有符合的提交便跳過。超過 24 小時的離線期間可能漏收。排程使用獨立的 Codex 呼叫設定，只開放查詢與提交草稿。到網頁「待審草稿」確認後才會成為正式故事。

Windows 可在工作排程器查看或停用 Story Bank Daily Draft。macOS 使用 LaunchAgent com.storybank.daily-draft，執行紀錄在 ~/.story-bank/daily.log 和 error.log。

### Orca 對話決策（外掛 1.2）

在 Orca 的目標 Git 專案中說「幫我啟用 Orca 決策記錄，每天 18:00 整理一次」。信任 Story Bank 的 Stop hook 後開新對話。每次回覆完成僅寫入本機進度標記；每日排程將新對話片段交給 Codex，結合 Git 提交辨認個人決策與驗證結果，符合條件時送審。只有啟用後、符合專案的 Orca 對話會納入。每日讀取上限約四萬字元，超額片段延後處理。排程不提供核准工具。單純使用 ZIP 的 Git 排程不會啟用對話擷取。
