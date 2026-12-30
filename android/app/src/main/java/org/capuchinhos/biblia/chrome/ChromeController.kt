package org.capuchinhos.biblia.chrome

import android.accessibilityservice.AccessibilityServiceInfo
import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.util.TypedValue
import android.view.View
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.graphics.drawable.Drawable
import android.graphics.drawable.LayerDrawable
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.core.view.WindowCompat
import com.getcapacitor.JSObject

/** A sheet or dialog over the page; one at a time. */
sealed interface Sheet {
    data class Picker(val data: PassagePickerData) : Sheet

    /** Updated in place while open (updateBookmarks), so it doesn't re-open. */
    class Bookmarks(state: BookmarksSheetState) : Sheet {
        var state by mutableStateOf(state)
    }

    /** «As minhas notas»; updated in place while open (updateNotes), as the marks change. */
    class Notes(state: NotesSheetState) : Sheet {
        var state by mutableStateOf(state)
    }

    data class Footnotes(val state: FootnotesSheetState) : Sheet

    class Report(val state: ReportSheetState) : Sheet {
        var sending by mutableStateOf(false)

        /** Why the last send failed, until dismissed. */
        var error by mutableStateOf<String?>(null)
    }

    /** The reader's note on a verse; [text] is what it says now, sent as it goes. */
    class Note(val state: NoteSheetState) : Sheet {
        var text by mutableStateOf(state.text)
    }

    class Onboarding(
        val steps: List<OnboardingStep>,
        val onFinish: (completed: Boolean, lastStep: String) -> Unit,
    ) : Sheet

    /** "Texto e aparência", the text button's sheet. */
    data object Appearance : Sheet
}

/**
 * The sheet over the page, and the one asked for while the last was closing,
 * which comes up once that one is gone (as on iOS). Each sheet that comes up
 * is a new [presentation]: the overlay composes it afresh, so a sheet of the
 * same kind as the one just gone (one verse's notes after another's) doesn't
 * take over that one's spent, hidden sheet state and stay down. [onGone]
 * hears each sheet that has gone.
 */
class SheetQueue(private val onGone: (Sheet) -> Unit = {}) {
    var sheet by mutableStateOf<Sheet?>(null)
        private set

    var presentation by mutableIntStateOf(0)
        private set

    /** The sheet on its way out: what's asked for now waits for it. */
    private var closingSheet: Sheet? = null

    /** Asked for while the last sheet was closing; shown once it's gone. */
    private var waiting: Pair<Sheet, (Boolean) -> Unit>? = null

    /**
     * Shows [next], and tells [presented] whether it came up. Over a sheet that
     * stays, it doesn't; over one on its way out, it comes up once that one is
     * gone, after its closing event, as on iOS. A later request replaces one
     * still waiting: the web app follows only the latest.
     */
    fun present(next: Sheet, presented: (Boolean) -> Unit = {}) {
        val current = sheet
        when {
            current == null -> {
                show(next)
                presented(true)
            }
            current === closingSheet -> {
                waiting?.second?.invoke(false)
                waiting = next to presented
            }
            else -> presented(false)
        }
    }

    /** [gone] has started to close (a tap, a swipe, the scrim). */
    fun closing(gone: Sheet) {
        if (sheet === gone) closingSheet = gone
    }

    /** Dragged back up as it closed: it stays, and what waited for it doesn't come. */
    fun reopened(back: Sheet) {
        if (closingSheet !== back) return
        closingSheet = null
        waiting?.second?.invoke(false)
        waiting = null
    }

    /** The sheet is gone, however it went; what waited for it comes up. */
    fun dismissed(gone: Sheet) {
        if (sheet !== gone) return
        sheet = null
        closingSheet = null
        onGone(gone)
        waiting?.let { (next, presented) ->
            waiting = null
            show(next)
            presented(true)
        }
    }

    private fun show(next: Sheet) {
        sheet = next
        presentation++
    }
}

/**
 * A snackbar; [id] tells one from the next with the same text. [undone]: what
 * was done, said beside a «Desfazer» button instead of the whole [message]
 * being the button. [fromNotes]: shown while the notes sheet was up, so about
 * something done there. [symbol]: its button's icon, by its SF Symbol name.
 */
data class Toast(
    val id: Long,
    val message: String,
    val button: Boolean,
    val undone: String? = null,
    val fromNotes: Boolean = false,
    val symbol: String? = null,
    /** The web app's number for it, sent back when its ✕ closes it. */
    val seq: Int? = null,
)

