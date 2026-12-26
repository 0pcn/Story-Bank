# Story Bank

在 Codex 或 Claude Code 的開發對話說「把這次工作記到 Story Bank」。Agent 查重、提交草稿並呈現內容。回覆「確認」後，指定版本會成為正式故事。網頁也能修改、略過、確認與搜尋。單人故事庫，所有入口共用 Cloudflare Worker 的 MCP 和 D1。

## Repository 結構

同一份 main 分支管理 web/ 的 HTML 前端、src/ 的 MCP Worker 與 Google 登入、migrations/ 的 D1 SQLite 結構，以及 skills/ 與 scripts/ 的 Agent 工作流程。正式故事由 D1 保存。GitHub Pages 透過 Actions 發布建置後的靜態檔。

## 本機試用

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

### 公司電腦安裝 Codex 整合

1. 確認公司電腦的終端機可以執行 `codex --version`。
2. [下載 Codex 安裝包](https://0pcn.github.io/Story-Bank/story-bank-codex.zip)，完整解壓縮。Windows 雙擊 `Install.cmd`；macOS 雙擊 `Install.command`。Linux 可以在解壓後的目錄執行 `sh Install.command`。
3. 依 Codex 提示，在瀏覽器用故事庫擁有者的 Google 帳號授權。如終端機只顯示授權網址，點開該網址。
4. 在工作專案開啟新的互動式 Codex 對話。完成一段工作後說「把這次工作記到 Story Bank」，核對草稿後回覆「確認」。

安裝程式會將 skill 複製到使用者的 `~/.agents/skills/story-bank/`，並設定正式 MCP。重跑會更新 skill 並重新登入。若同名 MCP 指向其他網址或已停用，安裝程式會停下來保留現有設定。

Claude Code 可執行 `claude mcp add --transport http --scope user story-bank https://story-bank.story-bank.workers.dev/mcp`，在 Claude Code 內以 `/mcp` 完成登入，並將 `skills/story-bank` 複製到 `~/.claude/skills/`。

## 定時送審

公司端有可用的 Codex CLI、已登入 MCP 且允許非互動呼叫時，可由作業系統的排程器每天執行以下指令。使用絕對路徑並讓排程的 PATH 包含 node、git、codex：

```sh
node /path/to/story-bank/scripts/scheduled-draft.mjs /path/to/approved-repo you@example.com
```

此來源只選取指定 repository 過去 24 小時內符合作者信箱的提交標題。沒有提交就結束，相同提交集合沿用同一個草稿 ID。跨日遺漏的工作或未提交的決策仍可在原對話手動送審。執行時間、公司工作來源和信箱由使用者設定。Google 登入及雲端資料儲存本身不會啟動模型。
