package org.capuchinhos.biblia.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
    fun unknownDurationIsZeroSeconds() {
        assertEquals(0.0, msToSeconds(-1L), 0.0)
        assertEquals(1.25, msToSeconds(1250L), 0.0)
    }

    @Test
    fun rejectsRatesThatWouldStopOrBreakThePlayer() {
        assertTrue(validRate(0.75))
        assertFalse(validRate(0.0))
        assertFalse(validRate(-1.0))
        assertFalse(validRate(Double.NaN))
    }

    // Blind test: after a call or an alarm, playback never came back.
    @Test
    fun aCallHoldsThePlayerAndItsEndResumesIt() {
        val loss = android.media.AudioManager.AUDIOFOCUS_LOSS
        val transient = android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
        val gain = android.media.AudioManager.AUDIOFOCUS_GAIN
        assertEquals(FocusAction.Hold, focusAction(transient, playing = true, held = false))
        // A navigation prompt: speech isn't auto-ducked, so it holds like a call (review).
        val duck = android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
        assertEquals(FocusAction.Hold, focusAction(duck, playing = true, held = false))
        assertEquals(FocusAction.None, focusAction(duck, playing = false, held = false))
        assertEquals(FocusAction.Resume, focusAction(gain, playing = false, held = true))
        // Paused by the reader: a call doesn't hold it, nor its end start it.
        assertEquals(FocusAction.None, focusAction(transient, playing = false, held = false))
        assertEquals(FocusAction.None, focusAction(gain, playing = false, held = false))
        assertEquals(FocusAction.Stop, focusAction(loss, playing = true, held = false))
    }

    @Test
    fun sleepDelayConvertsSecondsToMillisAndNullCancels() {
        assertEquals(null, sleepDelayMs(null))
        assertEquals(null, sleepDelayMs(Double.NaN))
        assertEquals(null, sleepDelayMs(-1.0))
        assertEquals(900_000L, sleepDelayMs(900.0))
    }

    // Review: ▶ through swap() played with no headphone listener; every way in now asks, once.
    @Test
    fun aRegistrationRegistersOnceAndUnregistersOnlyWhatItRegistered() {
        var on = 0
        var off = 0
        val r = Registration({ on++ }, { off++ })
        r.off()
        assertEquals(0, off)
        r.on()
        r.on()
        assertEquals(1, on)
        assertTrue(r.active)
        r.off()
        r.off()
        assertEquals(1, off)
        r.on()
        assertEquals(2, on)
    }
}
