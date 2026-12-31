package org.capuchinhos.biblia.chrome

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.view.KeyEvent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.media.app.NotificationCompat.MediaStyle
import org.capuchinhos.biblia.R
import org.capuchinhos.biblia.audio.PausedLimit
import org.json.JSONObject

/**
 * What the web app's player sends (MediaChrome in native-chrome.types.ts):
 * the +365 audio loaded (NativeAudioPlugin plays it), shown to the system.
 */
/** The status bar's icon: the +365 logo's «+» during a +365 day (owner), as the iPhone's Dynamic Island; else the app's mark (owner). */
internal fun notificationIcon(art: CoverArtSpec?): Int =
    if (art is CoverArtSpec.Plan) R.drawable.ic_stat_plus else R.drawable.ic_stat_app

data class MediaState(
    val title: String,
    val artist: String,
    val playing: Boolean,
    /** Seconds into what is heard, whole. */
    val position: Double,
    /** Seconds; 0 while unknown. */
    val duration: Double,
    val rate: Double,
    /** The card drawn as the session's artwork (CoverArt.kt); none: no artwork. */
    val art: CoverArtSpec? = null,
    /** ⏮ ⏭ through what plays (a +365 day's parts), beside ±15 s (owner). */
    val tracks: Boolean = false,
) {
    companion object {
        fun from(json: JSONObject) = MediaState(
            title = json.optString("title"),
            artist = json.optString("artist"),
            playing = json.optBoolean("playing"),
            position = json.optDouble("position", 0.0),
            duration = json.optDouble("duration", 0.0),
            rate = json.optDouble("rate", 1.0),
            art = CoverArtSpec.from(json.optJSONObject("art")),
            tracks = json.optBoolean("tracks"),
        )
    }
}

/**
 * How the native audio player (NativeAudioPlugin) retitles the media session
 * on its own, the page asleep: set by NativeChromePlugin while it is loaded.
 * Main thread only.
 */
internal object MediaHook {
    var update: ((MediaState) -> Unit)? = null
}

internal const val NOTIFICATION_ID = 365

/** The notification a foreground start of [MediaCleanupService] shows. */
private const val EXTRA_NOTIFICATION = "notification"
private const val ACTION_STOP = "org.capuchinhos.biblia.MEDIA_SERVICE_STOP"

/** The skip the player's buttons and the shade's make, in seconds. */
internal const val MEDIA_SKIP_SECONDS = 15

internal const val MEDIA_ACTIONS = PlaybackStateCompat.ACTION_PLAY or
    PlaybackStateCompat.ACTION_PAUSE or
    PlaybackStateCompat.ACTION_PLAY_PAUSE or
    PlaybackStateCompat.ACTION_SEEK_TO or
    PlaybackStateCompat.ACTION_REWIND or
    PlaybackStateCompat.ACTION_FAST_FORWARD

/** The position in milliseconds, never before the start nor past a known end. */
internal fun mediaPositionMs(state: MediaState): Long {
    val ms = (state.position * 1000).toLong().coerceAtLeast(0)
    return if (state.duration > 0) ms.coerceAtMost((state.duration * 1000).toLong()) else ms
}

/** The system runs the position on at this speed between updates: none when paused. */
internal fun mediaSpeed(state: MediaState): Float = if (state.playing) state.rate.toFloat() else 0f

/** What a new state changes for the system: nothing, only where it is, or what it shows. */
internal enum class MediaChange { None, Position, All }

/**
 * The page sends the state each second, as the position ticks; the system runs the position on by
 * itself. Republished only for what it doesn't know: the metadata (its cover a full-size bitmap, to
 * the system UI and Bluetooth) when what's shown changes, the position only on a jump. Each second
 * of it starved the audio: the voice broke up as the verses went by (owner).
 */
internal fun mediaChange(told: MediaState?, toldAtMs: Long, now: MediaState, nowAtMs: Long): MediaChange {
    if (told == null || told.title != now.title || told.artist != now.artist || told.art != now.art ||
        told.duration != now.duration || told.tracks != now.tracks || told.playing != now.playing ||
        told.rate != now.rate
    ) {
        return MediaChange.All
    }
    val ran = (nowAtMs - toldAtMs) / 1000.0 * (if (told.playing) told.rate else 0.0)
    return if (kotlin.math.abs(told.position + ran - now.position) > POSITION_SLACK_S) MediaChange.Position else MediaChange.None
}

/** How far the page's whole seconds may be from the system's own running position. */
private const val POSITION_SLACK_S = 1.5

