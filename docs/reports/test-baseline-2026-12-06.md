# MoonTV 測試基準線與 CI（2026-12-06）

UI 大改版前補上的測試和 CI。這次只加測試和測試工具，執行期的程式碼一行都沒改（`git diff df69d0b -- src` 只有 `__tests__/` 和 `src/test-utils/`）。

Spectra change：`openspec/changes/add-test-baseline-and-ci/`（proposal、spec、tasks 都已勾完）。

## 結果一覽

- `pnpm test:ci`（lint → typecheck → jest ＋ coverage）在本機通過：20 個 test suite、290 個通過、5 個 skip（都是已記錄的 bug，見下方）。
- Node 20.10（`.nvmrc`）和 Node 22.22（本機預設）都跑過，都通過。
- `pnpm build` 通過，跑完工作區沒有變動。
- 覆蓋率門檻：statements 90、branches 84、functions 95、lines 92。低於門檻 CI 就會失敗。

## 覆蓋率：前後對照

統計範圍是 `src/lib`、`src/app/api`、`src/middleware.ts`、`src/app/search/zh-converter.ts`。排除 `runtime.ts`（自動產生）、`types.ts`／`admin.types.ts`（只有型別）、`tv-bridge.ts`、`cron.ts`。「之前」用的是同一個範圍。

| 區塊                        | Lines 之前 | Lines 之後 | Branches 之前 | Branches 之後 |
| --------------------------- | ---------- | ---------- | ------------- | ------------- |
| `src/lib`                   | 11.6%      | 94.2%      | 12.4%         | 82.1%         |
| API routes（`src/app/api`） | 1.9%       | 95.8%      | 0.6%          | 92.3%         |
| `middleware.ts`             | 0%         | 97.4%      | 0%            | 91.7%         |
| `zh-converter.ts`           | 94.3%      | 94.3%      | 90.9%         | 90.9%         |
| **合計**                    | **9.4%**   | **95.0%**  | **8.2%**      | **86.8%**     |

如果把整個 `src`（含 React 頁面）都算進去，之前是 5.3% lines、3.6% branches。測試數從 14 個增加到 290 個。

## 有測到的部分

每個測試檔開頭都寫了它保護哪一條規則；只要規則一改，測試就會失敗。沒有 snapshot，也沒有「能 render 就算過」的測試。

- **搜尋與來源聚合**（`downstream`、`/api/search`、`/search/one`、`/search/resources`）：CMS 欄位的對應、片名空白的整理、年份、HTML 描述的清理；選集數最多的播放源、去掉重複、忽略非 m3u8 連結；最多抓 5 頁；HTTP 錯誤、JSON 壞掉、逾時都回 `[]`；跳過停用的來源，每個來源只呼叫一次；繁體轉簡體；空結果用 `no-store`。
- **播放網址**（`getDetailFromApi`、`fetchVideoDetail` 伺服器端和瀏覽器端）：取第一個播放源、只留 http(s) 連結、沒有播放網址時從描述抓 m3u8、有 HTML 詳情頁的來源（ffzy 專用規則）、優先用搜尋的精確命中（source ＋ id），沒有才 fallback 到 `/api/detail`。
- **認證**：middleware 只接受 `/api/login` 簽出來的 cookie（localstorage 模式用 HMAC(PASSWORD,PASSWORD)，資料庫模式用 HMAC(username,PASSWORD)）；換密碼後舊 cookie 失效；冒用別人的 username 會被拒絕；頁面導向 `/login?redirect=…`，API 回 401；登入每分鐘 5 次、公開 API 60 次、admin 10 次（以 cf-connecting-ip 為準）；API_SECRET 的 token 有效期 ±5 分鐘。登入和註冊都做了端對端測試：route 設的 cookie 要能通過 middleware。
- **儲存**：Redis 和 D1 跑同一份 IStorage 合約測試。D1 是用 sql.js 跑真正的 SQLite，SQL 實際執行，不是比對字串。另外測了 DbManager 的 `<source>+<id>` key、toggleFavorite、瀏覽器端 `db.client` 兩種模式（localStorage 的 key 名稱固定、資料壞掉時當成空的、資料庫模式呼叫的 API 和參數）、D1 出錯時退回安全的預設值。
- **圖片 fallback**（`image-helper`）：http 轉 https、片名清理（季數、集數、年份、括號）、TMDB 依 movie → tv → multi 的順序查詢、相似度門檻 0.4、快取（查到和沒查到都快取）、只有豆瓣圖片才替換。
- **config.json**：`runtime.ts` 必須和 `config.json` 一致（忘了跑 `pnpm gen:runtime` 就會失敗）；來源的順序和欄位；`DOCKER_ENV` 從磁碟讀；資料庫模式下合併管理員的修改（新來源補進去、不在檔案裡的標成 custom、站長排第一、補上新使用者）；`resetConfig`。
- **其他 API**：favorites、playrecords、searchhistory（Redis 和 D1 都跑）、migrate（冪等、計數、搜尋紀錄順序）、d1-health、image-proxy（白名單、私有 IP、SSRF）、douban（JSON 和 Top250 的 HTML 解析、參數驗證）、server-config、admin config／reset／site／source／user（站長 > 管理員 > 一般使用者的權限規則；停用來源後搜尋就不會用到；被封鎖的使用者登不進來）。
- **測試不會連網**：`jest.polyfills.js` 把全域的 `fetch` 換成「沒有 stub 就失敗」。測試和 fixture 裡都沒有 TMDB key 或任何密鑰。

