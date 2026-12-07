# MoonTV Android TV App

Chromecast with Google TV 專用 WebView 應用，使用遙控器控制 MoonTV 網頁。

## 📋 專案結構

```
MoonTV-Android/
├── app/
│   ├── src/main/
│   │   ├── java/com/moontv/android/
│   │   │   ├── MainActivity.kt              # 主活動
│   │   │   ├── WebAppInterface.kt           # JS <-> Kotlin 橋接
│   │   │   ├── bridge/                     # 橋接層
│   │   │   ├── tv/                         # TV 專用邏輯
│   │   │   └── utils/                      # 工具類
│   │   ├── res/                           # 資源文件
│   │   └── AndroidManifest.xml            # 權限配置
│   ├── build.gradle.kts                    # Gradle 配置
│   └── proguard-rules.pro                 # ProGuard 規則
├── build.gradle.kts                        # 專案配置
└── settings.gradle.kts
```

## 🔧 開發環境

### 必要工具

- Android Studio Hedgehog 或更新版本
- JDK 17 或更新版本
- Android SDK API 34

### 安裝步驟

```bash
# 1. 克隆專案
git clone <repository-url>

# 2. 用 Android Studio 打開專案
open MoonTV-Android

# 3. 同步 Gradle
./gradlew build

# 4. 連接設備並安裝
adb devices
./gradlew installDebug
```

## 🎯 功能特性

### 遙控器支援

- ✅ 方向鍵 (上下左右) - Focus 導航
- ✅ 確認鍵 (OK) - 選擇/播放
- ✅ 返回鍵 - 返回上一頁
- ✅ 首鍵 - 返回首頁
- ✅ 語音鍵 - 語音搜索

### WebView 整合

- ✅ 完整攔截遙控器事件
- ✅ JavaScript ↔ Kotlin 橋接
- ✅ 自動滾動 Focus 元素
- ✅ 全螢幕體驗

## 📱 構建與發布

### Debug 版本

```bash
./gradlew assembleDebug
# 輸出: app/build/outputs/apk/debug/app-debug.apk
```

### Release 版本

```bash
./gradlew assembleRelease
# 輸出: app/build/outputs/apk/release/app-release.apk
```

### 安裝到設備

```bash
# Debug 版本
adb install app-debug.apk

# Release 版本
adb install app-release.apk

# 或直接用 Gradle
./gradlew installDebug
```

## 🎬 原生播放器（Media3 / ExoPlayer）

瀏覽仍在 WebView；按下播放後，網頁的播放頁（`src/app/play/page.tsx`）偵測到
`window.AndroidTV.playNative` 存在，就把串流交給 `player/PlayerActivity`。
一般瀏覽器與舊版 APK 沒有這個方法，照舊用網頁播放器。

- 傳給原生的資料：`src/lib/tv-native-player.ts` 的 `NativePlayPayload`（片名、集數、各集網址、海報、續播秒數、source/id）。不含 cookie 或 token。
- 只有 `MOONTV_URL` 同一個網站（scheme＋host＋port）的頁面能呼叫 `playNative`（`bridge/OriginCheck.kt`）。
- 進度回寫：播放中每 10 秒、暫停、換集、離開時，原生端呼叫 `window.__moontvNativeProgress(json)`，網頁用原本的 `savePlayRecord` 存觀看紀錄。
- 遙控器：←/→ 快退／快進 10 秒（長按加速到 30、60 秒），OK 暫停／播放，↑/↓ 叫出控制列（上一集／下一集），返回鍵先收起控制列、再按一次回到網頁。
- 來源失敗：顯示錯誤與「返回並換其他來源」「重試」；回到網頁後，播放頁顯示錯誤面板，可在「播放來源」換源或改用網頁播放器。
- 已知差異：網頁播放器的「去廣告」（移除 `#EXT-X-DISCONTINUITY`）沒有在原生端實作。

### 建置（不需 Android Studio）

```bash
export JAVA_HOME=/Volumes/M2/android-sdk/jdk/jdk-17.0.21.1+2/Contents/Home
export ANDROID_HOME=/Volumes/M2/android-sdk
export GRADLE_USER_HOME=/Volumes/M2/android-sdk/gradle-home
./gradlew testDebugUnitTest assembleDebug assembleRelease
# 輸出: app/build/outputs/apk/debug/app-debug.apk
#       app/build/outputs/apk/release/app-release-unsigned.apk（要簽章才能安裝）
```

