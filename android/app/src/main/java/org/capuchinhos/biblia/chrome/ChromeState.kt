package org.capuchinhos.biblia.chrome

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import org.json.JSONObject

// What the web app sends the native bars and sheets. Each mirrors its
// TypeScript interface in native-chrome.service.ts, as the iOS shell's structs
// do (ios/App/App/NativeChrome.swift and the sheets beside it). Missing values
// default to an empty, inactive state.

enum class ChromeMode {
    /** No native bars (e.g. the reader before its books load). */
    None,

    /** Top: the passage, search, Marcadores, text, ⋮. Bottom corners: the chapter arrows. */
    Reader,

    /** Top: Material's search view, Back and the field; the results are the page's. */
    Search,

    /** A plain page (e.g. the book index). Top: Back, its title, search. */
    Page,
}

/** The reader's text size, which the text sheet shows and steps (percent). */
data class TextSize(
    val percent: Int,
    val min: Int,
    val max: Int,
    /** Not at the size the text opens at without a choice. */
    val canReset: Boolean,
) {
    val canDecrease get() = percent > min
    val canIncrease get() = percent < max

    companion object {
        /** The step of the sheet's − and +: bigger than the web's 5, so 150% isn't ten taps away. */
        const val STEP = 10

        fun from(json: JSONObject) = TextSize(
            percent = json.optInt("percent", 100),
            min = json.optInt("min", 70),
            max = json.optInt("max", 235),
            canReset = json.optBoolean("canReset"),
        )
    }
}

/** Auto-scroll's controls, which float over the text (AutoScrollControl). */
data class AutoScrollState(
    val playing: Boolean,
    val speedLabel: String,
    /** In words, for TalkBack: "1,5 linhas por segundo". */
    val speedAccessibilityLabel: String,
    val canSlower: Boolean,
    val canFaster: Boolean,
    /** False at the page's end, where there's nothing left to play. */
    val canPlay: Boolean = true,
    /** +365 reads this chapter: a 🎧 (auto-scroll-listen) beside the speeds. */
    val canListen: Boolean = false,
) {
    companion object {
        fun from(json: JSONObject): AutoScrollState {
            val speed = json.optString("speedLabel")
            return AutoScrollState(
                playing = json.optBoolean("playing"),
                speedLabel = speed,
                speedAccessibilityLabel = json.optString("speedAccessibilityLabel", speed),
                canSlower = json.optBoolean("canSlower"),
                canFaster = json.optBoolean("canFaster"),
                canPlay = json.optBoolean("canPlay", true),
                canListen = json.optBoolean("canListen"),
            )
        }
    }
}

/**
 * The +365 player, in the chapter arrows' place while the reader listens
 * (PodcastSheet): the passage and what plays, the scrubber, then
 * [⇅ or ✕] ⏮ ↺15 ▶/⏸ ↻15 ⏭ [1×].
 */
data class PodcastState(
    /** "Génesis 2", or "+365 · Dia 1 · Génesis 2" in a day of the plan. */
    val caption: String,
    /** What plays, beside the passage the card shows itself: "+365 · Dia 6"; null outside a plan day. */
    val context: String?,
    val playing: Boolean,
    /** Play can be pressed: the chapter's episode is known. */
    val canPlay: Boolean,
    /** In the player: ±15 s and the scrubber work. */
    val loaded: Boolean,
    /** Seconds into the part, whole, sent at most once a second. */
    val elapsed: Double,
    /** The part's length in seconds; 0 while unknown. */
    val length: Double,
    val rate: Double,
    /** In words, for TalkBack: "1,25 vezes". */
    val rateAccessibilityLabel: String,
    val canSlower: Boolean,
    val canFaster: Boolean,
    /** In a day of the plan. ⏮ and ⏭ show anyway: they step through the episode's readings. */
    val inPlan: Boolean,
    /** A +365 day's introduction: the screen stays on for it, the +365 page too (owner). */
    val intro: Boolean = false,
    /** ⏮'s and ⏭'s names ("Saltar para Salmo 19"); null where there is none (shown disabled). */
    val previousLabel: String?,
    val nextLabel: String?,
    /** ⇅ shows (podcast-scroll): in the scrolling view, outside a plan day. */
    val canScroll: Boolean,
    /** ✕ shows (podcast-close) where ⇅ doesn't: in a plan day, and in pages. */
    val canClose: Boolean,
    /** The audio follows the reading (podcast-sticky): the switch's state; null hides it (a plan day, or no verse timings). */
    val sticky: Boolean? = null,
    /** Autoplay, continuous play (podcast-continuous): the switch's state; null hides it (a plan day). */
    val continuous: Boolean? = null,
    /** At the mini height (podcast-collapse): the text takes the card's room back. */
    val collapsed: Boolean = false,
    /** The sleep timer: what is left ("12 min", "Fim do capítulo"); null = none. */
    val sleep: String? = null,
    /** Asked to play, the stream still loading: ⏸ shows, the scrubber holds still. */
    val buffering: Boolean = false,
    /** The listener's skip choice, "time" or "verse" (podcast-skip-by): the web keeps it, the speed sheet shows it. */
    val skipBy: String = "time",
    /** The chapter's verse starts, ascending, in seconds into the part (as [elapsed]); empty where there are none. */
    val verses: List<VerseMark> = emptyList(),
    /** Where the scrubber draws its section ticks (the web picks them), same basis as [verses]; empty where there are none. */
    val ticks: List<VerseMark> = emptyList(),
    /** On a plan day, what plays without the «+365 · Dia N» part ("Génesis 3"); null elsewhere or from an older web. */
    val heading: String? = null,
    /** The plan part, "+365 · Dia 2" ("+365" for a fractional day); null elsewhere or from an older web. */
    val kicker: String? = null,
    /** The card's cover, sent with the state so it shows before the media session has one; null from an older web. */
    val art: CoverArtSpec? = null,
) {
    /** ⟲ ⟳ step by verse: chosen, and the chapter has the timings. */
    val skipsByVerse: Boolean get() = skipBy == "verse" && verses.isNotEmpty()

    /** The scrubber runs on by itself: playing, the voice heard (not the load counted). */
    val running: Boolean get() = playing && !buffering

    /** Asked to play, the stream not yet heard: ▶/⏸ circles (the web's ring). */
    val loading: Boolean get() = playing && buffering

    companion object {
        fun from(json: JSONObject) = PodcastState(
            caption = json.optString("caption"),
            context = json.optNullableString("context"),
            heading = json.optNullableString("heading"),
            kicker = json.optNullableString("kicker"),
            art = CoverArtSpec.from(json.optJSONObject("art")),
            playing = json.optBoolean("playing"),
            canPlay = json.optBoolean("canPlay"),
            loaded = json.optBoolean("loaded"),
            elapsed = json.optDouble("elapsed", 0.0),
            length = json.optDouble("length", 0.0),
            rate = json.optDouble("rate", 1.0),
            rateAccessibilityLabel = json.optString("rateAccessibilityLabel"),
            canSlower = json.optBoolean("canSlower"),
            canFaster = json.optBoolean("canFaster"),
            inPlan = json.optBoolean("inPlan"),
            intro = json.optBoolean("intro"),
            previousLabel = json.optNullableString("previousLabel"),
            nextLabel = json.optNullableString("nextLabel"),
            canScroll = json.optBoolean("canScroll"),
            canClose = json.optBoolean("canClose"),
            // optBoolean would turn null into false, and show the switch off.
            sticky = if (json.isNull("sticky")) null else json.getBoolean("sticky"),
            continuous = if (json.isNull("continuous")) null else json.getBoolean("continuous"),
            collapsed = json.optBoolean("collapsed"),
            sleep = json.optNullableString("sleep"),
            buffering = json.optBoolean("buffering"),
            skipBy = json.optString("skipBy", "time"),
            verses = verseMarks(json.optJSONArray("verses")),
            ticks = verseMarks(json.optJSONArray("ticks")),
        )
    }
}

