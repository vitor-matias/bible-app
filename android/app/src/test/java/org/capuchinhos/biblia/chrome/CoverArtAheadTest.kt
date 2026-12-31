package org.capuchinhos.biblia.chrome

import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue

class CoverArtAheadTest {
    private fun card(n: Int) = CoverArtSpec.Plan(n, "reading", "t$n", null)

    @Test fun currentAndNextOnly() {
        val arts = listOf(card(1), card(2), card(3), card(4))
        assertEquals(listOf(card(2), card(3)), artAhead(arts, 1))
    }

    @Test fun beforeAnySegmentStartsAtTheFirst() {
        assertEquals(listOf(card(1), card(2)), artAhead(listOf(card(1), card(2), card(3)), -1))
    }

    @Test fun repeatedCardsCountOnceAndGapsAreSkipped() {
        assertEquals(listOf(card(1), card(2)), artAhead(listOf(card(1), card(1), null, card(2), card(3)), 0))
    }

    @Test fun lastPartHasNoNext() {
        assertEquals(listOf(card(3)), artAhead(listOf(card(1), card(2), card(3)), 2))
        assertEquals(emptyList<CoverArtSpec>(), artAhead(listOf(card(1)), 5))
    }

    @Test fun lateArtOnlyForTheCardStillPlaying() {
        assertTrue(artStillCurrent(card(1), card(1)))
        assertFalse(artStillCurrent(card(2), card(1)))
        assertFalse(artStillCurrent(null, card(1)))
    }
}
