package org.capuchinhos.biblia.ascetic

import android.annotation.SuppressLint
import android.app.usage.UsageEvents.Event

/** The gap Android may leave between pausing an activity and stopping it. */
private const val STOPS_WITHIN_MS = 10_000L

/**
 * The apps on screen, from Android's usage events: two in split screen, where
 * going from one to the other writes no event. The same event may come twice.
 */
class AppsOnScreen {
    private val resumed = linkedSetOf<Pair<String, String?>>()
    private val pausedAt = mutableMapOf<Pair<String, String?>, Long>()

    val packages: List<String> get() = resumed.map { it.first }

    // The names from before Android 10, which never sends the newer events.
    @Suppress("DEPRECATION")
    @SuppressLint("InlinedApi")
    fun on(type: Int, app: String, activity: String?, time: Long) {
        val key = app to activity
        when (type) {
            Event.MOVE_TO_FOREGROUND -> {
                // It covers the whole screen, so nothing left here can still show.
                if (activity == BlockedActivity::class.java.name) resumed.clear()
                resumed += key
            }
            Event.MOVE_TO_BACKGROUND -> {
                resumed -= key
                pausedAt[key] = time
            }
            // After a crash there is no pause. After a pause, the one that stops
            // can be an older copy of the activity now on screen.
            Event.ACTIVITY_STOPPED -> if (time - (pausedAt[key] ?: 0) > STOPS_WITHIN_MS) resumed -= key
            Event.DEVICE_SHUTDOWN, Event.DEVICE_STARTUP -> resumed.clear()
        }
    }
}
