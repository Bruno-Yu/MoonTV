package com.moontv.android.bridge

import com.google.gson.Gson

/**
 * Progress sent back to the web page (window.__moontvNativeProgress).
 * Mirrors NativeProgress in src/lib/tv-native-player.ts.
 */
data class PlaybackProgress(
    val source: String,
    val id: String,
    val episodeIndex: Int,
    val positionSeconds: Double,
    val durationSeconds: Double,
    /** tick | pause | episode | ended | exit | error */
    val reason: String,
    val error: String? = null,
) {
    fun toJson(): String = Gson().toJson(this)

    companion object {
        const val JS_CALLBACK = "__moontvNativeProgress"

        /** Milliseconds from the player; unknown (negative) values become 0. */
        fun of(
            request: NativePlayRequest,
            episodeIndex: Int,
            positionMs: Long,
            durationMs: Long,
            reason: String,
            error: String? = null,
        ) = PlaybackProgress(
            source = request.source,
            id = request.id,
            episodeIndex = episodeIndex,
            positionSeconds = positionMs.coerceAtLeast(0L) / 1000.0,
            durationSeconds = durationMs.coerceAtLeast(0L) / 1000.0,
            reason = reason,
            error = error,
        )

        /**
         * JavaScript that hands [json] to the page's callback. The JSON is
         * embedded as a quoted string literal, so it cannot break out of it.
         */
        fun toJavascript(json: String): String {
            val quoted = Gson().toJson(json) // JSON string literal == JS string literal
            return "window.$JS_CALLBACK && window.$JS_CALLBACK($quoted);"
        }
    }
}
