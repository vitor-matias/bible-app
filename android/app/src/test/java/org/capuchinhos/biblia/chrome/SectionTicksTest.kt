package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** The scrubber's section ticks: what the web sends, where they fall, which numbers are drawn. */
class SectionTicksTest {
    private val base = """{"caption":"Génesis 1","length":100"""

    @Test
    fun readsTicks() {
        val podcast = PodcastState.from(JSONObject("""$base,"ticks":[{"verse":1,"at":0},{"verse":6,"at":12.5}]}"""))
        assertEquals(listOf(VerseMark(1, 0.0), VerseMark(6, 12.5)), podcast.ticks)
    }

    @Test
    fun withoutThemThereAreNone() {
        assertEquals(emptyList<VerseMark>(), PodcastState.from(JSONObject("$base}")).ticks)
    }

    private val ten = { _: Int -> 10f }

    @Test
    fun ticksFallAtTheirShareOfTheTravel() {
        val spots = tickSpots(listOf(VerseMark(1, 0.0), VerseMark(5, 25.0), VerseMark(9, 100.0)), 100.0, 200f, 4f, ten)
        assertEquals(listOf(0f, 50f, 200f), spots.map { it.x })
        assertEquals(listOf(1, 5, 9), spots.map { it.verse })
    }

    @Test
    fun aNumberTooCloseToTheLastDrawnIsSkippedButItsTickStays() {
        // 10 px wide + 4 gap: 13 px apart overlaps 14, so the second is skipped; the third (27 px) is clear of the first.
        val ticks = listOf(VerseMark(1, 0.0), VerseMark(2, 6.5), VerseMark(3, 13.5), VerseMark(4, 14.0))
        val spots = tickSpots(ticks, 100.0, 200f, 4f, ten)
        assertEquals(4, spots.size)
        assertEquals(listOf(true, false, true, false), spots.map { it.labelled })
    }

    @Test
    fun noLengthNoTicks() {
        assertEquals(emptyList<TickSpot>(), tickSpots(listOf(VerseMark(1, 0.0)), 0.0, 200f, 4f, ten))
    }
}
