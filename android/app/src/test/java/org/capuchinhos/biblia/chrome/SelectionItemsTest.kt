package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The selection toolbar's own items: only while words in the Bible text are selected. */
class SelectionItemsTest {
    @Test
    fun noItemsWhenNoVerseIsSelected() {
        assertTrue(selectionItems(0).isEmpty())
    }

    @Test
    fun oneVerseHasTheSingularTitle() {
        val items = selectionItems(1)
        assertEquals(listOf("Sublinhar versículo", "Nota"), items.map { it.title })
        assertEquals(listOf("text-highlight", "text-note"), items.map { it.action })
    }

    @Test
    fun severalVersesHaveThePluralTitle() {
        val items = selectionItems(3)
        assertEquals(listOf("Sublinhar versículos", "Nota"), items.map { it.title })
        assertEquals(listOf("text-highlight", "text-note"), items.map { it.action })
        assertEquals(2, items.map { it.id }.toSet().size)
    }

    // The page can take the count to 0 between the tap and its handling.
    @Test
    fun anItemTappedKeepsItsActionWhateverTheCountNow() {
        assertEquals(listOf("text-highlight", "text-note"), selectionItems(3).map { selectionAction(it.id) })
        assertNull(selectionAction(android.R.id.copy))
    }
}
