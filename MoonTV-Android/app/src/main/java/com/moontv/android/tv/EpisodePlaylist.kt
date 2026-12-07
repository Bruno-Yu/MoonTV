package com.moontv.android.tv

/**
 * Maps the web episode list (which may contain "" for unusable URLs) to the
 * player's playlist, which only holds playable items.
 */
class EpisodePlaylist(episodes: List<String>) {
    /** Episode index (0-based, web numbering) of each playlist item. */
    val episodeIndices: List<Int> = episodes.indices.filter { episodes[it].isNotEmpty() }
    val urls: List<String> = episodeIndices.map { episodes[it] }
    val totalEpisodes: Int = episodes.size

    fun playlistIndexOf(episodeIndex: Int): Int = episodeIndices.indexOf(episodeIndex)

    fun episodeIndexAt(playlistIndex: Int): Int =
        episodeIndices.getOrElse(playlistIndex) { -1 }

    /** "第 3 集 / 共 12 集", or "" for a single-episode title. */
    fun label(episodeIndex: Int): String =
        if (totalEpisodes > 1) "第 ${episodeIndex + 1} 集 / 共 $totalEpisodes 集" else ""
}
