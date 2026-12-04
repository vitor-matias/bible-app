package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Seeking by verse: what the web sends, where a released scrubber lands, what the skip buttons say. */
class VerseSeekTest {
    private val base = """{"caption":"Génesis 1","playing":false,"canPlay":true,"loaded":true,"elapsed":0,"length":200}"""
    private fun parse(extra: String = "") =
        PodcastState.from(JSONObject(if (extra.isEmpty()) base else base.dropLast(1) + ",$extra}"))
    private val verses = listOf(VerseMark(1, 0.0), VerseMark(2, 10.5), VerseMark(3, 30.0))

    @Test
    fun readsSkipByAndVerses() {
        val podcast = parse(""""skipBy":"verse","verses":[{"verse":1,"at":2},{"verse":2,"at":10.5}]""")
        assertEquals("verse", podcast.skipBy)
        assertEquals(listOf(VerseMark(1, 2.0), VerseMark(2, 10.5)), podcast.verses)
    }

    @Test
    fun withoutThemItIsTimeAndNoVerses() {
        val podcast = parse()
        assertEquals("time", podcast.skipBy)
        assertEquals(emptyList<VerseMark>(), podcast.verses)
    }

    @Test
    fun snapsToTheVerseUnderTheThumb() {
        assertEquals(VerseMark(2, 10.5), verseAt(verses, 10.5))
        assertEquals(VerseMark(2, 10.5), verseAt(verses, 29.9))
        assertEquals(VerseMark(3, 30.0), verseAt(verses, 500.0))
        // Before the first start: the first verse.
        assertEquals(VerseMark(5, 4.0), verseAt(listOf(VerseMark(5, 4.0), VerseMark(6, 9.0)), 1.0))
        assertNull(verseAt(emptyList(), 3.0))
    }

    @Test
    fun skipsByVerseOnlyWithTheChoiceAndTheTimings() {
        val verse = parse(""""skipBy":"verse","verses":[{"verse":1,"at":0}]""")
        assertTrue(verse.skipsByVerse)
        assertEquals(SkipLook("v.", "Versículo anterior", "Versículo seguinte"), podcastSkipLook(verse))
        // A reflection has no timings: the buttons stay as 15 s.
        val bare = verse.copy(verses = emptyList())
        assertFalse(bare.skipsByVerse)
        assertEquals(SkipLook(null, "Recuar 15 segundos", "Avançar 15 segundos"), podcastSkipLook(bare))
        assertFalse(podcastSkipLook(verse.copy(skipBy = "time")).badge != null)
    }
}
