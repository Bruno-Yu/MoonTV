package com.moontv.android.bridge

import java.net.URI

/** Which navigations the WebView handles itself. */
object NavigationPolicy {
    /**
     * Every http(s) URL stays in the WebView, including the Cloudflare Access
     * login on *.cloudflareaccess.com and its redirect back. Other schemes
     * (intent:, market:, mailto:) are blocked rather than handed to another app.
     */
    fun staysInWebView(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            when (URI(url.trim()).scheme?.lowercase()) {
                "http", "https" -> true
                else -> false
            }
        } catch (e: Exception) {
            false
        }
    }
}
