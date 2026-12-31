package org.capuchinhos.biblia.ascetic

import android.app.usage.UsageEvents.Event.ACTIVITY_PAUSED
import android.app.usage.UsageEvents.Event.ACTIVITY_RESUMED
import android.app.usage.UsageEvents.Event.ACTIVITY_STOPPED
import android.app.usage.UsageEvents.Event.DEVICE_STARTUP
import org.junit.Assert.assertEquals
import org.junit.Test

class AppsOnScreenTest {
    private val apps = AppsOnScreen()

    @Test
    fun `both halves of a split screen are on screen, whichever came last`() {
        apps.on(ACTIVITY_RESUMED, "video", "Main", 1_000)
        apps.on(ACTIVITY_RESUMED, "browser", "Main", 2_000)
        assertEquals(listOf("video", "browser"), apps.packages)
        apps.on(ACTIVITY_PAUSED, "video", "Main", 3_000)
        assertEquals(listOf("browser"), apps.packages)
    }

    @Test
    fun `an app stays on screen as an older copy of its activity stops, also read twice`() {
        apps.on(ACTIVITY_RESUMED, "video", "Main", 1_000)
        apps.on(ACTIVITY_PAUSED, "video", "Main", 60_000)
        repeat(2) {
            apps.on(ACTIVITY_RESUMED, "video", "Main", 60_100)
            apps.on(ACTIVITY_STOPPED, "video", "Main", 60_900)
            assertEquals(listOf("video"), apps.packages)
        }
    }

    @Test
    fun `an app that crashed, with no pause, is gone`() {
        apps.on(ACTIVITY_RESUMED, "video", "Main", 1_000)
        apps.on(ACTIVITY_STOPPED, "video", "Main", 60_000)
        assertEquals(emptyList<String>(), apps.packages)
    }

    @Test
    fun `nothing is left under the blocking screen, nor after a restart`() {
        apps.on(ACTIVITY_RESUMED, "video", "Main", 1_000)
        apps.on(ACTIVITY_RESUMED, "bible", BlockedActivity::class.java.name, 2_000)
        assertEquals(listOf("bible"), apps.packages)
        apps.on(ACTIVITY_RESUMED, "video", "Main", 3_000)
        apps.on(DEVICE_STARTUP, "android", null, 90_000)
        assertEquals(emptyList<String>(), apps.packages)
    }
}
