package org.capuchinhos.biblia.audio

import org.capuchinhos.biblia.chrome.CoverArtSpec
import org.json.JSONObject
import kotlin.math.roundToLong

/** NativeSegment / NativeSchedule in native-audio.types.ts. */
internal data class Segment(
    val url: String,
    val start: Double,
    val end: Double?,
    val skip: Pair<Double, Double>?,
    val title: String,
    val artist: String,
    val offset: Double,
    /** The card the media session shows in this segment (CoverArt.kt). */
    val art: CoverArtSpec? = null,
    /** Shown on its own (a +365 day's reading…): the media session counts from [start] over it, as the app's card. */
    val span: Double? = null,
    /** Seconds of silence before this segment when the player moves on to it by itself. */
    val gap: Double? = null,
    /** A +365 day's part: ⏮ ⏭ step through them. */
    val tracks: Boolean = false,
)

/** How long to wait, ms, before [seg] starts after the player went on to it by itself. */
internal fun gapMs(seg: Segment): Long = ((seg.gap ?: 0.0) * 1000).roundToLong().coerceAtLeast(0)

internal data class Schedule(val segments: List<Segment>, val length: Double) {
    companion object {
        fun from(json: JSONObject): Schedule {
            val list = json.getJSONArray("segments")
            return Schedule(
                List(list.length()) { i ->
                    val s = list.getJSONObject(i)
                    val skip = s.optJSONArray("skip")
                    Segment(
                        url = s.getString("url"),
                        start = s.getDouble("start"),
                        end = if (s.has("end") && !s.isNull("end")) s.getDouble("end") else null,
                        skip = if (skip != null && skip.length() == 2) skip.getDouble(0) to skip.getDouble(1) else null,
                        title = s.optString("title"),
                        artist = s.optString("artist"),
                        offset = s.optDouble("offset", 0.0),
                        art = CoverArtSpec.from(s.optJSONObject("art")),
                        span = if (s.has("span") && !s.isNull("span")) s.getDouble("span") else null,
                        tracks = s.optBoolean("tracks"),
                        gap = if (s.has("gap") && !s.isNull("gap")) s.getDouble("gap") else null,
                    )
                },
                json.optDouble("length", 0.0),
            )
        }
    }
}

/** What the player does when a segment reaches its end. */
internal sealed interface Boundary {
    data object None : Boundary

    /** The last segment ended: pause exactly at [at]. */
    data class Stop(val at: Double) : Boundary

    /** The next segment continues the same stream: only the title changes. */
    data class PlayOn(val index: Int) : Boundary

    /** The next segment starts elsewhere (another stream, or a gap): load and seek there. */
    data class Switch(val index: Int) : Boundary
}

internal const val END_TOLERANCE_S = 0.02
internal const val SKIP_TOLERANCE_S = 0.05
internal const val CONTIGUOUS_S = 0.5
internal const val MAX_POLL_MS = 250L
internal const val MIN_POLL_MS = 5L

/** The segment holding [pos] in stream [url]: the [hint] if it still does, else the first. -1 none. */
internal fun segmentAt(segments: List<Segment>, url: String, pos: Double, hint: Int = -1): Int {
    // A segment holds its own end unless the next one goes on from there in the same stream: a seek
    // clamped to a chapter's end, chapters queued after it, found none and played on past it (review).
    fun holds(i: Int): Boolean {
        val s = segments[i]
        val next = segments.getOrNull(i + 1)
        val ownsEnd = s.end != null && (next == null || next.url != s.url || next.start > s.end + END_TOLERANCE_S)
        val inside = s.end == null || pos < s.end || (ownsEnd && pos <= s.end + END_TOLERANCE_S)
        return s.url == url && pos >= s.start - SKIP_TOLERANCE_S && inside
    }
    if (hint in segments.indices && holds(hint)) return hint
    // A little before a part's start (a saved place resumed) is that part's, as iOS has it: held by
    // none, nothing stopped it at its end.
    return segments.indices.firstOrNull(::holds)
        ?: segments.indexOfFirst { it.url == url && pos < it.start && it.start - pos < 5 }
}

/** Where the segment a switch waits on ([old], from the replaced schedule) sits in [segments]: same stream and start. -1 gone. */
internal fun remapPendingSwitch(old: Segment, segments: List<Segment>): Int =
    segments.indexOfFirst { it.url == old.url && it.start == old.start }

