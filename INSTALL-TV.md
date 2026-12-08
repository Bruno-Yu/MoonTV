# 在 Google TV / Chromecast 安裝 MoonTV

適用：**Chromecast with Google TV**、**內建 Google TV 的電視**（Android TV 9 以上）。
App 會打開你的 MoonTV 網站選片，按播放時交給電視的原生播放器（Media3/ExoPlayer），遙控器操作更順。

> 這個 App 只能自己側載安裝，沒有上架 Play 商店。

---

## 1. 取得 APK

自己編譯（需要 JDK 17、Android SDK 34）：

```bash
cd MoonTV-Android
# 正式站網址寫在 app/build.gradle.kts 的 MOONTV_URL
./gradlew assembleRelease   # 或 assembleDebug
# 產出：app/build/outputs/apk/release/*.apk
```

- debug 版和 release 版的 package 都是 `com.moontv.android`，用同一把金鑰簽名的話可以互相覆蓋安裝。
- 沒有正式的 release 金鑰時，release 版會用 debug 金鑰簽名，只適合自己側載，不能上架。
- debug 版可以改連區網的開發伺服器：`./gradlew assembleDebug -PMOONTV_DEBUG_URL=http://<電腦IP>:3000`

## 2. 打開電視的開發人員選項

設定 → 系統 → 關於 → 連按「Android TV 作業系統版本」7 次，直到出現「你現在是開發人員」。
有些電視品牌放在：設定 → 裝置偏好設定 → 關於。

## 3. 安裝（擇一）

### 方法 A：從電腦用 adb 無線安裝（推薦）

1. 電視：設定 → 系統 → 開發人員選項 → 開啟「USB 偵錯」和「無線偵錯」。
2. 「無線偵錯」→「使用配對碼配對裝置」，畫面上會顯示 IP、配對用的連接埠和配對碼。
3. 電腦（要和電視在同一個網路）：

```bash
adb pair <電視IP>:<配對埠>          # 輸入配對碼
adb connect <電視IP>:<無線偵錯頁的埠>
adb install -r MoonTV-release.apk
```

比較舊、選單裡沒有「無線偵錯」的裝置：開啟「網路偵錯」後，直接執行 `adb connect <電視IP>:5555`。

### 方法 B：用手機傳檔安裝（不用電腦）

1. 電視和手機都從 Play 商店安裝 **Send Files to TV**，電視另外安裝一個檔案管理員（例如 **X-plore**）。
2. 用手機把 APK 傳到電視。
3. 電視：設定 → 應用程式 → 安全性與限制 → 不明來源 → 允許那個檔案管理員。
4. 在檔案管理員裡打開 APK，選「安裝」。

## 4. 第一次打開：登入

網站前面有 Cloudflare Access 的登入保護，所以第一次打開會先出現 Access 的登入頁：

1. 選 **email 驗證碼（One-time PIN）**，用遙控器輸入 email。
2. 到手機收信，把 6 位數驗證碼輸入電視。
3. 接著輸入 MoonTV 的密碼。

**不要選 Google 登入**：Google 會擋掉 App 內嵌的網頁（錯誤訊息是 `disallowed_useragent`）。如果 Access 只開了 Google 登入，要到 Cloudflare Zero Trust 加開 One-time PIN。
登入狀態會被記住，之後打開就不用再登入。

## 5. 遙控器操作（原生播放器）

| 按鍵 | 動作 |
|---|---|
| 中間鍵／播放暫停鍵 | 播放／暫停 |
| 左／右（或快轉、倒轉鍵） | 倒退／快轉 10 秒（長按會加速） |
| 上／下／選單鍵 | 顯示控制列（可以在上面選上一集、下一集） |
| 下一首／上一首、頻道 +／− | 直接換下一集／上一集 |
| 返回 | 離開播放器，回到選片畫面 |

看到哪裡會自動寫回觀看紀錄，下次從同一個地方繼續播。

## 6. 疑難排解

- **片源播不了**：播放器會顯示錯誤訊息，按返回換一個來源試試。原生播放器沒有網頁版的「去廣告」功能。
- **一直跳回登入頁**：在電視的 設定 → 應用程式 → MoonTV 裡清除資料，然後重新登入。
- **更新 App**：重新編譯後，再執行一次 `adb install -r`，或用方法 B 重新安裝。觀看紀錄存在網站上，更新 App 不會不見。
- **移除 App**：設定 → 應用程式 → MoonTV → 解除安裝。
