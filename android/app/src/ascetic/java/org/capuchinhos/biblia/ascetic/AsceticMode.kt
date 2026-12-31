package org.capuchinhos.biblia.ascetic

import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Process
import android.provider.Settings
import android.telecom.TelecomManager
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import java.time.LocalDate

/** What was read on [day], the last one anything was. */
data class Reading(val day: Long, val seconds: Int = 0, val chapter: Boolean = false) {
    fun on(today: Long): Reading = if (day == today) this else Reading(today)

    /** [minutes]: 0 for one chapter instead. */
    fun fulfils(minutes: Int): Boolean = if (minutes == 0) chapter else seconds >= minutes * 60
}

data class InstalledApp(val id: String, val name: String)

/** The feeds most people mean, offered first where installed. */
private val SUGGESTED = listOf(
    "com.instagram.android",
    "com.zhiliaoapp.musically",
    "com.ss.android.ugc.trill",
    "com.facebook.katana",
    "com.google.android.youtube",
    "com.twitter.android",
    "com.snapchat.android",
    "com.reddit.frontpage",
)

/**
 * «Modo ascético»: the apps the reader picks stay blocked each day until a
 * chapter is read, or for as many minutes as they choose. As the iOS app's
 * (AsceticMode.swift), but Android blocks nothing for us: [AsceticService] does.
 */
class AsceticMode(private val context: Context) {
    private val prefs = context.getSharedPreferences("ascetic", Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", false)
        set(value) {
            if (value == enabled) return
            prefs.edit { putBoolean("enabled", value) }
            onToggle?.invoke(value) ?: prefs.edit { putBoolean("untold", !prefs.getBoolean("untold", false)) }
        }

    /** Tells [onToggle] of a change made with the reader closed; one undone since is none. */
    fun tellToggle() {
        if (!prefs.getBoolean("untold", false)) return
        prefs.edit { remove("untold") }
        onToggle?.invoke(enabled)
    }

    /** The minutes to read each day; 0 for one chapter instead. */
    var minutes: Int
        get() = prefs.getInt("minutes", 0)
        set(value) = prefs.edit { putInt("minutes", value) }

    var apps: Set<String>
        get() = prefs.getStringSet("apps", null).orEmpty().toSet()
        set(value) = prefs.edit { putStringSet("apps", value) }

    private var reading: Reading
        get() = Reading(prefs.getLong("day", 0), prefs.getInt("seconds", 0), prefs.getBoolean("chapter", false))
            .on(LocalDate.now().toEpochDay())
        set(value) = prefs.edit {
            putLong("day", value.day)
            putInt("seconds", value.seconds)
            putBoolean("chapter", value.chapter)
        }

    val locked: Boolean get() = enabled && !reading.fulfils(minutes)

    /** Adds to the day's reading; whether that is what unblocked the apps. */
    fun read(seconds: Int, chapter: Boolean): Boolean {
        val wasLocked = locked
        val today = reading
        reading = today.copy(seconds = today.seconds + seconds, chapter = today.chapter || chapter)
        return canBlock && wasLocked && !locked && apps.isNotEmpty()
    }

    /** What is left to read, for the settings and the blocking screen. */
    val toRead: String
        get() {
            if (minutes == 0) return "Leia um capítulo com calma, até ao fim, para as desbloquear."
            val left = (minutes * 60 - reading.seconds + 59) / 60
            return if (left == 1) "Falta 1 minuto de leitura." else "Faltam $left minutos de leitura."
        }

    val canSeeUsage: Boolean
        get() {
            val ops = context.getSystemService(AppOpsManager::class.java)
            @Suppress("DEPRECATION") // Its replacement needs Android 10.
            val mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
            return mode == AppOpsManager.MODE_ALLOWED
        }

    /** Also what lets the service open the blocking screen from the background. */
    val canCover: Boolean get() = Settings.canDrawOverlays(context)

    val canBlock: Boolean get() = canSeeUsage && canCover

    /** Starts or stops the watching, as the settings now ask. */
    fun update() {
        val service = Intent(context, AsceticService::class.java)
        if (enabled && apps.isNotEmpty() && canBlock) {
            ContextCompat.startForegroundService(context, service)
        } else {
            context.stopService(service)
        }
    }

    /** Asked at the time: an app chosen before can be the phone's dialler by now. */
    fun blocks(app: String): Boolean = app in apps && app !in essential()

    /** What a phone can't do without. */
    private fun essential(): List<String> {
        val home = context.packageManager.queryIntentActivities(
            Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_ALL,
        ).map { it.activityInfo.packageName }
        val phone = context.getSystemService(TelecomManager::class.java)?.defaultDialerPackage
        return home + listOfNotNull(context.packageName, phone, "com.android.settings")
    }

    /** The apps to choose from, those suggested first. */
    fun choices(): Pair<List<InstalledApp>, List<InstalledApp>> {
        val packages = context.packageManager
        val kept = essential()
        return packages.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { InstalledApp(it.activityInfo.packageName, it.loadLabel(packages).toString()) }
            .distinctBy { it.id }
            .filter { it.id !in kept }
            .sortedBy { it.name.lowercase() }
            .partition { it.id in SUGGESTED }
    }

    companion object {
        /** Told as the reader turns it on or off, for the page's statistics. */
        var onToggle: ((Boolean) -> Unit)? = null
    }
}
