package org.capuchinhos.biblia.audio

/** HTMLMediaElement's readyState as native-audio.types.ts has it: 0 nothing, 1 ready, 4 playing. */
internal fun audioReadyState(prepared: Boolean, playing: Boolean): Int = when {
    !prepared -> 0
    playing -> 4
    else -> 1
}

/**
 * The speed to hand MediaPlayer, or null to leave it alone: setPlaybackParams
 * on a paused player starts it, so the rate is only applied while playing.
 */
internal fun speedToApply(playing: Boolean, rate: Float): Float? = if (playing) rate else null

/** Seconds as the web reads them; a stream of unknown length reports -1 ms. */
internal fun msToSeconds(ms: Int): Double = if (ms < 0) 0.0 else ms / 1000.0

/** A rate the player can hold: finite and above zero (zero would pause it). */
internal fun validRate(rate: Double): Boolean = rate.isFinite() && rate > 0.0

internal const val TIMEUPDATE_MS = 250L
