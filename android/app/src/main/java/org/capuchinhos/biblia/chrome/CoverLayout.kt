package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** What the web says a card shows (CoverArt in cover-art.ts); as cover-art-canvas.ts draws it on the web. */
sealed interface CoverArtSpec {
    data class Chapter(
        val colourway: String,
        val book: String,
        val chapter: Int,
        val liturgical: String?,
        val speakers: List<CoverSpeaker> = emptyList(),
    ) : CoverArtSpec

    data class Plan(
        val day: Int?,
        val stage: String,
        val title: String,
        val subtitle: String?,
        val speakers: List<CoverSpeaker> = emptyList(),
    ) : CoverArtSpec

    companion object {
        /** Null (no artwork) for a missing or unreadable object. */
        fun from(json: JSONObject?): CoverArtSpec? {
            json ?: return null
            fun str(key: String) = json.optString(key).takeIf { it.isNotEmpty() && !json.isNull(key) }
            val speakers = speakersFrom(json.optJSONArray("speakers"), str("credit"))
            return when (json.optString("kind")) {
                "chapter" -> {
                    val colourway = str("colourway")?.takeIf { it in COLOURWAYS } ?: return null
                    val book = str("book") ?: return null
                    if (!json.has("chapter")) return null
                    Chapter(colourway, book, json.optInt("chapter"), str("liturgical"), speakers)
                }
                "plan" -> Plan(
                    day = if (json.has("day") && !json.isNull("day")) json.optInt("day") else null,
                    stage = str("stage") ?: "reading",
                    title = str("title") ?: return null,
                    subtitle = str("subtitle"),
                    speakers = speakers,
                )
                else -> null
            }
        }
    }
}

/** Who speaks in an episode; [instagram] is the handle without the "@", [credit] what they do («Leitura por»). */
data class CoverSpeaker(val name: String, val instagram: String? = null, val credit: String? = null) {
    /** «Reflexão de Pe. João Moita @handle»: «Padre» short, the handle only when there is one. */
    val label: String
        get() {
            val short = if (name.startsWith("Padre ")) "Pe. " + name.removePrefix("Padre ") else name
            val named = instagram?.let { "$short @$it" } ?: short
            return credit?.let { "$it $named" } ?: named
        }
}

/** The bridge's speakers: entries without a name are dropped; the credit goes to the first. */
internal fun speakersFrom(array: org.json.JSONArray?, credit: String?): List<CoverSpeaker> {
    val list = (0 until (array?.length() ?: 0)).mapNotNull { i ->
        val e = array?.optJSONObject(i) ?: return@mapNotNull null
        val name = e.optString("name").takeIf { it.isNotEmpty() && !e.isNull("name") } ?: return@mapNotNull null
        CoverSpeaker(name, e.optString("instagram").takeIf { it.isNotEmpty() && !e.isNull("instagram") })
    }
    return if (list.isEmpty() || credit == null) list else listOf(list[0].copy(credit = credit)) + list.drop(1)
}

/** Satoshi, with PT Serif for the italic and a chapter's [Figures]. */
enum class Face { Bold, Regular, Italic, Figures }

/** Width of [text] in [face] at [size] (card units); the device's Paint, or a fake in tests. */
fun interface Measurer {
    fun width(text: String, face: Face, size: Float): Float
}

/** One line of text to draw: [spacing] is letter-spacing in em. */
data class TextRun(
    val text: String,
    val face: Face,
    val size: Float,
    val x: Float,
    val baseline: Float,
    val spacing: Float = 0f,
)

internal const val CAP = 0.7f
private const val BOOK_W = 635f
private const val PLAN_X = 285f
private const val PLAN_W = 625f

/** A part's flat colour and the light at its foot. */
internal class Colours(val base: Int, val light: Int)

/** One colour per part of the Bible: none the podcast's royal blue. */
internal val PALETTES: Map<String, Colours> = mapOf(
    "pentateuch" to Colours(0xFFA03A17.toInt(), 0xFFFFB36B.toInt()),
    "historical" to Colours(0xFF456117.toInt(), 0xFFD6E08A.toInt()),
    "wisdom" to Colours(0xFF7F5400.toInt(), 0xFFFFD766.toInt()),
    "prophets" to Colours(0xFF9B1B3C.toInt(), 0xFFFF9C8A.toInt()),
    "gospels" to Colours(0xFF085D85.toInt(), 0xFFBFE9EE.toInt()),
    "letters" to Colours(0xFF0B6B5E.toInt(), 0xFF9BE3C0.toInt()),
    "apocalypse" to Colours(0xFF5E2C91.toInt(), 0xFFF0A3D6.toInt()),
)

val COLOURWAYS: Set<String> = PALETTES.keys

/** Where the +365 logo's star is, and a chapter's book. */
internal const val MARK_X = 140.5f
internal const val MARK_Y = 556.6f

