package org.capuchinhos.biblia.ascetic

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.capuchinhos.biblia.R

private const val CHANNEL = "ascetic"
/** How long an app may have been in front when the watching starts. */
private const val LOOK_BACK_MS = 24 * 60 * 60_000L

/** Watches which app is in front, and puts [BlockedActivity] over the blocked ones. */
class AsceticService : Service() {
    private val mode by lazy { AsceticMode(this) }
    private val handler = Handler(Looper.getMainLooper())
    private val power by lazy { getSystemService(PowerManager::class.java) }
    private val usage by lazy { getSystemService(UsageStatsManager::class.java) }
    private var seenUntil = System.currentTimeMillis() - LOOK_BACK_MS
    private var inFront: String? = null

    // shortcut: asks twice a second while the screen is on, measure the battery
    // it takes before any release.
    private val look = object : Runnable {
        override fun run() {
            if (power.isInteractive && mode.locked) check()
            handler.postDelayed(this, 500)
        }
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Modo ascético", NotificationManager.IMPORTANCE_LOW),
        )
        val settings = Intent(this, AsceticModeActivity::class.java)
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_lock)
            .setContentTitle("Modo ascético ativo")
            .setContentIntent(PendingIntent.getActivity(this, 0, settings, PendingIntent.FLAG_IMMUTABLE))
            .build()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }
        ServiceCompat.startForeground(this, 365, notification, type)
        handler.removeCallbacks(look)
        handler.post(look)
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(look)
        super.onDestroy()
    }

    private fun check() {
        val now = System.currentTimeMillis()
        // From the last look, hours ago if the apps were unblocked since: one
        // opened then may still be in front. Overlapping it, as events can be
        // written a little late.
        val events = usage.queryEvents(seenUntil - 2_000, now)
        val event = UsageEvents.Event()
        while (events.getNextEvent(event)) {
            // ACTIVITY_RESUMED, by the name it had before Android 10.
            @Suppress("DEPRECATION")
            if (event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) inFront = event.packageName
        }
        seenUntil = now
        val app = inFront ?: return
        if (mode.blocks(app)) startActivity(BlockedActivity.intent(this, app))
    }
}

/** The watching goes on after a restart or an update. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = AsceticMode(context).update()
}