/**
 * The web view fills the screen and the bars float above it in a ComposeView,
 * a sibling over it: hiding them never moves the page. The page pads its
 * scrolling content by [insets] instead, and the text scrolls under the bars.
 */
class ChromeController(
    private val activity: AppCompatActivity,
    webView: WebView,
    private val send: (action: String, extra: JSObject) -> Unit,
    private val sendInsets: (ChromeInsets) -> Unit,
    private val sendPalette: (JSObject) -> Unit,
) {
    var state by mutableStateOf(ChromeState())
        private set

    private val sheets = SheetQueue { gone ->
        // Where the web app waits for it.
        when (gone) {
            is Sheet.Bookmarks -> send("bookmarks-closed")
            is Sheet.Notes -> send("notes-closed")
            is Sheet.Footnotes -> send("footnotes-closed")
            is Sheet.Report -> send("report-closed")
            is Sheet.Note -> send("note-closed", JSObject().put("text", gone.text))
            else -> {}
        }
    }

    /** The sheet or dialog over the page. */
    val sheet: Sheet? get() = sheets.sheet

    /** Which time a sheet came up: the overlay composes each one afresh. */
    val sheetPresentation: Int get() = sheets.presentation

    var toast by mutableStateOf<Toast?>(null)
        private set

    /**
     * The in-app theme, which can differ from the device's. Pages without
     * bars send none; the sheets keep the last one.
     */
    var themeMode by mutableStateOf("system")
        private set

    /** The page's colour as the web app last said, kept like the theme; null before it does. */
    var pageColor by mutableStateOf<Int?>(null)
        private set

    /** The reader's top bar as last drawn, in dp: it follows the text size. */
    private var readerBar = BarMetrics.topBar

    /** The +365 card's height as last drawn (dp). */
    private var podcastCard = 0f

    /**
     * The status bar's and navigation bar's heights, in dp, from the overlay.
     * State, so that what is placed by them (the snackbar) follows a rotation.
     */
    var systemTop by mutableFloatStateOf(0f)
        private set
    var systemBottom by mutableFloatStateOf(0f)
        private set
    var systemRight by mutableFloatStateOf(0f)
        private set

    /** The player's side panel width in landscape (dp), 0 in portrait: it replaces the bottom sheet. */
    var podcastSide by mutableFloatStateOf(0f)
        private set

    /** The card the media session carries for what plays (CoverArt.kt), which the landscape card shows too. */
    var podcastArt by mutableStateOf<CoverArtSpec?>(null)
    private var reportedInsets = ChromeInsets()
    private var nextToastId = 0L

    /** How far through the chapter the reader is, 0 to 1; null off the reader. */
    var progress by mutableStateOf<Float?>(null)
        private set

    private val preferences = activity.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    /**
     * Where the reader left auto-scroll's control: its button's centre,
     * across and down the room it has, 0 to 1. Bottom right until moved.
     */
    var autoScrollPosition by mutableStateOf(
        preferences.getFloat(AUTO_SCROLL_X, 1f) to preferences.getFloat(AUTO_SCROLL_Y, 1f),
    )
        private set

    /** What was searched for lately, newest first (search view). */
    var recentSearches by mutableStateOf(readRecentSearches(preferences.getString(RECENT_SEARCHES, null)))
        private set

    private val accessibility =
        activity.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager

    /**
     * Someone moves through the screen element by element (TalkBack), or
     * reaches what is on it by switch or voice: the reader's bars stay up for
     * them, as they do on iOS under VoiceOver. Followed live, as iOS does.
     */
    var barsStayUp by mutableStateOf(false)
        private set

    private val accessibilityChanged = AccessibilityManager.AccessibilityStateChangeListener { updateBarsStayUp() }
    private val touchExplorationChanged =
        AccessibilityManager.TouchExplorationStateChangeListener { updateBarsStayUp() }

    init {
        val overlay = ComposeView(activity).apply {
            id = View.generateViewId()
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent { ChromeOverlay(this@ChromeController) }
        }
        // Over the web view, in its own parent (activity_main.xml). Where no
        // bar or sheet is, touches fall through to the page.
        (webView.parent as ViewGroup).addView(
            overlay,
            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        // SystemBars' new background on a rotation takes the decor's padding with it,
        // so onConfigurationChanged finds none: the strips go back once it returns.
        activity.window.decorView.addOnLayoutChangeListener { decor, _, _, _, _, _, _, _, _ ->
            val padded = decor.paddingTop != 0 || decor.paddingBottom != 0
            if (systemBarStripsLost(systemBarStrips, decor.background, padded)) decor.post { applySystemBars() }
        }
        // The overlay draws its own protection behind the three-button bar,
        // in the page's colour; the system's scrim would stack on it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            activity.window.isNavigationBarContrastEnforced = false
        }
        // TalkBack reads the bars, then the page, rather than a whole chapter
        // before reaching them.
        webView.accessibilityTraversalAfter = overlay.id
        watchPageTouches(webView)
        accessibility.addAccessibilityStateChangeListener(accessibilityChanged)
        accessibility.addTouchExplorationStateChangeListener(touchExplorationChanged)
        updateBarsStayUp()
    }

    /** Touches on the page so far, which close a filter's keyboard. */
    var pageTouches by mutableIntStateOf(0)
        private set

    /** Only watches: the touch goes on to the page. */
    @SuppressLint("ClickableViewAccessibility")
    private fun watchPageTouches(webView: WebView) {
        webView.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) pageTouches++
            false
        }
    }

    /** The activity is going: stop listening, so it isn't kept alive. */
    fun destroy() {
        accessibility.removeAccessibilityStateChangeListener(accessibilityChanged)
        accessibility.removeTouchExplorationStateChangeListener(touchExplorationChanged)
    }

    private fun updateBarsStayUp() {
        // Specific services, not any: password managers are accessibility
        // services too, and their users read with the bars hiding.
        val stayUp = accessibility.isTouchExplorationEnabled ||
            accessibility.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
                .any { keepsBarsUp(it.id ?: "") }
        if (stayUp == barsStayUp) return
        barsStayUp = stayUp
        reportInsets()
    }

    /** What the window was last told: FLAG_KEEP_SCREEN_ON set. */
    private var screenKeptOn = false

    fun apply(next: ChromeState) {
        // Leaving the search page: what it last searched for is a recent search,
        // whether it was submitted or ran on a pause in typing.
        if (state.mode == ChromeMode.Search && next.mode != ChromeMode.Search) rememberSearch(state.query)
        if (next.mode != ChromeMode.Reader) progress = null
        state = next
        if (next.mode != ChromeMode.None) {
            themeMode = next.themeMode
            next.pageColor?.let { pageColor = it }
        }
        // After SystemBars, whose style calls arrive with the theme's and
        // reset the window's background.
        activity.window.decorView.post { applySystemBars() }
        // Auto-scroll and +365 are hands-free: the screen mustn't lock under them.
        // Only on a change: each set is a call to the window manager, and states come every second while playing.
        val awake = keepsScreenAwake(next)
        if (awake != screenKeptOn) {
            screenKeptOn = awake
            if (awake) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        reportInsets()
    }

    /**
     * The reader's bars hide for reading, except for those who reach them
     * element by element ([barsStayUp]): they find the bars by moving through
     * the screen, not by tapping where they were. Under a web panel (inert)
     * they hide for everyone, as they'd only be disabled buttons over it.
     */
    val collapsed: Boolean
        get() = state.mode == ChromeMode.Reader && state.collapsed && (state.inert || !barsStayUp)

    /** The tip on the passage that it opens the books is up (PassageTitle plays it). */
    var passageHint by mutableStateOf(false)
        private set

    /** The tip had its time on screen: not again until the next launch. */
    var passageTipSpent = false

    /** For a reader who has never opened the picker: it stays until they tap the title. */
    /** The +365 page's speed: its player is the web's, the sheet is ours. */
    var speedSheet by mutableStateOf<Double?>(null)

    fun showSpeed(rate: Double) {
        speedSheet = rate
    }

    fun showPassageHint() {
        if (state.mode == ChromeMode.Reader) passageHint = true
    }

    fun endPassageHint() {
        passageHint = false
    }

    /** The web app's reading position; null hides the line. */
    fun showProgress(value: Float?) {
        progress = if (state.mode == ChromeMode.Reader) value?.coerceIn(0f, 1f) else null
    }

    // MARK: Insets

    /** The space the bars cover now, which the page pads its content by. */
    val insets: ChromeInsets
        get() = chromeInsets(state, collapsed, systemTop, systemBottom, readerBar, podcastCard, podcastSide, systemRight, screenWidth)

    /** The scheme's colours as last sent to the web app. */
    private var sentPalette: Map<String, Int>? = null

    /** The bars' colours changed (theme, wallpaper): the web's surfaces follow. */
    fun onPalette(palette: Map<String, Int>) {
        if (palette == sentPalette) return
        sentPalette = palette
        val colors = JSObject()
        palette.forEach { (role, color) -> colors.put(role, cssHex(color)) }
        sendPalette(colors)
    }

    /** The reader's top bar was laid out at this height (dp). */
    fun onTopBarHeight(height: Float) {
        if (height == readerBar) return
        readerBar = height
        reportInsets()
    }

    /** The +365 sheet open at the card, drag handle and card, is this tall (dp): whole, so a fraction doesn't resend the insets. */
    fun onPodcastCardHeight(height: Float) {
        val whole = kotlin.math.ceil(height)
        if (whole == podcastCard) return
        podcastCard = whole
        reportInsets()
    }

    /** The overlay's system bar insets changed: rotated, or the keyboard came up. */
    fun onSystemInsets(top: Float, bottom: Float, right: Float = 0f) {
        if (top == systemTop && bottom == systemBottom && right == systemRight) return
        systemTop = top
        systemBottom = bottom
        systemRight = right
        reportInsets()
    }

    /** The overlay's size (dp): a wider than tall screen puts the player beside the text. */
    private var screenWidth = 0f

    fun onScreenSize(width: Float, height: Float) {
        val side = podcastSideWidth(width, height)
        if (side == podcastSide && width == screenWidth) return
        podcastSide = side
        screenWidth = width
        reportInsets()
    }

    private fun reportInsets() {
        val current = insets
        if (current == reportedInsets) return
        reportedInsets = current
        sendInsets(current)
    }

    // MARK: The system bars

    /** Behind the status bar, the page, and behind the navigation bar, while bars show; null for the window's own. */
    private var systemBarsBackground: Triple<Int, Int, Int>? = null

    /** Whether the theme in use is dark: the in-app one, or the device's. */
    val dark: Boolean
        get() = isDarkTheme(
            themeMode,
            activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES,
        )

    fun setSystemBarsBackground(status: Int?, page: Int?, navigation: Int? = page) {
        val next = if (status != null && page != null && navigation != null) Triple(status, page, navigation) else null
        if (next == systemBarsBackground) return
        systemBarsBackground = next
        applySystemBars()
    }

    /**
     * Rotated, folded, resized, or the device's theme changed: SystemBars
     * re-applies the web app's status bar style (light icons, for its brown
     * header) and resets the window's background. Posted, so the native
     * bars' come back after it, whichever plugin the bridge tells first.
     */
    fun onConfigurationChanged() {
        activity.window.decorView.post { applySystemBars() }
    }

    /**
     * The status bar's icons follow the in-app theme while the native bars
     * are under them; without bars the web app sets them (NativeShellService):
     * light, for its brown header.
     *
     * Where the page can't go under the system bars (WebView before 140, all
     * of Android 7 to 9's), SystemBars pads the window, and its background
     * shows behind them: the web header's brown (MainActivity.load). Under
     * the native bars it takes their colour instead, and the navigation
     * bar's icons follow it ([navigationBarBand]): the web app asks for light
     * ones there, for the brown, which left them white on a white page.
     */
    private fun applySystemBars() {
        val decor = activity.window.decorView
        val controller = WindowCompat.getInsetsController(activity.window, decor)
        controller.isAppearanceLightStatusBars = state.mode != ChromeMode.None && !dark
        if (decor.paddingTop == 0 && decor.paddingBottom == 0) return
        // The status bar's strip takes the band's colour (the bar's, or the
        // page's while the bars are away); the navigation bar's, the page's,
        // or the player sheet's while it stands at the foot (it carries on under the bar).
        val (status, page, foot) = systemBarsBackground ?: Triple(windowBackground(), windowBackground(), windowBackground())
        val navigation = navigationBarBand(foot, Build.VERSION.SDK_INT)
        controller.isAppearanceLightNavigationBars = navigation.darkIcons
        val strips = systemBarStrips ?: LayerDrawable(arrayOf(ColorDrawable(), ColorDrawable(), ColorDrawable())).apply {
            setLayerGravity(1, Gravity.BOTTOM or Gravity.FILL_HORIZONTAL)
            setLayerGravity(2, Gravity.TOP or Gravity.FILL_HORIZONTAL)
        }.also { systemBarStrips = it }
        // The page's colour under the rest: where the page itself is transparent, it shows through.
        (strips.getDrawable(0) as ColorDrawable).color = if (foot == page) navigation.color else page
        (strips.getDrawable(1) as ColorDrawable).color = navigation.color
        (strips.getDrawable(2) as ColorDrawable).color = status
        strips.setLayerHeight(1, decor.paddingBottom)
        strips.setLayerHeight(2, decor.paddingTop)
        if (decor.background !== strips) {
            decor.setBackgroundKeepingPadding(strips)
        } else {
            strips.invalidateSelf()
        }
    }

    /** The two strips behind the system bars, kept so that later colours don't replace the background. */
    private var systemBarStrips: LayerDrawable? = null

    private fun windowBackground(): Int {
        val value = TypedValue()
        activity.theme.resolveAttribute(android.R.attr.windowBackground, value, true)
        return if (value.type in TypedValue.TYPE_FIRST_COLOR_INT..TypedValue.TYPE_LAST_COLOR_INT) {
            value.data
        } else {
            Color.TRANSPARENT
        }
    }

    // MARK: Actions

    fun send(action: String) = send(action, JSObject())

    /** A text size down or up, by the sheet's own step. */
    fun sendStep(action: String, step: Int) = send(action, JSObject().put("step", step))

    fun goTo(bookId: String, chapter: Int?) {
        send("goto", JSObject().put("bookId", bookId).apply { if (chapter != null) put("chapter", chapter) })
    }

    fun sendWithColor(action: String, color: String) = send(action, JSObject().put("color", color))

    /** The +365 scrubber let go, [seconds] into the part. */
    fun podcastSeek(seconds: Double) = send("podcast-seek", JSObject().put("seconds", seconds))

    /** The speed chosen on the slider, ½× to 2× by tenths. */
    fun podcastRate(rate: Double) = send("podcast-rate", JSObject().put("rate", rate))

    /** ⟲ and ⟳ in verse mode: [step] -1 or 1; the web picks the verse. */
    fun podcastVerse(step: Int) = send("podcast-verse", JSObject().put("step", step))

    /** The speed sheet's «Saltar»: [by] is "time" or "verse". */
    fun podcastSkipBy(by: String) = send("podcast-skip-by", JSObject().put("by", by))

    /** ↺15 and ↻15: back (negative) or on by [seconds]. */
    fun podcastSkip(seconds: Int) = send("podcast-skip", JSObject().put("seconds", seconds))

    /** The sleep timer: [minutes] (0 = off, -1 = the chapter's end). */
    fun podcastSleep(minutes: Int) = send("podcast-sleep", JSObject().put("minutes", minutes))

    fun noteInput(text: String) = send("note-input", JSObject().put("text", text))

    /** A tap on a row, or an item of its long-press menu. */
    fun sendWithKey(action: String, key: String) = send(action, JSObject().put("key", key))

    /** The picked file's text, or null when it was too big or couldn't be read. */
    fun restoreNotes(text: String?) = send("notes-restore", notesRestoreExtra(text))

    fun footnoteLink(index: Int) = send("footnote-link", JSObject().put("index", index))

    fun searchFilter(value: String) = send("search-filter", JSObject().put("value", value))

    fun searchInput(text: String) = send("search-input", JSObject().put("text", text))

    fun searchSubmit(text: String) {
        rememberSearch(text)
        send("search-submit", JSObject().put("text", text))
    }

    fun rememberSearch(query: String) {
        val next = withRecentSearch(recentSearches, query)
        if (next == recentSearches) return
        recentSearches = next
        preferences.edit().putString(RECENT_SEARCHES, writeRecentSearches(next)).apply()
    }

    fun forgetSearches() {
        recentSearches = emptyList()
        preferences.edit().remove(RECENT_SEARCHES).apply()
    }

    /** The control dropped somewhere new: it stays there, on later launches too. */
    fun moveAutoScroll(position: Pair<Float, Float>) {
        autoScrollPosition = position
        preferences.edit().putFloat(AUTO_SCROLL_X, position.first).putFloat(AUTO_SCROLL_Y, position.second).apply()
    }

    fun submitReport(topic: String, details: String) {
        (sheet as? Sheet.Report)?.apply {
            sending = true
            error = null
        }
        send("report-submit", JSObject().put("topic", topic).put("details", details))
    }

    // MARK: Sheets

    /** See [SheetQueue.present]. */
    fun present(next: Sheet, presented: (Boolean) -> Unit = {}) = sheets.present(next, presented)

    fun closing(gone: Sheet) = sheets.closing(gone)

    fun reopened(back: Sheet) = sheets.reopened(back)

    /** The sheet is gone, however it went: says so where the web app waits for it. */
    fun dismissed(gone: Sheet) = sheets.dismissed(gone)

    fun updateBookmarks(next: BookmarksSheetState) {
        (sheet as? Sheet.Bookmarks)?.state = next
    }

    fun updateNotes(next: NotesSheetState) {
        (sheet as? Sheet.Notes)?.state = next
    }

    fun finishReport(sent: Boolean, message: String) {
        val report = sheet as? Sheet.Report ?: return
        report.sending = false
        if (sent) {
            dismissed(report)
        } else {
            report.error = message
        }
    }

    // MARK: Toast

    /** As a [button], tapping the snackbar's button sends toast-action. */
    fun showToast(message: String, button: Boolean, undone: String? = null, symbol: String? = null, seq: Int? = null) {
        toast = Toast(nextToastId++, message, button, undone, fromNotes = sheet is Sheet.Notes, symbol = symbol, seq = seq)
    }

    /** The web app took it down: the way back it offered is gone. */
    fun hideToast() {
        toast = null
    }

    /** The snackbar ended, or was cut short by the web hiding or replacing it. */
    fun toastDone(done: Toast, tapped: Boolean) {
        toastEvent(toast, done, tapped)?.let { event ->
            // The web app's number: a late close isn't a newer toast's.
            send(event, JSObject().apply { done.seq?.let { put("seq", it) } })
        }
        if (toast == done) toast = null
    }
}

