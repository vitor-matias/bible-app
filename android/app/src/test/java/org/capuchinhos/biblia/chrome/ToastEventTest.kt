package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ToastEventTest {
    private val wayBack = Toast(1, "Voltar para Mateus 5,3", button = true)

    @Test
    fun aTapIsTheToastsAction() {
        assertEquals("toast-action", toastEvent(wayBack, wayBack, tapped = true))
    }

    // Review: a way back closed by its ✕ stayed «showing» for the page.
    @Test
    fun itsCloseIsReported() {
        assertEquals("toast-closed", toastEvent(wayBack, wayBack, tapped = false))
    }

    @Test
    fun aPlainToastTimingOutSaysNothing() {
        assertNull(toastEvent(Toast(2, "Copiado", button = false), Toast(2, "Copiado", button = false), tapped = false))
    }

    @Test
    fun aToastReplacedOrHiddenSaysNothing() {
        assertNull(toastEvent(Toast(3, "Desfazer", button = true), wayBack, tapped = false))
        assertNull(toastEvent(null, wayBack, tapped = false))
    }
}
