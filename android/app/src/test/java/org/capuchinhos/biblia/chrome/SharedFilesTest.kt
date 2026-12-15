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
}
