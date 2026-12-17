package org.capuchinhos.biblia.chrome

import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedFilesTest {
    @Test
    fun refusesBadNames() {
        for (name in listOf("", "a/b.json", "a\\b.json", "..", "../x.json", "a..b")) {
            assertFalse(name, SharedFiles.isSafeName(name))
        }
    }

    @Test
    fun acceptsAGoodNameAndWritesUtf8() {
        val dir = Files.createTempDirectory("shared").toFile().resolve("shared")
        assertTrue(SharedFiles.isSafeName("biblia-notas-2026-12-15.json"))
        val file = SharedFiles.write(dir, "biblia-notas-2026-12-15.json", "{\"nota\":\"Graça\"}")
        assertEquals("{\"nota\":\"Graça\"}", file?.readText(Charsets.UTF_8))
    }

    @Test
    fun writesNothingForABadName() {
        val dir = Files.createTempDirectory("shared").toFile()
        assertNull(SharedFiles.write(dir, "../x.json", "{}"))
        assertEquals(0, dir.list()?.size)
    }

    @Test
    fun readsACopyUpToTheLimit() {
        assertEquals("{\"nota\":\"Graça\"}", SharedFiles.readText("{\"nota\":\"Graça\"}".byteInputStream()))
        assertEquals("abcd", SharedFiles.readText("abcd".byteInputStream(), max = 4))
    }

    // Whatever size the provider says, more than the web takes isn't read.
    @Test
    fun refusesACopyOverTheLimit() {
        assertNull(SharedFiles.readText("abcde".byteInputStream(), max = 4))
        assertNull(SharedFiles.readText(ByteArray(SharedFiles.RESTORE_MAX_BYTES + 1).inputStream()))
    }

    @Test
    fun refusesAnUnreadableCopy() {
        val broken = object : java.io.InputStream() {
            override fun read(): Int = throw java.io.IOException("gone")
        }
        assertNull(SharedFiles.readText(broken))
    }

    // Saved with a BOM by some editor: still a copy. A later U+FEFF is text.
    @Test
    fun dropsOnlyALeadingBom() {
        val bytes = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + "{\"a\":\"x\uFEFFy\"}".toByteArray(Charsets.UTF_8)
        assertEquals("{\"a\":\"x\uFEFFy\"}", SharedFiles.readText(bytes.inputStream()))
    }
}
