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
import org.capuchinhos.biblia.chrome.CoverArt
import org.capuchinhos.biblia.chrome.MediaHook
import org.capuchinhos.biblia.chrome.MediaState
import org.json.JSONArray
import org.json.JSONObject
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

    @PluginMethod
    fun setSchedule(call: PluginCall) {
        val json = call.getObject("schedule", null)
        on(call) {
            it.setSchedule(json?.let(Schedule::from))
            call.resolve()
        }
    }

    @PluginMethod
    fun snapshot(call: PluginCall) = on(call) { call.resolve(it.snapshot()) }

    /** A new page's first call: players a page before it left have no one to answer to. */
    @PluginMethod
    fun reset(call: PluginCall) {
        main.post {
            players.values.forEach { it.release() }
            players.clear()
            call.resolve()
        }
    }

    /** One MediaPlayer and where it stands: the playing one, or the next segment's, made ready ahead. */
    private class Slot(val url: String, var startAt: Double) {
        val mp = MediaPlayer()
        var prepared = false
        var initialSeek = false
        var ready = false
    }

    private inner class Player(private val id: String) {
        private var cur: Slot? = null
        private var standby: Slot? = null
        private var pendingSwitch = -1
        /** A seek dropped the switch it was waiting on: play on from where it lands. */
        private var resumeAfterSeek = false
        private var schedule: Schedule? = null
        private var seg = -1
        private var seq = 0
        private var jumping = false
        private val recorder = PlayedRecorder()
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
                recorder.tick(pos())
                emit("timeupdate")
                main.postDelayed(this, TIMEUPDATE_MS)
            }
        }

        /** The schedule's boundaries: polled on the main looper, closer as one nears. */
        private val watch = object : Runnable {
            override fun run() {
                val sched = schedule ?: return
                val c = cur ?: return
                if (seg < 0 || !playing() || pendingSwitch >= 0) return
                val now = pos()
                recorder.tick(now)
                val s = sched.segments[seg]
                if (!jumping) {
                    skipTarget(s, now)?.let { to ->
                        jumping = true
                        recorder.begin(c.url, to)
                        seekTo(c.mp, to)
                        return
                    }
                }
                when (val b = boundaryAt(sched.segments, seg, now)) {
                    Boundary.None -> Unit
                    is Boundary.Stop -> return pauseAt(b.at)
                    is Boundary.PlayOn -> {
                        seg = b.index
                        emit("segment")
                        updateSession()
                        prepareAhead()
                    }
                    is Boundary.Switch -> return switchTo(b.index)
                }
                pollDelayMs(sched.segments[seg], now, rate)?.let { main.postDelayed(this, it) }
            }
        }

        private fun arm() {
            main.removeCallbacks(watch)
            main.post(watch)
        }

        private fun playing() = try {
            cur?.mp?.isPlaying == true
        } catch (_: IllegalStateException) {
            false
        }

        private fun pos(): Double {
            val c = cur?.takeIf { it.prepared } ?: return 0.0
            return try {
                msToSeconds(c.mp.currentPosition)
            } catch (_: IllegalStateException) {
                0.0
            }
        }

        private fun event(type: String, time: Double? = null): JSObject {
            val c = cur
            val ready = c != null && c.prepared
            return JSObject().apply {
                put("id", id)
                put("seq", ++seq)
                put("url", c?.url ?: "")
                put("segment", seg)
                put("type", type)
                put("time", time ?: pos())
                put("duration", if (ready) msToSeconds(c!!.mp.duration) else 0.0)
                put("paused", audioPaused(wantPlay, playing()))
                put("readyState", audioReadyState(ready, playing()))
                put("rate", rate.toDouble())
            }
        }

        private fun emit(type: String, time: Double? = null) = notifyListeners("audio", event(type, time))

        fun snapshot(): JSObject = event("timeupdate").apply {
            val played = JSONArray()
            recorder.drain(pos()).forEach {
                played.put(JSONObject().put("url", it.url).put("from", it.from).put("to", it.to))
            }
            put("played", played)
        }

        /** The media session's title and position for the segment it is in, without the web. */
        private fun updateSession(at: Double = pos()) {
            val sched = schedule ?: return
            val g = sched.segments.getOrNull(seg) ?: return
            MediaHook.update?.invoke(
                MediaState(g.title, g.artist, playing(), sessionPosition(g, at), sessionLength(g, sched), rate.toDouble(), g.art,
                    tracks = g.span != null),
            )
        }

        fun setSchedule(value: Schedule?) {
            schedule = value
            seg = -1
            // Each part's card drawn now: at a part's start it's swapped in at once.
            value?.let { sched -> CoverArt.prepare(context, sched.segments.mapNotNull { it.art }) }
            if (value == null) {
                if (pendingSwitch < 0) releaseStandby()
                return
            }
            if (cur?.ready == true) follow()
            arm()
        }

        /** Which segment the stream's position is in, after a load or a seek. */
        private fun follow() {
            val sched = schedule ?: return
            val c = cur ?: return
            val i = segmentAt(sched.segments, c.url, pos(), seg)
            if (i == seg) return
            seg = i
            updateSession()
            prepareAhead()
        }

        private fun releaseStandby() {
            standby?.mp?.release()
            standby = null
        }

        /** The next segment's stream made ready now, so the switch has no gap. */
        private fun prepareAhead() {
            val sched = schedule ?: return
            val c = cur ?: return
            val next = sched.segments.getOrNull(seg + 1)?.takeIf { seg >= 0 && it.url != c.url }
            if (next == null) {
                if (pendingSwitch < 0) releaseStandby()
                return
            }
            if (standby?.url == next.url && standby?.startAt == next.start) return
            releaseStandby()
            standby = try {
                open(next.url, next.start)
            } catch (_: Exception) {
                null
            }
        }

        /** Moves on to segment [index]: the same stream seeks, another is swapped in. */
        private fun switchTo(index: Int) {
            val sched = schedule ?: return
            val c = cur ?: return
            val s = sched.segments[index]
            if (s.url == c.url) {
                recorder.end(pos())
                seg = index
                jumping = true
                seekTo(c.mp, s.start)
                if (!playing()) resumeOn(c)
                recorder.begin(s.url, s.start)
                emit("segment")
                updateSession(s.start)
                prepareAhead()
                arm()
                return
            }
            val next = standby?.takeIf { it.url == s.url && it.startAt == s.start } ?: run {
                releaseStandby()
                try {
                    open(s.url, s.start).also { standby = it }
                } catch (_: Exception) {
                    return fail()
                }
            }
            pendingSwitch = index
            if (next.ready) return swap()
            // Not ready yet: wait for it rather than overrun the end; still "playing" to the web.
            recorder.end(pos())
            wantPlay = true
            try {
                c.mp.pause()
            } catch (_: IllegalStateException) {
                // Already stopped.
            }
            emit("waiting")
        }

        private fun swap() {
            val index = pendingSwitch
            pendingSwitch = -1
            val next = standby ?: return
            val old = cur
            val g = schedule?.segments?.getOrNull(index) ?: return fail()
            recorder.end(pos())
            standby = null
            cur = next
            seg = index
            setVolume(next.mp)
            wantPlay = false
            try {
                focus()
                next.mp.start()
                applyRate(next.mp)
            } catch (_: Exception) {
                return fail()
            }
            old?.mp?.release()
            recorder.begin(next.url, g.start)
            emit("segment")
            updateSession(g.start)
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
            prepareAhead()
            arm()
        }

        /** The last segment is over: paused exactly at its end. */
        private fun pauseAt(at: Double) {
            wantPlay = false
            recorder.tick(at)
            recorder.end(at)
            val c = cur
            if (c != null && playing()) c.mp.pause()
            stopped()
            emit("pause", at)
            updateSession(at)
        }

        /** A MediaPlayer for [url], preparing and then seeking to [at]. */
        private fun open(url: String, at: Double): Slot {
            val slot = Slot(url, at)
            val player = slot.mp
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
                    slot.prepared = true
                    slot.initialSeek = true
                    seekTo(player, slot.startAt)
                }
                player.setOnSeekCompleteListener {
                    if (slot.initialSeek) {
                        slot.initialSeek = false
                        slot.ready = true
                        if (slot === cur) {
                            follow()
                            emit("loadedmetadata")
                            emit("durationchange")
                            if (wantPlay) start(slot)
                        } else if (slot === standby && pendingSwitch >= 0) {
                            swap()
                        }
                    } else if (slot === cur) {
                        jumping = false
                        if (resumeAfterSeek) {
                            resumeAfterSeek = false
                            if (wantPlay && !playing()) start(slot)
                        }
                        follow()
                        emit("seeked")
                        emit("timeupdate")
                        arm()
                    }
                }
                player.setOnCompletionListener {
                    if (slot !== cur) return@setOnCompletionListener
                    // A segment without an end ran to the stream's: on to the next.
                    val next = seg + 1
                    if (seg >= 0 && schedule?.segments?.size?.let { next < it } == true) {
                        switchTo(next)
                    } else {
                        stopped()
                        emit("ended")
                        // The lock screen and the shade too: they stayed on
                        // PLAYING, the service in the foreground, with no sound.
                        updateSession()
                    }
                }
                player.setOnInfoListener { _, what, _ ->
                    if (slot === cur) {
                        if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) emit("waiting")
                        if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END && playing()) emit("playing")
                    }
                    false
                }
                player.setOnErrorListener { _, _, _ ->
                    if (slot === cur || (slot === standby && pendingSwitch >= 0)) {
                        fail()
                    } else if (slot === standby) {
                        releaseStandby()
                    }
                    true
                }
                player.setDataSource(url)
                player.prepareAsync()
            } catch (e: Exception) {
                player.release()
                throw e
            }
            return slot
        }

        fun load(url: String, at: Double) {
            reset()
            if (url.isEmpty()) return
            try {
                cur = open(url, at)
            } catch (_: Exception) {
                return fail()
            }
            emit("loadstart")
        }

        /** Empty and silent, as after create. */
        private fun reset() {
            stopped()
            playCall?.reject("reset")
            playCall = null
            wantPlay = false
            pendingSwitch = -1
            jumping = false
            seg = -1
            cur?.mp?.release()
            cur = null
            releaseStandby()
        }

        private fun fail() {
            val was = cur
            stopped()
            cur = null
            pendingSwitch = -1
            releaseStandby()
            wantPlay = false
            playCall?.reject("failed")
            playCall = null
            emit("error")
            was?.mp?.release()
        }

        private fun seekTo(player: MediaPlayer, seconds: Double) {
            // Rounded: 4.02 s is 4019.999… ms, truncated short of a skip's end (review).
            val ms = Math.round(seconds * 1000).coerceAtLeast(0).toInt()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                player.seekTo(ms.toLong(), MediaPlayer.SEEK_CLOSEST)
            } else {
                player.seekTo(ms)
            }
        }

        fun play(call: PluginCall) {
            val c = cur ?: return call.reject("no stream")
            if (playing()) return call.resolve()
            playCall?.reject("replaced")
            playCall = call
            wantPlay = true
            emit("play")
            if (c.prepared && !c.initialSeek) start(c)
        }

        private fun start(slot: Slot) {
            try {
                focus()
                slot.mp.start()
                // After start: on a paused player setPlaybackParams would start it itself.
                applyRate(slot.mp)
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
            recorder.begin(slot.url, pos())
            emit("playing")
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
            arm()
            playCall?.resolve()
            playCall = null
        }

        /** Playing on in the same MediaPlayer (after a completion, a seek to the next segment). */
        private fun resumeOn(slot: Slot) {
            try {
                slot.mp.start()
                applyRate(slot.mp)
            } catch (_: Exception) {
                return fail()
            }
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
        }

        fun pause() {
            wantPlay = false
            pendingSwitch = -1
            playCall?.reject("paused")
            playCall = null
            val c = cur
            if (c != null && playing()) c.mp.pause()
            stopped()
            if (c != null) {
                emit("pause")
                // A headphone unplug or a lost focus pauses with the page asleep:
                // the lock screen and the shade must say so themselves.
                updateSession()
            }
        }

        /** Whatever ended the playing: no ticks, no focus, no headphone listener. */
        private fun stopped() {
            main.removeCallbacks(tick)
            main.removeCallbacks(watch)
            if (cur != null) recorder.end(pos()) else recorder.close()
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
            val c = cur ?: return
            if (!c.prepared) {
                c.startAt = seconds
                return
            }
            if (recorder.isOpen) {
                recorder.tick(pos())
                recorder.begin(c.url, seconds)
            }
            // Waiting on the next stream: the seek wins, the switch is re-decided where it lands.
            if (pendingSwitch >= 0) {
                pendingSwitch = -1
                resumeAfterSeek = wantPlay
            }
            emit("seeking")
            seekTo(c.mp, seconds)
        }

        fun setRate(value: Float) {
            rate = value
            cur?.let { applyRate(it.mp) }
            emit("ratechange")
            if (playing()) arm()
        }

        private fun applyRate(player: MediaPlayer) {
            val speed = speedToApply(playing(), rate) ?: return
            player.playbackParams = player.playbackParams.setSpeed(speed).setPitch(1f)
        }

        fun setMuted(value: Boolean) {
            muted = value
            cur?.let { setVolume(it.mp) }
            standby?.let { setVolume(it.mp) }
        }

        private fun setVolume(player: MediaPlayer) {
            val v = if (muted) 0f else 1f
            player.setVolume(v, v)
        }

        fun release() {
            schedule = null
            reset()
        }
    }
}
