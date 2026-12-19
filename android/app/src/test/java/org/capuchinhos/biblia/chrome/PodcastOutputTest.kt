package org.capuchinhos.biblia.chrome

import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SheetValue
import org.junit.Assert.assertEquals
import org.junit.Test

class PodcastOutputTest {
    @Test
    fun nameFallsBackToThisPhone() {
        assertEquals("Este telefone", outputDeviceName(null))
        assertEquals("Este telefone", outputDeviceName("  "))
        assertEquals("AirPods", outputDeviceName("AirPods"))
    }

    @Test
    fun progressIsAFractionAndZeroWithoutLength() {
        assertEquals(0f, podcastProgress(30.0, 0.0), 0f)
        assertEquals(0.25f, podcastProgress(15.0, 60.0), 0f)
        assertEquals(1f, podcastProgress(90.0, 60.0), 0f)
        assertEquals(0f, podcastProgress(-5.0, 60.0), 0f)
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Test
    fun theSheetRestsWhereThePageSays() {
        assertEquals(SheetValue.PartiallyExpanded, podcastSheetValue(collapsed = true))
        assertEquals(SheetValue.Expanded, podcastSheetValue(collapsed = false))
    }

    // The mini fades out in the first half of the way, the card in in the second.
    @Test
    fun howOpenTheSheetIs() {
        assertEquals(0f, podcastSheetOpen(visible = 100f, mini = 100f, card = 300f), 0f)
        assertEquals(0.5f, podcastSheetOpen(visible = 200f, mini = 100f, card = 300f), 0f)
        assertEquals(1f, podcastSheetOpen(visible = 320f, mini = 100f, card = 300f), 0f)
        // Not yet measured: no division by nothing.
        assertEquals(0f, podcastSheetOpen(visible = 100f, mini = 100f, card = 0f), 0f)
    }
}
