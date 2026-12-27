package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import kotlinx.coroutines.launch
import org.junit.Test

/** One sheet at a time, and the one asked for while the last was closing. */
class SheetQueueTest {
    private val gone = mutableListOf<Sheet>()
    private val sheets = SheetQueue { gone += it }
    private val answers = mutableListOf<Boolean>()
    private val answer: (Boolean) -> Unit = { answers += it }

    @Test
    fun presentsOverNothing() {
        sheets.present(Sheet.Appearance, answer)
        assertSame(Sheet.Appearance, sheets.sheet)
        assertEquals(listOf(true), answers)
    }

    @Test
    fun refusesOverASheetThatStays() {
        sheets.present(Sheet.Appearance)
        val shown = sheets.presentation
        sheets.present(notes("b"), answer)
        assertSame(Sheet.Appearance, sheets.sheet)
        assertEquals(shown, sheets.presentation)
        assertEquals(listOf(false), answers)
    }

    @Test
    fun bringsUpWhatWaitedOnceTheClosingSheetIsGone() {
        val first = notes("a")
        sheets.present(first)
        sheets.closing(first)
        val next = notes("b")
        sheets.present(next, answer)
        assertSame(first, sheets.sheet)
        assertEquals(emptyList<Boolean>(), answers)

        sheets.dismissed(first)
        assertSame(next, sheets.sheet)
        assertEquals(listOf(true), answers)
        assertEquals(listOf<Sheet>(first), gone)
    }

    // One verse's notes, asked for as another's closed, stayed down while the
    // web app heard they were up: composed in the same place, the new sheet
    // took over the closing one's hidden sheet state. Each is a presentation
    // of its own, which the overlay composes afresh.
    @Test
    fun numbersEachSheetThatComesUpEvenOfTheSameKind() {
        sheets.present(Sheet.Appearance)
        val first = sheets.presentation
        sheets.closing(Sheet.Appearance)
        sheets.present(Sheet.Appearance)
        sheets.dismissed(Sheet.Appearance)
        assertSame(Sheet.Appearance, sheets.sheet)
        assertNotEquals(first, sheets.presentation)
    }

    @Test
    fun dropsWhatWaitedWhenTheSheetIsDraggedBackUp() {
        val first = notes("a")
        sheets.present(first)
        sheets.closing(first)
        sheets.present(notes("b"), answer)
        sheets.reopened(first)
        assertEquals(listOf(false), answers)

        sheets.dismissed(first)
        assertNull(sheets.sheet)
    }

    // The web app follows only its latest request.
    @Test
    fun replacesARequestStillWaiting() {
        val first = notes("a")
        sheets.present(first)
        sheets.closing(first)
        sheets.present(notes("b"), answer)
        val latest = notes("c")
        sheets.present(latest, answer)
        assertEquals(listOf(false), answers)

        sheets.dismissed(first)
        assertSame(latest, sheets.sheet)
        assertEquals(listOf(false, true), answers)
    }

    @Test
    fun ignoresTheEndOfASheetAlreadyReplaced() {
        val first = notes("a")
        sheets.present(first)
        sheets.dismissed(first)
        sheets.present(Sheet.Appearance)
        sheets.dismissed(first)
        assertSame(Sheet.Appearance, sheets.sheet)
        assertEquals(listOf<Sheet>(first), gone)
    }

    private fun notes(title: String) =
        Sheet.Footnotes(FootnotesSheetState(title = title, fontScale = 1f, notes = emptyList()))

    @Test
    fun aSheetOffersOnlyAToastThatIsAButton() {
        assertEquals(null, sheetWayBack(null))
        assertEquals(null, sheetWayBack(Toast(1, "Copiado", button = false)))
        val back = Toast(2, "Voltar para o Índice", button = true)
        assertEquals(back, sheetWayBack(back))
    }

    // The way back stays the page's: over the list it would never go.
    @Test
    fun theNotesSheetShowsOnlyAPlainToast() {
        val sheet = Sheet.Notes(NotesSheetState("As minhas notas", "", null, canSave = false, empty = "", entries = emptyList()))
        assertTrue(toastInSheet(sheet, Toast(1, "Cópia restaurada: 1 versículo", button = false)))
        assertFalse(toastInSheet(sheet, Toast(2, "Voltar para Mateus 5,3", button = true)))
        assertTrue(toastInSheet(sheet, Toast(5, "Nota apagada. Toque para desfazer.", button = true, fromNotes = true)))
        assertFalse(toastInSheet(sheet, null))
        assertFalse(toastInSheet(notes("Jo 3,16"), Toast(3, "Copiado", button = false)))
        assertFalse(toastInSheet(null, Toast(4, "Copiado", button = false)))
    }

