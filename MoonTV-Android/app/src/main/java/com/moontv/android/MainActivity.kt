package com.moontv.android

import android.annotation.SuppressLint
import android.content.pm.ActivityInfo
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import com.moontv.android.BuildConfig
import com.moontv.android.bridge.NavigationPolicy
import com.moontv.android.bridge.PlaybackProgress
import com.moontv.android.bridge.ProgressBus

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var webAppInterface: WebAppInterface

    // Progress from PlayerActivity → the web page, which saves the play record.
    private val progressListener: (String) -> Unit = { json ->
        webView.post {
            webView.evaluateJavascript(PlaybackProgress.toJavascript(json), null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        
        // 鎖定橫向螢幕
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        
        // 初始化 WebView
        webView = WebView(this)
        
        // 初始化 Web Interface
        webAppInterface = WebAppInterface(this)
        
        setupWebView()
        
        setContentView(webView)

        ProgressBus.register(progressListener)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        // WebView 設定
        webView.apply {
            settings.apply {
                // 啟用 JavaScript
                javaScriptEnabled = true
                
                // 啟用 DOM Storage
                domStorageEnabled = true
                
                // 啟用 Database
                databaseEnabled = true
                
                // 設定 User Agent：保留系統預設（登入頁會看 UA），後面加上 App 標記。
                // 網頁的 TV 偵測比對 "Android TV"，所以這段要留著。
                userAgentString = "$userAgentString MoonTV-AndroidTV/1.0 (Android TV)"
                
                // 支援縮放
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                
                // 啟用混合內容
                mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            
            // Cloudflare Access 登入：CF_Authorization 等 cookie 要存下來，下次開 App 不用再登入。
            // 第三方 cookie 也開著，以免 Access 的登入流程用到別的網域。
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(webView, true)
            }

            // 添加 JavaScript Interface
            addJavascriptInterface(webAppInterface, "AndroidTV")
            
            // WebViewClient
            webViewClient = object : WebViewClient() {
                // 所有 http(s) 導向（包含 *.cloudflareaccess.com 登入頁）都留在 WebView 裡，
                // 不跳外部瀏覽器；其他 scheme（intent:、mailto: 等）擋掉，避免頁面錯誤。
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean =
                    !NavigationPolicy.staysInWebView(request?.url?.toString())

                @Deprecated("Deprecated in Java")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean =
                    !NavigationPolicy.staysInWebView(url)

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    webAppInterface.currentPageUrl = url
                }

                // Also fires for client-side (pushState) navigation in Next.js.
                override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                    super.doUpdateVisitedHistory(view, url, isReload)
                    webAppInterface.currentPageUrl = url
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    // 頁面載入完成後初始化 TV Bridge
                    view?.evaluateJavascript(
                        "if (typeof initTVBridge === 'function') initTVBridge();",
                        null
                    )
                }
            }
            
            // WebChromeClient
            webChromeClient = WebChromeClient()
            
            // 載入 MoonTV（使用配置中的 URL）
            loadUrl("${BuildConfig.MOONTV_URL}?tv=1")
        }
    }

    // 攔截遙控器按鍵事件
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // 傳遞給 WebView 處理
        return webView.dispatchKeyEvent(event) || super.dispatchKeyEvent(event)
    }

    // 返回鍵處理
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
        // 把登入 cookie 寫進磁碟，App 被系統收掉也不會掉登入。
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        ProgressBus.unregister(progressListener)
        super.onDestroy()
        webView.destroy()
    }
}