## 刻意不測的部分

- React 頁面和元件（改版後會換掉）、`tv-bridge.ts`（Android TV 的 UI 橋接）、`cron.ts`（node-cron 的啟動程式）。
- 真正的 Cloudflare workerd 和 `pnpm pages:build`：測試在 Node 上跑，搭配 Next.js 的 Edge primitives，沒有在 Cloudflare 的執行環境裡跑。
- 少數防禦性的分支：`d1.db.ts` 的 branches 是 61%（大多是 `if (!db) return` 和 `results ?? []`）、`db.client.ts` 的 branches 是 67%（SSR 時 `window === undefined` 的分支）。

## 發現的 bug（都沒修，各附一個寫好預期行為但先 skip 的測試，修好後拿掉 `.skip` 就行）

| #   | 嚴重度               | 問題                                                                                                                                                                                                                                                                     | 位置                                    | 怎麼重現                                                                                                                                                               |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | 中（資安）           | `/api/searchhistory` 繞過認證：`shouldSkipAuth`／`isPublicApiPath` 用 `startsWith('/api/search')`，`/api/searchhistory` 也會符合。這個 route 只讀 cookie 裡的 username、不驗簽章，所以任何人都能讀取、新增、清空任何使用者的搜尋紀錄。正式版是 D1 多使用者模式，會受影響 | `src/middleware.ts:193-221`             | `curl -b 'auth=%7B%22username%22%3A%22<victim>%22%7D' https://<host>/api/searchhistory`；測試：`src/__tests__/middleware.test.ts`「/api/searchhistory requires login」 |
| F2  | 中（播放）           | 搜尋第 2 頁以後的選集解析和第 1 頁不一樣：沒有用 `$$$` 分開播放源、只取集數最多的那個，而是把所有播放源的 m3u8 全部合在一起。2 個播放源各 12 集，會變成 24 集，「第 13 集」實際播的是第二個播放源的第 1 集                                                               | `src/lib/downstream.ts:181-185`         | `src/lib/__tests__/downstream.parse.test.ts`「parses episodes on extra pages the same way as page 1」（預期 [2,2]，實際 [2,4]）                                        |
| F3  | 低（資安）           | `/api/register` 設的 cookie 沒有 HttpOnly 和 Secure，`/api/login` 有。新帳號在重新登入之前，頁面上的 JS 讀得到這個 cookie                                                                                                                                                | `src/app/api/register/route.ts:108-112` | `src/app/api/__tests__/auth-routes.test.ts`「register sets the same HttpOnly/Secure cookie as login」                                                                  |
| F4  | 低                   | D1 的搜尋紀錄用 `created_at`（毫秒）排序。同一毫秒寫入的幾筆（例如 `/api/migrate` 用迴圈匯入）會同分，最新的不一定排第一；超過 20 筆時的刪除也可能刪錯                                                                                                                   | `src/lib/d1.db.ts:351,385`              | `src/lib/__tests__/storage.contract.test.ts`「keeps newest-first order for searches in the same millisecond」                                                          |
| F5  | 低                   | `titleSimilarity` 遇到重複字只比對第一次出現的位置，所以兩個完全相同、但有重複字的片名不到 1 分（「breakingbad」是 0.82）。分數還是高於 0.4，海報不會因此消失，但多個候選之間的排序可能錯                                                                                | `src/lib/image-helper.ts:149-165`       | `src/lib/__tests__/image-helper.test.ts`「scores identical titles with repeated characters as 1」                                                                      |
| F6  | 低（資安，沒寫測試） | `RedisStorage` 用明文存密碼（`u:<user>:pwd`），D1 存的是 HMAC。正式版用 D1，目前沒受影響                                                                                                                                                                                 | `src/lib/redis.db.ts:140-150`           | 看程式碼就能確認；合約測試確認 D1 沒有存明文                                                                                                                           |

