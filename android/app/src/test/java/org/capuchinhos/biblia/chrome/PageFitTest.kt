package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Test

/** The onboarding picks the roomiest layout that fits, and scrolls only as a last resort. */
class PageFitTest {
    @Test
    fun fullWhenItFits() = assertEquals(PageFit.Full, pageFit(full = 600, compact = 450, available = 600))

    @Test
    fun compactWhenOnlyTheCompactFits() = assertEquals(PageFit.Compact, pageFit(full = 600, compact = 450, available = 500))

    @Test
    fun scrollsWhenNothingFits() = assertEquals(PageFit.Scroll, pageFit(full = 600, compact = 450, available = 300))
}
