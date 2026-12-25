package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cards' layout decisions, with a fake measurer: every character is half the font size wide. */
class CoverLayoutTest {
    private val m = Measurer { s, _, size -> s.length * size * 0.5f }

    private fun chapter(book: String, n: Int, alt: String? = null) =
        chapterRuns(CoverArtSpec.Chapter("wisdom", book, n, alt), m)

    @Test
    fun titleTakesTheFirstSizeThatFits() {
        assertEquals(120f, fitTitle("Génesis", m).size, 0f) // 7 * 60 = 420
        assertEquals(84f, fitTitle("a".repeat(15), m).size, 0f) // 15 * 42 = 630; at 96 it is 720
        assertEquals(76f, fitTitle("a".repeat(16), m).size, 0f)
    }

    @Test
    fun longTitleBreaksKeepingNumbersGlued() {
        val t = fitTitle("Cântico dos Cânticos 2 e mais palavras ainda", m)
        assertEquals(2, t.lines.size)
        assertTrue(t.lines.all { it.length * t.size * 0.5f <= 635f })
        assertEquals(listOf("1 Crónicas", "Salmo 116 (114-115)"), glue("1 Crónicas") + glue("Salmo 116 (114-115)"))
        assertEquals(listOf("Cântico", "dos", "Cânticos 2"), glue("Cântico dos Cânticos 2"))
    }

    @Test
    fun oneUnbreakableUnitIsScaledDown() {
        val t = fitTitle("x".repeat(60), m) // 60 * 30 = 1800 at 60
        assertEquals(1, t.lines.size)
        assertEquals(21f, t.size, 0f) // floor(60 * 635 / 1800)
    }

    @Test
    fun numeralIsCentredOnTheBookThreeFiguresSmaller() {
        val n = chapter("Salmo", 19).first { it.text == "19" }
        assertEquals(460f, n.size, 0f)
        assertEquals(MARK_Y, n.baseline - CAP * n.size / 2, 0.01f)
        assertEquals(385f, chapter("Salmo", 119).first { it.text == "119" }.size, 0f)
    }

    @Test
    fun bookSitsOverItsNumberTwoLinesClearOfTheSpeakers() {
        assertEquals(318f, chapter("Génesis", 15).first().baseline, 0f)
        val lines = chapter("Evangelho segundo São Marcos", 6).filter { it.face == Face.Italic }
        assertEquals(listOf("Evangelho segundo", "São Marcos"), lines.map { it.text })
        assertEquals(318f, lines.last().baseline, 0f)
        // Two lines of speakers end by 150.
        assertTrue(lines.first().baseline - CAP * lines.first().size > 150f)
    }

    @Test
    fun liturgicalNumberSitsBetweenTheNumberAndTheBibleName() {
        val runs = chapter("Salmo", 147, "146-147")
        val number = runs.first { it.text == "147" }
        val liturgical = runs.first { it.text == "(146-147)" }
        val name = runs.first { it.text == "Bíblia Sagrada" }
        assertTrue(liturgical.baseline - CAP * liturgical.size > number.baseline)
        assertTrue(name.baseline - CAP * name.size > liturgical.baseline)
        assertEquals(3, chapter("Génesis", 1).size)
    }

    private fun plan(title: String, sub: String? = null, day: Int? = 15, stage: String = "reading") =
        planRuns(CoverArtSpec.Plan(day, stage, title, sub), m)

    // Owner: «…um dia de cada…» lacked only «vez.»: a little smaller, whole on its one line, before it's cut.
    @Test
    fun aTaglineShrinksALittleBeforeItIsCut() {
        val narrow = Measurer { s, face, size -> s.length * size * (if (face == Face.Italic) 0.45f else 0.5f) }
        val runs = planRuns(
            CoverArtSpec.Plan(0, "intro", "Introdução à Criação do Mundo", "A Bíblia inteira, um dia de cada vez."), narrow,
        )
        assertEquals(2, runs.count { it.face == Face.Bold })
        val tagline = runs.filter { it.face == Face.Italic && !it.text.startsWith("Dia ") }
        assertEquals(listOf("A Bíblia inteira, um dia de cada vez."), tagline.map { it.text })
        assertEquals(36f, tagline.single().size, 0f)
    }

    @Test
    fun planReadingStacksUpFrom914AndDayHeadsTheCard() {
        val runs = plan("Génesis 30", "2.ª de 3 leituras")
        val day = runs.first()
        assertEquals("Dia 15", day.text)
        assertEquals(Face.Italic, day.face)
        assertEquals(318f, day.baseline, 0f)
        val sub = runs.first { it.face == Face.Italic && !it.text.startsWith("Dia ") }
        assertEquals(914f, sub.baseline, 0f)
        assertEquals(46f, sub.size, 0f)
        val title = runs.first { it.face == Face.Bold }
        assertEquals(64f, title.size, 0f)
        assertEquals(914f - 1.2f * 46f - 8f, title.baseline, 0.01f)
    }

    @Test
    fun noDayNoDiaAndNoSubtitleTitleSitsOn914() {
        val runs = plan("Génesis 30", null, day = null)
        assertEquals(1, runs.size)
        assertEquals(914f, runs[0].baseline, 0f)
    }

