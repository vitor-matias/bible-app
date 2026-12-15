package org.capuchinhos.biblia.chrome

import android.content.Context
import android.graphics.Rect
import android.util.AttributeSet
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.view.View
import com.getcapacitor.CapacitorWebView

/** One item the floating selection toolbar gets, and the action it sends to the page. */
internal data class SelectionItem(val id: Int, val title: String, val action: String)

/**
 * The items put before the system's own (Copiar, Partilhar…) when words in the
 * Bible text are selected: none while [verses], the number the words touch, is 0.
 */
internal fun selectionItems(verses: Int): List<SelectionItem> = when {
    verses <= 0 -> emptyList()
    else -> listOf(
        SelectionItem(ID_HIGHLIGHT, if (verses == 1) "Sublinhar versículo" else "Sublinhar versículos", "text-highlight"),
        SelectionItem(ID_NOTE, "Nota", "text-note"),
    )
}

/** The action of one of [selectionItems], or null for an item of the system's. */
internal fun selectionAction(id: Int): String? = selectionItems(1).firstOrNull { it.id == id }?.action

private const val ID_HIGHLIGHT = 0x7e570001
private const val ID_NOTE = 0x7e570002

/**
 * Menu order that sorts before every other item: MenuBuilder maps the category
 * in the order's high bits through a table, and 5 (the undocumented
 * SELECTED_ALTERNATIVE) comes out first.
 */
private const val FIRST = 0x50000

/**
 * The web view, with the page's selected words offering [selectionItems] in the
 * system's floating toolbar. Chromium rebuilds that menu in `onPrepareActionMode`
 * (a `menu.clear()` and fill) on every selection change, so items added once, as
 * in `Activity.onActionModeStarted`, are lost; wrapping the callback adds ours
 * after each rebuild.
 */
class SelectionWebView(context: Context, attrs: AttributeSet?) : CapacitorWebView(context, attrs) {
    /** Where the toolbar's items go: the action ids the page handles. */
    var onSelectionAction: ((String) -> Unit)? = null

    private var mode: ActionMode? = null

    /** How many verses the selected words touch; 0 hides the items. */
    var selectedVerses = 0
        set(value) {
            if (field == value) return
            field = value
            // Rebuilds the menu, so the title follows the handles being dragged.
            mode?.invalidate()
        }

    override fun startActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? =
        if (callback is ActionMode.Callback2 && type == ActionMode.TYPE_FLOATING) {
            super.startActionMode(Toolbar(callback), type)
        } else {
            super.startActionMode(callback, type)
        }

    private inner class Toolbar(private val inner: ActionMode.Callback2) : ActionMode.Callback2() {
        override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
            this@SelectionWebView.mode = mode
            return inner.onCreateActionMode(mode, menu)
        }

        override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
            val changed = inner.onPrepareActionMode(mode, menu)
            val items = selectionItems(selectedVerses)
            for (item in listOf(ID_HIGHLIGHT, ID_NOTE)) menu.removeItem(item)
            items.forEachIndexed { index, item -> add(menu, item, index) }
            return changed || items.isNotEmpty()
        }

        private fun add(menu: Menu, item: SelectionItem, index: Int) {
            val added = try {
                menu.add(Menu.NONE, item.id, FIRST + index, item.title)
            } catch (_: IllegalArgumentException) {
                // A menu that doesn't know the category: ahead of the rest by order alone.
                menu.add(Menu.NONE, item.id, index, item.title)
            }
            // The floating toolbar shows these before the rest; by order alone
            // ours were last, behind its ⋮.
            added.setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
        }

        override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
            // By the item, not the count now: the page may have taken it to 0
            // between the tap and here.
            val action = selectionAction(item.itemId) ?: return inner.onActionItemClicked(mode, item)
            onSelectionAction?.invoke(action)
            mode.finish()
            return true
        }

        override fun onDestroyActionMode(mode: ActionMode) {
            if (this@SelectionWebView.mode === mode) this@SelectionWebView.mode = null
            inner.onDestroyActionMode(mode)
        }

        override fun onGetContentRect(mode: ActionMode, view: View, outRect: Rect) {
            inner.onGetContentRect(mode, view, outRect)
        }
    }
}