private fun verseMarks(marks: org.json.JSONArray?): List<VerseMark> =
    marks?.let { List(it.length()) { i -> it.getJSONObject(i).let { m -> VerseMark(m.getInt("verse"), m.getDouble("at")) } } }
        ?: emptyList()

/** Where a verse starts, [at] seconds into the part. */
data class VerseMark(val verse: Int, val at: Double)

/** The verse under [seconds]: the last that starts at or before it, the first before them all; null with none. */
fun verseAt(verses: List<VerseMark>, seconds: Double): VerseMark? =
    verses.lastOrNull { it.at <= seconds } ?: verses.firstOrNull()

/** The skip buttons' look: [badge] «v.» over the arrow in verse mode, «15» is in the 15 s icon. */
data class SkipLook(val badge: String?, val backLabel: String, val forwardLabel: String)

fun podcastSkipLook(podcast: PodcastState): SkipLook =
    if (podcast.skipsByVerse) SkipLook("v.", "Versículo anterior", "Versículo seguinte")
    else SkipLook(null, "Recuar 15 segundos", "Avançar 15 segundos")

/**
 * Where the search looks: any mix of books, as comma-separated ids; "" for the
 * whole Bible. An option's value is one book's id, or a block's.
 */
/** The book ids in [value]. */
fun bookIds(value: String): List<String> = value.split(',').filter { it.isNotEmpty() }

/** A tap on a book or a block: all its books go in, or come out. */
fun toggledBooks(chosen: Set<String>, option: String): Set<String> {
    val books = bookIds(option).toSet()
    return if (chosen.containsAll(books)) chosen - books else chosen + books
}

data class SearchFilter(val value: String, val label: String, val sections: List<Section>, val offer: Option? = null) {
    data class Option(val value: String, val label: String)

    data class Section(val title: String, val options: List<Option>)

    companion object {
        fun from(json: JSONObject): SearchFilter? {
            val sections = objects(json.optJSONArray("sections")).map { section ->
                Section(
                    title = section.optString("title"),
                    options = objects(section.optJSONArray("options")).map {
                        Option(value = it.optString("value"), label = it.optString("label"))
                    },
                )
            }
            val offer = json.optJSONObject("offer")?.let { Option(value = it.optString("value"), label = it.optString("label")) }
            return if (sections.isEmpty()) null else SearchFilter(json.optString("value"), json.optString("label"), sections, offer)
        }
    }
}

