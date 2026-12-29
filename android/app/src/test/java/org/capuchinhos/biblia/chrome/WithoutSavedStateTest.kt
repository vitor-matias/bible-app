package org.capuchinhos.biblia.chrome

import androidx.compose.runtime.AbstractApplier
import androidx.compose.runtime.BroadcastFrameClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Composition
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry
import androidx.compose.runtime.saveable.rememberSaveable
import org.junit.Assert.assertEquals
import org.junit.Test

/** A field opened after Android killed the app starts from what the page says. */
class WithoutSavedStateTest {
    /** Android's, after a kill: it has something kept for whatever asks. */
    private val kept = object : SaveableStateRegistry {
        override fun consumeRestored(key: String): Any = "Sl 119"
        override fun registerProvider(key: String, valueProvider: () -> Any?) =
            object : SaveableStateRegistry.Entry { override fun unregister() = Unit }
        override fun canBeSaved(value: Any) = true
        override fun performSave() = emptyMap<String, List<Any?>>()
    }

    private fun fieldText(wrap: @Composable (@Composable () -> Unit) -> Unit): String {
        var text = ""
        val composition = Composition(NoNodes, Recomposer(BroadcastFrameClock()))
        composition.setContent {
            CompositionLocalProvider(LocalSaveableStateRegistry provides kept) {
                wrap { text = rememberSaveable { "" } }
            }
        }
        composition.dispose()
        return text
    }

    @Test
    fun nothingTypedBeforeTheKillComesBack() {
        assertEquals("Sl 119", fieldText { it() })
        assertEquals("", fieldText { WithoutSavedState(it) })
    }

    private object NoNodes : AbstractApplier<Unit>(Unit) {
        override fun insertTopDown(index: Int, instance: Unit) = Unit
        override fun insertBottomUp(index: Int, instance: Unit) = Unit
        override fun remove(index: Int, count: Int) = Unit
        override fun move(from: Int, to: Int, count: Int) = Unit
        override fun onClear() = Unit
    }
}