- 網址：預設是正式站 `https://moontv-52s.pages.dev`（`app/build.gradle.kts` 的 BuildConfig `MOONTV_URL`），release 一律用它。
- 區網測試只限 debug：`./gradlew assembleDebug -PMOONTV_DEBUG_URL=http://192.168.x.x:3000`。
- 還沒有正式的 release 金鑰。測試時可以用 debug 金鑰簽 release：
  `$ANDROID_HOME/build-tools/34.0.0/apksigner sign --ks $ANDROID_USER_HOME/debug.keystore --ks-pass pass:android --ks-key-alias androiddebugkey --out app-release-debugsigned.apk app/build/outputs/apk/release/app-release-unsigned.apk`

### Cloudflare Access 登入

正式站前面有 Cloudflare Access。第一次開 App 時，WebView 會顯示 Access 登入頁（`*.cloudflareaccess.com`），登入後才會進到 MoonTV 自己的登入。
- 所有 http(s) 導向都留在 WebView 裡（`bridge/NavigationPolicy.kt`），不會跳出外部瀏覽器。
- Cookie 會存下來（`CookieManager`，第三方 cookie 也開著；App 暫停時會 `flush()`），下次開 App 不用再登入；Access 的 session 過期後才要重新登入。
- User-Agent 保留系統預設，後面加 `MoonTV-AndroidTV/1.0 (Android TV)`。
- 用 Google 帳號登入時，Google 會擋 WebView（`disallowed_useragent`），請改用 Access 的 email 驗證碼（One-time PIN）。

### 網路安全設定

`res/xml/network_security_config.xml` 對 `moontv-52s.pages.dev` 和 `cloudflareaccess.com`（含子網域）禁止明文 http。其他主機仍允許 http：影片來源的 CDN 很多、常換，也常用 http 提供 HLS，沒辦法事先列出來。原生播放器只拿到串流網址，不會帶 cookie。



### JavaScript 調用 Kotlin

```javascript
// 分發按鍵事件
window.AndroidTV.dispatchKeyEvent(19, 0); // UP key, ACTION_DOWN

// 請求 Focus
window.AndroidTV.requestFocus();

// 獲取設備資訊
const deviceInfo = JSON.parse(window.AndroidTV.getDeviceInfo());
```

### Kotlin 調用 JavaScript

```kotlin
webView.evaluateJavascript("moveFocus('up')") { value ->
    // 處理結果
}
```

## 🧪 測試

### 遙控器測試

```bash
# 模擬按鍵事件
adb shell input keyevent 19  # DPAD_UP
adb shell input keyevent 20  # DPAD_DOWN
adb shell input keyevent 21  # DPAD_LEFT
adb shell input keyevent 22  # DPAD_RIGHT
adb shell input keyevent 23  # DPAD_CENTER
```

### 查看日誌

```bash
adb logcat | grep "MoonTV"
```

## 📄 配置說明

### 修改 MoonTV 網址

改 `app/build.gradle.kts` 的 `MOONTV_URL`；debug 也可以在建置時用 `-PMOONTV_DEBUG_URL=...` 覆蓋（見上方「建置」）。

### 修改 User Agent

```kotlin
// MainActivity.kt
settings.userAgentString = "MoonTV-AndroidTV/1.0 (Android TV)"
```

## 🔐 權限說明

| 權限                 | 用途          |
| -------------------- | ------------- |
| INTERNET             | 網絡訪問      |
| ACCESS_NETWORK_STATE | 網絡狀態檢測  |
| ACCESS_WIFI_STATE    | WiFi 設備檢測 |

## 📝 開發注意事項

1. **TV 螢幕方向**: 強制橫向 (`SCREEN_ORIENTATION_LANDSCAPE`)
2. **JavaScript 安全**: 使用 `@JavascriptInterface` 註解
3. **WebView 設定**: 已針對 TV 優化
4. **返回鍵處理**: 先檢查 WebView 後退歷史

## 🚀 部署到 Chromecast

### 方式 1: USB 安裝

```bash
# 1. 啟用開發者選項
# 2. 啟用 USB 調試
# 3. 連接 USB
# 4. 安裝 APK
adb install app-debug.apk
```

### 方式 2: Sideload (從網頁)

1. 上傳 APK 到網頁
2. 在 Chromecast 上開開網頁並下載
3. 安裝 APK

### 方式 3: Android Studio 直接部署

1. 連接設備
2. 點擊 Run 按鈕
3. 自動安裝並啟動

## 📚 參考資料

- [Android TV 開發指南](https://developer.android.com/training/tv)
- [WebView 文檔](https://developer.android.com/guide/webapps/webview)
- [JavaScript Interface](https://developer.android.com/guide/webapps/webview/bindings/javascript)

## 📄 授權

MIT License - 與 MoonTV Web 專案保持一致