data class ChromeState(
    val mode: ChromeMode = ChromeMode.None,
    /** A web dialog is open: the bars ignore taps, as behind a modal. */
    val inert: Boolean = false,
    /** Hidden while reading, to leave the page to the text. */
    val collapsed: Boolean = false,
    /** The page's text has scrolled under the top bar: a page's bar then draws a hairline at its edge. */
    val scrolled: Boolean = false,
    /** "system", "light" or "dark": the in-app theme, which can differ from the device's. */
    val themeMode: String = "system",
    // Reader
    val passageLabel: String = "",
    /** Shorter forms, longest first ("Dt 3"), for a toolbar too narrow for the name. */
    val passageShortLabels: List<String> = emptyList(),
    val passageAccessibilityLabel: String = "",
    /** The heading of the section being read, under the passage. */
    val subtitle: String? = null,
    val chapterNavigation: Boolean = false,
    val canGoPrevious: Boolean = false,
    val canGoNext: Boolean = false,
    val search: Boolean = false,
    /** A bell in a page's bar for its daily reminder: whether it is on; null for none. */
    val reminder: Boolean? = null,
    /** "paged" or "scrolling"; null hides the choice. */
    val viewMode: String? = null,
    /** Whether the text is ragged-right rather than justified; null hides the choice. */
    val raggedText: Boolean? = null,
    /** "literata", "atkinson" or "opendyslexic"; null hides the choice. */
    val readingFont: String? = null,
    /** "normal", "wide" or "wider"; null hides the choice. */
    val textSpacing: String? = null,
    val autoScrollVisible: Boolean = false,
    val autoScrollAvailable: Boolean = false,
    /** «Ouvir este capítulo»: the chapter has +365 audio; [listening], its player is open. */
    val listenAvailable: Boolean = false,
    val listening: Boolean = false,
    val canShare: Boolean = false,
    /** Today's +365 episode is not read yet: a dot on its button. */
    val podcastBadge: Boolean = false,
    /** Read up to today, none behind: the +365 star shines. */
    val podcastUpToDate: Boolean = false,
    /** +365 has a bar button: not once today's reading is done, unless all is up to date. ⋮ offers it either way. */
    val podcastButton: Boolean = true,
    val canReport: Boolean = false,
    /** The colour name of the ribbon on this chapter ("red"), if any. */
    val bookmarkColor: String? = null,
    /** Its spoken name ("vermelho"). */
    val bookmarkName: String? = null,
    /** When the web bundle was compiled, for the menu's small print. */
    val buildVersion: String? = null,
    /** The text's size; null where the page has none to set (the About page). */
    val textSize: TextSize? = null,
    /** The page's background (`#ffffff`), as an ARGB colour; null when the web app doesn't say. */
    val pageColor: Int? = null,
    val autoScroll: AutoScrollState? = null,
    /** The +365 player, in auto-scroll's place while the reader listens; never both. */
    val podcast: PodcastState? = null,
    /** A list's filter (the pastoral index): a button in the chapter arrows' place; null on a page with none. */
    val filterPlaceholder: String? = null,
    /** The filter's field has the top bar. */
    val filterOpen: Boolean = false,
    /** The reader has verses chosen: the title ("3 versículos") for the contextual bar; null when none. */
    val selectionTitle: String? = null,
    /** The title as TalkBack says it: "Génesis 1,1", not "Gn 1,1". */
    val selectionLabel: String? = null,
    /** The highlight colours the chosen verses can take, in menu order. */
    val selectionColors: List<MarkColor> = emptyList(),
    /** The colour id all chosen verses share; null when they differ or have none. */
    val selectionColor: String? = null,
    // Search, or a list's filter
    val query: String = "",
    /** The search page's book filter; null where the page sends none. */
    val searchFilter: SearchFilter? = null,
    // Page
    val title: String = "",
) {
    companion object {
        fun from(call: PluginCall): ChromeState {
            val passage = call.getString("passageLabel", "")!!
            return ChromeState(
                mode = when (call.getString("mode")) {
                    "reader" -> ChromeMode.Reader
                    "search" -> ChromeMode.Search
                    "page" -> ChromeMode.Page
                    else -> ChromeMode.None
                },
                inert = call.getBoolean("inert", false)!!,
                collapsed = call.getBoolean("collapsed", false)!!,
                scrolled = call.getBoolean("scrolled", false)!!,
                themeMode = call.getString("themeMode", "system")!!,
                passageLabel = passage,
                passageShortLabels = strings(call.getArray("passageShortLabels")),
                passageAccessibilityLabel = call.getString("passageAccessibilityLabel", passage)!!,
                subtitle = call.getString("subtitle")?.takeIf { it.isNotBlank() },
                chapterNavigation = call.getBoolean("chapterNavigation", false)!!,
                canGoPrevious = call.getBoolean("canGoPrevious", false)!!,
                canGoNext = call.getBoolean("canGoNext", false)!!,
                search = call.getBoolean("search", false)!!,
                reminder = call.getBoolean("reminder", null),
                viewMode = call.getString("viewMode"),
                raggedText = call.getBoolean("raggedText", null),
                readingFont = call.getString("readingFont"),
                textSpacing = call.getString("textSpacing"),
                autoScrollVisible = call.getBoolean("autoScrollVisible", false)!!,
                autoScrollAvailable = call.getBoolean("autoScrollAvailable", false)!!,
                listenAvailable = call.getBoolean("listenAvailable", false)!!,
                listening = call.getBoolean("listening", false)!!,
                canShare = call.getBoolean("canShare", false)!!,
                podcastBadge = call.getBoolean("podcastBadge", false)!!,
                podcastUpToDate = call.getBoolean("podcastUpToDate", false)!!,
                podcastButton = call.getBoolean("podcastButton", true)!!,
                canReport = call.getBoolean("canReport", false)!!,
                bookmarkColor = call.getString("bookmarkColor"),
                bookmarkName = call.getString("bookmarkName"),
                buildVersion = call.getString("buildVersion"),
                textSize = call.getObject("textSize", null)?.let(TextSize::from),
                pageColor = call.getString("pageColor")?.let(::cssHexColor),
                autoScroll = call.getObject("autoScroll", null)?.let(AutoScrollState::from),
                podcast = call.getObject("podcast", null)?.let(PodcastState::from),
                filterPlaceholder = call.getString("filterPlaceholder"),
                filterOpen = call.getBoolean("filterOpen", false)!!,
                selectionTitle = call.getObject("selection", null)?.optString("title")?.takeIf { it.isNotBlank() },
                selectionLabel = call.getObject("selection", null)?.optString("label")?.takeIf { it.isNotBlank() },
                selectionColors = objects(call.getObject("selection", null)?.optJSONArray("colors")).mapNotNull(MarkColor::from),
                selectionColor = call.getObject("selection", null)?.optNullableString("color"),
                query = call.getString("query", "")!!,
                searchFilter = call.getObject("filter", null)?.let(SearchFilter::from),
                title = call.getString("title", "")!!,
            )
        }
    }
}

/** A highlight colour: [id] is what comes back in `selection-mark`, [swatch] its ARGB colour. */
data class MarkColor(val id: String, val name: String, val swatch: Int) {
    companion object {
        fun from(json: JSONObject): MarkColor? {
            val id = json.optString("id").takeIf { it.isNotBlank() } ?: return null
            val swatch = cssHexColor(json.optString("swatch")) ?: return null
            return MarkColor(id, json.optString("name").ifBlank { id }, swatch)
        }
    }
}

/** The space the bars cover at the top and bottom of the page, in CSS pixels (dp). */
data class ChromeInsets(
    val top: Float = 0f,
    val bottom: Float = 0f,
    /** The +365 player's side panel (landscape), and the system bar beside it; 0 otherwise. */
    val right: Float = 0f,
    /** How far the reader's text, unchanged, moves left to clear the side player (dp); 0 where it reflows or needn't. */
    val shift: Float = 0f,
    /** The reader's bars are hidden for reading. */
    val collapsed: Boolean = false,
    /** The player stands at the side, strip or card, even where the text needs no room for it. */
    val side: Boolean = false,
) {
    fun toJSObject() = JSObject().apply {
        put("top", top.toDouble())
        put("bottom", bottom.toDouble())
        put("right", right.toDouble())
        put("shift", shift.toDouble())
        put("collapsed", collapsed)
        put("side", side)
    }
}

/**
 * The space the bars cover, from their fixed Material sizes: known as soon as
 * the state is, before the overlay lays them out. Without bars, only the
 * system bars ([systemTop], [systemBottom], in dp) cover the page.
 */
