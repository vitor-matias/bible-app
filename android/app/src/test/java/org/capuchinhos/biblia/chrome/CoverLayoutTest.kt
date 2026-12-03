package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** SPEC §2.1 decisions, with a fake measurer: every character is half the font size wide. */
class CoverLayoutTest {
    private val m = Measurer { s, _, size -> s.length * size * 0.5f }

    private fun chapter(book: String, n: Int, alt: String? = null) =
        chapterRuns(CoverArtSpec.Chapter("wisdom", book, n, alt), m)

    @Test
    fun titleTakesTheFirstSizeThatFits() {
        assertEquals(100f, fitTitle("Génesis", m).size, 0f) // 7 * 50 = 350
        assertEquals(84f, fitTitle("a".repeat(19), m).size, 0f) // 19 * 42 = 798; at 92 it is 874
        assertEquals(76f, fitTitle("a".repeat(21), m).size, 0f)
    }

    @Test
    fun longTitleBreaksKeepingNumbersGlued() {
        val t = fitTitle("Cântico dos Cânticos 2 e mais palavras ainda", m)
        assertEquals(2, t.lines.size)
        assertTrue(t.lines.all { it.length * t.size * 0.5f <= 820f })
        assertEquals(listOf("1 Crónicas", "Salmo 116 (114-115)"), glue("1 Crónicas") + glue("Salmo 116 (114-115)"))
        assertEquals(listOf("Cântico", "dos", "Cânticos 2"), glue("Cântico dos Cânticos 2"))
    }

    @Test
    fun oneUnbreakableUnitIsScaledDown() {
        val t = fitTitle("x".repeat(60), m) // 60 * 30 = 1800 at 60
        assertEquals(1, t.lines.size)
        assertEquals(27f, t.size, 0f) // floor(60 * 820 / 1800)
    }

    @Test
    fun numeralIs400OrThreeDigits330AtBaseline900() {
        val n = chapter("Salmo", 19).first { it.text == "19" }
        assertEquals(400f, n.size, 0f)
        assertEquals(80f, n.x, 0f)
        assertEquals(900f, n.baseline, 0f)
        assertEquals(330f, chapter("Salmo", 119).first { it.text == "119" }.size, 0f)
    }

    @Test
    fun titleBaselineIsCapBelow282() {
        val t = chapter("Génesis", 15).first()
        assertEquals(282f + 0.701f * 100f, t.baseline, 0.001f)
    }

    @Test
    fun liturgicalNumberShrinksToEndInsideTheMargin() {
        val short = chapter("Salmo", 19, "18").last()
        assertEquals(0.6f, short.alpha, 0f)
        assertEquals(112f, short.size, 0f)
        val long = chapter("Salmo", 147, "146-147").last()
        assertTrue(long.size < 112f)
        assertTrue(long.x + long.text.length * long.size * 0.5f <= 910f)
        assertEquals(1, chapter("Génesis", 1).count { it.baseline == 900f })
    }

    @Test
    fun readsWhatTheWebSendsOrNothing() {
        val c = CoverArtSpec.from(JSONObject("""{"kind":"chapter","colourway":"wisdom","book":"Salmo","chapter":19,"liturgical":"18"}"""))
        assertEquals(CoverArtSpec.Chapter("wisdom", "Salmo", 19, "18"), c)
        val p = CoverArtSpec.from(JSONObject("""{"kind":"plan","stage":"reflection","title":"Reflexão"}"""))
        assertEquals(CoverArtSpec.Plan(null, "reflection", "Reflexão", null), p)
        assertNull(CoverArtSpec.from(null))
        assertNull(CoverArtSpec.from(JSONObject("""{"kind":"chapter","colourway":"nope","book":"X","chapter":1}""")))
    }

    @Test
    fun mediaStateCarriesTheArt() {
        val s = MediaState.from(JSONObject("""{"title":"t","art":{"kind":"plan","title":"Génesis 30","day":3,"stage":"reading"}}"""))
        assertEquals(3, (s.art as CoverArtSpec.Plan).day)
        assertNull(MediaState.from(JSONObject("""{"title":"t"}""")).art)
    }
}
