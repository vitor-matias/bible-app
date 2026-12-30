package org.capuchinhos.biblia.chrome

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.capuchinhos.biblia.SplashView

/**
 * The Android app draws its bars and sheets natively, in Material 3; the iOS
 * app draws its own with UIKit (ios/App/App/NativeChrome.swift), behind the
 * same contract (native-chrome.service.ts). The web app stays
 * the source of truth: it sends what the bars show through `setState`
 * (native-chrome.service.ts) and handles the taps, which arrive as `action`
 * events. [ChromeController] draws them over the web view.
 */
@CapacitorPlugin(name = "NativeChrome")
class NativeChromePlugin : Plugin() {
    private lateinit var chrome: ChromeController

    override fun load() {
        chrome = ChromeController(activity, bridge.webView, ::send, ::sendInsets, ::sendPalette)
        (bridge.webView as? SelectionWebView)?.onSelectionAction = { send(it, JSObject()) }
    }

    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        chrome.onConfigurationChanged()
    }

    override fun handleOnDestroy() {
        (bridge.webView as? SelectionWebView)?.onSelectionAction = null
        chrome.destroy()
        super.handleOnDestroy()
    }

    /** Applies the state and resolves with the space the bars cover. */
    @PluginMethod
    fun setState(call: PluginCall) {
        val state = ChromeState.from(call)
        activity.runOnUiThread {
            chrome.apply(state)
            call.resolve(chrome.insets.toJSObject())
        }
    }

    /**
     * How many verses the words selected in the Bible text touch; the floating
     * toolbar offers to highlight them or add a note while it is above 0.
     */
    @PluginMethod
    fun setTextSelection(call: PluginCall) {
        val verses = call.getInt("verses", 0)!!
        activity.runOnUiThread {
            (bridge.webView as? SelectionWebView)?.selectedVerses = verses
            call.resolve()
        }
    }

    /** How far through the chapter the reader is, 0 to 1; null hides the line. */
    @PluginMethod
    fun setProgress(call: PluginCall) {
        val value = if (call.data.isNull("value")) null else call.data.optDouble("value", Double.NaN)
        activity.runOnUiThread {
            chrome.showProgress(value?.takeUnless { it.isNaN() }?.toFloat())
            call.resolve()
        }
    }

    @PluginMethod
    fun showPicker(call: PluginCall) {
        val data = PassagePickerData.from(call)
        activity.runOnUiThread {
            chrome.present(Sheet.Picker(data))
            call.resolve()
        }
    }

    /** A tip on the passage that it opens the books; it goes by itself. */
    @PluginMethod
    fun showPassageHint(call: PluginCall) {
        activity.runOnUiThread {
            chrome.showPassageHint()
            call.resolve()
        }
    }

    /**
     * The sheets resolve with whether they came up: not over another one. One
     * on its way out is waited for, so its closing event comes first.
     */
    @PluginMethod
    fun showBookmarks(call: PluginCall) {
        val state = BookmarksSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Bookmarks(state)) { call.resolve(presented(it)) } }
    }

    @PluginMethod
    fun updateBookmarks(call: PluginCall) {
        val state = BookmarksSheetState.from(call)
        activity.runOnUiThread {
            chrome.updateBookmarks(state)
            call.resolve()
        }
    }

    @PluginMethod
    fun showNotes(call: PluginCall) {
        val state = NotesSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Notes(state)) { call.resolve(presented(it)) } }
    }

    @PluginMethod
    fun updateNotes(call: PluginCall) {
        val state = NotesSheetState.from(call)
        activity.runOnUiThread {
            chrome.updateNotes(state)
            call.resolve()
        }
    }

    @PluginMethod
    fun showFootnotes(call: PluginCall) {
        val state = FootnotesSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Footnotes(state)) { call.resolve(presented(it)) } }
    }

    @PluginMethod
    fun showToast(call: PluginCall) {
        val message = call.getString("message", "")!!
        val button = call.getBoolean("button", false)!!
        val undone = call.getString("undone")
        val forward = call.getString("symbol") == "arrow.forward"
        val seq = call.getInt("seq")
        activity.runOnUiThread {
            if (message.isNotEmpty()) chrome.showToast(message, button, undone, forward, seq)
            call.resolve()
        }
    }

    /** The same snackbar, for the app's other plugins: once none is showing. */
    internal fun toast(message: String) = chrome.showToastWhenFree(message)

    internal val sheet: Sheet? get() = chrome.sheet

    /** Fades out the splash MainActivity shows at launch; answers when it is gone. */
    @PluginMethod
    fun hideSplash(call: PluginCall) {
        activity.runOnUiThread {
            SplashView.hide(activity)
            SplashView.whenGone(activity) { call.resolve() }
        }
    }

    /** Takes the snackbar down, if one is showing. */
    @PluginMethod
    fun hideToast(call: PluginCall) {
        activity.runOnUiThread {
            chrome.hideToast()
            call.resolve()
        }
    }

    @PluginMethod
    fun showReport(call: PluginCall) {
        val state = ReportSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Report(state)) { call.resolve(presented(it)) } }
    }

    @PluginMethod
    fun showNote(call: PluginCall) {
        val state = NoteSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Note(state)) { call.resolve(presented(it)) } }
    }

    /** The web app's answer to report-submit: sent, or the error to show. */
    @PluginMethod
    fun finishReport(call: PluginCall) {
        val sent = call.getBoolean("sent", false)!!
        val message = call.getString("message", "")!!
        activity.runOnUiThread {
            chrome.finishReport(sent, message)
            call.resolve()
        }
    }

    /**
     * Resolves once the onboarding is closed: completed, or skipped at a step.
     * Resolves at once with `presented: false` when it didn't come up, which
     * the web app must not take for the onboarding seen.
     */
    @PluginMethod
    fun showOnboarding(call: PluginCall) {
        val steps = OnboardingStep.from(call)
        activity.runOnUiThread {
            val sheet = Sheet.Onboarding(steps) { completed, lastStep ->
                call.resolve(
                    JSObject().apply {
                        put("presented", true)
                        put("completed", completed)
                        put("lastStep", lastStep)
                    },
                )
            }
            if (steps.isEmpty()) {
                call.resolve(presented(false))
            } else {
                SplashView.whenGone(activity) {
                    chrome.present(sheet) { shown -> if (!shown) call.resolve(presented(false)) }
                }
            }
        }
    }

    private val shareSession = ShareSession()

    private val shareChosen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val target = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT, ComponentName::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT)
            }
            if (target != null) shareSession.choose()
        }
    }

    /**
     * The page may write the clipboard only from a tap of its own, and a tap
     * on these bars isn't one: the WebView refused it. From Android 13 the
     * system shows the copy itself, and the page needn't.
     */
    @PluginMethod
    fun copy(call: PluginCall) {
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        clipboard.setPrimaryClip(ClipData.newPlainText("Bíblia Sagrada", call.getString("text", "")))
        call.resolve(JSObject().put("confirmed", Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU))
    }

    /**
     * The system share sheet with the passage's text and link, the page's
     * title over its preview. Resolves once the sheet closes, with whether
     * an app was chosen to share with. Rejected while one is already open:
     * Capacitor answers every sheet's result with the latest call, so the
     * first call would never resolve.
     */
    @PluginMethod
    fun share(call: PluginCall) {
        if (!shareSession.begin()) {
            call.reject("The share sheet is already open")
            return
        }
        val text = listOfNotNull(call.getString("text"), call.getString("url"))
            .filter { it.isNotEmpty() }
            .joinToString("\n")
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
            putExtra(Intent.EXTRA_SUBJECT, call.getString("title"))
            putExtra(Intent.EXTRA_TITLE, call.getString("linkTitle"))
        }
        openChooser(call, send, null)
    }

    /**
     * «Guardar uma cópia»: the text written to a file of the given name, shared
     * through the system sheet. `completed` false at once when the name is
     * unsafe or the file can't be written.
     */
    @PluginMethod
    fun shareFile(call: PluginCall) {
        val file = SharedFiles.write(
            java.io.File(context.cacheDir, SharedFiles.DIR),
            call.getString("name", "") ?: "",
            call.getString("text", "") ?: "",
        )
        if (file == null) {
            call.resolve(JSObject().put("completed", false))
            return
        }
        if (!shareSession.begin()) {
            call.reject("The share sheet is already open")
            return
        }
        val send = Intent(Intent.ACTION_SEND).apply {
            type = call.getString("mime") ?: "application/octet-stream"
            putExtra(Intent.EXTRA_STREAM, FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        openChooser(call, send, "Guardar uma cópia")
    }

    /** Shows the sheet for [send]; the call resolves in [shareClosed]. Needs [shareSession] begun. */
    private fun openChooser(call: PluginCall, send: Intent, title: String?) {
        val chosen = PendingIntent.getBroadcast(
            context,
            0,
            Intent(SHARE_CHOSEN).setPackage(context.packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
        try {
            ContextCompat.registerReceiver(context, shareChosen, IntentFilter(SHARE_CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED)
            startActivityForResult(call, Intent.createChooser(send, title, chosen.intentSender), "shareClosed")
        } catch (e: RuntimeException) {
            // No sheet came up, so no result will close this one.
            stopListeningForShare()
            shareSession.end()
            call.reject(e.message, e)
        }
    }

    @ActivityCallback
    private fun shareClosed(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        stopListeningForShare()
        val completed = shareSession.end()
        call?.resolve(JSObject().put("completed", completed))
    }

    private fun stopListeningForShare() {
        try {
            context.unregisterReceiver(shareChosen)
        } catch (_: IllegalArgumentException) {
            // Not registered: the activity was recreated while the sheet showed.
        }
    }

    private fun send(action: String, extra: JSObject) {
        notifyListeners("action", extra.put("id", action))
    }

    private fun sendInsets(insets: ChromeInsets) {
        notifyListeners("insets", insets.toJSObject())
    }

    /** Kept until the web app listens: the first comes as the overlay first draws. */
    private fun sendPalette(palette: JSObject) {
        notifyListeners("palette", palette, true)
    }

    private fun presented(presented: Boolean) = JSObject().put("presented", presented)

    private companion object {
        const val SHARE_CHOSEN = "org.capuchinhos.biblia.SHARE_CHOSEN"
    }
}

/** The one share sheet that may be open, and whether an app was chosen in it. */
internal class ShareSession {
    private var open = false
    private var chosen = false

    /** False when a sheet is already open. */
    @Synchronized
    fun begin(): Boolean {
        if (open) return false
        open = true
        chosen = false
        return true
    }

    @Synchronized
    fun choose() {
        if (open) chosen = true
    }

    /** Closes the sheet; whether an app was chosen in it. */
    @Synchronized
    fun end(): Boolean {
        val completed = chosen
        open = false
        chosen = false
        return completed
    }
}