fun chromeInsets(
    state: ChromeState,
    collapsed: Boolean,
    systemTop: Float,
    systemBottom: Float,
    /** The reader's top bar as drawn: taller for large text, shorter on a phone on its side. */
    readerBar: Float = BarMetrics.topBar,
    /** The +365 sheet at the card's height, over the navigation bar, as last drawn (dp); 0 before it is. */
    podcastCard: Float = 0f,
    /** The player's side panel width (dp) when the screen is landscape, else 0: it replaces the sheet. */
    podcastSide: Float = 0f,
    systemRight: Float = 0f,
    /** The screen's width (dp), for whether the tucked strip fits in the reader's own margin. */
    screenWidth: Float = 0f,
): ChromeInsets {
    if (podcastSide > 0 && state.podcast != null && (state.mode == ChromeMode.Reader || state.mode == ChromeMode.Page)) {
        // Beside the text, never over it: the page reflows left of the card (its width on the right) or of
        // the tucked strip (its width), and has no foot. Resting values only, so the text reflows when the
        // sheet settles, not mid-drag.
        val bar = if (state.mode == ChromeMode.Reader) readerBar else BarMetrics.topBar
        val player = if (state.podcast.collapsed) podcastSideMini(podcastSide) else podcastSide
        // In the reader's own margin the text doesn't move at all, strip or card; beyond it, it tilts left
        // unchanged (owner: a comfortable measure) as far as its left margin allows, and only past that reflows.
        // A little air for the strip, more for the open card (owner: "a bit more room"), as the web's.
        val gap = if (state.podcast.collapsed) 8f else 32f
        // The wider air never costs a reflow: where it would, the strip's smaller one.
        val shift = if (state.mode == ChromeMode.Reader) {
            // The scrolling column's margins are wider than the paged view's: only "paged" (or none said) counts those.
            val scrolling = state.viewMode == "scrolling"
            playerShift(screenWidth, player, gap, scrolling) ?: playerShift(screenWidth, player, scrolling = scrolling)
        } else {
            null
        }
        val room = if (shift != null) 0f else player
        return ChromeInsets(
            top = systemTop + bar,
            bottom = systemBottom,
            right = room + systemRight,
            shift = shift ?: 0f,
            collapsed = state.mode == ChromeMode.Reader && collapsed,
            side = true,
        )
    }
    if (state.mode == ChromeMode.None) return ChromeInsets(top = systemTop, bottom = systemBottom)
    if (state.mode == ChromeMode.Search) {
        val chips = if (state.searchFilter != null) BarMetrics.filterRow else 0f
        return ChromeInsets(top = systemTop + BarMetrics.searchView + chips + BarMetrics.divider, bottom = systemBottom)
    }
    if (state.mode == ChromeMode.Page) {
        // A page keeps the +365 sheet's room too: the same resting heights as the reader's.
        val sheet = state.podcast?.let { podcastRoom(it, podcastCard) } ?: 0f
        return ChromeInsets(top = systemTop + BarMetrics.topBar, bottom = systemBottom + sheet)
    }
    if (state.mode != ChromeMode.Reader) return ChromeInsets(top = systemTop + BarMetrics.topBar, bottom = systemBottom)
    // The end of the text stays clear of the arrows' row even while they
    // hide, so the page doesn't grow and shrink with them. Auto-scroll's
    // control floats over the text, as on iOS: it keeps no row. The +365
    // player is a sheet from the screen's foot: at its mini height the arrows
    // give way to its ⏮ ⏭; at the card's, with a gap so the web's read-along keeps
    // the line being read clear of it. Its resting heights, never the live
    // drag: the paged view lays its pages out again at each change. It keeps
    // that room under a web panel too, as iOS does. Verses chosen put a bar of
    // the arrows' height there instead.
    val row = BarMetrics.toolbarOffset + BarMetrics.chapterButton
    val arrows = state.chapterNavigation || state.filterPlaceholder != null
    return ChromeInsets(
        top = systemTop + readerBar,
        bottom = systemBottom + when {
            state.selectionTitle != null -> BarMetrics.selectionBar
            // A wide screen's arrows sit in the margins beside the copyright: no row of their own, so the
            // text is the same with them, with the strip and without either (owner).
            state.podcast == null -> if (arrows && !playerInMargin(screenWidth, MARGIN_CLEAR)) row else 0f
            else -> podcastRoom(state.podcast, podcastCard)
        },
        collapsed = collapsed,
    )
}

/**
 * The side card's width: 300 dp, at most 40% of a narrow screen's width (dp); 0 in portrait. Narrow on purpose:
 * a tablet's paged text keeps its two columns beside it (the pages need ~36ch each; the TCL's 1100 dp
 * has 33 px to spare at 300, none at 360), so the room is used in height instead.
 */
fun podcastSideWidth(widthDp: Float, heightDp: Float): Float =
    if (widthDp > heightDp) minOf(300f, widthDp * 0.4f) else 0f

/** The corner arrows' reach from the edge (24 dp in, 56 dp wide). Mirrored in styles.css (926px, where 9.5 % of the width holds it). */
const val MARGIN_CLEAR = 80f

/**
 * Whether the player (the tucked strip, the open card, the corner arrows: [width] dp, with a small gap)
 * fits in the margin the reader's text already leaves on its right, so the text needn't move at all
 * (owner: it shouldn't even flinch). That margin is the narrowest of the reader's own layouts
 * (bible-reader.component.css): a tablet's pages are 85 % of the width with 2vw inside, a desktop's 65 %
 * with 3vw; a phone's text runs to its side margin. Percentages are of the width, so this holds at any size.
 * shortcut: mirrors those CSS widths, revisit if they change; where it fails the text yields the whole
 * [width] (styles.css makes it fill the room left of the card), never a fraction its percentages would undo.
 */
fun playerInMargin(screenWidth: Float, width: Float, gap: Float = 8f): Boolean =
    readerMargin(screenWidth) >= width + gap

/**
 * The margin the reader's text leaves on each side (dp), as [playerInMargin] counts it; [scrolling], the
 * scrolling column's (bible-reader.component.css: `max-width: min(55%, 48rem)`, centred). Its 48rem cap is
 * left out: the WebView's text zoom scales it, and without it the margin is never overestimated.
 */
private fun readerMargin(screenWidth: Float, scrolling: Boolean = false): Float = when {
    scrolling && screenWidth >= 768f -> screenWidth * 0.225f
    screenWidth >= 1400f -> screenWidth * 0.205f
    screenWidth >= 768f -> screenWidth * 0.095f
    else -> 0f
}

/** The text keeps at least this much of its left side (the reader's usual side margin; styles.css's sidePlan). */
private const val LEFT_FLOOR = 24f

