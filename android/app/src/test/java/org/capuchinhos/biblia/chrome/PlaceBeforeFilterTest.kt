package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The book list goes back to where it was once its filter is cleared. */
class PlaceBeforeFilterTest {
    private val place = PlaceBeforeFilter()

    @Test
    fun clearingTheFilterGoesBackToWhereItBegan() {
        assertNull(place.change("", "c", 24 to 12))
        assertNull(place.change("c", "cor", 0 to 0))
        assertEquals(24 to 12, place.change("cor", "", 1 to 0))
    }

    @Test
    fun eachFilterHasItsOwnPlace() {
        place.change("", "c", 24 to 0)
        place.change("c", "", 0 to 0)
        place.change("", "j", 60 to 0)
        assertEquals(60 to 0, place.change("j", "", 0 to 0))
        assertNull(place.change("", "", 3 to 0))
    }
}
