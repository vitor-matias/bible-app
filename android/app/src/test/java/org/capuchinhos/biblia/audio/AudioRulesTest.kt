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
    fun theSleepTimerCountsWhileItPlaysEvenWhenNotToldTo() {
        assertEquals(true, sleepCounts(wantPlay = false, playing = true))
        assertEquals(true, sleepCounts(wantPlay = true, playing = false))
        assertEquals(false, sleepCounts(wantPlay = false, playing = false))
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

    // Playtest: the timer counted through a pause (15 → 4 min in 14).
    @Test
    fun sleepCountdownWaitsWhilePaused() {
        var t = 0L
        val clock = SleepCountdown { t }
        clock.set(900_000, counting = true)
        t += 300_000
        clock.stop()
        t += 14 * 60_000
        assertEquals(600_000L, clock.start())
        assertEquals(null, clock.start())
        t += 10_000
        clock.stop()
        assertEquals(590_000L, clock.start())
        clock.clear()
        assertEquals(null, clock.start())
    }

    @Test
    fun sleepCountdownSetWhilePausedStartsWithPlay() {
        var t = 0L
        val clock = SleepCountdown { t }
        clock.set(60_000, counting = false)
        t += 1_000_000
        clock.stop()
        assertEquals(60_000L, clock.start())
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

class FailureRulesTest {
    // Playtest: offline, the next part's stream failed and the whole media session went.
    @Test
    fun aPartReachedOrLoadedKeepsTheSessionAndAFirstLoadEndsIt() {
        assertEquals(FailureAction.Hold, failureAction(isCur = false, isStandby = true, switching = true, kept = false))
        assertEquals(FailureAction.Hold, failureAction(isCur = true, isStandby = false, switching = false, kept = true))
        assertEquals(FailureAction.Fail, failureAction(isCur = true, isStandby = false, switching = false, kept = false))
        assertEquals(FailureAction.DropStandby, failureAction(isCur = false, isStandby = true, switching = false, kept = false))
        assertEquals(FailureAction.Ignore, failureAction(isCur = false, isStandby = false, switching = true, kept = true))
    }

    @Test
    fun aHeldPartLoadsAgainOnlyWhenTheNetworkComesBack() {
        val watch = ReturnWatch()
        assertFalse(watch.update(online = true)) // on already: nothing was lost
        assertFalse(watch.update(online = false))
        assertTrue(watch.update(online = true))
        assertFalse(watch.update(online = true)) // once
    }

    // Review: a failed load after a seek left seeking/jumping set, so ▶ did nothing once the network was back.
    @Test
    fun aHeldPartDropsItsSeekAndItsJump() {
        assertEquals(false to false, afterHold(isCur = true, seeking = true, jumping = true))
        // A standby slot's hold doesn't end the current part's jump.
        assertEquals(false to true, afterHold(isCur = false, seeking = true, jumping = true))
        assertEquals(false to false, afterHold(isCur = true, seeking = false, jumping = false))
    }

    // Review: paused and sought to the end, the next chapter started by itself.
    @Test
    fun aPausedPartSoughtToItsEndStaysPaused() {
        assertFalse(movesOnAtEnd(wantPlay = false, playWhenReady = false))
        assertTrue(movesOnAtEnd(wantPlay = false, playWhenReady = true)) // ran out while playing
        assertTrue(movesOnAtEnd(wantPlay = true, playWhenReady = false)) // told to, waiting on it
    }
}
