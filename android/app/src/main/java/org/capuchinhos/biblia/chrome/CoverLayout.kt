package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** What the web says a card shows (CoverArt in cover-art.ts); cover-art/SPEC.md says how it looks. */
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

enum class Face { Bold, Medium, Regular, Italic }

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
    val alpha: Float = 1f,
    val spacing: Float = 0f,
)

internal const val CAP = 0.701f
/** The podcast website's cream: the +365 cards' ink, and the dark chapter cards'. */
internal const val CREAM = 0xFFFFF4D4.toInt()
/** The chapter title's and numeral's letter-spacing, in em. */
private const val TRACKING = -0.015f
private const val MARGIN = 90f
private const val MAXW = 820f
private const val PLAN_X = 285f
private const val PLAN_W = 625f

internal class Colours(
    val stops: IntArray,
    val mid: Float,
    /** The light at the card's foot. */
    val foot: Int,
    val text: Int,
    val accent: Int,
    /** The dots, their glow and the icon's outline. */
    val dots: Int,
    val light: Boolean,
)

private fun deep(a: Long, b: Long, c: Long, foot: Long) =
    Colours(longArrayOf(a, b, c).map { it.toInt() }.toIntArray(), 0.42f, foot.toInt(), CREAM, 0xFFFBC23A.toInt(), CREAM, false)

private fun light(a: Long, b: Long, c: Long, foot: Long, text: Long, accent: Long) =
    Colours(longArrayOf(a, b, c).map { it.toInt() }.toIntArray(), 0.45f, foot.toInt(), text.toInt(), accent.toInt(), 0xFFFFFFFF.toInt(), true)

/** SPEC §2: one colourway per part of the Bible. */
internal val PALETTES: Map<String, Colours> = mapOf(
    "pentateuch" to deep(0xFF9E5435, 0xFF763A25, 0xFF431E10, 0xFFFFB777),
    "historical" to deep(0xFF4A7346, 0xFF2E5132, 0xFF152C1D, 0xFFCFE08F),
    "wisdom" to light(0xFFF8DC83, 0xFFEBBB48, 0xFFC98F23, 0xFFFFF4D4, 0xFF2A1A0A, 0xFF6B3413),
    "prophets" to deep(0xFF9A3B48, 0xFF6C2231, 0xFF380E19, 0xFFFFA08E),
    "gospels" to light(0xFFEAF3F9, 0xFFB4D0E3, 0xFF7FAACB, 0xFFFFF9E6, 0xFF15212C, 0xFF7A3A1E),
    "letters" to deep(0xFF2F7A7C, 0xFF1C575C, 0xFF0B3238, 0xFF9BE3C8),
    "apocalypse" to deep(0xFF7B4B88, 0xFF532D61, 0xFF2A1336, 0xFFF2AEDB),
)

val COLOURWAYS: Set<String> = PALETTES.keys

/** x, y, r, opacity: fixed, so every card has the same sky (SPEC §2). */
internal val DOTS = listOf(
    floatArrayOf(118f, 470f, 9f, .55f), floatArrayOf(300f, 232f, 6f, .45f), floatArrayOf(585f, 150f, 12f, .35f),
    floatArrayOf(905f, 392f, 8f, .60f), floatArrayOf(820f, 575f, 16f, .28f), floatArrayOf(668f, 742f, 7f, .50f),
    floatArrayOf(930f, 820f, 11f, .40f), floatArrayOf(505f, 935f, 6f, .45f), floatArrayOf(742f, 905f, 5f, .50f),
    floatArrayOf(395f, 610f, 5f, .35f),
)
/** The dot that glows softly, as the +365 logo's star. */
internal const val STAR = 3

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

/** SPEC §2.1: the book's title. */
internal fun fitTitle(text: String, m: Measurer): Title {
    for (size in listOf(100f, 92f, 84f, 76f)) if (m.width(text, Face.Bold, size) <= MAXW) return Title(size, listOf(text))
    val units = glue(text)
    for (size in listOf(92f, 84f, 76f, 68f, 60f)) {
        val best = bestBreak(units, Face.Bold, size, m)
        if (best != null && best.first <= MAXW) return Title(size, best.second)
    }
    for (size in listOf(68f, 60f)) if (m.width(text, Face.Bold, size) <= MAXW) return Title(size, listOf(text))
    val i = (units.size + 1) / 2
    val lines = if (units.size > 1) listOf(units.take(i).joinToString(" "), units.drop(i).joinToString(" ")) else listOf(text)
    val w = lines.maxOf { m.width(it, Face.Bold, 60f) }
    return Title(floor(60f * min(1f, MAXW / w)), lines)
}

/** SPEC §2.1 numeral sizes: 430, or 345 for three digits. */
internal fun numeralSize(chapter: String) = if (chapter.length >= 3) 345f else 430f

internal fun chapterRuns(spec: CoverArtSpec.Chapter, m: Measurer): List<TextRun> {
    val out = ArrayList<TextRun>()
    val t = fitTitle(spec.book, m)
    var y = 282f + CAP * t.size
    t.lines.forEachIndexed { i, line ->
        if (i > 0) y += 1.08f * t.size
        // Set a little tight; measured without, so it always fits.
        out.add(TextRun(line, Face.Bold, t.size, MARGIN, y, spacing = TRACKING))
    }
    // Under the book's name, over the numeral.
    out += speakerRuns(spec.speakers, MARGIN, 532f, MAXW, m)
    val n = spec.chapter.toString()
    val size = numeralSize(n)
    out.add(TextRun(n, Face.Bold, size, MARGIN - 10f, 900f, spacing = TRACKING))
    spec.liturgical?.let { alt ->
        val x = MARGIN - 10f + m.width(n, Face.Bold, size) + n.length * TRACKING * size + 26f
        var s = 112f
        while (s > 56f && x + m.width("($alt)", Face.Regular, s) > 1000f - MARGIN) s -= 4f
        out.add(TextRun("($alt)", Face.Regular, s, x, 900f, alpha = .7f))
    }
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
    fun w(t: String, size: Float) = m.width(t, Face.Medium, size)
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
    return fit.lines.mapIndexed { i, l -> TextRun(l, Face.Medium, fit.size, x, top + i * step) }
}
