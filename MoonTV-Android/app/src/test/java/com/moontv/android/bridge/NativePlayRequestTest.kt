package com.moontv.android.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NativePlayRequestTest {
    // Same shape the web side builds (src/lib/tv-native-player.ts).
    private val valid = """
        {"version":1,"source":"heimuer","id":"42","title":"進擊的巨人",
         "sourceName":"黑木耳","year":"2013","poster":"https://img.example/p.jpg",
         "episodeIndex":1,
         "episodes":["https://cdn.example/1.m3u8","https://cdn.example/2.m3u8",""],
         "resumeSeconds":125}
    """.trimIndent()

    @Test
    fun parsesTheWebPayload() {
        val r = NativePlayRequest.parse(valid)!!
        assertEquals("heimuer", r.source)
        assertEquals("42", r.id)
        assertEquals("進擊的巨人", r.title)
        assertEquals(1, r.episodeIndex)
        assertEquals(3, r.episodes.size)
        assertEquals("", r.episodes[2])
        assertEquals(125L, r.resumeSeconds)
    }

    @Test
    fun rejectsMissingOrBrokenInput() {
        assertNull(NativePlayRequest.parse(null))
        assertNull(NativePlayRequest.parse(""))
        assertNull(NativePlayRequest.parse("{oops"))
        assertNull(NativePlayRequest.parse("[]"))
        assertNull(NativePlayRequest.parse(valid.replace("\"heimuer\"", "\"\"")))
        assertNull(NativePlayRequest.parse(valid.replace("\"id\":\"42\"", "\"id\":\"\"")))
        assertNull(NativePlayRequest.parse(valid.replace("\"episodeIndex\":1", "\"episodeIndex\":3")))
        assertNull(NativePlayRequest.parse(valid.replace("\"episodeIndex\":1", "\"episodeIndex\":-1")))
        // Selected episode has no URL
        assertNull(NativePlayRequest.parse(valid.replace("\"episodeIndex\":1", "\"episodeIndex\":2")))
        assertNull(NativePlayRequest.parse(valid.replace(Regex("\"episodes\":\\[.*?]"), "\"episodes\":[]")))
    }

    @Test
    fun onlyHttpStreamsArePlayed() {
        val json = valid.replace("https://cdn.example/1.m3u8", "file:///sdcard/x.mp4")
            .replace("https://img.example/p.jpg", "javascript:alert(1)")
        val r = NativePlayRequest.parse(json)!!
        assertEquals("", r.episodes[0])
        assertEquals("", r.poster)
        assertNull(NativePlayRequest.parse(json.replace("\"episodeIndex\":1", "\"episodeIndex\":0")))
    }

    @Test
    fun negativeOrMissingResumeStartsAtZero() {
        assertEquals(0L, NativePlayRequest.parse(valid.replace("125", "-4"))!!.resumeSeconds)
        assertEquals(0L, NativePlayRequest.parse(valid.replace("\"resumeSeconds\":125", "\"x\":0"))!!.resumeSeconds)
    }
}
