package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The page's colour behind the system bars comes back after a rotation. */
class SystemBarStripsTest {
    private val strips = Any()
    private val windowBackground = Any()

    @Test
    fun anotherBackgroundIsReplacedOnceThePaddingIsBack() {
        assertFalse(systemBarStripsLost(strips, windowBackground, padded = false))
        assertTrue(systemBarStripsLost(strips, windowBackground, padded = true))
    }

    @Test
    fun leavesTheStripsAndAPageUnderTheBarsAlone() {
        assertFalse(systemBarStripsLost(strips, strips, padded = true))
        assertFalse(systemBarStripsLost(null, windowBackground, padded = true))
    }
}
