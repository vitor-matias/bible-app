package org.capuchinhos.biblia.chrome

import com.getcapacitor.annotation.CapacitorPlugin
import org.capuchinhos.biblia.audio.NativeAudioPlugin
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Capacitor registers a plugin only with its annotation on the class: a
 * declaration slipped between them (review) left the native bars, the +365
 * card and the media session unregistered, with only a log line.
 */
class PluginAnnotationTest {
    @Test
    fun bothPluginsCarryTheirCapacitorName() {
        assertEquals("NativeChrome", NativeChromePlugin::class.java.getAnnotation(CapacitorPlugin::class.java)?.name)
        assertEquals("NativeAudio", NativeAudioPlugin::class.java.getAnnotation(CapacitorPlugin::class.java)?.name)
    }
}
