package org.capuchinhos.biblia.chrome

import org.junit.Assert.assertEquals
import org.junit.Test

class WaitingToastTest {
    private var free = false
    private val shown = mutableListOf<String>()
    private val toast = WaitingToast({ free }, shown::add)

    @Test
    fun `a message waits for the way back to go, and is said once`() {
        toast.say("Leitura feita.")
        toast.next()
        assertEquals(emptyList<String>(), shown)
        free = true
        toast.next()
        toast.next()
        assertEquals(listOf("Leitura feita."), shown)
    }

    @Test
    fun `with nothing in the way it is said at once`() {
        free = true
        toast.say("Leitura feita.")
        assertEquals(listOf("Leitura feita."), shown)
    }
}