/**
 * How far the text, unchanged, moves left for a player [width] dp wide: 0 where its margin holds it
 * ([playerInMargin]), else what the player needs while that leaves [LEFT_FLOOR] on the text's left
 * (margins are symmetric); null where even that cannot clear it, and the text reflows instead.
 */
fun playerShift(screenWidth: Float, width: Float, gap: Float = 8f, scrolling: Boolean = false): Float? {
    val margin = readerMargin(screenWidth, scrolling)
    val need = width + gap - margin
    return when {
        need <= 0f -> 0f
        need <= margin - LEFT_FLOOR -> need
        else -> null
    }
}

/** The tucked strip's width beside the text (dp): its handle and a button's column, within the sheet's [side]. */
fun podcastSideMini(side: Float): Float = minOf(80f, side / 2)

/** The room the sheet takes at its resting height: the mini's, or the card's with a gap. */
private fun podcastRoom(podcast: PodcastState, podcastCard: Float): Float = when {
    podcast.collapsed -> BarMetrics.podcastMini
    // Before the card is first drawn, the mini's room at least.
    podcastCard > 0 -> podcastCard + BarMetrics.floatingGap
    else -> BarMetrics.podcastMini
}

/**
 * The +365 player's sheet is up in the reader and on a page (the +365 page)
 * while there is a podcast, playing or paused, bars up or away, as on iOS.
 * Not over a web panel.
 */
fun podcastSheetShows(state: ChromeState): Boolean =
    (state.mode == ChromeMode.Reader || state.mode == ChromeMode.Page) && state.podcast != null && !state.inert

/** The player's title: the reader's passage; on a page, which has none, and in a plan day, what plays. */
fun podcastTitle(state: ChromeState, podcast: PodcastState): String =
    if (podcastTitleOpensPicker(state)) state.passageLabel else podcast.heading ?: podcast.caption

/** Whether the scrubber keeps room for its ticks: as last loaded, while the next chapter loads. */
fun podcastTicksShow(shown: Boolean, podcast: PodcastState): Boolean =
    if (podcast.loaded) podcast.length > 0 && podcast.ticks.isNotEmpty() else shown

/** The 🎧: open, it stays, selected, and closes the player (owner); the mini has no ✕ beside it. */
fun listenLabel(listening: Boolean): String = if (listening) "Fechar o leitor" else "Ouvir este capítulo"

/** The mini's ✕: a plan day's «Terminar» and the +365 page, which have no 🎧 to close them. */
fun miniShowsClose(state: ChromeState, podcast: PodcastState): Boolean =
    podcast.canClose && (podcast.inPlan || state.mode == ChromeMode.Page)

/**
 * The card's heading, title and line: on the +365 page what plays and its day (and the device
 * while playing); in the reader only a plan day's «+365 · Dia 2», since the top bar already
 * names the chapter and opens the picker (owner); else none.
 */
fun podcastCardHeading(podcast: PodcastState, device: String?, opensPicker: Boolean): Pair<String?, String?>? =
    if (!opensPicker) {
        (podcast.heading ?: podcast.context ?: podcast.caption) to podcastSubtitle(podcast, device, opensPicker = false)
    } else {
        podcast.kicker?.takeIf { podcast.inPlan }?.let { null to it }
    }

/** Only the reader's passage opens the picker: a +365 day names what it plays, as on iOS (owner, Dec 8). */
fun podcastTitleOpensPicker(state: ChromeState): Boolean =
    state.mode != ChromeMode.Page && state.podcast?.inPlan != true

/** The 🌙's choices: «Fim do capítulo» where a chapter is playing, «Fim do dia» in a plan day. */
fun sleepChoices(choices: List<Pair<String, Int>>, podcast: PodcastState): List<Pair<String, Int>> =
    choices.filter { it.second != if (podcast.inPlan) -1 else -2 }

/** ‹ › show in the bottom row; while the +365 player is up, its ⏮ ⏭ stand in (owner). */
fun chapterArrowsShow(state: ChromeState): Boolean = state.chapterNavigation && state.podcast == null

/** ‹'s or ›'s name: a page in pages, else a chapter. */
fun chapterArrowLabel(state: ChromeState, next: Boolean): String = when {
    state.viewMode == "paged" -> if (next) "Página seguinte" else "Página anterior"
    else -> if (next) "Capítulo seguinte" else "Capítulo anterior"
}

/** A drag that settled on the sheet's other height asks the page for it; null when the page already says so. */
fun podcastSheetAction(sheetCollapsed: Boolean, webCollapsed: Boolean): String? = when {
    sheetCollapsed == webCollapsed -> null
    sheetCollapsed -> "podcast-collapse"
    else -> "podcast-expand"
}

/** What TalkBack says for the mini's title: what it shows (owner, Dec 8). */
fun podcastMiniSpoken(state: ChromeState, podcast: PodcastState): String =
    if (podcastTitleOpensPicker(state)) state.passageAccessibilityLabel else podcastTitle(state, podcast)

/**
 * Under the card's title: the device playing; in a plan day its own line,
 * with the device after it while it plays (owner): «+365 · Dia 2 · Telemóvel».
 * Null for neither.
 */
fun podcastSubtitle(podcast: PodcastState, device: String?, opensPicker: Boolean = true): String? {
    // On a page the title is the heading already: the plan part (kicker) goes under it, not the whole context.
    val context = (if (opensPicker) podcast.context else podcast.kicker)?.takeIf { podcast.inPlan } ?: return device
    return if (podcast.playing && device != null) "$context · $device" else context
}

/**
 * Where the +365 scrubber is [seconds] after the last state ([elapsed]):
 * run on by [rate] while playing, never past [length] (unknown at 0).
 */
fun podcastPosition(elapsed: Double, seconds: Double, rate: Double, length: Double, playing: Boolean): Double {
    val at = if (playing) elapsed + seconds * rate else elapsed
    return if (length > 0) at.coerceIn(0.0, length) else at.coerceAtLeast(0.0)
}

/** 63 → "1:03", as the web's clock: never below "0:00". */
fun podcastClock(seconds: Double): String {
    val whole = kotlin.math.floor(seconds.coerceAtLeast(0.0)).toInt()
    return "${whole / 60}:${(whole % 60).toString().padStart(2, '0')}"
}

