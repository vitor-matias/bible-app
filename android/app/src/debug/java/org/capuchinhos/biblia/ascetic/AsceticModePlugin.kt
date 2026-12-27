package org.capuchinhos.biblia.ascetic

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.capuchinhos.biblia.chrome.NativeChromePlugin

/** What the page reports as read (ascetic-mode.service.ts). */
@CapacitorPlugin(name = "AsceticMode")
class AsceticModePlugin : Plugin() {
    /** Also brings the watching back if the system had stopped it. */
    override fun handleOnResume() {
        super.handleOnResume()
        AsceticMode(context).update()
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val seconds = maxOf(call.getInt("seconds", 0)!!, 0)
        val chapter = call.getBoolean("chapter", false)!!
        activity.runOnUiThread {
            if (AsceticMode(context).read(seconds, chapter)) {
                (bridge.getPlugin("NativeChrome")?.instance as? NativeChromePlugin)
                    ?.toast("Leitura feita. Apps desbloqueadas até amanhã.")
            }
            call.resolve()
        }
    }
}
