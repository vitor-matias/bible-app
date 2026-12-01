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
 * The speed to hand MediaPlayer, or null to leave it alone: setPlaybackParams
 * on a paused player starts it, so the rate is only applied while playing.
 */
internal fun speedToApply(playing: Boolean, rate: Float): Float? = if (playing) rate else null

/** Seconds as the web reads them; a stream of unknown length reports -1 ms. */
internal fun msToSeconds(ms: Int): Double = if (ms < 0) 0.0 else ms / 1000.0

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
    android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> if (playing) FocusAction.Hold else FocusAction.None
    android.media.AudioManager.AUDIOFOCUS_GAIN -> if (held) FocusAction.Resume else FocusAction.None
    else -> FocusAction.None
}
