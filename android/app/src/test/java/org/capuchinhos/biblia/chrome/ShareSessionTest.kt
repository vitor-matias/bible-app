package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** One share sheet at a time: a second tap must not take over the first. */
class ShareSessionTest {
    private val share = ShareSession()

    @Test
    fun refusesASecondSheetWhileOneIsOpen() {
        assertTrue(share.begin())
        assertFalse(share.begin())
    }

    @Test
    fun aRefusedSecondSheetDoesNotWipeTheFirstChoice() {
        share.begin()
        share.choose()
        share.begin()
        assertTrue(share.end())
    }

    @Test
    fun allowsANewSheetOnceTheLastClosed() {
        share.begin()
        share.end()
        assertTrue(share.begin())
    }

    @Test
    fun reportsWhetherAnAppWasChosen() {
        share.begin()
        assertFalse(share.end())
        share.begin()
        share.choose()
        assertTrue(share.end())
    }

    @Test
    fun aChoiceDoesNotOutliveItsSheet() {
        share.begin()
        share.choose()
        share.end()
        share.begin()
        assertFalse(share.end())
    }

    @Test
    fun ignoresAChoiceWithNoSheetOpen() {
        share.choose()
        share.begin()
        assertFalse(share.end())
    }

    @Test
    fun sharesTheTextThenTheLink() {
        assertEquals("Dia 1.\nhttps://x/mais365", shareText("Dia 1.", "https://x/mais365", captioned = false))
    }

    // A picture's caption carries the link itself: not twice.
    @Test
    fun aPicturesCaptionIsTheTextAlone() {
        val text = "Há 30 dias seguidos que leio a Bíblia com o +365. https://x/mais365"
        assertEquals(text, shareText(text, "https://x/mais365", captioned = true))
    }
}