/** What happens at segment [index] with the player at [pos]. */
internal fun boundaryAt(segments: List<Segment>, index: Int, pos: Double): Boundary {
    val end = segments.getOrNull(index)?.end ?: return Boundary.None
    if (pos < end - END_TOLERANCE_S) return Boundary.None
    val next = segments.getOrNull(index + 1) ?: return Boundary.Stop(end)
    val seg = segments[index]
    return if (next.url == seg.url && kotlin.math.abs(next.start - end) <= CONTIGUOUS_S) {
        Boundary.PlayOn(index + 1)
    } else {
        Boundary.Switch(index + 1)
    }
}

/** Where to jump to if [pos] has reached the segment's skip, else null. */
internal fun skipTarget(seg: Segment, pos: Double): Double? {
    val (from, to) = seg.skip ?: return null
    // A millisecond short of its end is past it: a seek lands on whole ms.
    return if (pos >= from - SKIP_TOLERANCE_S && pos < to - 0.001) to else null
}

/** When to look again, ms: half the wall-clock time to the next end or skip; null if none. */
internal fun pollDelayMs(seg: Segment, pos: Double, rate: Float): Long? {
    val skipFrom = seg.skip?.first?.takeIf { it > pos }
    val target = listOfNotNull(seg.end, skipFrom).minOrNull() ?: return null
    val ms = (target - pos) / rate * 1000 / 2
    return ms.roundToLong().coerceIn(MIN_POLL_MS, MAX_POLL_MS)
}

/** Seconds into the media session's whole length. */
internal fun sessionPosition(seg: Segment, pos: Double): Double = (if (seg.span != null) 0.0 else seg.offset) + (pos - seg.start)

/**
 * The media session's length in [seg]: its own span, or the schedule's; a
 * schedule whose end is unknown (a chapter with no end) the stream's, [media] s.
 */
internal fun sessionLength(seg: Segment, sched: Schedule, media: Double = 0.0): Double =
    seg.span
        // An open part after others (a chapter in parts): the schedule's length lacks it, the stream has it.
        ?: (seg.offset + media - seg.start).takeIf { seg.end == null && seg.offset > 0 && media > 0 }
        ?: sched.length.takeIf { it > 0 }
        ?: (media - seg.start).coerceAtLeast(0.0)

/** Stretches played without a seek, jump or change of stream (NativePlayed). */
internal data class Played(val url: String, val from: Double, val to: Double)

internal class PlayedRecorder {
    private val closed = ArrayList<Played>()
    private var url = ""
    private var from = 0.0
    private var to = 0.0
    private var open = false

    val isOpen get() = open

    /** A stretch starts at [pos] (a play, or after a seek, jump or switch); closes the one open. */
    fun begin(url: String, pos: Double) {
        end(to)
        this.url = url
        from = pos
        to = pos
        open = true
    }

    /** Playing has reached [pos]. */
    fun tick(pos: Double) {
        if (open) to = pos
    }

    fun close() = end(to)

    /** The stretch ends at [pos] (pause, seek, end). */
    fun end(pos: Double) {
        if (!open) return
        to = pos
        if (to > from) closed.add(Played(url, from, to))
        open = false
    }

    /** The stretches since the last drain; the open one counts up to [pos] and goes on from there. */
    fun drain(pos: Double): List<Played> {
        tick(pos)
        val out = ArrayList(closed)
        closed.clear()
        if (open && to > from) {
            out.add(Played(url, from, to))
            from = to
        }
        return out
    }
}

/** Paused this long (about), the foreground service and its notification go. */
internal const val PAUSED_FOREGROUND_MS = 30 * 60 * 1000L

internal fun shouldStopForeground(pausedSinceMs: Long?, nowMs: Long): Boolean =
    pausedSinceMs != null && nowMs - pausedSinceMs >= PAUSED_FOREGROUND_MS

/**
 * How long the audio has been paused, against [PAUSED_FOREGROUND_MS]. [now] and the time given to [arm]
 * are `elapsedRealtime`, which runs on while the phone sleeps: a Handler's delay doesn't, and the
 * notification stayed for well over the half hour on an idle phone.
 */
internal class PausedLimit(
    private val now: () -> Long,
    private val arm: (Long) -> Unit,
    private val disarm: () -> Unit,
) {
    private var since: Long? = null

    fun update(playing: Boolean) {
        if (playing) {
            clear()
        } else if (since == null) {
            since = now().also { arm(it + PAUSED_FOREGROUND_MS) }
        }
    }

    fun clear() {
        if (since != null) disarm()
        since = null
    }

    fun reached(): Boolean = shouldStopForeground(since, now())
}