/**
 * Where auto-scroll's control goes in the reading area, [areaWidth] by
 * [areaHeight] px: its button's centre where the reader left it ([fractionX],
 * [fractionY], each 0 to 1 across the room the centre has), so it keeps its
 * place whatever the area's size (turned, unfolded). Playing, the control
 * grows leftward from the button, which stays put; near the left side it is
 * pushed right rather than off the screen. Its top left corner.
 */
fun autoScrollControlOrigin(
    fractionX: Float,
    fractionY: Float,
    areaWidth: Int,
    areaHeight: Int,
    button: Int,
    width: Int,
    height: Int,
): Pair<Int, Int> {
    val centreX = button / 2f + (areaWidth - button).coerceAtLeast(0) * fractionX.coerceIn(0f, 1f)
    val centreY = button / 2f + (areaHeight - button).coerceAtLeast(0) * fractionY.coerceIn(0f, 1f)
    val x = (centreX + button / 2f - width).toInt().coerceIn(0, (areaWidth - width).coerceAtLeast(0))
    val y = (centreY - height / 2f).toInt().coerceIn(0, (areaHeight - height).coerceAtLeast(0))
    return x to y
}

/**
 * Where a drag left the control's button ([centreX], [centreY]: its centre in
 * the area), as kept: fractions of the room, a drop past the area's edges
 * taken as at them. The inverse of [autoScrollControlOrigin].
 */
fun autoScrollControlFraction(centreX: Float, centreY: Float, areaWidth: Int, areaHeight: Int, button: Int): Pair<Float, Float> {
    val roomX = (areaWidth - button).coerceAtLeast(0)
    val roomY = (areaHeight - button).coerceAtLeast(0)
    val x = if (roomX > 0) ((centreX - button / 2f) / roomX).coerceIn(0f, 1f) else 1f
    val y = if (roomY > 0) ((centreY - button / 2f) / roomY).coerceIn(0f, 1f) else 1f
    return x to y
}

/** Material 3's bar sizes, in dp, which the insets are made of. */
object BarMetrics {
    /** A small top app bar. */
    const val topBar = 64f

    /** The full-screen search view's header, and the divider under it. */
    const val searchView = 72f

    /** The search view's row of filter chips, under the field. */
    const val filterRow = 48f
    const val divider = 1f

    /** The arrows' distance from the screen's bottom edge, a floating toolbar's. */
    const val toolbarOffset = 16f

    /** The chapter arrows' buttons, at the bottom corners: Material's standard FAB. */
    const val chapterButton = 56f

    /** What floats over the text (auto-scroll, +365) keeps this far from the bars and the arrows. */
    const val floatingGap = 12f

    /** The +365 sheet's mini height over the navigation bar: the drag handle (30 dp as laid out), the 56 dp row and 8 dp clear of the bar. */
    const val podcastMini = 94f
    /** The bar for verses chosen, as tall as the arrows' row: choosing one moves no line. */
    const val selectionBar = toolbarOffset + chapterButton
}

/** The books and chapters the picker offers (utils/passage-picker.ts). */
data class PassagePickerData(
    val sections: List<Section>,
    val currentBookId: String,
    val currentChapter: Int,
) {
    data class Chapter(
        val number: Int,
        /** Empty for the introduction. */
        val label: String,
        /** A psalm's liturgical number, shown small under its own ("22" for 23). */
        val detail: String?,
        /** What TalkBack says instead of "Capítulo 23": "Salmo 23, na liturgia 22". */
        val spoken: String?,
        val title: String?,
        /** The bookmark ribbon's colour name, if the chapter is bookmarked. */
        val bookmark: String?,
    )

    data class Book(
        val id: String,
        val label: String,
        val name: String,
        /** "Gn", "Ex"…: the label in the compact mode. */
        val abbreviation: String,
        /** Empty for a standalone introduction, which opens directly. */
        val chapters: List<Chapter>,
    )

    /** [title] is null for books listed outside any group. */
    data class Group(val title: String?, val books: List<Book>)

    data class Section(val title: String, val groups: List<Group>)

    val currentBook: Book?
        get() = sections.asSequence().flatMap { it.groups }.flatMap { it.books }
            .firstOrNull { it.id == currentBookId }

    companion object {
        fun from(call: PluginCall) = PassagePickerData(
            sections = objects(call.getArray("sections")).map { section ->
                Section(
                    title = section.optString("title"),
                    groups = objects(section.optJSONArray("groups")).map { group ->
                        Group(
                            title = group.optNullableString("title"),
                            books = objects(group.optJSONArray("books")).map(::book),
                        )
                    },
                )
            },
            currentBookId = call.getString("currentBookId", "")!!,
            currentChapter = call.getInt("currentChapter", 0)!!,
        )

        private fun book(json: JSONObject) = Book(
            id = json.optString("id"),
            label = json.optString("label"),
            name = json.optString("name"),
            abbreviation = json.optString("abbreviation"),
            chapters = objects(json.optJSONArray("chapters")).map { chapter ->
                Chapter(
                    number = chapter.optInt("number"),
                    label = chapter.optString("label"),
                    detail = chapter.optNullableString("detail"),
                    spoken = chapter.optNullableString("spoken"),
                    title = chapter.optNullableString("title"),
                    bookmark = chapter.optNullableString("bookmark"),
                )
            },
        )
    }
}

/** The bookmark ribbons (native-bookmarks.service.ts), which keeps the rules. */
data class BookmarksSheetState(
    /** What a free ribbon would mark, e.g. "Mateus 11". */
    val currentLabel: String,
    val ribbons: List<Ribbon>,
    val move: Move?,
    /** False on the About page, whose ribbons only open their passages. */
    val canMark: Boolean = true,
) {
    data class Ribbon(
        /** The CSS colour name the bookmark stores. */
        val color: String,
        /** Spoken name, e.g. "Vermelho". */
        val name: String,
        /** The passage the ribbon marks, e.g. "Mt 5"; null when it is free. */
        val label: String?,
        /** Marks the chapter being read. */
        val current: Boolean,
    )

    /** A ribbon to move to the chapter being read; once moved, to move back. */
    data class Move(
        val color: String,
        /** The ribbon's adjective, e.g. "vermelho". */
        val name: String,
        /** Where it is, or was before the move, e.g. "Mateus 5". */
        val from: String,
        /** Moved already: the row undoes it. */
        val done: Boolean,
    )

    companion object {
        fun from(call: PluginCall) = BookmarksSheetState(
            currentLabel = call.getString("currentLabel", "")!!,
            canMark = call.getBoolean("canMark", true)!!,
            ribbons = objects(call.getArray("ribbons")).map { ribbon ->
                Ribbon(
                    color = ribbon.optString("color"),
                    name = ribbon.optString("name"),
                    label = ribbon.optNullableString("label"),
                    current = ribbon.optBoolean("current"),
                )
            },
            move = call.getObject("move", null)?.let { move ->
                Move(
                    color = move.optString("color"),
                    name = move.optString("name"),
                    from = move.optString("from"),
                    done = move.optBoolean("done"),
                )
            },
        )
    }
}

