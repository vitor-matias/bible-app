package org.capuchinhos.biblia.audio

/** HTMLMediaElement's readyState as native-audio.types.ts has it: 0 nothing, 1 ready, 4 playing. */
internal fun audioReadyState(prepared: Boolean, playing: Boolean): Int = when {
    !prepared -> 0
    playing -> 4
    else -> 1
}

/**
 * HTMLMediaElement's paused, as iOS reports it: false from the play asked for
 * on, not only once it sounds. Reported as playing() alone, a play that then
 * failed read as cut short by a pause, and the web said nothing of it.
 */
internal fun audioPaused(wantPlay: Boolean, playing: Boolean): Boolean = !(wantPlay || playing)

/**
 * Whether a stream's end goes on to the next part: not for a paused player
 * sought to its end, which Media3 ends too (review).
 */
internal fun movesOnAtEnd(wantPlay: Boolean, playWhenReady: Boolean): Boolean = wantPlay || playWhenReady

/** The 🌙 timer counts when told to play or sounding: after a swap `wantPlay` is false while it plays. */
internal fun sleepCounts(wantPlay: Boolean, playing: Boolean): Boolean = wantPlay || playing

/** ExoPlayer's milliseconds; unknown (C.TIME_UNSET) is negative, read as 0. */
internal fun msToSeconds(ms: Long): Double = if (ms < 0) 0.0 else ms / 1000.0

/** A rate the player can hold: finite and above zero (zero would pause it). */
internal fun validRate(rate: Double): Boolean = rate.isFinite() && rate > 0.0

internal const val TIMEUPDATE_MS = 250L

/** What a change of audio focus does to the player. */
internal enum class FocusAction { None, Stop, Hold, Resume }

/**
 * A permanent loss stops it; a passing one (a call, an alarm) holds it, to resume on the gain that
 * ends it; a gain resumes only what such a loss held, not what the reader paused.
 */
internal fun focusAction(change: Int, playing: Boolean, held: Boolean): FocusAction = when (change) {
    android.media.AudioManager.AUDIOFOCUS_LOSS -> FocusAction.Stop
    android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
    android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK,
    -> if (playing) FocusAction.Hold else FocusAction.None
    android.media.AudioManager.AUDIOFOCUS_GAIN -> if (held) FocusAction.Resume else FocusAction.None
    else -> FocusAction.None
}

/** setSleep's seconds as the timer's milliseconds; null (or not a positive, finite number) is no timer. */
internal fun sleepDelayMs(seconds: Double?): Long? =
    seconds?.takeIf { it.isFinite() && it >= 0.0 }?.let { (it * 1000).toLong() }

/**
 * The sleep timer's time, counting only while the sound plays (playtest: it
 * ran on through a pause): [left] is what remains, [since] when it last began to count.
 */
internal class SleepCountdown(private val now: () -> Long = System::currentTimeMillis) {
    private var left: Long? = null
    private var since: Long? = null

    /** A new timer of [ms] (null cancels), counting at once when [counting]. */
    fun set(ms: Long?, counting: Boolean) {
        left = ms
        since = if (ms != null && counting) now() else null
    }

    /** Playing: what is left to wait, or null when none is set or it already counts. */
    fun start(): Long? {
        val ms = left ?: return null
        if (since != null) return null
        since = now()
        return ms
    }

    /** Paused: what was waited is taken off. */
    fun stop() {
        val began = since ?: return
        left = (left!! - (now() - began)).coerceAtLeast(0)
        since = null
    }

    /** It fired. */
    fun clear() = set(null, false)
}

/** A receiver registered at most once however many ways lead into playing, and only then unregistered. */
internal class Registration(private val register: () -> Unit, private val unregister: () -> Unit) {
    var active = false
        private set

    fun on() {
        if (active) return
        register()
        active = true
    }

    fun off() {
        if (!active) return
        active = false
        unregister()
    }
}

/** What a stream's load error does: see [failureAction]. */
internal enum class FailureAction { Ignore, DropStandby, Fail, Hold }

/**
 * A part reached (a switch waiting on its stream) or one that had loaded keeps the session, shown
 * paused on that part, to load again when the network is back; a first load that fails ends it
 * (the page tells the reader), and a standby not wanted yet is only dropped.
 */
internal fun failureAction(isCur: Boolean, isStandby: Boolean, switching: Boolean, kept: Boolean): FailureAction = when {
    isStandby && switching -> FailureAction.Hold
    isCur -> if (kept) FailureAction.Hold else FailureAction.Fail
    isStandby -> FailureAction.DropStandby
    else -> FailureAction.Ignore
}

/** The network seen gone and then back: the only time a held part is loaded again by itself. */
internal class ReturnWatch {
    private var offline = false

    fun update(online: Boolean): Boolean {
        if (!online) {
            offline = true
            return false
        }
        val back = offline
        offline = false
        return back
    }
}

/**
 * What a held part (its load failed) keeps of a seek or jump in flight: neither. Left set, ▶ after the
 * network is back did nothing (play() starts only `ready && !seeking`, and nothing clears them as the
 * part never became ready again). A jump belongs to the current part only.
 */
internal fun afterHold(isCur: Boolean, seeking: Boolean, jumping: Boolean): Pair<Boolean, Boolean> =
    false to if (isCur) false else jumping
