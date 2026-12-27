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
            )
        }
    }
}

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
    val canShare: Boolean = false,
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
                viewMode = call.getString("viewMode"),
                raggedText = call.getBoolean("raggedText", null),
                readingFont = call.getString("readingFont"),
                textSpacing = call.getString("textSpacing"),
                autoScrollVisible = call.getBoolean("autoScrollVisible", false)!!,
                autoScrollAvailable = call.getBoolean("autoScrollAvailable", false)!!,
                canShare = call.getBoolean("canShare", false)!!,
                canReport = call.getBoolean("canReport", false)!!,
                bookmarkColor = call.getString("bookmarkColor"),
                bookmarkName = call.getString("bookmarkName"),
                buildVersion = call.getString("buildVersion"),
                textSize = call.getObject("textSize", null)?.let(TextSize::from),
                pageColor = call.getString("pageColor")?.let(::cssHexColor),
                autoScroll = call.getObject("autoScroll", null)?.let(AutoScrollState::from),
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
    /** The reader's bars are hidden for reading. */
    val collapsed: Boolean = false,
) {
    fun toJSObject() = JSObject().apply {
        put("top", top.toDouble())
        put("bottom", bottom.toDouble())
        put("collapsed", collapsed)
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
): ChromeInsets {
    if (state.mode == ChromeMode.None) return ChromeInsets(top = systemTop, bottom = systemBottom)
    if (state.mode == ChromeMode.Search) {
        val chips = if (state.searchFilter != null) BarMetrics.filterRow else 0f
        return ChromeInsets(top = systemTop + BarMetrics.searchView + chips + BarMetrics.divider, bottom = systemBottom)
    }
    if (state.mode != ChromeMode.Reader) return ChromeInsets(top = systemTop + BarMetrics.topBar, bottom = systemBottom)
    // The end of the text stays clear of the arrows' row even while they
    // hide, so the page doesn't grow and shrink with them. Auto-scroll's
    // control floats over the text, as on iOS: it keeps no row. Verses
    // chosen put a bar of the same height in their place.
    return ChromeInsets(
        top = systemTop + readerBar,
        bottom = systemBottom +
            if (state.selectionTitle != null) BarMetrics.selectionBar
            else if (state.chapterNavigation || state.filterPlaceholder != null) BarMetrics.toolbarOffset + BarMetrics.chapterButton else 0f,
        collapsed = collapsed,
    )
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