/** Unknown length is -1 in the metadata, not 0. */
internal fun mediaDurationMs(state: MediaState): Long = if (state.duration > 0) (state.duration * 1000).toLong() else -1L

/**
 * About a minute after the app leaves the screen, Chromium stops running its
 * hidden, silent page (the native player plays, not the page): a media
 * button's action then waits for the app to be opened. The page is shown for
 * the button, the app staying off screen, and hidden again once the web has
 * answered (its next setMedia).
 */
internal class PageWake {
    private var stopped = false
    private var woken = false

    fun start() {
        stopped = false
        woken = false
    }

    fun stop() {
        stopped = true
    }

    /** A button pressed: whether to show the page first. */
    fun press(): Boolean {
        if (stopped) woken = true
        return stopped
    }

    /** The web answered: whether to hide the page again. */
    fun answered(): Boolean = woken.also { woken = false }
}

/** The web's action for the system's request: ids of NativeChromeAction ("media-…"). */
internal fun mediaSkipSeconds(forward: Boolean): Int = if (forward) MEDIA_SKIP_SECONDS else -MEDIA_SKIP_SECONDS

/**
 * Whether the media service must be (re)started: never [started] for this session, or no longer
 * [alive]. Android 17 takes a service paused 10 minutes out of the foreground and, the app off
 * screen, stops it a minute later; audio resumed without one is frozen in the background.
 */
internal fun mustStartMediaService(started: Boolean, alive: Boolean): Boolean = !started || !alive

/**
 * The system's media session and its notification while +365 audio is loaded:
 * lock screen, shade and headset buttons. It only shows; the web player
 * decides, and is asked back through [send] (media-play, media-pause,
 * media-skip, media-seek). The notification is a foreground service's, playing
 * or paused, until listening ends: without one, about two minutes into the
 * background Android freezes the app and its WebView renderer, and the paused
 * native player's stream, calling into the frozen app, gets it killed when a
 * button thaws it. (Chromium stops the hidden page itself sooner: [PageWake].)
 */
