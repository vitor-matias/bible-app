package org.capuchinhos.biblia.chrome

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.View
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/** How long a media button keeps the page shown for its answer (setMedia), at most. */
private const val WAKE_ANSWER_MS = 3000L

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
    private lateinit var media: MediaSessionBridge
    private val hook: (MediaState) -> Unit = { chrome.podcastArt = it.art; media.update(it) }
    private val wake = PageWake()
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    // Not if the app came to the front meanwhile: start() let go of the wake.
    private val rehide = Runnable {
        if (wake.answered()) bridge.webView.dispatchWindowVisibilityChanged(View.GONE)
    }

    override fun load() {
        chrome = ChromeController(activity, bridge.webView, ::send, ::sendInsets, ::sendPalette)
        media = MediaSessionBridge(context) { action, seconds ->
            if (wake.press()) {
                bridge.webView.dispatchWindowVisibilityChanged(View.VISIBLE)
                // A press that changes nothing (−15 s at a part's start, ⏸ while
                // paused) gets no setMedia back: hidden again all the same.
                handler.removeCallbacks(rehide)
                handler.postDelayed(rehide, WAKE_ANSWER_MS)
            }
            send(action, JSObject().apply { if (seconds != null) put("seconds", seconds) })
        }
        MediaHook.update = hook
    }

    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        // The system's text size, taken in place: recreated for it, the page reloaded and the
        // audio and its player went (blind test). The web view's text follows it as at launch.
        bridge.webView.settings.textZoom = Math.round(newConfig.fontScale * 100)
        chrome.onConfigurationChanged()
    }

    override fun handleOnStart() {
        super.handleOnStart()
        wake.start()
    }

    override fun handleOnStop() {
        super.handleOnStop()
        wake.stop()
    }

    override fun handleOnDestroy() {
        handler.removeCallbacks(rehide)
        chrome.destroy()
        // Its own session always goes; a late destroy after a quick relaunch must not unhook the new
        // instance or take down the notification and service it now owns (review).
        val owner = MediaHook.update === hook
        if (owner) MediaHook.update = null
        media.end(shared = owner)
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

    /** How far through the chapter the reader is, 0 to 1; null hides the line. */
    @PluginMethod
    fun setProgress(call: PluginCall) {
        val value = if (call.data.isNull("value")) null else call.data.optDouble("value", Double.NaN)
        activity.runOnUiThread {
            chrome.showProgress(value?.takeUnless { it.isNaN() }?.toFloat())
            call.resolve()
        }
    }

    /** The system's media session for the +365 audio, which the WebView doesn't bridge; null ends it. */
    @PluginMethod
    fun setMedia(call: PluginCall) {
        val state = call.getObject("media", null)?.let(MediaState::from)
        activity.runOnUiThread {
            chrome.podcastArt = state?.art
            media.update(state)
            if (wake.answered()) {
                handler.removeCallbacks(rehide)
                bridge.webView.dispatchWindowVisibilityChanged(View.GONE)
            }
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

    /** The +365 page's speed sheet, at [rate]; its choices come back as podcast-rate. */
    @PluginMethod
    fun showSpeed(call: PluginCall) {
        val rate = call.getDouble("rate") ?: 1.0
        activity.runOnUiThread {
            chrome.showSpeed(rate)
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
    fun showFootnotes(call: PluginCall) {
        val state = FootnotesSheetState.from(call)
        activity.runOnUiThread { chrome.present(Sheet.Footnotes(state)) { call.resolve(presented(it)) } }
    }

    @PluginMethod
    fun showToast(call: PluginCall) {
        val message = call.getString("message", "")!!
        val button = call.getBoolean("button", false)!!
        activity.runOnUiThread {
            if (message.isNotEmpty()) chrome.showToast(message, button)
            call.resolve()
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
                chrome.present(sheet) { shown -> if (!shown) call.resolve(presented(false)) }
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
        val image = call.getString("image")?.let(::sharedPicture)
        val text = shareText(call.getString("text"), call.getString("url"), image != null)
        val send = Intent(Intent.ACTION_SEND).apply {
            if (image != null) {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, image)
                // The sheet's preview, and the target's right to read it.
                clipData = ClipData.newRawUri(null, image)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } else {
                type = "text/plain"
            }
            putExtra(Intent.EXTRA_TEXT, text)
            putExtra(Intent.EXTRA_SUBJECT, call.getString("title"))
            putExtra(Intent.EXTRA_TITLE, call.getString("linkTitle"))
        }
        val chosen = PendingIntent.getBroadcast(
            context,
            0,
            Intent(SHARE_CHOSEN).setPackage(context.packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
        try {
            ContextCompat.registerReceiver(context, shareChosen, IntentFilter(SHARE_CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED)
            startActivityForResult(call, Intent.createChooser(send, null, chosen.intentSender), "shareClosed")
        } catch (e: RuntimeException) {
            // No sheet came up, so no result will close this one.
            stopListeningForShare()
            shareSession.end()
            call.reject(e.message, e)
        }
    }

    /** A base64 PNG, as a file targets may read; null if it isn't one or can't be written. */
    private fun sharedPicture(base64: String): Uri? = try {
        val file = File(context.cacheDir, "share/mais365.png")
        file.parentFile?.mkdirs()
        file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    } catch (_: IllegalArgumentException) {
        null
    } catch (_: IOException) {
        null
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

/**
 * What a share says: the text, then the link. A picture's caption is the text
 * alone, which carries the link itself (NativeShareOptions.image).
 */
internal fun shareText(text: String?, url: String?, captioned: Boolean): String =
    listOfNotNull(text, url.takeUnless { captioned })
        .filter { it.isNotEmpty() }
        .joinToString("\n")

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