    // The notes sheet closing on a Desfazer: the page's host takes it over.
    @Test
    fun anUndoCutShortIsNotDone() = kotlinx.coroutines.runBlocking {
        val toast = Toast(1, "Nota apagada. Toque para desfazer.", button = true, fromNotes = true)
        val done = mutableListOf<Toast>()
        val showing = kotlinx.coroutines.CompletableDeferred<Unit>()
        val job = launch {
            showToastOnce(toast, {
                showing.complete(Unit)
                kotlinx.coroutines.awaitCancellation()
            }) { t, _ -> done += t }
        }
        showing.await()
        job.cancel()
        job.join()
        assertEquals(emptyList<Toast>(), done)
    }

    // Only what the row has, what destroys last.
    @Test
    fun aRowsLongPressOffersWhatItHas() {
        val note = NotesSheetState.Entry("k", "Mt 5,3", null, "Felizes", color = null, spoken = "")
        val color = MarkColor("blue", "Azul", 0)
        assertEquals(
            listOf(NoteAction.Edit, NoteAction.Copy, NoteAction.Share, NoteAction.Delete),
            noteActions(note),
        )
        assertEquals(
            listOf(NoteAction.Copy, NoteAction.Share, NoteAction.Unmark),
            noteActions(note.copy(note = null, color = color)),
        )
        assertEquals(NoteAction.entries.toList(), noteActions(note.copy(color = color)))
    }

    // The notes sheet closing mid-toast: the page's host mustn't show it again.
    @Test
    fun aToastCutShortIsDone() = kotlinx.coroutines.runBlocking {
        val toast = Toast(1, "Cópia restaurada: 1 versículo", button = false)
        val done = mutableListOf<Pair<Toast, Boolean>>()
        val showing = kotlinx.coroutines.CompletableDeferred<Unit>()
        val job = launch {
            showToastOnce(toast, {
                showing.complete(Unit)
                kotlinx.coroutines.awaitCancellation()
            }) { t, tapped -> done += t to tapped }
        }
        showing.await()
        job.cancel()
        job.join()
        assertEquals(listOf(toast to false), done)
    }

    @Test
    fun aToastTappedIsDoneOnce() = kotlinx.coroutines.runBlocking {
        val toast = Toast(2, "Voltar para Mateus 5,3", button = true)
        val done = mutableListOf<Pair<Toast, Boolean>>()
        showToastOnce(toast, { true }) { t, tapped -> done += t to tapped }
        assertEquals(listOf(toast to true), done)
    }

    // Opened from a footnote marker, the note sheet keeps the way back reachable.
    @Test
    fun theNoteSheetOffersTheWayBackWithFootnotes() {
        val back = Toast(1, "Voltar para Salmo 119 (118),1", button = true)
        val footnotes = FootnotesSheetState(title = "", fontScale = 1f, notes = listOf(FootnotesSheetState.Note("1.", emptyList())))
        val shared = NoteSheetState("Pr 11,20", "", "p", "f", canDelete = false, footnotes = footnotes)
        assertEquals(back, noteSheetWayBack(shared, back))
        assertEquals(null, noteSheetWayBack(shared, Toast(2, "Copiado", button = false)))
        assertEquals(null, noteSheetWayBack(shared.copy(footnotes = null), back))
    }

    // Testers who tapped the pencil saw only footnotes: the note looked lost.
    @Test
    fun theTappedPartOfTheNoteSheetComesFirst() {
        val footnotes = FootnotesSheetState(title = "", fontScale = 1f, notes = listOf(FootnotesSheetState.Note("1.", emptyList())))
        val marker = NoteSheetState("Sl 23,1", "x", "p", "f", canDelete = true, footnotes = footnotes)
        assertEquals(listOf(NotePart.Footnotes, NotePart.Note), noteSheetParts(marker))
        assertEquals(listOf(NotePart.Note, NotePart.Footnotes), noteSheetParts(marker.copy(noteFirst = true)))
        assertEquals(listOf(NotePart.Note), noteSheetParts(marker.copy(footnotes = null)))
        // A third of the screen at most, and never under the field's four lines.
        assertEquals(11, noteMaxLines(900, 24f))
        assertEquals(4, noteMaxLines(400, 48f))
        // Typing, four lines: at large text a taller field left «Apagar nota» under the keyboard.
        assertEquals(4, noteMaxLines(900, 24f, keyboard = true))
        // Longer than the field, it opens at its first line, which the cursor at the end scrolled away.
        assertEquals(0, noteField("Uma nota", toRead = true).selection.start)
        assertEquals(8, noteField("Uma nota").selection.start)
    }
}