internal class MediaSessionBridge(
    private val context: Context,
    private val send: (String, Int?) -> Unit,
) {
    private var session: MediaSessionCompat? = null
    private var listening = false
    private var shown = false
    private var foreground = false
    private val handler = Handler(Looper.getMainLooper())

    // Paused for good: the notification's ▶ no longer resumes, the service goes. An inexact alarm, which needs no
    // permission and fires in Doze too, but up to three quarters of the time late: the screen coming on also looks.
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private val pausedLimit = PausedLimit(
        now = SystemClock::elapsedRealtime,
        arm = { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, it, intent(PAUSED_LIMIT)) },
        disarm = { alarms.cancel(intent(PAUSED_LIMIT)) },
    )

    private val actions = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                PLAY_PAUSE -> send(if (last?.playing == true) "media-pause" else "media-play", null)
                BACK -> send("media-skip", mediaSkipSeconds(false))
                FORWARD -> send("media-skip", mediaSkipSeconds(true))
                PREVIOUS -> send("media-previous", null)
                NEXT -> send("media-next", null)
                PAUSED_LIMIT, Intent.ACTION_SCREEN_ON -> if (pausedLimit.reached()) end()
            }
        }
    }
    private var last: MediaState? = null
    /** What the system was last told, and when: what it runs the position on from. */
    private var told: MediaState? = null
    private var toldAt = 0L

    init {
        // A notification left by a process that died holds buttons nothing answers.
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    }

    fun update(state: MediaState?) {
        if (state == null) {
            end()
            return
        }
        last = state
        pausedLimit.update(state.playing)
        val fresh = session == null
        val session = session ?: start()
        val now = SystemClock.elapsedRealtime()
        val change = if (fresh) MediaChange.All else mediaChange(told, toldAt, state, now)
        if (change == MediaChange.None) return
        told = state
        toldAt = now
        if (change == MediaChange.Position) return setPlayback(session, state)
        val spec = state.art
        val art = spec?.let { CoverArt.cached(it) }
        applyMetadata(session, state, art)
        // A miss shows no art for now: drawn off the main thread, then put on if it is still what plays.
        if (spec != null && art == null) {
            CoverArt.render(context, spec) { drawn ->
                if (drawn != null) {
                    handler.post {
                        val now = last
                        val live = this.session
                        if (now != null && live != null && artStillCurrent(now.art, spec)) applyMetadata(live, now, drawn)
                    }
                }
            }
        }
    }

    private fun applyMetadata(session: MediaSessionCompat, state: MediaState, art: CoverBitmaps?) {
        session.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, state.title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, state.artist)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, mediaDurationMs(state))
                .apply {
                    if (art != null) {
                        putBitmap(MediaMetadataCompat.METADATA_KEY_ART, art.full)
                        putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art.full)
                    }
                }
                .build(),
        )
        setPlayback(session, state)
        notify(session, state, art?.small)
    }

    private fun setPlayback(session: MediaSessionCompat, state: MediaState) {
        session.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(
                    if (state.tracks) {
                        MEDIA_ACTIONS or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                    } else {
                        MEDIA_ACTIONS
                    },
                )
                // Android 13+ draws the session's buttons, not the
                // notification's: ±15 s are custom actions there.
                .addCustomAction(
                    PlaybackStateCompat.CustomAction.Builder(BACK, "Recuar 15 segundos", R.drawable.ic_replay_15).build(),
                )
                .addCustomAction(
                    PlaybackStateCompat.CustomAction.Builder(FORWARD, "Avançar 15 segundos", R.drawable.ic_forward_15).build(),
                )
                .setState(
                    if (state.playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
                    mediaPositionMs(state),
                    mediaSpeed(state),
                )
                .build(),
        )
    }

    /**
     * Releases this bridge's own session and receiver; [shared] also takes down the
     * notification, the foreground service and the paused limit's alarm, which a newer instance may
     * own after a quick relaunch (review: a late destroy left the old session alive, its idle timer
     * stopping the new one's service).
     */
    fun end(shared: Boolean = true) {
        last = null
        told = null
        if (shared) pausedLimit.clear()
        val started = foreground && shared
        foreground = false
        session?.apply {
            isActive = false
            release()
        }
        session = null
        if (shown && shared) NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
        shown = false
        // Told, not stopped: queued after its start, it goes foreground before it
        // stops. stopService racing ahead of onStartCommand crashed the app
        // ("startForegroundService() did not then call startForeground()", review).
        if (started) {
            try {
                context.startService(Intent(context, MediaCleanupService::class.java).setAction(ACTION_STOP))
            } catch (_: IllegalStateException) {
                context.stopService(Intent(context, MediaCleanupService::class.java))
            }
        }
        if (listening) {
            try {
                context.unregisterReceiver(actions)
            } catch (_: IllegalArgumentException) {
                // Not registered.
            }
            listening = false
        }
    }

    private fun start(): MediaSessionCompat {
        val created = MediaSessionCompat(context, "Biblia").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() = send("media-play", null)
                override fun onPause() = send("media-pause", null)
                override fun onRewind() = send("media-skip", mediaSkipSeconds(false))
                override fun onFastForward() = send("media-skip", mediaSkipSeconds(true))
                override fun onSeekTo(pos: Long) = send("media-seek", (pos / 1000).toInt())
                override fun onSkipToPrevious() = send("media-previous", null)
                override fun onSkipToNext() = send("media-next", null)
                // A car's or headset's ⏮ ⏭: Android drops them unless the
                // actions above are offered, and a chapter's card has neither
                // button (review).
                override fun onMediaButtonEvent(mediaButtonEvent: Intent): Boolean {
                    val key = IntentCompat.getParcelableExtra(mediaButtonEvent, Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
                    val action = key?.let { mediaKeyAction(it.keyCode) } ?: return super.onMediaButtonEvent(mediaButtonEvent)
                    if (key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) send(action, null)
                    return true
                }
                override fun onCustomAction(action: String?, extras: Bundle?) {
                    when (action) {
                        BACK -> send("media-skip", mediaSkipSeconds(false))
                        FORWARD -> send("media-skip", mediaSkipSeconds(true))
                    }
                }
            })
            isActive = true
        }
        val filter = IntentFilter().apply {
            addAction(PLAY_PAUSE)
            addAction(BACK)
            addAction(FORWARD)
            addAction(PREVIOUS)
            addAction(NEXT)
            addAction(PAUSED_LIMIT)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        ContextCompat.registerReceiver(context, actions, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        listening = true
        session = created
        return created
    }

    private fun intent(action: String) = PendingIntent.getBroadcast(
        context,
        0,
        Intent(action).setPackage(context.packageName),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    // No POST_NOTIFICATIONS check: Android 13+ exempts a MediaStyle notification
    // carrying a media session token (as this one does) from that permission.
    @SuppressLint("MissingPermission")
    private fun notify(session: MediaSessionCompat, state: MediaState, art: Bitmap?) {
        val manager = NotificationManagerCompat.from(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Áudio", NotificationManager.IMPORTANCE_LOW),
            )
        }
        val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(notificationIcon(state.art))
            .setContentTitle(state.title)
            .setContentText(state.artist)
            .setContentIntent(open)
            .setLargeIcon(art)
            .setOnlyAlertOnce(true)
            .setOngoing(state.playing)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        // A +365 day's parts: ⏮ and ⏭ either side of ±15 s.
        if (state.tracks) builder.addAction(R.drawable.ic_skip_previous_filled, "Parte anterior", intent(PREVIOUS))
        builder
            .addAction(R.drawable.ic_replay_15, "Recuar 15 segundos", intent(BACK))
            .addAction(
                if (state.playing) R.drawable.ic_pause_filled else R.drawable.ic_play_arrow_filled,
                if (state.playing) "Pausa" else "Reproduzir",
                intent(PLAY_PAUSE),
            )
            .addAction(R.drawable.ic_forward_15, "Avançar 15 segundos", intent(FORWARD))
        if (state.tracks) builder.addAction(R.drawable.ic_skip_next_filled, "Parte seguinte", intent(NEXT))
        // Compact: −15 ▶ +15, the same three with ⏮ ⏭ around them.
        val compact = if (state.tracks) intArrayOf(1, 2, 3) else intArrayOf(0, 1, 2)
        val notification = builder
            .setStyle(MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(*compact))
            .build()
        manager.notify(NOTIFICATION_ID, notification)
        shown = true
        // Once while the service lives: later notifications on the same id update the
        // service's. Started, it is also told when the task is swiped away.
        if (!mustStartMediaService(foreground, MediaCleanupService.alive)) return
        try {
            ContextCompat.startForegroundService(
                context,
                Intent(context, MediaCleanupService::class.java).putExtra(EXTRA_NOTIFICATION, notification),
            )
            foreground = true
        } catch (_: RuntimeException) {
            // IllegalStateException, or a transaction too large on an old Android (review).
            // Not allowed from the background: the next update tries again,
            // and the next launch cancels a notification left behind.
        }
    }

    private companion object {
        const val CHANNEL = "media"
        const val PLAY_PAUSE = "org.capuchinhos.biblia.MEDIA_PLAY_PAUSE"
        const val BACK = "org.capuchinhos.biblia.MEDIA_BACK"
        const val FORWARD = "org.capuchinhos.biblia.MEDIA_FORWARD"
        const val PREVIOUS = "org.capuchinhos.biblia.MEDIA_PREVIOUS"
        const val NEXT = "org.capuchinhos.biblia.MEDIA_NEXT"
        const val PAUSED_LIMIT = "org.capuchinhos.biblia.MEDIA_PAUSED_LIMIT"
    }
}

