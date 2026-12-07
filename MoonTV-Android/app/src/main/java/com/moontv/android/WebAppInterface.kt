package com.moontv.android

import android.app.Activity
import android.util.Log
import android.view.KeyEvent
import com.google.gson.Gson
import com.moontv.android.bridge.NativePlayRequest
import com.moontv.android.bridge.OriginCheck
import com.moontv.android.player.PlayerActivity

/**
 * WebView 與 JavaScript 的橋接介面
 */
class WebAppInterface(
    private val activity: Activity,
    private val allowedBaseUrl: String = BuildConfig.MOONTV_URL,
) {
    
    private val gson = Gson()

    /** URL of the page shown in the WebView; MainActivity keeps it current. */
    @Volatile
    var currentPageUrl: String? = null
    
    /**
     * 分發按鍵事件到 WebView
     */
    @android.webkit.JavascriptInterface
    fun dispatchKeyEvent(keyCode: Int, action: Int): Boolean {
        val event = KeyEvent(action, keyCode)
        return activity.dispatchKeyEvent(event)
    }
    
    /**
     * 請求 Focus
     */
    @android.webkit.JavascriptInterface
    fun requestFocus() {
        activity.window.decorView.requestFocus()
    }
    
    /**
     * 獲取設備資訊
     */
    @android.webkit.JavascriptInterface
    fun getDeviceInfo(): String {
        val deviceInfo = mapOf(
            "model" to android.os.Build.MODEL,
            "osVersion" to android.os.Build.VERSION.RELEASE,
            "screenWidth" to activity.resources.displayMetrics.widthPixels,
            "screenHeight" to activity.resources.displayMetrics.heightPixels,
            "density" to activity.resources.displayMetrics.density
        )
        
        return gson.toJson(deviceInfo)
    }
    
    /**
     * 檢查是否為 TV 模式
     */
    @android.webkit.JavascriptInterface
    fun isTVMode(): Boolean {
        val pm = activity.packageManager
        return pm.hasSystemFeature(android.content.pm.PackageManager.FEATURE_LEANBACK)
    }

    /**
     * 交給原生播放器（Media3/ExoPlayer）播放。
     * json 格式見 src/lib/tv-native-player.ts 的 NativePlayPayload。
     * 只接受設定的 MoonTV 網站呼叫；回傳 false 時網頁會改用網頁播放器。
     */
    @android.webkit.JavascriptInterface
    fun playNative(json: String?): Boolean {
        if (!OriginCheck.isAllowed(currentPageUrl, allowedBaseUrl)) {
            Log.w("MoonTV", "playNative refused for page $currentPageUrl")
            return false
        }
        if (NativePlayRequest.parse(json) == null) {
            Log.w("MoonTV", "playNative refused: invalid payload")
            return false
        }
        activity.runOnUiThread {
            activity.startActivity(PlayerActivity.intent(activity, json!!))
        }
        return true
    }
}