/** "Salmo 19 (18)", "1 Crónicas": a number or a bracket sticks to the word before; a leading number to the word after. */
internal fun glue(text: String): List<String> {
    val out = ArrayList<String>()
    for (w in text.trim().split(Regex("\\s+"))) {
        val last = out.lastOrNull()
        if (last != null && (w[0].isDigit() || w[0] == '(' || last.all { it.isDigit() })) {
            out[out.size - 1] = "$last $w"
        } else {
            out.add(w)
        }
    }
    return out
}

internal class Title(val size: Float, val lines: List<String>)

/** The break of [text] in two lines that gives the narrowest widest line, or null (one unit). */
private fun bestBreak(units: List<String>, face: Face, size: Float, m: Measurer): Pair<Float, List<String>>? {
    var best: Pair<Float, List<String>>? = null
    for (i in 1 until units.size) {
        val a = units.subList(0, i).joinToString(" ")
        val b = units.subList(i, units.size).joinToString(" ")
        val w = max(m.width(a, face, size), m.width(b, face, size))
        if (best == null || w < best.first) best = w to listOf(a, b)
    }
    return best
}

/** A chapter's book: one line as «Dia 15» is set, or two that clear the speakers. */
internal fun fitTitle(text: String, m: Measurer): Title {
    for (size in listOf(120f, 108f, 96f, 84f)) if (m.width(text, Face.Italic, size) <= BOOK_W) return Title(size, listOf(text))
    val units = glue(text)
    for (size in listOf(84f, 76f, 68f, 60f)) {
        val best = bestBreak(units, Face.Italic, size, m)
        if (best != null && best.first <= BOOK_W) return Title(size, best.second)
    }
    for (size in listOf(76f, 68f, 60f)) if (m.width(text, Face.Italic, size) <= BOOK_W) return Title(size, listOf(text))
    val i = (units.size + 1) / 2
    val lines = if (units.size > 1) listOf(units.take(i).joinToString(" "), units.drop(i).joinToString(" ")) else listOf(text)
    val w = lines.maxOf { m.width(it, Face.Italic, 60f) }
    return Title(floor(60f * min(1f, BOOK_W / w)), lines)
}

/** As tall as the +365 logo's figures; three only as wide as the logo. */
internal fun numeralSize(chapter: String) = if (chapter.length >= 3) 385f else 460f

/** The book over its number, as «Dia 15» is over the +365. */
internal fun chapterRuns(spec: CoverArtSpec.Chapter, m: Measurer): List<TextRun> {
    val out = ArrayList<TextRun>()
    val t = fitTitle(spec.book, m)
    t.lines.forEachIndexed { i, line ->
        out.add(TextRun(line, Face.Italic, t.size, PLAN_X, 318f - (t.lines.size - 1 - i) * 1.05f * t.size))
    }
    val n = spec.chapter.toString()
    val size = numeralSize(n)
    out.add(TextRun(n, Face.Figures, size, 270f, MARK_Y + CAP * size / 2))
    spec.liturgical?.let { out.add(TextRun("($it)", Face.Italic, 72f, PLAN_X, 806f)) }
    out.add(TextRun("Bíblia Sagrada", Face.Bold, 52f, PLAN_X, 914f, spacing = -1f / 52f))
    // Over the book, whose two lines start at 170.
    out += speakerRuns(spec.speakers, PLAN_X, 110f, BOOK_W, m)
    return out
}

/** Greedy wrap at [maxW]; a newline is a hard break. */
internal fun wrap(text: String, face: Face, size: Float, maxW: Float, m: Measurer): List<String> =
    text.split('\n').flatMap { part ->
        val lines = ArrayList<String>()
        var cur = ""
        for (w in part.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }) {
            val t = if (cur.isEmpty()) w else "$cur $w"
            if (cur.isNotEmpty() && m.width(t, face, size) > maxW) {
                lines.add(cur)
                cur = w
            } else {
                cur = t
            }
        }
        if (cur.isNotEmpty()) lines.add(cur)
        lines
    }

/** At most [max] lines: the last cut at a word and ended with `…`. */
internal fun ellipsize(lines: List<String>, max: Int, face: Face, size: Float, maxW: Float, m: Measurer): List<String> {
    if (lines.size <= max) return lines
    if (max <= 0) return emptyList()
    val out = lines.take(max).toMutableList()
    var last = out[max - 1]
    while (last.contains(' ') && m.width("$last…", face, size) > maxW) last = last.replace(Regex("\\s+\\S+$"), "")
    out[max - 1] = last.replace(Regex("[,;:.]$"), "") + "…"
    return out
}

