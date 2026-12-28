package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The system media session's payload (native-contract/media.json) and what it maps to. */
class MediaStateTest {
    private fun fixture() = MediaState.from(
        JSONObject(javaClass.classLoader!!.getResource("media.json")!!.readText()),
    )

    @Test
    fun readsWhatTheWebSends() {
        val state = fixture()
        assertEquals("Génesis 2", state.title)
        assertEquals("+365 · Dia 3", state.artist)
        assertTrue(state.playing)
        assertEquals(12.0, state.position, 0.0)
        assertEquals(224.0, state.duration, 0.0)
        assertEquals(1.25, state.rate, 0.0)
    }

    // Owner: ⏮ ⏭ through a +365 day's parts on the lock screen.
    @Test
    fun readsWhetherItStepsThroughParts() {
        assertFalse(fixture().tracks)
        assertTrue(MediaState.from(org.json.JSONObject("""{"title":"t","tracks":true}""")).tracks)
    }

    @Test
    fun runsOnAtTheRateWhilePlayingAndStandsStillPaused() {
        assertEquals(1.25f, mediaSpeed(fixture()), 0f)
        assertEquals(0f, mediaSpeed(fixture().copy(playing = false)), 0f)
    }

    @Test
    fun keepsThePositionWithinTheKnownLength() {
        assertEquals(12_000L, mediaPositionMs(fixture()))
        assertEquals(224_000L, mediaPositionMs(fixture().copy(position = 300.0)))
        assertEquals(0L, mediaPositionMs(fixture().copy(position = -3.0)))
        // Length unknown: the position stands.
        assertEquals(300_000L, mediaPositionMs(fixture().copy(position = 300.0, duration = 0.0)))
    }

    @Test
    fun unknownLengthIsMinusOne() {
        assertEquals(224_000L, mediaDurationMs(fixture()))
        assertEquals(-1L, mediaDurationMs(fixture().copy(duration = 0.0)))
    }

    @Test
    fun skipsFifteenSecondsEitherWay() {
        assertEquals(15, mediaSkipSeconds(true))
        assertEquals(-15, mediaSkipSeconds(false))
    }

    // Owner: the voice broke up as the verses went by; the page's state each second was
    // republished whole, its full-size cover to the system UI and Bluetooth.
    @org.junit.Test
    fun republishesOnlyWhatTheSystemDoesntKnow() {
        val playing = MediaState("Génesis 1", "Bíblia Sagrada", playing = true, position = 10.0, duration = 300.0, rate = 1.0)
        // A second on, a second further: the system ran it on itself.
        org.junit.Assert.assertEquals(MediaChange.None, mediaChange(playing, 0, playing.copy(position = 11.0), 1000))
        // At 2×, two seconds a second.
        val fast = playing.copy(rate = 2.0)
        org.junit.Assert.assertEquals(MediaChange.None, mediaChange(fast, 0, fast.copy(position = 12.0), 1000))
        // A seek: only where it is.
        org.junit.Assert.assertEquals(MediaChange.Position, mediaChange(playing, 0, playing.copy(position = 40.0), 1000))
        // Paused, it stays put; a step while paused is a jump.
        val paused = playing.copy(playing = false)
        org.junit.Assert.assertEquals(MediaChange.None, mediaChange(paused, 0, paused, 5000))
        org.junit.Assert.assertEquals(MediaChange.Position, mediaChange(paused, 0, paused.copy(position = 25.0), 1000))
        // What it shows: all of it again.
        org.junit.Assert.assertEquals(MediaChange.All, mediaChange(playing, 0, playing.copy(playing = false), 1000))
        org.junit.Assert.assertEquals(MediaChange.All, mediaChange(playing, 0, playing.copy(title = "Génesis 2"), 1000))
        org.junit.Assert.assertEquals(MediaChange.All, mediaChange(null, 0, playing, 0))
    }

    // Review: a plain chapter's card offers no ⏮ ⏭, so the keys are taken here.
    @Test
    fun aMediaKeyTurnsTheTrack() {
        assertEquals("media-previous", mediaKeyAction(android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS))
        assertEquals("media-next", mediaKeyAction(android.view.KeyEvent.KEYCODE_MEDIA_NEXT))
        assertEquals(null, mediaKeyAction(android.view.KeyEvent.KEYCODE_HEADSETHOOK))
    }
}
