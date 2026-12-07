package com.moontv.android.bridge

import com.google.gson.JsonParser
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackProgressTest {
    private val request = NativePlayRequest(
        source = "heimuer", id = "42", title = "t", sourceName = "s", year = "",
        poster = "", episodeIndex = 0, episodes = listOf("https://a/1.m3u8"), resumeSeconds = 0,
    )

    @After
    fun tearDown() = ProgressBus.reset()

    @Test
    fun jsonHasTheFieldsTheWebSideParses() {
        val json = PlaybackProgress.of(request, 2, 61_500, 1_400_000, "tick").toJson()
        val obj = JsonParser.parseString(json).asJsonObject
        assertEquals("heimuer", obj["source"].asString)
        assertEquals("42", obj["id"].asString)
        assertEquals(2, obj["episodeIndex"].asInt)
        assertEquals(61.5, obj["positionSeconds"].asDouble, 0.0)
        assertEquals(1400.0, obj["durationSeconds"].asDouble, 0.0)
        assertEquals("tick", obj["reason"].asString)
    }

    @Test
    fun unknownTimesBecomeZero() {
        val p = PlaybackProgress.of(request, 0, -1, Long.MIN_VALUE + 1, "exit")
        assertEquals(0.0, p.positionSeconds, 0.0)
        assertEquals(0.0, p.durationSeconds, 0.0)
    }

    @Test
    fun javascriptEmbedsJsonAsAQuotedString() {
        val evil = PlaybackProgress.of(request, 0, 0, 0, "error", "\"); alert(1); (\"</script>").toJson()
        val js = PlaybackProgress.toJavascript(evil)
        assertTrue(js.startsWith("window.__moontvNativeProgress && window.__moontvNativeProgress(\""))
        // The payload cannot close the string literal early.
        val literal = js.substringAfter("__moontvNativeProgress(").removeSuffix(");")
        assertEquals(evil, JsonParser.parseString(literal).asString)
    }

    @Test
    fun busQueuesUntilTheWebViewListensThenDelivers() {
        ProgressBus.post("a")
        ProgressBus.post("b")
        val got = mutableListOf<String>()
        val l: (String) -> Unit = { got += it }
        ProgressBus.register(l)
        ProgressBus.post("c")
        assertEquals(listOf("a", "b", "c"), got)
        ProgressBus.unregister(l)
        ProgressBus.post("d")
        assertEquals(listOf("a", "b", "c"), got)
    }

    @Test
    fun busKeepsOnlyTheNewestMessages() {
        repeat(30) { ProgressBus.post("m$it") }
        val got = mutableListOf<String>()
        ProgressBus.register { got += it }
        assertEquals(20, got.size)
        assertEquals("m29", got.last())
    }
}
