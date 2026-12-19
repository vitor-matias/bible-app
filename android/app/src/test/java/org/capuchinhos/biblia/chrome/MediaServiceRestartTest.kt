package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When the media session starts its foreground service. */
class MediaServiceRestartTest {
    @Test
    fun startsItOnceWhileItLives() {
        assertTrue(mustStartMediaService(started = false, alive = false))
        assertFalse(mustStartMediaService(started = true, alive = true))
    }

    @Test
    fun startsItAgainOnceTheSystemStoppedIt() {
        // Paused about 11 minutes off screen: started once, gone since.
        assertTrue(mustStartMediaService(started = true, alive = false))
    }
}
