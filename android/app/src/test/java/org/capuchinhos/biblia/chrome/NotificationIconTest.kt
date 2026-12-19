package org.capuchinhos.biblia.chrome

import org.capuchinhos.biblia.R
import org.junit.Assert.assertEquals
import org.junit.Test

/** Owner: during a +365 day the notification's icon is the logo's «+», as the iPhone's Dynamic Island. */
class NotificationIconTest {
    @Test
    fun aPlanDayShowsThePlusAChapterTheAppsMark() {
        assertEquals(R.drawable.ic_stat_plus, notificationIcon(CoverArtSpec.Plan(15, "reading", "Génesis 30", null)))
        assertEquals(R.drawable.ic_stat_app, notificationIcon(null))
    }
}