    @Test
    fun introTaglineBreaksAfterTheComma() {
        val runs = plan("Introdução", "A Bíblia inteira, um dia de cada vez.", stage = "intro")
        val lines = runs.filter { it.face == Face.Italic && !it.text.startsWith("Dia ") }.map { it.text }
        assertEquals(listOf("um dia de cada vez.", "A Bíblia inteira,"), lines) // stacked upwards
    }

    @Test
    fun threeLinesCapAndShrinkAndEllipsize() {
        val runs = plan("Reflexão", "Gafanhotos trevas morte dos primogénitos com um tema ainda mais longo do que cabe aqui")
        val subs = runs.filter { it.face == Face.Italic && !it.text.startsWith("Dia ") }
        assertEquals(2, subs.size)
        assertEquals(40f, subs[0].size, 0f)
        assertTrue(subs.first().text.endsWith("…"))
        assertTrue(runs.first { it.face == Face.Bold }.size <= 50f)
    }

    @Test
    fun twoLineTitleThenSubtitleIsCutToOneLine() {
        val runs = plan("Cântico dos Cânticos 2 mais", "3.ª de 3 leituras que é longa demais para uma só linha", day = null)
        assertEquals(2, runs.count { it.face == Face.Bold })
        assertEquals(1, runs.count { it.face == Face.Italic })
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

    private val padre = CoverSpeaker("Padre João Moita", "moita", "Reflexão de")

    @Test
    fun speakerLabelShortensPadreAndAddsHandleAndCredit() {
        assertEquals("Reflexão de Pe. João Moita @moita", padre.label)
        assertEquals("Ana", CoverSpeaker("Ana").label)
    }

    @Test
    fun speakersAreParsedWithTheCreditOnTheFirstOnly() {
        val c = CoverArtSpec.from(
            JSONObject(
                """{"kind":"chapter","colourway":"wisdom","book":"Salmo","chapter":1,"credit":"Leitura por",
                "speakers":[{"name":"Ana","instagram":"ana"},{"name":""},{"name":"Rui"}]}""",
            ),
        ) as CoverArtSpec.Chapter
        assertEquals(listOf(CoverSpeaker("Ana", "ana", "Leitura por"), CoverSpeaker("Rui")), c.speakers)
        val p = CoverArtSpec.from(JSONObject("""{"kind":"plan","title":"T","speakers":[{"name":"Ana"}]}""")) as CoverArtSpec.Plan
        assertEquals(listOf(CoverSpeaker("Ana")), p.speakers)
    }

    @Test
    fun speakersLayoutFitsOneLineThenTwoThenCuts() {
        val a = CoverSpeaker("a".repeat(10))
        val b = CoverSpeaker("b".repeat(10))
        assertEquals(null, speakersLayout(emptyList(), 820f, m))
        // 23 chars * 19 = 437 at 38.
        assertEquals(38f, speakersLayout(listOf(a, b), 820f, m)!!.size, 0f)
        // One line needs 23 * size/2; at 200 wide even 28 fails (322), two lines of 10 fit at 38 (190).
        val two = speakersLayout(listOf(a, b), 200f, m)!!
        assertEquals(listOf(a.label, b.label), two.lines)
        assertEquals(38f, two.size, 0f)
        // Too narrow for two lines: 28, each cut with an ellipsis.
        val cut = speakersLayout(listOf(a, b), 100f, m)!!
        assertEquals(28f, cut.size, 0f)
        assertTrue(cut.lines.all { it.endsWith("…") && it.length * 14f <= 100f + 14f })
        val lone = speakersLayout(listOf(CoverSpeaker("x".repeat(40))), 100f, m)!!
        assertEquals(1, lone.lines.size)
    }

    @Test
    fun speakerRunsCentreTheBlockOnTheGivenY() {
        val one = speakerRuns(listOf(CoverSpeaker("Ana")), 90f, 532f, 820f, m).single()
        assertEquals(532f + CAP * 38f / 2, one.baseline, 0.01f)
        assertEquals(Face.Regular, one.face)
        val two = speakerRuns(listOf(CoverSpeaker("a".repeat(10)), CoverSpeaker("b".repeat(10))), 285f, 160f, 200f, m)
        assertEquals(2, two.size)
        assertEquals(1.3f * 38f, two[1].baseline - two[0].baseline, 0.01f)
        assertEquals(160f + CAP * 38f / 2, (two[0].baseline + two[1].baseline) / 2, 0.01f)
    }

    @Test
    fun cardsRunsIncludeTheSpeakersOnlyWhenThereAreSome() {
        val ana = listOf(CoverSpeaker("Ana"))
        assertEquals(
            chapter("Salmo", 1).size + 1,
            chapterRuns(CoverArtSpec.Chapter("wisdom", "Salmo", 1, null, ana), m).size,
        )
        assertEquals(
            planRuns(CoverArtSpec.Plan(1, "reading", "T", null), m).size + 1,
            planRuns(CoverArtSpec.Plan(1, "reading", "T", null, ana), m).size,
        )
    }
}
