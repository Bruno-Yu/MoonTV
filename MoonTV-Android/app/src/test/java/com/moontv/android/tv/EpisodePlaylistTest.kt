package com.moontv.android.tv

import org.junit.Assert.assertEquals
import org.junit.Test

class EpisodePlaylistTest {
    private val list = EpisodePlaylist(listOf("https://a/1", "", "https://a/3", "https://a/4"))

    @Test
    fun skipsUnplayableEpisodesButKeepsWebNumbering() {
        assertEquals(listOf(0, 2, 3), list.episodeIndices)
        assertEquals(listOf("https://a/1", "https://a/3", "https://a/4"), list.urls)
        assertEquals(1, list.playlistIndexOf(2))
        assertEquals(-1, list.playlistIndexOf(1))
        assertEquals(3, list.episodeIndexAt(2))
        assertEquals(-1, list.episodeIndexAt(9))
    }

    @Test
    fun labelsEpisodesOneBased() {
        assertEquals("第 3 集 / 共 4 集", list.label(2))
        assertEquals("", EpisodePlaylist(listOf("https://a/movie")).label(0))
    }
}