/** «As minhas notas» (native-notes.service.ts), which keeps the order and the wording. */
data class NotesSheetState(
    val title: String,
    /** Under the title: where the notes are kept. */
    val kept: String,
    /** That the notes last only this visit; null when they are stored. */
    val warning: String?,
    /** «Guardar uma cópia» is on: there is something to keep. */
    val canSave: Boolean,
    /** Shown in place of an empty list. */
    val empty: String,
    val entries: List<Entry>,
) {
    data class Entry(
        /** What notes-open reports. */
        val key: String,
        /** The passage: "Mateus 5,3-5". */
        val label: String,
        val title: String?,
        /** The note's text; null for a highlight. */
        val note: String?,
        /** The highlight's colour; null for a note on its own. */
        val color: MarkColor?,
        /** What TalkBack says first: "Mateus 5,3, sublinhado a azul, nota". */
        val spoken: String,
        /** The start of the verses' text; null until loaded, or without it. */
        val text: String? = null,
    )

    companion object {
        fun from(call: PluginCall) = NotesSheetState(
            title = call.getString("title", "")!!,
            kept = call.getString("kept", "")!!,
            warning = call.data.optNullableString("warning"),
            canSave = call.getBoolean("canSave", false)!!,
            empty = call.getString("empty", "")!!,
            entries = objects(call.getArray("entries")).map { entry ->
                Entry(
                    key = entry.optString("key"),
                    label = entry.optString("label"),
                    title = entry.optNullableString("title"),
                    note = entry.optNullableString("note"),
                    color = entry.optJSONObject("color")?.let(MarkColor::from),
                    spoken = entry.optString("spoken"),
                    text = entry.optNullableString("text"),
                )
            }
                // The list is keyed by them: a repeat would crash it.
                .distinctBy { it.key },
        )
    }
}

/** A verse's footnotes (native-footnotes.service.ts). */
data class FootnotesSheetState(
    /** The verse, e.g. "Mateus 11,3". */
    val title: String,
    /** The reader's text size, 1 = 100%. */
    val fontScale: Float,
    val notes: List<Note>,
    /** Set as the reader's text is: ragged-right or justified. Null from a web
     *  app that doesn't say; then by the size, as before. */
    val raggedText: Boolean? = null,
    /** Hyphenated as the reader's text: unless the reader chose ragged-right.
     *  Null from a web app that doesn't say: hyphenated, as before. */
    val hyphenate: Boolean? = null,
    /** The reader's typeface: Literata's notes are set in the system's serif,
     *  the others' in its sans-serif. */
    val readingFont: String = "literata",
    /** The reader's spacing: a factor on the line height, and em between letters. */
    val leading: Float = 1f,
    val tracking: Float = 0f,
) {
    val serif: Boolean get() = readingFont == "literata"

    /** Ragged-right: as the reader's text, else past 180%, where a justified
     *  line of a handful of words spreads them. */
    val ragged: Boolean get() = raggedText ?: (fontScale > 1.8f)

    /** A run of text; one with [link] is a reference, opened by that index. */
    data class Part(val text: String, val link: Int?)

    data class Note(val reference: String, val parts: List<Part>)

    companion object {
        fun from(call: PluginCall) = from(call.data)

        /** Also the note sheet's footnotes block, which has no title of its own. */
        fun from(json: JSONObject) = FootnotesSheetState(
            title = json.optString("title", ""),
            fontScale = json.optDouble("fontScale", 1.0).toFloat(),
            raggedText = if (json.has("raggedText")) json.optBoolean("raggedText") else null,
            hyphenate = if (json.has("hyphenate")) json.optBoolean("hyphenate") else null,
            readingFont = json.optString("readingFont", "literata"),
            leading = json.optDouble("leading", 1.0).toFloat(),
            tracking = json.optDouble("tracking", 0.0).toFloat(),
            notes = objects(json.optJSONArray("notes")).map { note ->
                Note(
                    reference = note.optString("reference"),
                    parts = objects(note.optJSONArray("parts")).map { part ->
                        Part(
                            text = part.optString("text"),
                            link = if (part.has("link") && !part.isNull("link")) part.optInt("link") else null,
                        )
                    },
                )
            },
        )
    }
}

/** The note sheet's content (NoteSheetState in native-chrome.types.ts). */
data class NoteSheetState(
    val title: String,
    val text: String,
    val placeholder: String,
    /** Under the field: where the note is kept. */
    val footnote: String,
    val canDelete: Boolean,
    /** The verse's footnotes, in the one sheet for both symbols; null for none. */
    val footnotes: FootnotesSheetState? = null,
    /** Opened from the pencil: the note comes before the footnotes. */
    val noteFirst: Boolean = false,
    /** The verse's words, over the field: the sheet covers the text. */
    val quote: String? = null,
) {
    companion object {
        fun from(call: PluginCall) = NoteSheetState(
            title = call.getString("title", "")!!,
            text = call.getString("text", "")!!,
            placeholder = call.getString("placeholder", "")!!,
            footnote = call.getString("footnote", "")!!,
            canDelete = call.getBoolean("canDelete", false)!!,
            // None to show is no block: the plain editor, keyboard up.
            footnotes = call.data.optJSONObject("footnotes")?.let(FootnotesSheetState::from)?.takeIf { it.notes.isNotEmpty() },
            quote = call.getString("quote"),
        ).let { it.copy(noteFirst = it.footnotes != null && call.getBoolean("noteFirst", false)!!) }
    }
}

/** The report form's content (native-report.service.ts). */
data class ReportSheetState(
    /** What is being reported on, e.g. "Encontrou algum problema em …?". */
    val message: String,
    val topics: List<Topic>,
    val placeholder: String,
    val maxLength: Int,
) {
    data class Topic(val value: String, val label: String)

    companion object {
        fun from(call: PluginCall) = ReportSheetState(
            message = call.getString("message", "")!!,
            topics = objects(call.getArray("topics")).map {
                Topic(value = it.optString("value"), label = it.optString("label"))
            },
            placeholder = call.getString("placeholder", "")!!,
            maxLength = call.getInt("maxLength", 500)!!,
        )
    }
}

