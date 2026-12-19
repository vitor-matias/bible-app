package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ToastEventTest {
    private val wayBack = Toast(1, "Voltar para Mateus 5,3", button = true)

    @Test
    fun aTapIsTheToastsAction() {
        assertEquals("toast-action", toastEvent(wayBack, tapped = true))
    }

    // Review: a way back closed by its ✕ stayed «showing» for the page.
    @Test
    fun itsCloseIsReported() {
        assertEquals("toast-closed", toastEvent(wayBack, tapped = false))
    }

    @Test
    fun aPlainToastTimingOutSaysNothing() {
        assertNull(toastEvent(Toast(2, "Copiado", button = false), tapped = false))
    }
}
