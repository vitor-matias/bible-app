package org.capuchinhos.biblia.chrome

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/**
 * MediaCleanupService runs in the foreground while +365 audio is loaded (Media.kt):
 * without its type and permissions, Android 14+ throws on startForeground.
 */
class MediaServiceManifestTest {
    private val android = "http://schemas.android.com/apk/res/android"

    /** What the manifest lacks for the media service to start in the foreground. */
    private fun problems(manifest: String): List<String> {
        val doc = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
            .newDocumentBuilder().parse(manifest.byteInputStream())
        fun named(tag: String) = doc.getElementsByTagName(tag).let { list ->
            (0 until list.length).map { (list.item(it) as Element).getAttributeNS(android, "name") to list.item(it) as Element }
        }
        val service = named("service").firstOrNull { it.first == ".chrome.MediaCleanupService" }?.second
            ?: return listOf("no service")
        val permissions = named("uses-permission").map { it.first }
        return listOfNotNull(
            "type".takeUnless { service.getAttributeNS(android, "foregroundServiceType").split("|").contains("mediaPlayback") },
            "FOREGROUND_SERVICE".takeUnless { "android.permission.FOREGROUND_SERVICE" in permissions },
            "FOREGROUND_SERVICE_MEDIA_PLAYBACK".takeUnless { "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" in permissions },
        )
    }

    @Test
    fun declaresTheMediaPlaybackForegroundService() {
        // Unit tests run in the module's directory.
        assertEquals(emptyList<String>(), problems(File("src/main/AndroidManifest.xml").readText()))
    }

    @Test
    fun catchesAPlainService() {
        val plain = """
            <manifest xmlns:android="$android">
                <application>
                    <service android:name=".chrome.MediaCleanupService" android:exported="false" />
                </application>
                <uses-permission android:name="android.permission.INTERNET" />
            </manifest>
        """.trimIndent()
        assertEquals(listOf("type", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MEDIA_PLAYBACK"), problems(plain))
        assertTrue(problems("<manifest xmlns:android=\"$android\"/>").contains("no service"))
    }
}
