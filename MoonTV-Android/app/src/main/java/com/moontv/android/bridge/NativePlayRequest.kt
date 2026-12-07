package com.moontv.android.bridge

import com.google.gson.Gson
import com.google.gson.JsonParser
import java.net.URI

/**
 * What the web play page sends through AndroidTV.playNative(json).
 * Mirrors NativePlayPayload in src/lib/tv-native-player.ts.
 * It carries no cookies or tokens; only public stream URLs and metadata.
 */
data class NativePlayRequest(
    val source: String,
    val id: String,
    val title: String,
    val sourceName: String,
    val year: String,
    val poster: String,
    /** 0-based episode to start. */
    val episodeIndex: Int,
    /** Absolute http(s) URLs; "" keeps the position of an unusable episode. */
    val episodes: List<String>,
    val resumeSeconds: Long,
) {
    companion object {
        private const val MAX_EPISODES = 5000

        /** Parse and validate; returns null for anything unusable. */
        fun parse(json: String?): NativePlayRequest? {
            if (json.isNullOrBlank()) return null
            return try {
                val obj = JsonParser.parseString(json).asJsonObject
                fun str(name: String): String =
                    obj.get(name)?.takeIf { it.isJsonPrimitive }?.asString ?: ""

                val source = str("source")
                val id = str("id")
                if (source.isEmpty() || id.isEmpty()) return null

                val rawEpisodes = obj.getAsJsonArray("episodes") ?: return null
                if (rawEpisodes.size() == 0 || rawEpisodes.size() > MAX_EPISODES) return null
                val episodes = rawEpisodes.map { el ->
                    val url = if (el.isJsonPrimitive) el.asString else ""
                    if (isHttpUrl(url)) url else ""
                }

                val index = obj.get("episodeIndex")?.asInt ?: return null
                if (index !in episodes.indices || episodes[index].isEmpty()) return null

                val resume = obj.get("resumeSeconds")?.asDouble ?: 0.0
                NativePlayRequest(
                    source = source,
                    id = id,
                    title = str("title"),
                    sourceName = str("sourceName"),
                    year = str("year"),
                    poster = str("poster").takeIf { isHttpUrl(it) } ?: "",
                    episodeIndex = index,
                    episodes = episodes,
                    resumeSeconds = if (resume.isFinite() && resume > 0) resume.toLong() else 0L,
                )
            } catch (e: Exception) {
                null
            }
        }

        fun isHttpUrl(url: String): Boolean {
            if (url.isBlank()) return false
            return try {
                val uri = URI(url)
                (uri.scheme == "http" || uri.scheme == "https") && !uri.host.isNullOrEmpty()
            } catch (e: Exception) {
                false
            }
        }
    }

    fun toJson(): String = Gson().toJson(this)
}
