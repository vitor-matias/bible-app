package org.capuchinhos.biblia.ascetic

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.capuchinhos.biblia.chrome.NativeChromePlugin
import org.capuchinhos.biblia.chrome.Sheet

/** What the page reports as read (ascetic-mode.service.ts). */
@CapacitorPlugin(name = "AsceticMode")
class AsceticModePlugin : Plugin() {
    override fun load() {
        // Kept for the page, which may not be listening yet.
        AsceticMode.onToggle = { notifyListeners("toggle", JSObject().put("enabled", it), true) }
        AsceticMode(context).tellToggle()
    }

    override fun handleOnDestroy() {
        AsceticMode.onToggle = null
        super.handleOnDestroy()
    }

    /** Also brings the watching back if the system had stopped it. */
    override fun handleOnResume() {
        super.handleOnResume()
        AsceticMode(context).update()
    }

    private val chrome get() = bridge.getPlugin("NativeChrome")?.instance as? NativeChromePlugin

    @PluginMethod
    fun covered(call: PluginCall) {
        activity.runOnUiThread { call.resolve(JSObject().put("covered", coversText(chrome?.sheet))) }
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val seconds = maxOf(call.getInt("seconds", 0)!!, 0)
        val chapter = call.getBoolean("chapter", false)!!
        activity.runOnUiThread {
            val mode = AsceticMode(context)
            val unlocked = mode.read(seconds, chapter)
            if (unlocked) {
                chrome?.toast("Leitura feita. Apps desbloqueadas até amanhã.")
            }
            call.resolve(JSObject().put("unlocked", unlocked).put("minutes", mode.minutes))
        }
    }
}

/**
 * Time under [sheet] is not reading, but for the footnotes, a part of it: in
 * their own sheet, or first in the note's (not opened to write, from the pencil).
 */
internal fun coversText(sheet: Sheet?): Boolean = when (sheet) {
    null, is Sheet.Footnotes -> false
    is Sheet.Note -> sheet.state.footnotes == null || sheet.state.noteFirst
    else -> true
}
