package org.capuchinhos.biblia.ascetic

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReadingTest {
    @Test
    fun `a chapter counts for its day only, and not for minutes`() {
        val reading = Reading(day = 10, seconds = 30, chapter = true)
        assertTrue(reading.on(10).fulfils(0))
        assertFalse(reading.on(10).fulfils(5))
        assertFalse(reading.on(11).fulfils(0))
    }

    @Test
    fun `minutes count for their day only, and not for a chapter`() {
        val reading = Reading(day = 10, seconds = 300)
        assertTrue(reading.on(10).fulfils(5))
        assertFalse(reading.on(10).fulfils(10))
        assertFalse(reading.on(10).fulfils(0))
        assertFalse(reading.on(11).fulfils(5))
    }
}