/**
 * Keeps the app from being frozen while +365 audio is loaded (a media
 * playback foreground service, the media notification its own), and hears the
 * task swiped from recents (a started service with stopWithTask off gets
 * onTaskRemoved) to take the notification down, since the process can die
 * without any other cleanup.
 */
internal class MediaCleanupService : Service() {
    companion object {
        /** Between its onCreate and onDestroy: the system stops it by itself too. Main thread only. */
        var alive = false
            private set
    }

    override fun onCreate() {
        super.onCreate()
        alive = true
    }

    override fun onDestroy() {
        alive = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Listening ended (MediaSessionHolder.end): after the start before it.
        if (intent?.action == ACTION_STOP) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            // Not if new media started since: a stop by id leaves its start, which must reach startForeground (review: crash).
            stopSelf(startId)
            return START_NOT_STICKY
        }
        val notification = intent?.let { IntentCompat.getParcelableExtra(it, EXTRA_NOTIFICATION, Notification::class.java) }
        if (notification != null) {
            // Types are Android 10+; ServiceCompat drops it below.
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
        }
        return START_NOT_STICKY
    }

    // Only when the task goes: Android also stops an idle started service
    // about a minute into the background, which, cancelling here, took a
    // paused notification away. end() cancels it when listening ends.
    override fun onTaskRemoved(rootIntent: Intent?) {
        NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID)
        stopSelf()
    }
}

/** What a ⏮ or ⏭ key asks of the page; null for any other. */
internal fun mediaKeyAction(keyCode: Int): String? = when (keyCode) {
    KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "media-previous"
    KeyEvent.KEYCODE_MEDIA_NEXT -> "media-next"
    else -> null
}
