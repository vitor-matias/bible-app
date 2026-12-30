package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Test

/** An onboarding page cut above the dots at large text fades, to say there is more. */
class FootFadeTest {
    @Test
    fun aPageWithMoreBelowFadesAndOneAtItsEndDoesNot() {
        assertEquals(96f, footFade(scrollLeft = 500, full = 96f))
        assertEquals(40f, footFade(scrollLeft = 40, full = 96f))
        assertEquals(0f, footFade(scrollLeft = 0, full = 96f))
    }
}
