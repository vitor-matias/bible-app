package org.capuchinhos.biblia.chrome

import androidx.lifecycle.Lifecycle
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The card stays composed behind the mini: its clock and its scrolling title redrew the screen there, unseen. */
class PodcastCardMovesTest {
    @Test
    fun onlyAnOpenCardOnScreenMoves() {
        assertTrue(podcastCardMoves(open = true, Lifecycle.State.RESUMED))
        assertTrue(podcastCardMoves(open = true, Lifecycle.State.STARTED))
        assertFalse(podcastCardMoves(open = false, Lifecycle.State.RESUMED))
        assertFalse(podcastCardMoves(open = true, Lifecycle.State.CREATED))
    }
}
