package com.moontv.android.bridge

import java.net.URI

/** Only the configured MoonTV site may start native playback. */
object OriginCheck {
    fun isAllowed(pageUrl: String?, allowedBase: String): Boolean {
        if (pageUrl.isNullOrBlank()) return false
        return try {
            val page = URI(pageUrl)
            val base = URI(allowedBase)
            page.scheme.equals(base.scheme, ignoreCase = true) &&
                page.host.equals(base.host, ignoreCase = true) &&
                effectivePort(page) == effectivePort(base)
        } catch (e: Exception) {
            false
        }
    }

    private fun effectivePort(uri: URI): Int = when {
        uri.port != -1 -> uri.port
        uri.scheme.equals("https", ignoreCase = true) -> 443
        uri.scheme.equals("http", ignoreCase = true) -> 80
        else -> -1
    }
}
