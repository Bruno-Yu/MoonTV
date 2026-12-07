package com.moontv.android.bridge

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OriginCheckTest {
    @Test
    fun allowsPagesOnTheConfiguredSite() {
        assertTrue(OriginCheck.isAllowed("https://moontv.example/play?id=1", "https://moontv.example"))
        assertTrue(OriginCheck.isAllowed("https://MoonTV.example:443/x", "https://moontv.example/"))
        assertTrue(OriginCheck.isAllowed("http://192.168.68.104:3000/play", "http://192.168.68.104:3000"))
    }

    @Test
    fun refusesOtherSites() {
        assertFalse(OriginCheck.isAllowed(null, "https://moontv.example"))
        assertFalse(OriginCheck.isAllowed("", "https://moontv.example"))
        assertFalse(OriginCheck.isAllowed("https://evil.example/play", "https://moontv.example"))
        assertFalse(OriginCheck.isAllowed("https://moontv.example.evil.com/", "https://moontv.example"))
        assertFalse(OriginCheck.isAllowed("http://moontv.example/", "https://moontv.example"))
        assertFalse(OriginCheck.isAllowed("http://192.168.68.104:4000/", "http://192.168.68.104:3000"))
        assertFalse(OriginCheck.isAllowed("not a url", "https://moontv.example"))
    }
}
