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
