package org.capuchinhos.biblia

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/** A change the activity doesn't claim recreates it: the splash replays, open sheets are lost. */
class ManifestConfigChangesTest {
    @Test
    fun theActivityKeepsItselfThroughADarkModeSwitch() {
        val manifest = DocumentBuilderFactory.newInstance().newDocumentBuilder()
            .parse(File("src/main/AndroidManifest.xml"))
        val activity = manifest.getElementsByTagName("activity").item(0) as Element
        val handled = activity.getAttribute("android:configChanges").split("|")
        // /e/OS swaps asset paths along with the night mode.
        assertTrue(handled.containsAll(listOf("uiMode", "assetsPaths")))
    }
}
