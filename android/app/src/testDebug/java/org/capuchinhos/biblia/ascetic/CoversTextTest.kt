package org.capuchinhos.biblia.ascetic

import org.capuchinhos.biblia.chrome.FootnotesSheetState
import org.capuchinhos.biblia.chrome.Sheet
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CoversTextTest {
    @Test
    fun `time stops under a sheet, but not under footnotes`() {
        assertFalse(coversText(null))
        assertFalse(coversText(Sheet.Footnotes(FootnotesSheetState(title = "", fontScale = 1f, notes = emptyList()))))
        assertTrue(coversText(Sheet.Appearance))
    }
}
