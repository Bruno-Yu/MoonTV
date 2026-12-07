package com.moontv.android.tv

/**
 * D-pad seeking: one press moves 10 s; holding the key (repeatCount grows)
 * speeds up to 30 s and then 60 s per step. Key repeats arrive ~20 times a
 * second, so only every 3rd repeat moves the target.
 */
object SeekPolicy {
    const val BASE_STEP_MS = 10_000L
    private const val REPEAT_STRIDE = 3

    fun shouldStep(repeatCount: Int): Boolean =
        repeatCount == 0 || repeatCount % REPEAT_STRIDE == 0

    fun stepMs(repeatCount: Int): Long = when {
        repeatCount < 15 -> BASE_STEP_MS
        repeatCount < 45 -> 30_000L
        else -> 60_000L
    }

    /** Target position; durationMs <= 0 means unknown (no upper clamp). */
    fun target(positionMs: Long, durationMs: Long, forward: Boolean, repeatCount: Int): Long {
        val step = stepMs(repeatCount)
        val raw = if (forward) positionMs + step else positionMs - step
        val upper = if (durationMs > 0) (durationMs - 1_000L).coerceAtLeast(0L) else Long.MAX_VALUE
        return raw.coerceIn(0L, upper)
    }

    /**
     * Where to start after resume: like the web player, a saved position at
     * the very end restarts 5 s before the end instead of ending at once.
     */
    fun resumeTarget(resumeMs: Long, durationMs: Long): Long {
        if (resumeMs <= 0) return 0L
        if (durationMs > 0 && resumeMs >= durationMs - 2_000L) {
            return (durationMs - 5_000L).coerceAtLeast(0L)
        }
        return resumeMs
    }
}
