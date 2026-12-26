package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Test

/** Which of the verse bar's buttons say their name, in dp. */
class SelectionBarTest {
    // Sublinhar and Nota with their icons at the default text size, as measured on a phone.
    private val words = listOf(120f, 86f)

    @Test
    fun aPhoneSaysSublinharAndNotaBesideTwoIcons() {
        assertEquals(setOf("Sublinhar", "Nota"), selectionWords(411, 1f, room = 403f, words))
        assertEquals(setOf("Sublinhar", "Nota"), selectionWords(360, 1f, room = 352f, words))
    }

    @Test
    fun withoutRoomForTheWordsAllFourAreIcons() {
        // Two words, two 48 dp icon buttons and 8 dp between the four.
        assertEquals(2, selectionWords(360, 1f, room = 326f, words).size)
        assertEquals(emptySet<String>(), selectionWords(360, 1f, room = 325f, words))
    }

    @Test
    fun aWideScreenNamesAllFourUpToTheTextSizeThatFits() {
        val all = setOf("Sublinhar", "Nota", "Copiar", "Partilhar")
        assertEquals(all, selectionWords(480, 1.3f, room = 472f, words))
        // Larger, it measures, as a phone does.
        assertEquals(setOf("Sublinhar", "Nota"), selectionWords(800, 1.5f, room = 792f, words))
    }
}
