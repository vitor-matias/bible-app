package org.capuchinhos.biblia.audio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import androidx.media.AudioAttributesCompat
import androidx.media.AudioFocusRequestCompat
import androidx.media.AudioManagerCompat

/**
 * The +365 audio's own player (native-audio.types.ts), one MediaPlayer per
 * id. MediaPlayer changes speed (PlaybackParams, pitch kept) without
 * restarting the stream, which the WebView's media element does not.
 * Everything runs on the main thread, where MediaPlayer's callbacks arrive.
 */
@CapacitorPlugin(name = "NativeAudio")
class NativeAudioPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private val players = HashMap<String, Player>()

    private fun on(call: PluginCall, block: (Player) -> Unit) {
        val id = call.getString("id") ?: return call.reject("id")
        main.post {
            try {
                block(players[id] ?: throw IllegalStateException("no player $id"))
            } catch (e: Exception) {
                call.reject(e.message ?: "error")
            }
        }
    }

    override fun handleOnDestroy() {
        players.values.forEach { it.release() }
        players.clear()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun create(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id")
        main.post {
            players.remove(id)?.release()
            players[id] = Player(id)
            call.resolve()
        }
    }

    @PluginMethod
    fun load(call: PluginCall) {
        val url = call.getString("url") ?: ""
        val at = call.getDouble("at") ?: 0.0
        on(call) {
            it.load(url, at)
            call.resolve()
        }
    }

    @PluginMethod
    fun play(call: PluginCall) = on(call) { it.play(call) }

    @PluginMethod
    fun pause(call: PluginCall) = on(call) {
        it.pause()
        call.resolve()
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        val seconds = call.getDouble("seconds") ?: return call.reject("seconds")
        on(call) {
            it.seek(seconds)
            call.resolve()
        }
    }

    @PluginMethod
    fun setRate(call: PluginCall) {
        val rate = call.getDouble("rate") ?: return call.reject("rate")
        if (!validRate(rate)) return call.reject("rate")
        on(call) {
            it.setRate(rate.toFloat())
            call.resolve()
        }
    }

    @PluginMethod
    fun setMuted(call: PluginCall) {
        val muted = call.getBoolean("muted") ?: false
        on(call) {
            it.setMuted(muted)
            call.resolve()
        }
    }

    @PluginMethod
    fun destroy(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("id")
        main.post {
            players.remove(id)?.release()
            call.resolve()
        }
    }

    private inner class Player(private val id: String) {
        private var mp: MediaPlayer? = null
        private var prepared = false
        private var startAt = 0.0
        private var initialSeek = false
        private var rate = 1f
        private var muted = false
        private var playCall: PluginCall? = null
        private var wantPlay = false
        private var focus: AudioFocusRequestCompat? = null
        private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        private val wake = context.checkSelfPermission(android.Manifest.permission.WAKE_LOCK) ==
            PackageManager.PERMISSION_GRANTED

        private val noisy = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = pause()
        }
        private var listening = false

        private val onFocus = AudioManager.OnAudioFocusChangeListener {
            if (it == AudioManager.AUDIOFOCUS_LOSS || it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) pause()
        }

        private val tick = object : Runnable {
            override fun run() {
                if (!playing()) return
                emit("timeupdate")
                main.postDelayed(this, TIMEUPDATE_MS)
            }
        }

        private fun playing() = try {
            mp?.isPlaying == true
        } catch (_: IllegalStateException) {
            false
        }

        private fun emit(type: String) {
            val player = mp
            val isPlaying = playing()
            notifyListeners(
                "audio",
                JSObject().apply {
                    put("id", id)
                    put("type", type)
                    put("time", if (prepared && player != null) msToSeconds(player.currentPosition) else 0.0)
                    put("duration", if (prepared && player != null) msToSeconds(player.duration) else 0.0)
                    put("paused", audioPaused(wantPlay, isPlaying))
                    put("readyState", audioReadyState(prepared, isPlaying))
                    put("rate", rate.toDouble())
                },
            )
        }

        fun load(url: String, at: Double) {
            reset()
            if (url.isEmpty()) return
            startAt = at
            emit("loadstart")
            val player = MediaPlayer()
            mp = player
            try {
                player.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                // WAKE_LOCK only if the manifest already declares it.
                if (wake) player.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
                setVolume(player)
                player.setOnPreparedListener {
                    prepared = true
                    initialSeek = true
                    seekTo(player, startAt)
                }
                player.setOnSeekCompleteListener {
                    if (initialSeek) {
                        initialSeek = false
                        emit("loadedmetadata")
                        emit("durationchange")
                        if (wantPlay) start(player)
                    } else {
                        emit("seeked")
                        emit("timeupdate")
                    }
                }
                player.setOnCompletionListener {
                    stopped()
                    emit("ended")
                }
                player.setOnInfoListener { _, what, _ ->
                    if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) emit("waiting")
                    if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END && playing()) emit("playing")
                    false
                }
                player.setOnErrorListener { _, _, _ ->
                    fail()
                    true
                }
                player.setDataSource(url)
                player.prepareAsync()
            } catch (e: Exception) {
                fail()
            }
        }

        /** Empty and silent, as after create. */
        private fun reset() {
            stopped()
            playCall?.reject("reset")
            playCall = null
            wantPlay = false
            prepared = false
            initialSeek = false
            mp?.release()
            mp = null
        }

        private fun fail() {
            val was = mp
            stopped()
            prepared = false
            mp = null
            wantPlay = false
            playCall?.reject("failed")
            playCall = null
            emit("error")
            was?.release()
        }

        private fun seekTo(player: MediaPlayer, seconds: Double) {
            val ms = (seconds * 1000).toLong().coerceAtLeast(0).toInt()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                player.seekTo(ms.toLong(), MediaPlayer.SEEK_CLOSEST)
            } else {
                player.seekTo(ms)
            }
        }

        fun play(call: PluginCall) {
            val player = mp ?: return call.reject("no stream")
            if (playing()) return call.resolve()
            playCall?.reject("replaced")
            playCall = call
            wantPlay = true
            emit("play")
            if (prepared && !initialSeek) start(player)
        }

        private fun start(player: MediaPlayer) {
            try {
                focus()
                player.start()
                // After start: on a paused player setPlaybackParams would start it itself.
                applyRate(player)
            } catch (e: Exception) {
                // Said as an error: the web forgets the stream and says so.
                return fail()
            }
            if (!listening) {
                ContextCompat.registerReceiver(
                    context,
                    noisy,
                    IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                    ContextCompat.RECEIVER_NOT_EXPORTED,
                )
                listening = true
            }
            wantPlay = false
            emit("playing")
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
            playCall?.resolve()
            playCall = null
        }

        fun pause() {
            wantPlay = false
            playCall?.reject("paused")
            playCall = null
            val player = mp
            if (player != null && playing()) player.pause()
            stopped()
            if (player != null) emit("pause")
        }

        /** Whatever ended the playing: no ticks, no focus, no headphone listener. */
        private fun stopped() {
            main.removeCallbacks(tick)
            if (listening) {
                try {
                    context.unregisterReceiver(noisy)
                } catch (_: IllegalArgumentException) {
                    // Not registered.
                }
                listening = false
            }
            focus?.let { AudioManagerCompat.abandonAudioFocusRequest(audio, it) }
            focus = null
        }

        private fun focus() {
            if (focus != null) return
            // The compat request: AudioFocusRequest itself needs Android 8 (min is 7).
            val request = AudioFocusRequestCompat.Builder(AudioManagerCompat.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributesCompat.Builder()
                        .setUsage(AudioAttributesCompat.USAGE_MEDIA)
                        .setContentType(AudioAttributesCompat.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setOnAudioFocusChangeListener(onFocus)
                .build()
            AudioManagerCompat.requestAudioFocus(audio, request)
            focus = request
        }

        fun seek(seconds: Double) {
            val player = mp ?: return
            if (!prepared) {
                startAt = seconds
                return
            }
            emit("seeking")
            seekTo(player, seconds)
        }

        fun setRate(value: Float) {
            rate = value
            mp?.let { applyRate(it) }
            emit("ratechange")
        }

        private fun applyRate(player: MediaPlayer) {
            val speed = speedToApply(playing(), rate) ?: return
            player.playbackParams = player.playbackParams.setSpeed(speed).setPitch(1f)
        }

        fun setMuted(value: Boolean) {
            muted = value
            mp?.let { setVolume(it) }
        }

        private fun setVolume(player: MediaPlayer) {
            val v = if (muted) 0f else 1f
            player.setVolume(v, v)
        }

        fun release() {
            reset()
        }
    }
}
