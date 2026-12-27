package org.capuchinhos.biblia.ascetic

import org.capuchinhos.biblia.chrome.FootnotesSheetState
import org.capuchinhos.biblia.chrome.NoteSheetState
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

    @Test
    fun `in the note sheet, time goes on only when a footnote opened it`() {
        val footnotes = FootnotesSheetState(title = "", fontScale = 1f, notes = listOf(FootnotesSheetState.Note("1.", emptyList())))
        val note = NoteSheetState("Pr 11,20", "", "p", "f", canDelete = false)
        assertFalse(coversText(Sheet.Note(note.copy(footnotes = footnotes))))
        assertTrue(coversText(Sheet.Note(note.copy(footnotes = footnotes, noteFirst = true))))
        assertTrue(coversText(Sheet.Note(note)))
    }
}
