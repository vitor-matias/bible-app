package org.capuchinhos.biblia.chrome

import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** What the web says a card shows (CoverArt in cover-art.ts); cover-art/SPEC.md says how it looks. */
sealed interface CoverArtSpec {
    data class Chapter(val colourway: String, val book: String, val chapter: Int, val liturgical: String?) : CoverArtSpec

    data class Plan(val day: Int?, val stage: String, val title: String, val subtitle: String?) : CoverArtSpec

    companion object {
        /** Null (no artwork) for a missing or unreadable object. */
        fun from(json: JSONObject?): CoverArtSpec? {
            json ?: return null
            fun str(key: String) = json.optString(key).takeIf { it.isNotEmpty() && !json.isNull(key) }
            return when (json.optString("kind")) {
                "chapter" -> {
                    val colourway = str("colourway")?.takeIf { it in COLOURWAYS } ?: return null
                    val book = str("book") ?: return null
                    if (!json.has("chapter")) return null
                    Chapter(colourway, book, json.optInt("chapter"), str("liturgical"))
                }
                "plan" -> Plan(
                    day = if (json.has("day") && !json.isNull("day")) json.optInt("day") else null,
                    stage = str("stage") ?: "reading",
                    title = str("title") ?: return null,
                    subtitle = str("subtitle"),
                )
                else -> null
            }
        }
    }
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
private const val MARGIN = 90f
private const val MAXW = 820f
private const val PLAN_X = 285f
private const val PLAN_W = 625f

internal class Colours(
    val stops: IntArray,
    val mid: Float,
    val text: Int,
    val accent: Int,
    val dots: Int,
    val light: Boolean,
)

private fun deep(a: Long, b: Long, c: Long) =
    Colours(longArrayOf(a, b, c).map { it.toInt() }.toIntArray(), 0.42f, 0xFFFFF6EA.toInt(), 0xFFFBC23A.toInt(), 0xFFFFE9D2.toInt(), false)

private fun light(a: Long, b: Long, c: Long, text: Long, accent: Long) =
    Colours(longArrayOf(a, b, c).map { it.toInt() }.toIntArray(), 0.45f, text.toInt(), accent.toInt(), 0xFFFFFFFF.toInt(), true)

/** SPEC §2: one colourway per part of the Bible. */
internal val PALETTES: Map<String, Colours> = mapOf(
    "pentateuch" to deep(0xFF9E5435, 0xFF763A25, 0xFF431E10),
    "historical" to deep(0xFF4A7346, 0xFF2E5132, 0xFF152C1D),
    "wisdom" to light(0xFFF8DC83, 0xFFEBBB48, 0xFFC98F23, 0xFF2A1A0A, 0xFF6B3413),
    "prophets" to deep(0xFF9A3B48, 0xFF6C2231, 0xFF380E19),
    "gospels" to light(0xFFEAF3F9, 0xFFB4D0E3, 0xFF7FAACB, 0xFF15212C, 0xFF7A3A1E),
    "letters" to deep(0xFF2F7A7C, 0xFF1C575C, 0xFF0B3238),
    "apocalypse" to deep(0xFF7B4B88, 0xFF532D61, 0xFF2A1336),
)

val COLOURWAYS: Set<String> = PALETTES.keys

/** x, y, r, opacity: fixed, so every card has the same sky (SPEC §2). */
internal val DOTS = listOf(
    floatArrayOf(118f, 470f, 9f, .55f), floatArrayOf(300f, 232f, 6f, .45f), floatArrayOf(585f, 150f, 12f, .35f),
    floatArrayOf(905f, 392f, 8f, .60f), floatArrayOf(820f, 575f, 16f, .28f), floatArrayOf(668f, 742f, 7f, .50f),
    floatArrayOf(930f, 820f, 11f, .40f), floatArrayOf(505f, 935f, 6f, .45f), floatArrayOf(742f, 905f, 5f, .50f),
    floatArrayOf(395f, 610f, 5f, .35f),
)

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

/** SPEC §2.1 numeral sizes: 400, or 330 for three digits. */
internal fun numeralSize(chapter: String) = if (chapter.length >= 3) 330f else 400f

internal fun chapterRuns(spec: CoverArtSpec.Chapter, m: Measurer): List<TextRun> {
    val out = ArrayList<TextRun>()
    val t = fitTitle(spec.book, m)
    var y = 282f + CAP * t.size
    t.lines.forEachIndexed { i, line ->
        if (i > 0) y += 1.08f * t.size
        out.add(TextRun(line, Face.Bold, t.size, MARGIN, y))
    }
    val n = spec.chapter.toString()
    val size = numeralSize(n)
    out.add(TextRun(n, Face.Bold, size, MARGIN - 10f, 900f))
    spec.liturgical?.let { alt ->
        val x = MARGIN - 10f + m.width(n, Face.Bold, size) + 26f
        var s = 112f
        while (s > 56f && x + m.width("($alt)", Face.Regular, s) > 1000f - MARGIN) s -= 4f
        out.add(TextRun("($alt)", Face.Regular, s, x, 900f, alpha = .6f))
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
    spec.day?.let { out.add(TextRun("DIA $it", Face.Medium, 96f, PLAN_X, 308f, spacing = 2f / 96f)) }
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
        sSize = 40f
        tSize = min(tSize, 50f)
        subs = ellipsize(wrap(sub, Face.Italic, sSize, PLAN_W, m), 3 - tLines.size, Face.Italic, sSize, PLAN_W, m)
    }
    var y = 914f
    for (l in subs.asReversed()) {
        out.add(TextRun(l, Face.Italic, sSize, PLAN_X, y))
        y -= 1.2f * sSize
    }
    if (subs.isNotEmpty()) y -= 8f
    for (l in tLines.asReversed()) {
        out.add(TextRun(l, Face.Bold, tSize, PLAN_X, y))
        y -= 1.12f * tSize
    }
    return out
}