/**
 * What the page hears as a toast ends: its button tapped, or a button toast
 * closed by its ✕ (the only way it ends by itself: it has no timeout), so a
 * way back doesn't stay «showing» there (review). A plain toast's timeout says nothing.
 */
internal fun toastEvent(current: Toast?, toast: Toast, tapped: Boolean): String? = when {
    // Hidden or replaced by the web: the page's callbacks are the next toast's by then.
    current != toast -> null
    tapped -> "toast-action"
    toast.button -> "toast-closed"
    else -> null
}

/** The chrome's own preferences, the picker's views among them. */
internal const val PREFERENCES = "native-chrome"
private const val RECENT_SEARCHES = "search.recent"
private const val AUTO_SCROLL_X = "autoScroll.x"
private const val AUTO_SCROLL_Y = "autoScroll.y"

/**
 * Switch Access and Voice Access reach only what is on screen: bars that
 * hid while reading would be out of their reach. [serviceId] is an enabled
 * service's "package/class". Switch Access shares the Accessibility Suite's
 * package with Select to Speak, whose users read with the bars hiding, so
 * it is told by its class.
 */
fun keepsBarsUp(serviceId: String): Boolean =
    serviceId.contains(".switchaccess.") ||
        serviceId.startsWith("com.google.android.apps.accessibility.voiceaccess/")

/** notes-restore's payload: a null [text] is sent as JSON null, as a plain null would drop the key. */
fun notesRestoreExtra(text: String?): JSObject = JSObject().put("text", text ?: org.json.JSONObject.NULL)

/** An ARGB colour as CSS hex, without its alpha: "#EEE7E3". */
fun cssHex(argb: Int): String = String.format("#%06X", argb and 0xFFFFFF)

/**
 * A new background resets the decor's padding (DecorView's drawableChanged),
 * which is what holds the page clear of the system bars before WebView 140:
 * this puts it back.
 */
internal fun View.setBackgroundKeepingPadding(background: Drawable?) {
    val (left, top, right, bottom) = listOf(paddingLeft, paddingTop, paddingRight, paddingBottom)
    this.background = background
    setPadding(left, top, right, bottom)
}

/** Whether another background took the place of [strips] behind the system bars the page is held clear of. */
internal fun systemBarStripsLost(strips: Any?, background: Any?, padded: Boolean): Boolean =
    strips != null && background !== strips && padded
