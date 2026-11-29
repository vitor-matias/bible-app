package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a media button shows the hidden page, and when it is hidden again. */
class PageWakeTest {
    @Test
    fun showsTheHiddenPageForAButtonAndHidesItOnceTheWebAnswers() {
        val wake = PageWake()
        wake.stop()
        assertTrue(wake.press())
        assertTrue(wake.answered())
        // Hidden again: later updates leave it alone.
        assertFalse(wake.answered())
    }

    @Test
    fun leavesAPageOnScreenAlone() {
        val wake = PageWake()
        wake.start()
        assertFalse(wake.press())
        assertFalse(wake.answered())
    }

    @Test
    fun anUpdateWithNoButtonHidesNothing() {
        val wake = PageWake()
        wake.stop()
        assertFalse(wake.answered())
    }

    @Test
    fun theAppReopenedBeforeTheAnswerKeepsItsPageShown() {
        val wake = PageWake()
        wake.stop()
        assertTrue(wake.press())
        wake.start()
        assertFalse(wake.answered())
    }
}