/** SPEC §3.1: «DIA n» and the reading stacked up from baseline 914. */
internal fun planRuns(spec: CoverArtSpec.Plan, m: Measurer): List<TextRun> {
    val out = ArrayList<TextRun>()
    // «Dia 365» in the italic, as the website heads each day.
    spec.day?.let { out.add(TextRun("Dia $it", Face.Italic, 120f, PLAN_X, 318f)) }
    val title = spec.title
    var tSize = 0f
    var tLines: List<String>? = null
    for (size in listOf(64f, 58f, 52f)) if (m.width(title, Face.Bold, size) <= PLAN_W) {
        tSize = size
        tLines = listOf(title)
        break
    }
    if (tLines == null) {
        val best = bestBreak(glue(title), Face.Bold, 52f, m)
        if (best != null && best.first <= PLAN_W) {
            tSize = 52f
            tLines = best.second
        } else {
            tSize = floor(52f * min(1f, PLAN_W / m.width(title, Face.Bold, 52f)))
            tLines = listOf(title)
        }
    }
    // The tagline of an introduction breaks after its comma.
    val sub = spec.subtitle?.let { if (spec.stage == "intro" && '\n' !in it) it.replaceFirst(", ", ",\n") else it }
    var sSize = 46f
    var subs = sub?.let { wrap(it, Face.Italic, sSize, PLAN_W, m) } ?: emptyList()
    if (subs.size + tLines.size > 2 && sub != null) {
        tSize = min(tSize, 50f)
        val allowed = 3 - tLines.size
        // A little smaller before cut: «…um dia de cada…» lacked only «vez.» (owner). One line left,
        // the tagline whole on it, not broken at its comma.
        val whole = sub.replace("\n", " ")
        val fit = listOf(40f, 38f, 36f, 34f).firstNotNullOfOrNull { size ->
            val lines = wrap(sub, Face.Italic, size, PLAN_W, m)
            when {
                lines.size <= allowed -> size to lines
                allowed == 1 && m.width(whole, Face.Italic, size) <= PLAN_W -> size to listOf(whole)
                else -> null
            }
        }
        if (fit != null) {
            sSize = fit.first
            subs = fit.second
        } else {
            sSize = 40f
            subs = ellipsize(wrap(sub, Face.Italic, sSize, PLAN_W, m), allowed, Face.Italic, sSize, PLAN_W, m)
        }
    }
    var y = 914f
    for (l in subs.asReversed()) {
        out.add(TextRun(l, Face.Italic, sSize, PLAN_X, y))
        y -= 1.2f * sSize
    }
    if (subs.isNotEmpty()) y -= 8f
    for (l in tLines.asReversed()) {
        // Set tight, as the website's headings; measured without, so it always fits.
        out.add(TextRun(l, Face.Bold, tSize, PLAN_X, y, spacing = -0.02f))
        y -= 1.12f * tSize
    }
    // Over «Dia».
    out += speakerRuns(spec.speakers, PLAN_X, 150f, PLAN_W + 10f, m)
    return out
}

private val SPEAKER_SIZES = listOf(38f, 36f, 34f, 32f, 30f, 28f)

/**
 * The speakers' line(s): "Name @handle · Name" on one line at the largest size that fits [width]; else two
 * lines (split where the wider is narrowest) at the largest size they fit; else the smallest size, each line
 * cut with "…". A lone speaker is one line, cut.
 */
internal fun speakersLayout(speakers: List<CoverSpeaker>, width: Float, m: Measurer): Title? {
    val labels = speakers.map { it.label }
    if (labels.isEmpty()) return null
    fun w(t: String, size: Float) = m.width(t, Face.Regular, size)
    val one = labels.joinToString(" · ")
    SPEAKER_SIZES.firstOrNull { w(one, it) <= width }?.let { return Title(it, listOf(one)) }
    val small = SPEAKER_SIZES.last()
    fun cut(t: String): String {
        if (w(t, small) <= width) return t
        var s = t
        while (s.length > 1 && w("$s…", small) > width) s = s.dropLast(1)
        return s.trimEnd() + "…"
    }
    if (labels.size == 1) return Title(small, listOf(cut(one)))
    fun split(size: Float) = (1 until labels.size)
        .map { listOf(labels.take(it).joinToString(" · "), labels.drop(it).joinToString(" · ")) }
        .minBy { l -> l.maxOf { w(it, size) } }
    SPEAKER_SIZES.firstOrNull { s -> split(s).maxOf { w(it, s) } <= width }?.let { return Title(it, split(it)) }
    return Title(small, split(small).map(::cut))
}

/** The speakers left-aligned at [x], the block of lines centred on y [centre]. */
internal fun speakerRuns(speakers: List<CoverSpeaker>, x: Float, centre: Float, width: Float, m: Measurer): List<TextRun> {
    val fit = speakersLayout(speakers, width, m) ?: return emptyList()
    val step = 1.3f * fit.size
    val top = centre - (fit.lines.size - 1) * step / 2 + CAP * fit.size / 2
    return fit.lines.mapIndexed { i, l -> TextRun(l, Face.Regular, fit.size, x, top + i * step) }
}
