package org.capuchinhos.biblia

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The seasons scripts/build-splash-scenes.mjs works out, as the splash reads them. */
class SplashSeasonsTest {
    private val seasons = File("../../native-splash/seasons.json").readText()

    @Test
    fun knowsTheSeasons() {
        assertEquals(listOf("natal"), scenesInSeason(seasons, "2026-12-25"))
        assertEquals(listOf("paulo"), scenesInSeason(seasons, "2027-01-25"))
        // Good Friday, then Easter.
        assertEquals(listOf("getsemani", "calvario"), scenesInSeason(seasons, "2027-03-26"))
        assertEquals(listOf("pascoa", "emaus", "margem"), scenesInSeason(seasons, "2027-03-28"))
        assertEquals(emptyList<String>(), scenesInSeason(seasons, "2027-08-01"))
    }

    @Test
    fun theDrawingFillsEveryScreen() {
        assertEquals(6f, splashScale(1080f, 2424f), 0f)
        for ((width, height) in listOf(2424f to 1080f, 2520f to 1080f, 1080f to 2424f, 1200f to 1600f, 320f to 1366f)) {
            val scale = splashScale(width, height)
            assertTrue("$width x $height", 660 * scale >= width - 0.01f && 450 * scale >= height - 0.01f)
        }
    }
}