F1 和 F2 都不是單行就能改完、明顯安全的修法（F1 會影響所有公開路徑的比對方式），所以照規則只記錄、不修。

## 分支（stacked，由下往上合併；基底是 `df69d0b` = origin/main）

1. `Bruno-Yu/test-1-tooling`（73d3832）：測試 helpers、polyfill、coverage 範圍、`test:ci`、devDependency `sql.js`、Spectra change
2. `Bruno-Yu/test-2-lib`（9886a6d）：lib、middleware、儲存層的單元測試、eslint 的測試 override
3. `Bruno-Yu/test-3-api`（9295191）：API 整合測試、覆蓋率門檻
4. `Bruno-Yu/test-4-ci`（cada31b）：`.github/workflows/ci.yml`＋這份報告

沒有 push，也沒有改 remote。本機的 `main`（6a4594f）落後 origin/main，開 PR 時 base 請選 `origin/main`。

## 指令與最後一次的輸出

```
pnpm test:ci
…
Statements   : 93.2% ( 1933/2074 )
Branches     : 86.82% ( 659/759 )
Functions    : 97.26% ( 284/292 )
Lines        : 95.01% ( 1830/1926 )
Test Suites: 20 passed, 20 total
Tests:       5 skipped, 290 passed, 295 total
```

（lint 有一些既有的 warning，都在原本的 UI 檔案裡，新的測試檔是 0 warning。）

## push 前 Bruno 在本機要跑的

```sh
cd ~/orca/workspaces/MoonTV/lugworm
git checkout Bruno-Yu/test-4-ci
pnpm install --frozen-lockfile   # 新增了 devDependency sql.js
pnpm test:ci                     # 應該是 290 passed / 5 skipped，覆蓋率門檻通過
pnpm build                       # 選用：確認測試檔不影響建置（我這邊跑過，通過）
```

push 之後，GitHub Actions 的「CI」會在 PR 和 main 上跑同一個 `pnpm test:ci`。如果要讓它真正擋住合併，要到 GitHub 的 branch protection 把「CI / test」設成 required check（這需要 Bruno 自己去設定）。

## 注意事項

- Spectra 的陷阱又出現了：在 worktree 裡執行 `spectra new change`，change 會建到 `~/Desktop/MoonTV/openspec/changes/`。我已經把它搬進 worktree；main checkout 那邊沒有留下這次的檔案。因為這樣，`spectra validate` 在 worktree 裡找不到這個 change，所以沒跑。
- 測試用的設定改了 `.eslintrc.js`：只對 `__tests__`、`src/test-utils`、`jest.*.js` 放寬 require、any、console、non-null 這幾條規則。
