package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * docs/audio-player.md, «Android landscape»: the text yields only what the side player overlaps. The scrolling
 * column (55 % of the width, centred) has wider margins than the paged view's (9.5 %): on a 1280x800 tablet
 * the open card used to reflow the scrolling text from ~703 dp to ~538 dp.
 */
class PlayerShiftTest {
    private val podcast = PodcastState(
        "Génesis 1", context = null, playing = false, canPlay = true, loaded = true, elapsed = 0.0, length = 200.0,
        rate = 1.0, rateAccessibilityLabel = "1 vez", canSlower = true, canFaster = true, inPlan = false,
        previousLabel = null, nextLabel = null, canScroll = true, canClose = false,
    )

    private fun insets(viewMode: String?, collapsed: Boolean, width: Float = 1280f, height: Float = 800f): ChromeInsets {
        val state = ChromeState(mode = ChromeMode.Reader, viewMode = viewMode, podcast = podcast.copy(collapsed = collapsed))
        return chromeInsets(
            state, collapsed = false, 24f, 0f, podcastSide = podcastSideWidth(width, height), screenWidth = width,
        )
    }

    @Test
    fun theScrollingTextOnlyTiltsForTheCard() {
        val card = insets("scrolling", collapsed = false)
        // Margin 0.225 x 1280 = 288; the card and its 32 dp of air need 44 more. No room taken: no reflow.
        assertEquals(0f, card.right)
        assertEquals(300f + 32f - 288f, card.shift, 0.01f)
        // With the strip's 8 dp of air, the docs' (and the web's) 20 px.
        assertEquals(20f, playerShift(1280f, 300f, scrolling = true)!!, 0.01f)
        // The TCL (1100x720) scrolls the same way: a shift, never a reflow.
        val tcl = insets("scrolling", collapsed = false, 1100f, 720f)
        assertEquals(0f, tcl.right)
        assertEquals(332f - 0.225f * 1100f, tcl.shift, 0.01f)
    }

    @Test
    fun theStripSitsInTheScrollingMargin() {
        val strip = insets("scrolling", collapsed = true)
        assertEquals(0f, strip.right)
        assertEquals(0f, strip.shift)
    }

    @Test
    fun thePagedViewKeepsItsDocumentedReflow() {
        // Paged margins are 9.5 % (121.6 dp): the card can't be cleared by a shift, so the pages reflow.
        val card = insets("paged", collapsed = false)
        assertEquals(300f, card.right)
        assertEquals(0f, card.shift)
        // The strip fits the paged margin.
        val strip = insets("paged", collapsed = true)
        assertEquals(0f, strip.right)
        assertEquals(0f, strip.shift)
        // Wider, the paged card tilts the text as before.
        val wide = insets("paged", collapsed = false, 1450f, 900f)
        assertEquals(0f, wide.right)
        assertEquals(playerShift(1450f, 300f, 32f)!!, wide.shift, 0.01f)
    }

    @Test
    fun anUnsaidViewKeepsThePagedMargins() {
        // Overestimating a margin would put text under the card: only "scrolling" counts the wide one.
        assertEquals(300f, insets(null, collapsed = false).right)
    }
}
