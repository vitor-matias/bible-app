package org.capuchinhos.biblia.audio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player as ExoState
import androidx.media3.exoplayer.ExoPlayer
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.capuchinhos.biblia.chrome.CoverArt
import org.capuchinhos.biblia.chrome.MediaHook
import org.capuchinhos.biblia.chrome.MediaState
import org.capuchinhos.biblia.chrome.artAhead
import org.json.JSONArray
import org.json.JSONObject
import androidx.media.AudioAttributesCompat
import androidx.media.AudioFocusRequestCompat
import androidx.media.AudioManagerCompat

/**
 * The +365 audio's own player (native-audio.types.ts), one Media3 ExoPlayer
 * per stream. It changes speed (pitch kept) without restarting the stream,
 * which the WebView's media element does not, and keeps the stream loaded
 * well ahead: MediaPlayer's small buffer ran dry on a phone's connection and
 * the voice broke up (owner). Everything runs on the main thread, where
 * ExoPlayer's callbacks arrive.
 */
@CapacitorPlugin(name = "NativeAudio")
class NativeAudioPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private val players = HashMap<String, Player>()

    /** The app out of sight: no timeupdate for a page that can't show it (battery); wake() catches it up. */
    private var hidden = false

    override fun handleOnStop() {
        super.handleOnStop()
        hidden = true
    }

    override fun handleOnStart() {
        super.handleOnStart()
        hidden = false
    }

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

    /** A sleep timer: pause after `seconds`; null (or absent) cancels. */
    @PluginMethod
    fun setSleep(call: PluginCall) {
        val delay = sleepDelayMs(call.getDouble("seconds"))
        on(call) {
            it.setSleep(delay)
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

    /** One ExoPlayer and where it stands: the playing one, or the next segment's, made ready ahead. */
    private class Slot(val url: String, var startAt: Double, val mp: ExoPlayer) {
        var prepared = false
        var ready = false
        /** A seek under way: ExoPlayer buffers, then is ready where it landed. */
        var seeking = false
        /** Its load failed and is held for a retry (offline): paused on it, not dropped. */
        var failed = false
        /** Adopted after a failure: a later error holds it again, never ends the session. */
        var held = false
    }

    private inner class Player(private val id: String) {
        private var cur: Slot? = null
        private var standby: Slot? = null
        private var pendingSwitch = -1
        /** Whether the pending switch honours the next segment's gap (not after an explicit play). */
        private var pendingWait = true
        /** The start after a segment's gap of silence: told to play, held till it runs. */
        private var gapStart: Runnable? = null
        private var schedule: Schedule? = null
        private var seg = -1
        /** The segment whose card and the next's were last drawn ahead. */
        private var artSeg = -1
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
        // Every way into playing listens; ExoPlayer's own handling is off (review: ▶ through swap() didn't).
        private val noisyListener = Registration(
            register = {
                ContextCompat.registerReceiver(
                    context,
                    noisy,
                    IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                    ContextCompat.RECEIVER_NOT_EXPORTED,
                )
            },
            unregister = {
                try {
                    context.unregisterReceiver(noisy)
                } catch (_: IllegalArgumentException) {
                    // Not registered.
                }
            },
        )

        private val onFocus = AudioManager.OnAudioFocusChangeListener {
            // A call or an alarm is a while, not for good: paused with the focus kept, and on again
            // once it's back, as other players do (blind test: it never came back). A permanent loss ends it.
            // Wanting to play counts: the next part loading, paused meanwhile, would start over the call (review).
            // Held through a call but not ours meanwhile: ▶ must not play over it (review).
            if (it == AudioManager.AUDIOFOCUS_GAIN) focusLost = false
            // CAN_DUCK too: speech isn't ducked by the system, it would talk over a navigation prompt (review).
            if (it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                focusLost = true
                heldSince = SystemClock.elapsedRealtime()
            }
            when (focusAction(it, playing() || wantPlay || (resumeOnReturn && cur?.failed == true), resumeOnGain)) {
                FocusAction.Stop -> pause()
                FocusAction.Hold -> pause(transient = true)
                FocusAction.Resume -> {
                    resumeOnGain = false
                    // A hold past the paused limit has lost its notification and service: not resumed (review).
                    if (shouldStopForeground(heldSince, SystemClock.elapsedRealtime())) {
                        wantPlay = false
                        stopped()
                    } else if (cur?.failed == true) {
                        // Held offline through it: the network's return plays it; a retry now would
                        // only fail again, and say "offline" at every notification.
                        resumeOnReturn = true
                        noisyListener.on()
                    } else {
                        cur?.let { slot ->
                            wantPlay = true
                            emit("play")
                            resumeFrom(slot)
                        }
                    }
                }
                FocusAction.None -> Unit
            }
        }

        private val tick = object : Runnable {
            override fun run() {
                if (!playing()) return
                recorder.tick(pos())
                if (!hidden) emit("timeupdate")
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
                        // The next chapter's own gap, as a switch holds it (review).
                        holdForGap(c, b.index)
                        // At its start, as iOS says it: the position may still be short of it.
                        emit("segment", sched.segments[b.index].start)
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

        /** Playing, as MediaPlayer's isPlaying was: told to play, though it may wait for the stream. */
        private fun playing() = cur?.mp?.let {
            it.playWhenReady && it.playbackState != ExoState.STATE_ENDED && it.playbackState != ExoState.STATE_IDLE
        } == true

        private fun pos(): Double {
            val c = cur?.takeIf { it.prepared } ?: return 0.0
            return msToSeconds(c.mp.currentPosition)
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
                // Sounding, not only told to play: 4 in a stall ran the web's clock ahead (review).
                put("readyState", audioReadyState(ready, c?.mp?.isPlaying == true))
                put("rate", rate.toDouble())
            }
        }

        private fun emit(type: String, time: Double? = null) {
            // The 🌙 timer counts while it plays only.
            when (type) {
                // Armed only as it starts: a second "play" while loading (already counting) cancelled it (review).
                "play" -> countdown.start()?.let(::armSleep)
                "pause", "ended" -> { countdown.stop(); cancelSleep() }
            }
            notifyListeners("audio", event(type, time))
        }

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
            if (seg != artSeg) {
                artSeg = seg
                CoverArt.prepare(context, artAhead(sched.segments.map { it.art }, seg))
            }
            val media = cur?.takeIf { it.prepared }?.let { msToSeconds(it.mp.duration) } ?: 0.0
            MediaHook.update?.invoke(
                MediaState(g.title, g.artist, playing() || gapStart != null, sessionPosition(g, at), sessionLength(g, sched, media), rate.toDouble(), g.art,
                    tracks = g.span != null),
            )
        }

        fun setSchedule(value: Schedule?) {
            // A switch waiting on the next chapter holds an index into the schedule being replaced:
            // follow the segment into the new one, or give the switch up and end where it is (review).
            var dropped = false
            if (pendingSwitch >= 0) {
                val target = schedule?.segments?.getOrNull(pendingSwitch)
                val moved = if (target != null && value != null) remapPendingSwitch(target, value.segments) else -1
                if (moved >= 0) pendingSwitch = moved else {
                    pendingSwitch = -1
                    releaseStandby()
                    dropped = true
                }
            }
            // A held part keeps its segment (offline, never ready for follow()): without it the
            // next ▶ ended the session.
            val held = schedule?.segments?.getOrNull(seg)?.takeIf { cur?.held == true }
            schedule = value
            seg = if (held != null && value != null) remapPendingSwitch(held, value.segments) else -1
            // A gap under way outlasts it: the page re-sends one as the player goes on into the
            // next chapter, which cut the breath to nothing.
            // Each part's card drawn now: at a part's start it's swapped in at once.
            artSeg = -1
            value?.let { sched -> CoverArt.prepare(context, artAhead(sched.segments.map { it.art }, 0)) }
            if (value == null) {
                if (pendingSwitch < 0) releaseStandby()
                return
            }
            if (cur?.ready == true) follow()
            if (dropped) return pauseAt(pos())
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

        private fun cancelGap(): Boolean {
            val g = gapStart ?: return false
            main.removeCallbacks(g)
            gapStart = null
            return true
        }

        /** [slot], held paused (still told to play) through segment [index]'s gap, then started; false if it has none. */
        private fun holdForGap(slot: Slot, index: Int): Boolean {
            val ms = schedule?.segments?.getOrNull(index)?.let(::gapMs)?.takeIf { it > 0 } ?: return false
            slot.mp.pause()
            wantPlay = true
            val g = Runnable {
                gapStart = null
                // Not by segment: a schedule re-sent meanwhile (the page's, as it goes on) moves it.
                if (cur === slot && wantPlay) start(slot)
            }
            gapStart = g
            main.postDelayed(g, ms)
            return true
        }

        /** Moves on to segment [index]: the same stream seeks, another is swapped in. */
        private fun switchTo(index: Int, wait: Boolean = true) {
            val sched = schedule ?: return
            val c = cur ?: return
            val s = sched.segments[index]
            if (s.url == c.url) {
                recorder.end(pos())
                seg = index
                jumping = true
                seekTo(c.mp, s.start)
                if (!(wait && holdForGap(c, index)) && !playing()) resumeOn(c)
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
            pendingWait = wait
            if (next.ready) return swap()
            // Not ready yet: wait for it rather than overrun the end; still "playing" to the web.
            recorder.end(pos())
            wantPlay = true
            c.mp.pause()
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
            old?.mp?.release()
            // Refused, as in start(): played once a call ends, and a pending ▶ fails (review).
            if (!focus()) {
                resumeOnGain = focusLost
                stopped(keepFocus = focusLost)
                // The next part's first, as hold() does: the web drops a "pause" naming a stream not its own (review).
                emit("segment")
                emit("pause")
                playCall?.reject("audio focus refused")
                playCall = null
                updateSession(g.start)
                return
            }
            noisyListener.on()
            applyRate(next.mp)
            // Held through a gap: silent, but playing as far as the web and the lock screen go.
            if (!(pendingWait && holdForGap(next, index))) {
                next.mp.play()
                recorder.begin(next.url, g.start)
            }
            pendingWait = true
            emit("segment")
            // After a wait for it ("waiting"), the web's ▶ spun on through the part (review).
            emit("playing")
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

        /** An ExoPlayer for [url], loading it from [at]. */
        private fun open(url: String, at: Double): Slot {
            val player = ExoPlayer.Builder(context)
                // Focus and the headphones' unplugging are handled here, as before, not by the player.
                .setAudioAttributes(
                    AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(),
                    false,
                )
                .setHandleAudioBecomingNoisy(false)
                // Kept awake while it streams, the screen off: only if the manifest already declares the lock.
                .setWakeMode(if (wake) C.WAKE_MODE_NETWORK else C.WAKE_MODE_NONE)
                .build()
            val slot = Slot(url, at, player)
            setVolume(player)
            player.addListener(object : ExoState.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    when (state) {
                        ExoState.STATE_READY -> ready(slot)
                        ExoState.STATE_BUFFERING ->
                            // Run dry while playing (not a load or a seek): said, as the element's waiting.
                            if (slot === cur && slot.ready && !slot.seeking && player.playWhenReady) emit("waiting")
                        ExoState.STATE_ENDED -> ended(slot)
                        else -> Unit
                    }
                }

                override fun onPlayerError(error: PlaybackException) {
                    when (failureAction(slot === cur, slot === standby, pendingSwitch >= 0, slot.ready || slot.held)) {
                        FailureAction.Hold -> hold(slot)
                        FailureAction.Fail -> fail()
                        FailureAction.DropStandby -> releaseStandby()
                        FailureAction.Ignore -> Unit
                    }
                }
            })
            try {
                player.setMediaItem(MediaItem.fromUri(url), Math.round(at * 1000).coerceAtLeast(0))
                player.prepare()
            } catch (e: Exception) {
                player.release()
                throw e
            }
            return slot
        }

        /** Ready: first at its start (MediaPlayer's prepared and first seek), after a seek, or after running dry. */
        private fun ready(slot: Slot) {
            if (!slot.ready) {
                slot.prepared = true
                slot.ready = true
                if (slot === cur) {
                    follow()
                    if (slot.held) prepareAhead()
                    emit("loadedmetadata")
                    emit("durationchange")
                    if (wantPlay) start(slot)
                } else if (slot === standby && pendingSwitch >= 0) {
                    swap()
                }
                return
            }
            if (slot.seeking) {
                slot.seeking = false
                if (slot !== cur) return
                jumping = false
                // Asked to play while it sought (a replay from the start, another
                // chapter of the same stream): it starts where it landed (review).
                if (wantPlay && !playing() && gapStart == null) start(slot)
                follow()
                emit("seeked")
                emit("timeupdate")
                arm()
                return
            }
            if (slot === cur && slot.mp.playWhenReady) emit("playing")
        }

        private fun ended(slot: Slot) {
            if (slot !== cur) return
            // A segment without an end ran to the stream's: on to the next.
            val next = seg + 1
            if (seg >= 0 && schedule?.segments?.size?.let { next < it } == true) {
                // Sought there while paused: stays so, and ▶ moves on (resumeFrom).
                if (movesOnAtEnd(wantPlay, slot.mp.playWhenReady)) switchTo(next) else updateSession()
            } else {
                // Not left told to play: a seek back would start it by itself.
                slot.mp.pause()
                stopped()
                emit("ended")
                // The lock screen and the shade too: they stayed on
                // PLAYING, the service in the foreground, with no sound.
                updateSession()
            }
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

        private var sleep: Runnable? = null
        private val countdown = SleepCountdown()

        private fun cancelSleep() {
            sleep?.let(main::removeCallbacks)
            sleep = null
        }

        private fun armSleep(delayMs: Long?) {
            cancelSleep()
            if (delayMs == null) return
            val task = Runnable { sleep = null; countdown.clear(); pause() }
            sleep = task
            main.postDelayed(task, delayMs)
        }

        /** Pauses as a user's pause would, after [delayMs] of playing; null cancels, and a new call replaces. */
        fun setSleep(delayMs: Long?) {
            val counting = sleepCounts(wantPlay, playing())
            countdown.set(delayMs, counting)
            armSleep(if (counting) delayMs else null)
        }

        /** Empty and silent, as after create. */
        private fun reset() {
            setSleep(null)
            stopped()
            playCall?.reject("reset")
            playCall = null
            wantPlay = false
            cancelGap()
            unwatchNetwork()
            pendingSwitch = -1
            jumping = false
            seg = -1
            cur?.mp?.release()
            cur = null
            releaseStandby()
        }

        /**
         * A stream that won't load (offline) after the session was under way: the part it was going to
         * stays the session, paused with its title and cover, and is loaded again when the network
         * is back, playing on if it was playing, or by ▶ (playtest: the session and its keys were gone).
         */
        private fun hold(slot: Slot) {
            val adopting = slot !== cur
            val index = if (adopting) pendingSwitch else seg
            val g = schedule?.segments?.getOrNull(index) ?: return fail()
            val resume = wantPlay || slot.mp.playWhenReady
            // Never prepared, pos() reads 0: the part's own start, where the page finds it (review).
            val at = if (adopting || !slot.prepared) g.start else pos()
            cancelGap()
            // Still ours to resume: an unplug or another app's playback must reach pause().
            stopped(keepFocus = resume || resumeOnGain)
            if (resume) {
                noisyListener.on()
                // Refused (a call): played once it ends instead.
                if (!focus()) resumeOnGain = focusLost
            }
            slot.mp.pause()
            pendingSwitch = -1
            if (adopting) {
                val old = cur
                standby = null
                cur = slot
                seg = index
                old?.mp?.release()
            }
            slot.failed = true
            slot.held = true
            slot.ready = false
            // A seek or jump that never landed must not leave ▶ waiting for it (review).
            afterHold(slot === cur, slot.seeking, jumping).let { (seeking, jump) ->
                slot.seeking = seeking
                jumping = jump
            }
            wantPlay = false
            resumeOnReturn = resume && !resumeOnGain
            // At the part's place (its stream not loaded yet reads 0:00): the page finds the part by it.
            if (adopting) emit("segment", at)
            emit("pause", at)
            playCall?.reject("paused")
            playCall = null
            emit("offline", at)
            updateSession(at)
            watchNetwork()
        }

        /** Whether the held part plays on once loaded: what it was doing when it failed. */
        private var resumeOnReturn = false
        private var netCallback: ConnectivityManager.NetworkCallback? = null

        private fun watchNetwork() {
            unwatchNetwork()
            val cm = context.getSystemService(ConnectivityManager::class.java) ?: return
            val back = ReturnWatch()
            if (cm.activeNetwork == null) back.update(online = false)
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    main.post { if (netCallback === this && back.update(online = true)) retry(resumeOnReturn) }
                }

                override fun onLost(network: Network) {
                    main.post { back.update(online = false) }
                }
            }
            try {
                cm.registerDefaultNetworkCallback(callback)
                netCallback = callback
            } catch (_: Exception) {
                // No network state to watch: ▶ loads it again.
            }
        }

        private fun unwatchNetwork() {
            val callback = netCallback ?: return
            netCallback = null
            try {
                context.getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(callback)
            } catch (_: Exception) {
                // Already gone.
            }
        }

        /** Loads the held part again; [play] plays it once ready. */
        private fun retry(play: Boolean) {
            val c = cur?.takeIf { it.failed } ?: return
            unwatchNetwork()
            c.failed = false
            if (play) {
                wantPlay = true
                emit("play")
            }
            c.mp.prepare()
        }

        private fun fail() {
            unwatchNetwork()
            val was = cur
            val at = pos()
            stopped()
            cur = null
            pendingSwitch = -1
            cancelGap()
            releaseStandby()
            wantPlay = false
            playCall?.reject("failed")
            playCall = null
            emit("error")
            // The page may be asleep: the lock screen and the shade say it stopped (review).
            updateSession(at)
            was?.mp?.release()
        }

        private fun seekTo(player: ExoPlayer, seconds: Double) {
            // Rounded: 4.02 s is 4019.999… ms, truncated short of a skip's end (review).
            val ms = Math.round(seconds * 1000).coerceAtLeast(0)
            listOfNotNull(cur, standby).firstOrNull { it.mp === player }?.seeking = true
            // Exact, as SEEK_CLOSEST was: ExoPlayer seeks to the sample by default.
            player.seekTo(ms)
        }

        fun play(call: PluginCall) {
            val c = cur ?: return call.reject("no stream")
            resumeOnGain = false
            if (playing()) return call.resolve()
            playCall?.reject("replaced")
            playCall = call
            wantPlay = true
            emit("play")
            if (c.failed) retry(false) else if (c.ready && !c.seeking) resumeFrom(c)
        }

        /** Starts [slot], or moves on when it already ran to its end while the next part loaded (review). */
        private fun resumeFrom(slot: Slot) {
            val next = seg + 1
            if (slot.mp.playbackState == ExoState.STATE_ENDED && seg >= 0 &&
                schedule?.segments?.let { next < it.size } == true
            ) {
                switchTo(next, wait = false)
                playCall?.resolve()
                playCall = null
            } else {
                start(slot)
            }
        }

        private fun start(slot: Slot) {
            // Refused (a call): not played over it, said as paused (review).
            if (!focus()) {
                wantPlay = false
                // During a call: played once it ends, as asked.
                resumeOnGain = focusLost
                // Paused first: the web takes the rejection as a pause only once it knows (review).
                emit("pause")
                playCall?.reject("audio focus refused")
                playCall = null
                updateSession()
                return
            }
            applyRate(slot.mp)
            slot.mp.play()
            noisyListener.on()
            wantPlay = false
            recorder.begin(slot.url, pos())
            emit("playing")
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
            arm()
            playCall?.resolve()
            playCall = null
            // The lock screen and the shade too, the page possibly asleep after a call (review).
            updateSession()
        }

        /** Playing on in the same player (after a completion, a seek to the next segment). */
        private fun resumeOn(slot: Slot) {
            applyRate(slot.mp)
            slot.mp.play()
            noisyListener.on()
            main.removeCallbacks(tick)
            main.postDelayed(tick, TIMEUPDATE_MS)
        }

        /** Paused by a call or an alarm, to play on once the focus comes back. */
        private var resumeOnGain = false

        /** The focus request kept through a call, the call having the focus meanwhile. */
        private var focusLost = false

        /** When the focus was lost to a call or prompt: a hold past the paused limit isn't resumed. */
        private var heldSince: Long? = null

        fun pause(transient: Boolean = false) {
            resumeOnGain = transient
            wantPlay = false
            resumeOnReturn = false
            cancelGap()
            pendingSwitch = -1
            val c = cur
            if (c != null && playing()) c.mp.pause()
            stopped(keepFocus = transient)
            // Paused before the pending play fails: the web then takes it as a pause, not an error (review).
            if (c != null) emit("pause")
            playCall?.reject("paused")
            playCall = null
            if (c != null) {
                // A headphone unplug or a lost focus pauses with the page asleep:
                // the lock screen and the shade must say so themselves.
                updateSession()
            }
        }

        /** Whatever ended the playing: no ticks, no focus, no headphone listener. */
        private fun stopped(keepFocus: Boolean = false) {
            main.removeCallbacks(tick)
            main.removeCallbacks(watch)
            if (cur != null) recorder.end(pos()) else recorder.close()
            // Kept through a hold: headphones unplugged during a call must not resume on the speaker (review).
            if (keepFocus) return
            noisyListener.off()
            focus?.let { AudioManagerCompat.abandonAudioFocusRequest(audio, it) }
            focus = null
            focusLost = false
        }

        /** Focus held, or just given: false when refused (a call under way), and nothing may play. */
        private fun focus(): Boolean {
            // Kept through a call, which has it till the gain.
            if (focus != null) return !focusLost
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
            if (AudioManagerCompat.requestAudioFocus(audio, request) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
            focus = request
            return true
        }

        fun seek(seconds: Double) {
            val c = cur ?: return
            if (!c.ready) {
                // Still loading: it loads from there instead.
                c.startAt = seconds
                c.mp.seekTo(Math.round(seconds * 1000).coerceAtLeast(0))
                return
            }
            if (recorder.isOpen) {
                recorder.tick(pos())
                recorder.begin(c.url, seconds)
            }
            // Waiting on the next stream: the seek wins, the switch is re-decided where it lands.
            if (pendingSwitch >= 0) {
                pendingSwitch = -1
            }
            // An explicit seek doesn't wait out a gap: it plays on where it lands.
            cancelGap()
            emit("seeking")
            seekTo(c.mp, seconds)
        }

        fun setRate(value: Float) {
            rate = value
            cur?.let { applyRate(it.mp) }
            emit("ratechange")
            if (playing()) arm()
        }

        /** Pitch kept; set while paused too, as ExoPlayer doesn't start for it. */
        private fun applyRate(player: ExoPlayer) {
            player.playbackParameters = PlaybackParameters(rate)
        }

        fun setMuted(value: Boolean) {
            muted = value
            cur?.let { setVolume(it.mp) }
            standby?.let { setVolume(it.mp) }
        }

        private fun setVolume(player: ExoPlayer) {
            player.volume = if (muted) 0f else 1f
        }

        fun release() {
            schedule = null
            reset()
        }
    }
}
