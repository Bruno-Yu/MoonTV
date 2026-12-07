package com.moontv.android.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SeekPolicyTest {
    @Test
    fun singlePressMovesTenSeconds() {
        assertEquals(70_000L, SeekPolicy.target(60_000, 600_000, forward = true, repeatCount = 0))
        assertEquals(50_000L, SeekPolicy.target(60_000, 600_000, forward = false, repeatCount = 0))
    }

    @Test
    fun holdingSpeedsUp() {
        assertEquals(10_000L, SeekPolicy.stepMs(3))
        assertEquals(30_000L, SeekPolicy.stepMs(15))
        assertEquals(60_000L, SeekPolicy.stepMs(45))
    }

    @Test
    fun keyRepeatsAreThrottled() {
        assertTrue(SeekPolicy.shouldStep(0))
        assertFalse(SeekPolicy.shouldStep(1))
        assertFalse(SeekPolicy.shouldStep(2))
        assertTrue(SeekPolicy.shouldStep(3))
    }

    @Test
    fun staysInsideTheVideo() {
        assertEquals(0L, SeekPolicy.target(4_000, 600_000, forward = false, repeatCount = 0))
        assertEquals(599_000L, SeekPolicy.target(595_000, 600_000, forward = true, repeatCount = 0))
        // Unknown duration: no upper clamp.
        assertEquals(20_000L, SeekPolicy.target(10_000, -1, forward = true, repeatCount = 0))
    }

    @Test
    fun resumeAtTheVeryEndBacksOffLikeTheWebPlayer() {
        assertEquals(0L, SeekPolicy.resumeTarget(0, 600_000))
        assertEquals(125_000L, SeekPolicy.resumeTarget(125_000, 600_000))
        assertEquals(595_000L, SeekPolicy.resumeTarget(599_000, 600_000))
        assertEquals(125_000L, SeekPolicy.resumeTarget(125_000, -1))
    }
}