/** One page of the onboarding (onboarding-content.ts, nativeOnboardingSteps). */
data class OnboardingStep(
    val id: String,
    val title: String,
    val intro: String,
    /** The Material Symbol for the page, unless it shows the app's logo. */
    val icon: String,
    val logo: Boolean,
    val features: List<Feature>,
    /** The bar button the page names ("passage", "search", "text"), shown ringed. */
    val highlight: String? = null,
) {
    data class Feature(val icon: String, val text: String)

    companion object {
        fun from(call: PluginCall) = objects(call.getArray("steps")).map { step ->
            OnboardingStep(
                id = step.optString("id"),
                title = step.optString("title"),
                intro = step.optString("intro"),
                icon = step.optString("icon"),
                logo = step.optBoolean("logo"),
                features = objects(step.optJSONArray("features")).map {
                    Feature(icon = it.optString("icon"), text = it.optString("text"))
                },
                highlight = step.optString("highlight").ifEmpty { null },
            )
        }
    }
}

private fun objects(array: org.json.JSONArray?): List<JSONObject> =
    if (array == null) emptyList() else (0 until array.length()).mapNotNull { array.optJSONObject(it) }

private fun strings(array: JSArray?): List<String> =
    if (array == null) emptyList() else (0 until array.length()).mapNotNull { array.optString(it, null) }

/** The string at [key], or null when it is absent or JSON null. */
private fun JSONObject.optNullableString(key: String): String? =
    if (has(key) && !isNull(key)) optString(key) else null

private val COMBINING_MARKS = Regex("\\p{M}")

/** Accents and case don't count: "genesis" finds Génesis. */
fun fold(text: String): String =
    java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD).replace(COMBINING_MARKS, "").lowercase()

/** How many recent searches the search view keeps. */
const val RECENT_SEARCH_LIMIT = 8

/**
 * Longer than any query worth repeating: text shared into the app arrives as a
 * search too, and is not kept as a "recent" one.
 */
const val RECENT_SEARCH_MAX_LENGTH = 100

/**
 * [query] first among [recent]: a search made again moves up rather than
 * showing twice, however it was accented or capitalised. Blank ones are not kept.
 */
fun withRecentSearch(recent: List<String>, query: String): List<String> {
    val trimmed = query.trim()
    if (trimmed.isEmpty() || trimmed.length > RECENT_SEARCH_MAX_LENGTH) return recent
    val key = fold(trimmed)
    return (listOf(trimmed) + recent.filter { fold(it) != key }).take(RECENT_SEARCH_LIMIT)
}

fun readRecentSearches(stored: String?): List<String> =
    try {
        val array = org.json.JSONArray(stored ?: "[]")
        (0 until array.length())
            .mapNotNull { array.optString(it).takeIf { text -> text.isNotBlank() && text.length <= RECENT_SEARCH_MAX_LENGTH } }
            // The list is keyed by its text, so a repeat (a restored backup) would crash the search view.
            .distinctBy(::fold)
            .take(RECENT_SEARCH_LIMIT)
    } catch (_: org.json.JSONException) {
        emptyList()
    }

/** [text] cut to [max] UTF-16 units (as the web form counts them), not through a surrogate pair. */
fun clampDetails(text: String, max: Int): String {
    val cut = text.take(max.coerceAtLeast(0))
    return if (cut.isNotEmpty() && cut.length < text.length && cut.last().isHighSurrogate()) cut.dropLast(1) else cut
}

/**
 * The details field after an edit from [old] to [new], over [max]: what was
 * inserted is cut to fit, so a paste is taken up to the limit and a key typed
 * mid-text at the limit changes nothing, rather than pushing the end off.
 */
fun nextDetails(old: String, new: String, max: Int): String {
    if (new.length <= max) return new
    val prefix = old.commonPrefixWith(new).length
    val suffix = old.substring(prefix).commonSuffixWith(new.substring(prefix)).length
    val tail = new.length - suffix
    val room = max - (new.length - (tail - prefix))
    return new.substring(0, prefix) + clampDetails(new.substring(prefix, tail), room) + new.substring(tail)
}

fun writeRecentSearches(recent: List<String>): String = org.json.JSONArray(recent).toString()

/** A CSS hex colour ("#fff", "#121212") as opaque ARGB; null for anything else. */
fun cssHexColor(css: String): Int? {
    val hex = css.trim().removePrefix("#")
    if (!css.trim().startsWith("#") || hex.any { it !in "0123456789abcdefABCDEF" }) return null
    val rgb = when (hex.length) {
        3 -> hex.map { "$it$it" }.joinToString("")
        6 -> hex
        else -> return null
    }
    return (0xFF000000 or rgb.toLong(16)).toInt()
}

/**
 * Auto-scroll and +365 are read hands-free in the reader: the screen mustn't
 * lock under them. On the +365 page there's no text to follow: it locks as
 * usual, the audio playing on (owner), but for a day's introduction (owner, Dec 8).
 */
fun keepsScreenAwake(state: ChromeState): Boolean = when (state.mode) {
    ChromeMode.Reader -> state.autoScroll?.playing == true || state.podcast?.playing == true
    ChromeMode.Page -> state.podcast?.playing == true && state.podcast.intro
    else -> false
}

/** A tick on the scrubber: [x] px along the thumb's travel, its number drawn only when [labelled]. */
data class TickSpot(val verse: Int, val x: Float, val labelled: Boolean)

/**
 * The ticks over [travel] px of the thumb's centre, at `at / length`. A number
 * that would sit closer than its width + [gap] to the last one drawn is
 * skipped (the tick stays); [widthOf] is a number's width in px.
 */
fun tickSpots(ticks: List<VerseMark>, length: Double, travel: Float, gap: Float, widthOf: (Int) -> Float): List<TickSpot> {
    if (length <= 0.0) return emptyList()
    var edge = Float.NEGATIVE_INFINITY // right edge of the last number drawn
    return ticks.map { tick ->
        val x = (tick.at / length).coerceIn(0.0, 1.0).toFloat() * travel
        val half = widthOf(tick.verse) / 2
        val fits = x - half >= edge + gap
        if (fits) edge = x + half
        TickSpot(tick.verse, x, fits)
    }
}
