package org.capuchinhos.biblia.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioRulesTest {
    @Test
    fun readyStateFollowsTheMediaElement() {
        assertEquals(0, audioReadyState(prepared = false, playing = false))
        assertEquals(1, audioReadyState(prepared = true, playing = false))
        assertEquals(4, audioReadyState(prepared = true, playing = true))
    }

    @Test
    fun pausedIsFalseFromThePlayAskedFor() {
        assertEquals(true, audioPaused(wantPlay = false, playing = false))
        assertEquals(false, audioPaused(wantPlay = true, playing = false))
        assertEquals(false, audioPaused(wantPlay = false, playing = true))
    }

    @Test
    fun rateIsAppliedOnlyWhilePlaying() {
        assertEquals(1.5f, speedToApply(playing = true, rate = 1.5f))
        assertNull(speedToApply(playing = false, rate = 1.5f))
    }

    @Test
    fun unknownDurationIsZeroSeconds() {
        assertEquals(0.0, msToSeconds(-1), 0.0)
        assertEquals(1.25, msToSeconds(1250), 0.0)
    }

    @Test
    fun rejectsRatesThatWouldStopOrBreakThePlayer() {
        assertTrue(validRate(0.75))
        assertFalse(validRate(0.0))
        assertFalse(validRate(-1.0))
        assertFalse(validRate(Double.NaN))
    }
}
