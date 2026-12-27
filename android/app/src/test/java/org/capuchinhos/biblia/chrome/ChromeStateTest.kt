package org.capuchinhos.biblia.chrome

import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertSame
import androidx.compose.ui.graphics.toArgb
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the web app sends (native-chrome.service.ts), as the bars read it. */
class ChromeStateTest {
    private fun call(json: String) = PluginCall(null, "NativeChrome", "1", "setState", JSObject(json))

    @Test
    fun readsTheReadersBars() {
        val state = ChromeState.from(
            call(
                """
                {"mode":"reader","themeMode":"dark","passageLabel":"Deuteronómio 3",
                 "passageShortLabels":["Dt 3"],"passageAccessibilityLabel":"Deuteronómio, capítulo 3",
                 "chapterNavigation":true,"canGoPrevious":true,"canGoNext":false,"search":true,
                 "viewMode":"paged","raggedText":true,"autoScrollVisible":true,"autoScrollAvailable":true,
                 "canShare":true,"podcastBadge":true,"canReport":false,"bookmarkColor":"red","bookmarkName":"vermelho",
                 "buildVersion":"20261018-120000Z","inert":false,"collapsed":true,"scrolled":true,
                 "subtitle":"As bem-aventuranças",
                 "autoScroll":{"playing":true,"speedLabel":"1,5×","speedAccessibilityLabel":"1,5 linhas por segundo",
                   "canSlower":true,"canFaster":false}}
                """,
            ),
        )
        assertEquals(ChromeMode.Reader, state.mode)
        assertEquals("dark", state.themeMode)
        assertEquals(listOf("Dt 3"), state.passageShortLabels)
        assertEquals("Deuteronómio, capítulo 3", state.passageAccessibilityLabel)
        assertTrue(state.canGoPrevious)
        assertFalse(state.canGoNext)
        assertEquals("paged", state.viewMode)
        assertEquals(true, state.raggedText)
        assertTrue(state.podcastBadge)
        assertEquals("red", state.bookmarkColor)
        assertTrue(state.collapsed)
        assertTrue(state.scrolled)
        assertEquals("As bem-aventuranças", state.subtitle)
        assertEquals(
            AutoScrollState(true, "1,5×", "1,5 linhas por segundo", canSlower = true, canFaster = false),
            state.autoScroll,
        )
    }

    @Test
    fun readsTheHighlightColours() {
        val json = """{"mode":"reader","selection":{"title":"2 versículos","color":"blue","colors":[
            {"id":"yellow","name":"Amarelo","swatch":"#f2c200"},{"id":"blue","name":"Azul","swatch":"#3d8bfd"},{"id":"bad","name":"X","swatch":"red"}]}}"""
        val state = ChromeState.from(call(json))
        assertEquals(listOf(MarkColor("yellow", "Amarelo", 0xFFF2C200.toInt()), MarkColor("blue", "Azul", 0xFF3D8BFD.toInt())), state.selectionColors)
        assertEquals("blue", state.selectionColor)
        val none = ChromeState.from(call("""{"mode":"reader","selection":{"title":"1 versículo","colors":[],"color":null}}"""))
        assertEquals(emptyList<MarkColor>(), none.selectionColors)
        assertNull(none.selectionColor)
        val old = ChromeState.from(call("""{"mode":"reader","selection":{"title":"1 versículo"}}"""))
        assertEquals(emptyList<MarkColor>(), old.selectionColors)
        assertNull(old.selectionColor)
    }

    @Test
    fun readsTheChosenVerses() {
        val chosen = ChromeState.from(call("""{"mode":"reader","selection":{"title":"3 versículos"}}"""))
        assertEquals("3 versículos", chosen.selectionTitle)
        // TalkBack says the reference in full, not "G n 1 1".
        val cited = ChromeState.from(call("""{"mode":"reader","selection":{"title":"Gn 1,1","label":"Génesis 1,1"}}"""))
        assertEquals("Gn 1,1", cited.selectionTitle)
        assertEquals("Génesis 1,1", cited.selectionLabel)
        assertNull(ChromeState.from(call("""{"mode":"reader","selection":null}""")).selectionTitle)
        assertNull(ChromeState.from(call("""{"mode":"reader"}""")).selectionTitle)
    }

    // The web app sends null for what a page doesn't show.
    @Test
    fun readsNullAsAbsent() {
        val state = ChromeState.from(
            call("""{"mode":"reader","viewMode":null,"raggedText":null,"bookmarkColor":null,"autoScroll":null,"passageLabel":"Mt 5"}"""),
        )
        assertNull(state.viewMode)
        assertNull(state.raggedText)
        assertNull(state.bookmarkColor)
        assertNull(state.autoScroll)
        assertNull(state.subtitle)
        // Spoken as shown, when no spoken form comes.
        assertEquals("Mt 5", state.passageAccessibilityLabel)
    }

    // At the page's end there's nothing to play; older web bundles don't say.
    @Test
    fun readsWhetherAutoScrollCanPlay() {
        val atEnd = ChromeState.from(
            call("""{"mode":"reader","autoScroll":{"playing":false,"speedLabel":"1","canPlay":false}}"""),
        )
        assertFalse(atEnd.autoScroll!!.canPlay)
        val older = ChromeState.from(call("""{"mode":"reader","autoScroll":{"playing":false,"speedLabel":"1"}}"""))
        assertTrue(older.autoScroll!!.canPlay)
    }

    @Test
    fun readsTheTextSize() {
        val state = ChromeState.from(
            call("""{"mode":"reader","textSize":{"percent":120,"min":70,"max":235,"canReset":true}}"""),
        )
        assertEquals(TextSize(120, 70, 235, canReset = true), state.textSize)
        assertTrue(state.textSize!!.canDecrease)
        assertTrue(state.textSize!!.canIncrease)
        // Off at either end of the range.
        assertFalse(TextSize(70, 70, 235, canReset = true).canDecrease)
        assertFalse(TextSize(235, 70, 235, canReset = true).canIncrease)
        assertNull(ChromeState.from(call("""{"mode":"reader","textSize":null}""")).textSize)
    }

    @Test
    fun readsThePagesColour() {
        assertEquals(0xFF121212.toInt(), ChromeState.from(call("""{"mode":"reader","pageColor":"#121212"}""")).pageColor)
        assertNull(ChromeState.from(call("""{"mode":"reader","pageColor":"white"}""")).pageColor)
    }

    // A section without a heading sends an empty one.
    @Test
    fun readsABlankSubtitleAsNone() {
        assertNull(ChromeState.from(call("""{"mode":"reader","subtitle":"  "}""")).subtitle)
    }

    @Test
    fun hidesTheBarsForAnUnknownMode() {
        assertEquals(ChromeMode.None, ChromeState.from(call("""{"mode":"gallery"}""")).mode)
        assertEquals(ChromeState(), ChromeState.from(call("{}")))
    }

    @Test
    fun readsThePickersBooksAndChapters() {
        val data = PassagePickerData.from(
            call(
                """
                {"currentBookId":"sl","currentChapter":23,"sections":[{"title":"Antigo Testamento","groups":[
                  {"books":[{"id":"intro-at","label":"Introdução","name":"Introdução ao AT","abbreviation":"Intro","chapters":[]}]},
                  {"title":"Livros Sapienciais","books":[{"id":"sl","label":"Salmos","name":"Livro dos Salmos",
                    "abbreviation":"Sl","chapters":[{"number":0,"label":"","title":"Introdução"},
                    {"number":23,"label":"23","detail":"22","spoken":"Salmo 23, na liturgia 22","bookmark":"blue"}]}]}]}]}
                """,
            ),
        )
        val groups = data.sections.single().groups
        assertNull(groups[0].title)
        assertEquals("Livros Sapienciais", groups[1].title)
        val psalms = data.currentBook!!
        assertEquals("sl", psalms.id)
        val psalm = psalms.chapters[1]
        assertEquals("22", psalm.detail)
        assertEquals("blue", psalm.bookmark)
        assertNull(psalms.chapters[0].detail)
        assertEquals(23, data.currentChapter)
    }

    @Test
    fun readsNotesWithTheirLinks() {
        val notes = FootnotesSheetState.from(
            call(
                """
                {"title":"Génesis 1,1","fontScale":1.25,"notes":[{"reference":"1.","parts":[
                  {"text":"Ver "},{"text":"Ex 20,11","link":0},{"text":"."}]}]}
                """,
            ),
        )
        assertEquals(1.25f, notes.fontScale)
        // Says nothing of alignment: by the size, as before.
        assertNull(notes.raggedText)
        assertFalse(notes.ragged)
        assertEquals(
            listOf(
                FootnotesSheetState.Part("Ver ", null),
                FootnotesSheetState.Part("Ex 20,11", 0),
                FootnotesSheetState.Part(".", null),
            ),
            notes.notes.single().parts,
        )
    }

    // The notes stayed justified, with rivers on a phone, beside the reader's
    // ragged-right verses.
    @Test
    fun setsTheNotesAsTheReadersText() {
        fun notes(json: String) = FootnotesSheetState.from(call(json))
        assertTrue(notes("""{"title":"Jo 3,16","fontScale":1,"raggedText":true,"notes":[]}""").ragged)
        assertFalse(notes("""{"title":"Jo 3,16","fontScale":2.2,"raggedText":false,"notes":[]}""").ragged)
        assertTrue(notes("""{"title":"Jo 3,16","fontScale":2.2,"notes":[]}""").ragged)
        // Hyphenated unless the reader chose ragged-right; a web app that
        // doesn't say leaves it hyphenated, as before.
        assertEquals(true, notes("""{"title":"Jo 3,16","fontScale":1,"raggedText":true,"hyphenate":true,"notes":[]}""").hyphenate)
        assertEquals(false, notes("""{"title":"Jo 3,16","fontScale":1,"raggedText":true,"hyphenate":false,"notes":[]}""").hyphenate)
        assertNull(notes("""{"title":"Jo 3,16","fontScale":2.2,"notes":[]}""").hyphenate)
    }

    // The reader's typeface and spacing reach the notes; a web app that
    // doesn't say leaves them as before.
    @Test
    fun setsTheNotesInTheReadersTypefaceAndSpacing() {
        fun notes(json: String) = FootnotesSheetState.from(call(json))
        val styled = notes(
            """{"title":"Jo 3,16","fontScale":1,"readingFont":"atkinson","leading":1.12,"tracking":0.04,"notes":[]}""",
        )
        assertFalse(styled.serif)
        assertEquals(1.12f, styled.leading)
        assertEquals(0.04f, styled.tracking)
        val before = notes("""{"title":"Jo 3,16","fontScale":1,"notes":[]}""")
        assertTrue(before.serif)
        assertEquals(1f, before.leading)
        assertEquals(0f, before.tracking)
    }

    // Between words too, not only between letters.
    @Test
    fun widensTheNotesWordSpacing() {
        val state = FootnotesSheetState.from(
            call("""{"title":"Jo 3,16","fontScale":1,"notes":[{"reference":"16.","parts":[{"text":"Ver Gn 22"}]}]}"""),
        )
        fun spaced(tracking: Float) = noteText(state.notes[0], 17f, tracking) {}.spanStyles
            .filter { it.item.letterSpacing.isEm }
        assertEquals(2, spaced(0.08f).size)
        assertEquals(0.36f, spaced(0.08f)[0].item.letterSpacing.value, 0.001f)
        assertTrue(spaced(0f).isEmpty())
    }

    @Test
    fun readsTheRibbonsAndTheMove() {
        val sheet = BookmarksSheetState.from(
            call(
                """
                {"currentLabel":"Mateus 7","ribbons":[{"color":"red","name":"Vermelho","label":"Mt 5","current":false},
                  {"color":"orange","name":"Laranja","label":null,"current":false}],
                 "move":{"color":"red","name":"vermelho","from":"Mateus 5","done":false}}
                """,
            ),
        )
        assertEquals("Mt 5", sheet.ribbons[0].label)
        assertNull(sheet.ribbons[1].label)
        assertEquals(BookmarksSheetState.Move("red", "vermelho", "Mateus 5", done = false), sheet.move)
    }

    // The About page's ribbons open their passages but mark nothing; older
    // web bundles don't say, and every page could be marked.
    @Test
    fun readsWhetherThePageCanBeMarked() {
        val about = BookmarksSheetState.from(call("""{"currentLabel":"Sobre a Bíblia","canMark":false,"ribbons":[]}"""))
        assertFalse(about.canMark)
        assertTrue(BookmarksSheetState.from(call("""{"currentLabel":"Mt 5","ribbons":[]}""")).canMark)
    }

    @Test
    fun readsTheNotesSheet() {
        val sheet = NotesSheetState.from(
            call(
                """
                {"title":"As minhas notas","kept":"Guardadas neste telemóvel.","warning":null,"canSave":true,
                 "empty":"Ainda não há notas.",
                 "entries":[{"key":"n:mt-5-3","label":"Mateus 5,3","title":"Pobres","note":"Felizes","color":null,
                   "spoken":"Nota: Mateus 5,3"},
                  {"key":"h:jo-3-16","label":"João 3,16","title":null,"note":null,
                   "color":{"id":"blue","name":"Azul","swatch":"#3d8bfd"},"text":"Tanto amou Deus","spoken":"João 3,16, sublinhado a azul"}]}
                """,
            ),
        )
        assertEquals("As minhas notas", sheet.title)
        assertEquals("Guardadas neste telemóvel.", sheet.kept)
        assertNull(sheet.warning)
        assertTrue(sheet.canSave)
        assertEquals("Ainda não há notas.", sheet.empty)
        assertEquals(
            NotesSheetState.Entry("n:mt-5-3", "Mateus 5,3", "Pobres", "Felizes", color = null, spoken = "Nota: Mateus 5,3"),
            sheet.entries[0],
        )
        // JSON null is no title or note, not the word "null".
        assertNull(sheet.entries[1].title)
        assertNull(sheet.entries[1].note)
        // No text yet, or none to be had.
        assertNull(sheet.entries[0].text)
        assertEquals("Tanto amou Deus", sheet.entries[1].text)
        assertEquals(MarkColor("blue", "Azul", 0xFF3D8BFD.toInt()), sheet.entries[1].color)
    }

    @Test
    fun readsTheNotesWarningAndAnEmptyList() {
        val sheet = NotesSheetState.from(
            call("""{"title":"As minhas notas","kept":"","warning":"Só até fechar.","canSave":false,"empty":"Nada.","entries":[]}"""),
        )
        assertEquals("Só até fechar.", sheet.warning)
        assertFalse(sheet.canSave)
        assertTrue(sheet.entries.isEmpty())
    }

    // Passage, colour, note, then the verses: each once.
    @Test
    fun saysANotesRowInOrder() {
        val entry = NotesSheetState.Entry(
            "k", "Mt 5,3", "Pobres", "Voltar", color = null, spoken = "Mt 5,3, nota", text = "Felizes",
        )
        assertEquals("Mt 5,3, nota. Pobres. Voltar. Felizes", noteRowSpoken(entry))
        assertEquals("Mt 5,3, nota", noteRowSpoken(entry.copy(title = null, note = "", text = null)))
    }

    // The list is keyed by them: a repeat would crash it.
    @Test
    fun keepsOneNotesEntryPerKey() {
        val sheet = NotesSheetState.from(
            call(
                """
                {"title":"","kept":"","canSave":true,"empty":"","entries":[
                  {"key":"a","label":"Gn 1,1","spoken":"Nota: Gn 1,1"},{"key":"a","label":"Gn 1,2","spoken":"Nota: Gn 1,2"}]}
                """,
            ),
        )
        assertEquals(listOf("Gn 1,1"), sheet.entries.map { it.label })
    }

    // A plain null would drop the key, and the web app read `undefined`.
    @Test
    fun sendsAnUnreadableRestoreAsNull() {
        val refused = notesRestoreExtra(null)
        assertTrue(refused.has("text"))
        assertTrue(refused.isNull("text"))
        assertEquals("{}", notesRestoreExtra("{}").getString("text"))
    }

    @Test
    fun readsTheOnboardingsMaterialIcons() {
        val steps = OnboardingStep.from(
            call(
                """
                {"steps":[{"id":"tools","title":"Pesquisar","intro":"…","symbol":"magnifyingglass","icon":"search",
                  "logo":false,"features":[{"symbol":"bookmark","icon":"bookmarks","text":"Marcadores"}]}]}
                """,
            ),
        )
        assertEquals("search", steps.single().icon)
        assertEquals(OnboardingStep.Feature("bookmarks", "Marcadores"), steps.single().features.single())
        assertEquals(null, steps.single().highlight)
    }

    // The page shows that bar button ringed, in place of its icon.
    @Test
    fun readsTheButtonAnOnboardingPageNames() {
        val steps = OnboardingStep.from(
            call(
                """
                {"steps":[{"id":"books","title":"Escolher um livro","intro":"…","symbol":"book","icon":"menu_book",
                  "logo":false,"highlight":"passage","features":[]}]}
                """,
            ),
        )
        assertEquals("passage", steps.single().highlight)
    }

    @Test
    fun readsTheNoteSheet() {
        val state = NoteSheetState.from(
            call("""{"title":"Mateus 5,3-4","text":"x","placeholder":"p","footnote":"f","canDelete":true}"""),
        )
        assertEquals(NoteSheetState("Mateus 5,3-4", "x", "p", "f", true), state)
        assertFalse(NoteSheetState.from(call("""{"title":"t"}""")).canDelete)
    }

    // The one sheet for a verse's footnotes and its note.
    @Test
    fun readsTheNoteSheetsFootnotes() {
        val state = NoteSheetState.from(
            call(
                """
                {"title":"Salmo 119 (118),1","text":"","placeholder":"p","footnote":"f","canDelete":false,
                 "footnotes":{"fontScale":1.2,"raggedText":true,"hyphenate":false,"notes":[{"reference":"1.","parts":[
                   {"text":"Ver "},{"text":"Sl 1,1","link":0}]}]}}
                """,
            ),
        )
        val footnotes = state.footnotes!!
        assertEquals("f", state.footnote)
        assertEquals(1.2f, footnotes.fontScale)
        assertTrue(footnotes.ragged)
        assertEquals(false, footnotes.hyphenate)
        assertEquals("1.", footnotes.notes.single().reference)
        assertEquals(
            listOf(FootnotesSheetState.Part("Ver ", null), FootnotesSheetState.Part("Sl 1,1", 0)),
            footnotes.notes.single().parts,
        )
    }

    // An older web app sends no order: footnotes first.
    @Test
    fun readsWhichPartOfTheNoteSheetComesFirst() {
        val footnotes = """"footnotes":{"fontScale":1,"notes":[{"reference":"1.","parts":[{"text":"Ver"}]}]}"""
        assertTrue(NoteSheetState.from(call("""{"title":"t","noteFirst":true,$footnotes}""")).noteFirst)
        assertFalse(NoteSheetState.from(call("""{"title":"t",$footnotes}""")).noteFirst)
        assertFalse(NoteSheetState.from(call("""{"title":"t","noteFirst":true}""")).noteFirst)
    }

    // Null, absent or empty: the plain editor, as before.
    @Test
    fun readsANoteSheetWithoutFootnotes() {
        assertNull(NoteSheetState.from(call("""{"title":"t","footnotes":null}""")).footnotes)
        assertNull(NoteSheetState.from(call("""{"title":"t"}""")).footnotes)
        assertNull(NoteSheetState.from(call("""{"title":"t","footnotes":{"fontScale":1,"notes":[]}}""")).footnotes)
    }

    @Test
    fun selectionBarOffersNoteBeforeCopyAndShare() {
        assertEquals(
            listOf("selection-note", "selection-copy", "selection-share"),
            SELECTION_ACTIONS.map { it.third },
        )
    }
}

/** The space the bars cover, which the page pads its scrolling content by. */
class ChromeInsetsTest {
    private val reader = ChromeState(mode = ChromeMode.Reader)

    // Owner: the bar's buttons as the width allows (M3), the rest in ⋮.
    @org.junit.Test
    fun fitsTheBarsButtonsToTheWidth() {
        val all = reader.copy(search = true, listenAvailable = true, autoScrollAvailable = true, canShare = true)
        val order = listOf(
            BarAction.Search, BarAction.Bookmarks, BarAction.Listen, BarAction.Podcast,
            BarAction.Appearance,
        )
        assertEquals(order, barActionsWanted(all))
        assertEquals(order.toSet(), barActionsShown(all, 800))
        // Narrower: Aa goes first, then Podcast, Listen, Bookmarks, Search.
        assertEquals(order.take(4).toSet(), barActionsShown(all, 500))
        assertEquals(order.take(3).toSet(), barActionsShown(all, 411))
        assertEquals(order.take(1).toSet(), barActionsShown(all, 320))
        assertEquals(emptySet<BarAction>(), barActionsShown(all, 200))
        // Whatever the width, the bar and the menu never share a button and together hold all.
        for (w in 150..900 step 7) {
            val shown = barActionsShown(all, w)
            assertEquals(order.filter { it in shown }, order.take(shown.size))
        }
        // No search on the page: its room goes to the next.
        assertEquals(
            setOf(BarAction.Bookmarks, BarAction.Listen, BarAction.Podcast),
            barActionsShown(all.copy(search = false), 411),
        )
    }

    @org.junit.Test
    fun theUnreadBadgeIsParsedAndSaidAloud() {
        assertFalse(ChromeState().podcastBadge)
        assertEquals("+365: ler um pouco por dia", podcastLabel(false))
        assertEquals("+365: ler um pouco por dia, por ler hoje", podcastLabel(true))
    }

    @org.junit.Test
    fun theStarShinesAndSaysSoWhileThePlanIsUpToDate() {
        assertFalse(ChromeState().podcastUpToDate)
        assertEquals("+365: ler um pouco por dia, leituras em dia", podcastLabel(badge = false, upToDate = true))
        // As the podcast's logos: blue on light, cream on dark.
        assertEquals(androidx.compose.ui.graphics.Color(0xFF073BCC), starLitColor(dark = false))
        assertEquals(androidx.compose.ui.graphics.Color(0xFFFFF4D4), starLitColor(dark = true))
    }

    // Review (Pixel 9): with audio, +365 is in ⋮ at 411 dp, and its dot went unseen.
    @org.junit.Test
    fun theMoreButtonWearsTheBadgeOnlyWhileThePlusButtonIsInItsMenu() {
        val unread = reader.copy(search = true, listenAvailable = true, podcastBadge = true)
        assertTrue(moreMenuDot(unread, barActionsShown(unread, 411)))
        assertFalse(moreMenuDot(unread, barActionsShown(unread, 800)))
        assertFalse(moreMenuDot(unread.copy(podcastBadge = false), barActionsShown(unread, 411)))
    }

    // The dot follows the app's theme, not the system's: 3:1 on the bar it sits on.
    @org.junit.Test
    fun theBadgeRedKeepsThreeToOneOnEitherBar() {
        fun contrast(a: Color, b: Color): Float {
            val (lighter, darker) = listOf(a.luminance(), b.luminance()).sortedDescending()
            return (lighter + 0.05f) / (darker + 0.05f)
        }
        assertTrue(contrast(badgeRed(dark = true), pageBackground(dark = true)) >= 3f)
        assertTrue(contrast(badgeRed(dark = false), pageBackground(dark = false)) >= 3f)
        // The light theme's red on the dark bar was ~2:1 (app «Escuro» on a light system).
        assertTrue(contrast(badgeRed(dark = false), pageBackground(dark = true)) < 3f)
    }

    @org.junit.Test
    fun autoScrollIsDisabledWhileTheAudioPlayerIsOn() {
        val on = reader.copy(autoScrollAvailable = true)
        assertTrue(autoScrollEnabled(on))
        assertFalse(autoScrollEnabled(on.copy(listening = true)))
        assertFalse(autoScrollEnabled(on.copy(podcast = podcast)))
        assertFalse(autoScrollEnabled(on.copy(autoScrollAvailable = false)))
    }

    @org.junit.Test
    fun autoScrollAndShareNeverTakeBarRoom() {
        val full = reader.copy(search = true, listenAvailable = true, autoScrollAvailable = true, canShare = true, viewMode = "paged")
        assertEquals(
            listOf(BarAction.Search, BarAction.Bookmarks, BarAction.Listen, BarAction.Podcast, BarAction.Appearance),
            barActionsWanted(full),
        )
        assertEquals(5, BarAction.entries.size)
    }

    private val autoScroll = AutoScrollState(false, "1×", "1 linha por segundo", canSlower = true, canFaster = true)
    private val podcast = PodcastState(
        "Génesis 12", context = null, playing = false, canPlay = true, loaded = true, elapsed = 0.0, length = 200.0,
        rate = 1.0, rateAccessibilityLabel = "1 vez", canSlower = true, canFaster = true, inPlan = false,
        previousLabel = null, nextLabel = null, canScroll = true, canClose = false,
    )

    /** Owner: the card shrank for a moment on ⏭, the next chapter's ticks not known while it loads. */
    @Test
    fun theTicksKeepTheirRoomWhileTheNextChapterLoads() {
        val ticked = podcast.copy(ticks = listOf(VerseMark(5, 30.0)))
        assertTrue(podcastTicksShow(false, ticked))
        val loading = podcast.copy(loaded = false, length = 0.0, ticks = emptyList())
        assertTrue(podcastTicksShow(true, loading))
        assertFalse(podcastTicksShow(false, loading))
        // Loaded without ticks: no room.
        assertFalse(podcastTicksShow(true, podcast.copy(ticks = emptyList())))
    }

    /** Owner: on a tablet the tucked strip sits in the reader's margin; a phone's text makes room. */
    @Test
    fun theStripKeepsTheTabletsTextWidth() {
        assertTrue(playerInMargin(1100f, 80f))
        assertFalse(playerInMargin(900f, 80f))
        assertFalse(playerInMargin(700f, 80f))
        // The card (300 dp) fits only on a very wide screen, where the text mustn't flinch.
        assertFalse(playerInMargin(1100f, 300f))
        assertTrue(playerInMargin(1920f, 300f))
    }

    /** Owner: a comfortable measure; the player only tilts the text left, and reflows it only when it must. */
    @Test
    fun theSidePlayerTiltsTheTextBeforeItReflowsIt() {
        // In the margin: no shift. Beyond it, what the player needs while 24 dp stay on the text's left.
        assertEquals(0f, playerShift(1100f, 80f))
        assertEquals(8f + 80f - 0.095f * 914f, playerShift(914f, 80f)!!, 0.01f)
        assertEquals(300f + 8f - 0.205f * 1450f, playerShift(1450f, 300f)!!, 0.01f)
        // Where even the whole left margin can't clear it (the TCL's card, a phone's strip): it reflows.
        assertNull(playerShift(1100f, 300f))
        assertNull(playerShift(700f, 80f))
        val state = reader.copy(podcast = podcast)
        val tilted = chromeInsets(state, collapsed = false, 24f, 48f, podcastSide = 300f, systemRight = 20f, screenWidth = 1450f)
        assertEquals(20f, tilted.right)
        // The open card keeps 32 dp of air (owner: "a bit more room").
        assertEquals(playerShift(1450f, 300f, 32f)!!, tilted.shift, 0.01f)
        val reflowed = chromeInsets(state, collapsed = false, 24f, 48f, podcastSide = 300f, systemRight = 20f, screenWidth = 1100f)
        assertEquals(320f, reflowed.right)
        assertEquals(0f, reflowed.shift)
    }

    /** Owner: the ‹ › arrows must not change the text on a wide screen; a phone's text keeps clear of them. */
    @Test
    fun theArrowsKeepNoRowOnAWideScreen() {
        val reader = ChromeState(mode = ChromeMode.Reader, chapterNavigation = true)
        assertEquals(0f, chromeInsets(reader, false, 24f, 0f, screenWidth = 1100f).bottom)
        assertEquals(72f, chromeInsets(reader, false, 24f, 0f, screenWidth = 400f).bottom)
    }

    @Test
    fun theCardSaysOnlyWhatTheBarDoesnt() {
        // Reader, a chapter's own audio: the bar names it, nothing here.
        assertNull(podcastCardHeading(podcast, "Telemóvel", opensPicker = true))
        // Reader, a plan day: only the day.
        val day = podcast.copy(inPlan = true, kicker = "+365 · Dia 2", heading = "Génesis 3", context = "+365 · Dia 2 · Génesis 3")
        assertEquals(null to "+365 · Dia 2", podcastCardHeading(day, "Telemóvel", opensPicker = true))
        // The +365 page: what plays, and its day.
        assertEquals("Génesis 3" to "+365 · Dia 2", podcastCardHeading(day, "Telemóvel", opensPicker = false))
    }

    /** Owner: the 🎧 stays while its chapter plays, and closes the player. */
    @Test
    fun theHeadphonesCloseThePlayerWhileItsChapterPlays() {
        assertEquals("Ouvir este capítulo", listenLabel(false))
        assertEquals("Fechar o leitor", listenLabel(true))
    }

    /** The mini's ✕ stays only where no 🎧 closes the player: a plan day, the +365 page. */
    @Test
    fun miniClosesOnlyWhereNoHeadphonesDo() {
        val closable = podcast.copy(canClose = true, inPlan = false)
        assertFalse(miniShowsClose(reader, closable))
        assertTrue(miniShowsClose(reader, closable.copy(inPlan = true)))
        assertTrue(miniShowsClose(ChromeState(mode = ChromeMode.Page), closable))
        assertFalse(miniShowsClose(reader, closable.copy(canClose = false, inPlan = true)))
    }

    /** The open card's ✕: wherever the bar has no 🎧 to close it, or it ends a plan day (review, Dec 9). */
    @Test
    fun theOpenCardClosesWhereTheBarsHeadphonesDoNot() {
        val chapter = podcast.copy(canClose = true, inPlan = false)
        val listening = reader.copy(search = true, listenAvailable = true, listening = true)
        // 🎧 on the bar (wide), it closes the player: no ✕.
        assertFalse(cardShowsClose(listening, chapter, 800))
        // In ⋮ on a narrow phone (360 dp holds Search and Bookmarks only): ✕.
        assertTrue(cardShowsClose(listening, chapter, 360))
        // A plan day's «Terminar», and the +365 page, whatever the width.
        assertTrue(cardShowsClose(listening, chapter.copy(inPlan = true), 800))
        assertTrue(cardShowsClose(ChromeState(mode = ChromeMode.Page), chapter, 800))
        assertFalse(cardShowsClose(listening, chapter.copy(canClose = false, inPlan = true), 360))
        assertEquals("Terminar", podcastCloseLabel(chapter.copy(inPlan = true)))
        assertEquals("Fechar o leitor", podcastCloseLabel(chapter))
    }

    /** Sideways the text sheet docks right, half the width at most, so the text beside it shows its size (review, Pixel 9). */
    @Test
    fun theTextSheetDocksRightSideways() {
        assertEquals(400f, sideTextSheetWidth(914f, 411f))
        assertEquals(320f, sideTextSheetWidth(640f, 360f))
        assertNull(sideTextSheetWidth(411f, 914f))
    }

    /** ⏮ −15 +15 ⏭ keep 48 dp touch targets where the card holds them (review: 40 dp). */
    @Test
    fun theTransportKeepsMaterialsTouchTargetsWhereItFits() {
        assertTrue(transportTouchTargets(360f - 16f - 96f))
        assertTrue(transportTouchTargets(300f - 40f))
        assertFalse(transportTouchTargets(683f * 0.4f - 40f))
    }

    /** Blind playtest: a chapter's own audio was «Ouvir o +365». */
    @Test
    fun playSaysWhatItPlays() {
        assertEquals("Ouvir Génesis 12", podcastToggleLabel(podcast))
        assertEquals("Pausar o +365", podcastToggleLabel(podcast.copy(context = "+365 · Dia 1", playing = true)))
    }

    @Test
    fun coversOnlyTheSystemBarsWithoutBars() {
        assertEquals(ChromeInsets(24f, 48f), chromeInsets(ChromeState(), collapsed = false, 24f, 48f))
    }

    // Top: the status bar and a 64 dp app bar. Bottom: the navigation bar,
    // the arrows' 16 dp offset and their 56 dp.
    @Test
    fun coversTheReadersBars() {
        val arrows = reader.copy(chapterNavigation = true)
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f), chromeInsets(arrows, collapsed = false, 24f, 48f))
        // Hidden for reading, they keep their row: the page doesn't change length.
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f, collapsed = true), chromeInsets(arrows, collapsed = true, 24f, 48f))
    }

    // Verses chosen: their bar, flush with the navigation bar, takes the
    // arrows' place and no more. 8 dp taller, it laid a paged view out again,
    // and a verse on the last line went to the next page as it was chosen.
    @Test
    fun clearsTheSelectionBar() {
        val chosen = reader.copy(chapterNavigation = true, selectionTitle = "2 versículos")
        assertEquals(chromeInsets(chosen.copy(selectionTitle = null), collapsed = false, 24f, 48f), chromeInsets(chosen, collapsed = false, 24f, 48f))
        assertEquals(ChromeInsets(88f, 48f + 72f), chromeInsets(reader.copy(selectionTitle = "1 versículo"), collapsed = false, 24f, 48f))
    }

    // The index has no arrows, but its filter's button takes their place.
    @Test
    fun keepsTheArrowsRowForAFiltersButton() {
        val index = reader.copy(filterPlaceholder = "Filtrar temas")
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f), chromeInsets(index, collapsed = false, 24f, 48f))
    }

    // "Sobre a Bíblia" has no chapters to turn: nothing at the bottom.
    @Test
    fun leavesTheBottomToThePageWithoutArrows() {
        assertEquals(ChromeInsets(88f, 48f), chromeInsets(reader, collapsed = false, 24f, 48f))
    }

    // Auto-scroll's control floats over the text, as on iOS: the page keeps
    // the arrows' row and no more ("I do not want this white space").
    @Test
    fun keepsNoRowForAutoScroll() {
        val state = reader.copy(chapterNavigation = true, autoScroll = autoScroll)
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f), chromeInsets(state, collapsed = false, 24f, 48f))
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f, collapsed = true), chromeInsets(state, collapsed = true, 24f, 48f))
        val alone = reader.copy(autoScroll = autoScroll)
        assertEquals(ChromeInsets(88f, 48f), chromeInsets(alone, collapsed = false, 24f, 48f))
    }

    // The +365 sheet's resting height is counted, never the live drag: the
    // card's with a gap over it, so the line being read stays clear.
    @Test
    fun countsThePodcastCardSheet() {
        val playing = podcast.copy(playing = true)
        val state = reader.copy(chapterNavigation = true, podcast = playing)
        val card = 48f + 250f + 12f
        assertEquals(ChromeInsets(88f, card), chromeInsets(state, collapsed = false, 24f, 48f, podcastCard = 250f))
        assertEquals(ChromeInsets(88f, card, collapsed = true), chromeInsets(state, collapsed = true, 24f, 48f, podcastCard = 250f))
        // Paused, and under a web panel, it keeps its room: the paged view laid its pages out again each time.
        assertEquals(ChromeInsets(88f, card, collapsed = true), chromeInsets(state.copy(podcast = podcast), collapsed = true, 24f, 48f, podcastCard = 250f))
        assertEquals(ChromeInsets(88f, card), chromeInsets(state.copy(inert = true), collapsed = false, 24f, 48f, podcastCard = 250f))
        // Before the card is first drawn, the mini's room.
        assertEquals(ChromeInsets(88f, 48f + 94f), chromeInsets(state, collapsed = false, 24f, 48f))
    }

    // At the mini height the arrows are in its row (owner): only the mini is kept clear.
    @Test
    fun countsTheMiniSheetWithTheArrowsInIt() {
        val tucked = reader.copy(chapterNavigation = true, podcast = podcast.copy(collapsed = true))
        assertEquals(ChromeInsets(88f, 48f + 94f), chromeInsets(tucked, collapsed = false, 24f, 48f, podcastCard = 250f))
        assertEquals(ChromeInsets(88f, 48f + 94f), chromeInsets(tucked.copy(chapterNavigation = false), collapsed = false, 24f, 48f, podcastCard = 250f))
    }

    // As on iOS: up while there is a podcast, playing or paused; not over a web panel.
    @Test
    fun showsTheSheetWhileThereIsAPodcast() {
        val paused = reader.copy(chapterNavigation = true, podcast = podcast)
        assertTrue(podcastSheetShows(paused))
        assertTrue(podcastSheetShows(paused.copy(podcast = podcast.copy(collapsed = true))))
        assertFalse(podcastSheetShows(paused.copy(inert = true)))
        assertFalse(podcastSheetShows(reader.copy(chapterNavigation = true)))
    }

    // The +365 page has the same sheet, with no passage to pick (the web sends none).
    @Test
    fun showsTheSheetOnThePlayerPage() {
        val day = podcast.copy(caption = "+365 · Dia 1 · Reflexão", context = "+365 · Dia 1 · Reflexão", inPlan = true, canClose = true)
        val page = ChromeState(mode = ChromeMode.Page, podcast = day)
        assertTrue(podcastSheetShows(page))
        assertTrue(podcastSheetShows(page.copy(podcast = day.copy(collapsed = true))))
        assertFalse(podcastSheetShows(page.copy(inert = true)))
        assertFalse(podcastSheetShows(page.copy(podcast = null)))
        assertFalse(podcastSheetShows(ChromeState(mode = ChromeMode.Search, podcast = day)))
        // The title is what plays, as plain text; the reader keeps its passage, which opens the picker.
        assertEquals("+365 · Dia 1 · Reflexão", podcastTitle(page, day))
        assertFalse(podcastTitleOpensPicker(page))
        val reader = reader.copy(passageLabel = "Génesis 2", podcast = podcast)
        assertEquals("Génesis 2", podcastTitle(reader, podcast))
        assertTrue(podcastTitleOpensPicker(reader))
    }

    // Review: a tip asked for under a sheet or a toast was dropped before it was ever seen.
    @Test
    fun endsOnlyATipThatWasSeen() {
        assertFalse(passageHintEnds(shown = false, sheetOpen = true, collapsed = false))
        assertFalse(passageHintEnds(shown = false, sheetOpen = false, collapsed = true))
        assertTrue(passageHintEnds(shown = true, sheetOpen = true, collapsed = false))
        assertTrue(passageHintEnds(shown = true, sheetOpen = false, collapsed = true))
        assertFalse(passageHintEnds(shown = true, sheetOpen = false, collapsed = false))
    }

    // A plan day has no end of the chapter to sleep at, but its own end.
    @Test
    fun offersTheEndOfTheDayInAPlanDayAndOfTheChapterElsewhere() {
        val choices = listOf("30 minutos" to 30, "Fim do capítulo" to -1, "Fim do dia" to -2)
        assertEquals(choices.take(2), sleepChoices(choices, podcast))
        assertEquals(listOf(choices[0], choices[2]), sleepChoices(choices, podcast.copy(inPlan = true)))
    }

    // Landscape: the player is a panel beside the text, so the page keeps its right, not its foot.
    @Test
    fun countsTheSidePanelInLandscape() {
        val state = reader.copy(chapterNavigation = true, podcast = podcast)
        val side = podcastSideWidth(914f, 411f)
        assertEquals(300f, side)
        assertEquals(ChromeInsets(88f, 48f, right = 300f + 20f), chromeInsets(state, collapsed = false, 24f, 48f, podcastCard = 250f, podcastSide = side, systemRight = 20f).also { assertTrue(it.side) }.copy(side = false))
        // Tucked to the strip: its width on the right, no foot.
        assertEquals(ChromeInsets(88f, 48f, right = 80f, collapsed = true), chromeInsets(state.copy(podcast = podcast.copy(collapsed = true)), collapsed = true, 24f, 48f, podcastSide = side).also { assertTrue(it.side) }.copy(side = false))
        assertEquals(80f, podcastSideMini(300f))
        assertEquals(60f, podcastSideMini(120f))
        val page = ChromeState(mode = ChromeMode.Page, podcast = podcast)
        assertEquals(ChromeInsets(88f, 48f, right = 300f), chromeInsets(page, collapsed = false, 24f, 48f, podcastSide = side).also { assertTrue(it.side) }.copy(side = false))
        // No player: the arrows' row and no right; portrait: no side.
        assertEquals(ChromeInsets(88f, 48f + 16f + 56f), chromeInsets(state.copy(podcast = null), collapsed = false, 24f, 48f, podcastSide = side))
        assertEquals(0f, podcastSideWidth(411f, 914f))
        // A small phone: 40% of its width.
        assertEquals(256f, podcastSideWidth(640f, 360f))
    }

    // On a page the bottom inset keeps the sheet clear: the mini's, or the card's with a gap.
    @Test
    fun countsTheSheetOnAPage() {
        val page = ChromeState(mode = ChromeMode.Page)
        assertEquals(ChromeInsets(88f, 48f), chromeInsets(page, collapsed = false, 24f, 48f))
        val mini = page.copy(podcast = podcast.copy(collapsed = true))
        assertEquals(ChromeInsets(88f, 48f + 94f), chromeInsets(mini, collapsed = false, 24f, 48f, podcastCard = 250f))
        val card = page.copy(podcast = podcast)
        assertEquals(ChromeInsets(88f, 48f + 250f + 12f), chromeInsets(card, collapsed = false, 24f, 48f, podcastCard = 250f))
        assertEquals(ChromeInsets(88f, 48f + 94f), chromeInsets(card, collapsed = false, 24f, 48f))
        assertEquals(ChromeInsets(88f, 48f + 250f + 12f), chromeInsets(card.copy(inert = true), collapsed = false, 24f, 48f, podcastCard = 250f))
    }

    // ‹ › in the bottom row without a player; while it is up, at either height, its ⏮ ⏭ stand in (owner).
    @Test
    fun hidesTheArrowsWhileThePlayerIsUp() {
        val page = reader.copy(chapterNavigation = true)
        assertTrue(chapterArrowsShow(page))
        assertFalse(chapterArrowsShow(page.copy(podcast = podcast.copy(collapsed = true))))
        assertFalse(chapterArrowsShow(page.copy(podcast = podcast)))
        assertFalse(chapterArrowsShow(page.copy(chapterNavigation = false)))
    }

    // ‹ › named by the view.
    @Test
    fun namesTheArrowsByTheView() {
        assertEquals("Capítulo anterior", chapterArrowLabel(reader, next = false))
        assertEquals("Capítulo seguinte", chapterArrowLabel(reader, next = true))
        assertEquals("Página anterior", chapterArrowLabel(reader.copy(viewMode = "paged"), next = false))
        assertEquals("Página seguinte", chapterArrowLabel(reader.copy(viewMode = "paged"), next = true))
    }

    // Only a drag that settles on the other height speaks; the page's own change is not echoed.
    @Test
    fun aSettledDragAsksForItsHeightOnce() {
        assertEquals("podcast-collapse", podcastSheetAction(sheetCollapsed = true, webCollapsed = false))
        assertEquals("podcast-expand", podcastSheetAction(sheetCollapsed = false, webCollapsed = true))
        assertNull(podcastSheetAction(sheetCollapsed = true, webCollapsed = true))
        assertNull(podcastSheetAction(sheetCollapsed = false, webCollapsed = false))
    }

    // The screen stays awake while a day plays in the reader, where the text follows; on the
    // +365 page, nothing to follow, the phone locks as usual (owner).
    @Test
    fun keepsTheScreenAwakeWhileThePlayerPlays() {
        val playing = podcast.copy(playing = true)
        assertTrue(keepsScreenAwake(reader.copy(podcast = playing)))
        assertFalse(keepsScreenAwake(reader.copy(mode = ChromeMode.Page, podcast = playing)))
        assertFalse(keepsScreenAwake(reader.copy(mode = ChromeMode.Page, podcast = podcast.copy(playing = false))))
        assertFalse(keepsScreenAwake(reader.copy(mode = ChromeMode.Page, podcast = null)))
        // Owner, Dec 8: but not while a day's introduction plays there.
        assertTrue(keepsScreenAwake(reader.copy(mode = ChromeMode.Page, podcast = playing.copy(intro = true))))
        assertFalse(keepsScreenAwake(reader.copy(mode = ChromeMode.Page, podcast = podcast.copy(intro = true))))
    }

    // Owner, Dec 8: a +365 day names what it plays, not the chapter open behind it (as iOS); TalkBack says the same.
    @Test
    fun theMiniIsSpokenAsItReads() {
        val day = podcast.copy(inPlan = true, heading = "Salmo 104", context = "+365 · Dia 1 · Salmo 104")
        val open = reader.copy(passageLabel = "João 2", passageAccessibilityLabel = "Evangelho de São João 2")
        assertEquals("Salmo 104", podcastTitle(open.copy(podcast = day), day))
        assertEquals("Salmo 104", podcastMiniSpoken(open.copy(podcast = day), day))
        assertEquals("Evangelho de São João 2", podcastMiniSpoken(open.copy(podcast = podcast), podcast))
    }

    // Under the title: a plan day's own line, else the device playing (as iOS).
    @Test
    fun theSubtitleIsThePlanDayOrTheDevice() {
        val day = podcast.copy(inPlan = true, context = "+365 · Dia 6")
        assertEquals("+365 · Dia 6", podcastSubtitle(day, "AirPods"))
        // Playing, the device after the plan's line.
        assertEquals("+365 · Dia 6 · AirPods", podcastSubtitle(day.copy(playing = true), "AirPods"))
        assertEquals("+365 · Dia 6", podcastSubtitle(day.copy(playing = true), null))
        assertEquals("AirPods", podcastSubtitle(podcast.copy(playing = true), "AirPods"))
        assertEquals("AirPods", podcastSubtitle(day.copy(context = null), "AirPods"))
        assertEquals("AirPods", podcastSubtitle(podcast.copy(context = "+365 · Dia 6"), "AirPods"))
        assertNull(podcastSubtitle(podcast, null))
    }

    // The +365 page: the heading is the title, the kicker the line under it (device after it while playing).
    @Test
    fun thePageTitlesWithTheHeadingAndSubtitlesWithTheKicker() {
        val page = reader.copy(mode = ChromeMode.Page)
        val day = podcast.copy(
            inPlan = true, caption = "+365 · Dia 2 · Génesis 3", context = "+365 · Dia 2",
            heading = "Génesis 3", kicker = "+365 · Dia 2",
        )
        assertEquals("Génesis 3", podcastTitle(page, day))
        assertEquals("+365 · Dia 2", podcastSubtitle(day, "AirPods", opensPicker = false))
        assertEquals("+365 · Dia 2 · AirPods", podcastSubtitle(day.copy(playing = true), "AirPods", opensPicker = false))
        assertEquals("AirPods", podcastSubtitle(day.copy(kicker = null), "AirPods", opensPicker = false))
        // An older web sends neither: today's title, the device alone.
        val old = day.copy(heading = null, kicker = null)
        assertEquals("+365 · Dia 2 · Génesis 3", podcastTitle(page, old))
        assertEquals("AirPods", podcastSubtitle(old, "AirPods", opensPicker = false))
        // The reader is unchanged.
        assertEquals("+365 · Dia 2 · AirPods", podcastSubtitle(day.copy(playing = true), "AirPods"))
    }

    // ▶/⏸ circles only while asked to play and the stream is still loading (all platforms).
    @Test
    fun theRingShowsWhileTheStreamLoads() {
        assertTrue(podcast.copy(playing = true, buffering = true).loading)
        assertFalse(podcast.copy(playing = true, buffering = false).loading)
        assertFalse(podcast.copy(playing = false, buffering = true).loading)
        assertFalse(podcast.loading)
    }

    // Owner: the card counted the stream's load as heard (0:03 as the voice began).
    @Test
    fun theScrubberHoldsWhileTheStreamLoads() {
        fun podcast(extra: String) = PodcastState.from(org.json.JSONObject("""{"playing":true$extra}"""))
        assertFalse(podcast(""","buffering":true""").running)
        assertTrue(podcast(""","buffering":true""").playing)
        assertTrue(podcast(""","buffering":false""").running)
        // An older web app, which doesn't say: as before.
        assertTrue(podcast("").running)
    }

    @Test
    fun readsCollapsed() {
        assertTrue(PodcastState.from(org.json.JSONObject("""{"collapsed":true}""")).collapsed)
        assertFalse(PodcastState.from(org.json.JSONObject("{}")).collapsed)
    }

    // Playtest: in the pages the toast covered the copyright over the +365 card.
    @Test
    fun liftsTheToastOverThePagesCopyrightWhileTheCardShows() {
        val card = reader.copy(viewMode = "paged", podcast = podcast)
        assertEquals(56f, pagedFooter(card))
        assertEquals(0f, pagedFooter(card.copy(viewMode = "scrolling")))
        assertEquals(56f, pagedFooter(card.copy(podcast = podcast.copy(collapsed = true))))
        assertEquals(0f, pagedFooter(card.copy(podcast = null)))
    }

    // Large text makes the bar taller, a phone on its side shorter: the page
    // starts under the bar as it is drawn.
    @Test
    fun followsTheReadersBarHeight() {
        assertEquals(24f + 80f, chromeInsets(reader, collapsed = false, 24f, 48f, readerBar = 80f).top)
        assertEquals(24f + 56f, chromeInsets(reader, collapsed = false, 24f, 48f, readerBar = 56f).top)
        // Other pages keep Material's 64 dp bar.
        val page = ChromeState(mode = ChromeMode.Page)
        assertEquals(24f + 64f, chromeInsets(page, collapsed = false, 24f, 48f, readerBar = 80f).top)
    }

    @Test
    fun leavesTheBottomToThePageWhenSearching() {
        // The search view's 72 dp header and its divider.
        val search = ChromeState(mode = ChromeMode.Search)
        assertEquals(ChromeInsets(97f, 48f), chromeInsets(search, collapsed = false, 24f, 48f))
        val page = ChromeState(mode = ChromeMode.Page)
        assertEquals(ChromeInsets(88f, 48f), chromeInsets(page, collapsed = false, 24f, 48f))
    }

    @Test
    fun tapsPutABlocksBooksInAndOut() {
        val block = toggledBooks(setOf("jhn"), "gen,exo")
        assertEquals(setOf("jhn", "gen", "exo"), block)
        assertEquals(setOf("jhn"), toggledBooks(block, "gen,exo"))
        // Some of a block already in: the tap completes it.
        assertEquals(setOf("gen", "exo"), toggledBooks(setOf("gen"), "gen,exo"))
    }

    @Test
    fun givesTheSearchFilterItsOwnRow() {
        val filter = SearchFilter("", "Toda a Bíblia", listOf(SearchFilter.Section("", emptyList())))
        val search = ChromeState(mode = ChromeMode.Search, searchFilter = filter)
        assertEquals(ChromeInsets(145f, 48f), chromeInsets(search, collapsed = false, 24f, 48f))
    }
}

/** The ribbons' tones, the same on Android, iOS and the web. */
class RibbonToneTest {
    private val names = listOf("red", "orange", "teal", "green", "blue", "indigo", "violet", "grey")

    private fun contrast(a: Color, b: Color): Float {
        val (lighter, darker) = listOf(a.luminance(), b.luminance()).sortedDescending()
        return (lighter + 0.05f) / (darker + 0.05f)
    }

    // Orange was 1.7:1 on a light tile: each keeps 3:1 against Material's
    // brightest tile in its theme, and the crimson scheme's.
    @Test
    fun keepsThreeToOneOnTheTiles() {
        for (name in names) {
            for (tile in listOf(Color(0xFFE6E0E9), Color(0xFFF0DEDE))) {
                assertTrue(name, contrast(ribbonTone(name, dark = false)!!, tile) >= 3f)
            }
            for (tile in listOf(Color(0xFF36343B), Color(0xFF3D3232))) {
                assertTrue(name, contrast(ribbonTone(name, dark = true)!!, tile) >= 3f)
            }
        }
    }

    @Test
    fun matchesTheWebApp() {
        // --ribbon-light-orange and --ribbon-dark-orange in src/styles.css.
        assertEquals(Color(0xFFAD5700), ribbonTone("orange", dark = false))
        assertEquals(Color(0xFFFFA040), ribbonTone("orange", dark = true))
    }

    @Test
    fun paintsNothingForNoRibbon() {
        assertNull(ribbonTone(null, dark = false))
        assertNull(ribbonTone("gold", dark = true))
    }
}

/** Who needs the reader's bars to stay up rather than hide while reading. */
class BarsStayUpTest {
    @Test
    fun keepsThemUpForSwitchAndVoiceAccess() {
        assertTrue(keepsBarsUp("com.google.android.marvin.talkback/com.google.android.accessibility.switchaccess.SwitchAccessService"))
        assertTrue(keepsBarsUp("com.google.android.apps.accessibility.voiceaccess/.JustSpeakService"))
    }

    // Select to Speak shares Switch Access's package; password managers are
    // accessibility services too. Their users read with the bars hiding.
    @Test
    fun letsThemHideForOtherServices() {
        assertFalse(keepsBarsUp("com.google.android.marvin.talkback/com.google.android.accessibility.selecttospeak.SelectToSpeakService"))
        assertFalse(keepsBarsUp("com.example.passwords/.AutofillAccessibilityService"))
    }
}

/** The search view's recent searches, newest first. */
class RecentSearchesTest {
    @Test
    fun putsTheLatestFirst() {
        assertEquals(listOf("luz", "amor"), withRecentSearch(listOf("amor"), "luz"))
    }

    // Searched again, however it was typed, it moves up rather than repeating.
    @Test
    fun movesARepeatedSearchUp() {
        assertEquals(listOf("Génesis", "luz"), withRecentSearch(listOf("luz", "genesis"), " Génesis "))
    }

    @Test
    fun keepsNothingBlank() {
        assertEquals(listOf("luz"), withRecentSearch(listOf("luz"), "   "))
    }

    @Test
    fun keepsTheLatestEight() {
        val full = (1..RECENT_SEARCH_LIMIT).map { "Sl $it" }
        val next = withRecentSearch(full, "Jo 3,16")
        assertEquals(RECENT_SEARCH_LIMIT, next.size)
        assertEquals("Jo 3,16", next.first())
        assertFalse(next.contains("Sl $RECENT_SEARCH_LIMIT"))
    }

    // Text shared into the app is searched but is not a query to come back to.
    @Test
    fun keepsNoSharedText() {
        val shared = "x".repeat(RECENT_SEARCH_MAX_LENGTH + 1)
        assertEquals(listOf("luz"), withRecentSearch(listOf("luz"), shared))
        assertEquals(listOf("luz"), readRecentSearches(writeRecentSearches(listOf(shared, "luz"))))
    }

    // The search list is keyed by its text: a repeat in a restored file must not reach it.
    @Test
    fun readsNoRepeats() {
        assertEquals(listOf("luz", "amor"), readRecentSearches("""["luz","LUZ","amor"]"""))
    }

    @Test
    fun storesThemAsJson() {
        val recent = listOf("o bom pastor", "Jo 3,16")
        assertEquals(recent, readRecentSearches(writeRecentSearches(recent)))
        assertEquals(emptyList<String>(), readRecentSearches(null))
        assertEquals(emptyList<String>(), readRecentSearches("not json"))
    }
}

/** The filter's field and the page's echo of what is typed in it. */
class FilterEchoTest {
    @Test
    fun keepsWhatIsTypedFromItsEcho() {
        // Typing "amo": the page echoes "am" late, while the field has focus.
        assertFalse(takesQuery("am", sent = "amo", focused = true))
        assertFalse(takesQuery("amo", sent = "amo", focused = false))
        assertTrue(takesQuery("paz", sent = "amo", focused = false))
        // The page cleared the filter: cleared even while typing.
        assertTrue(takesQuery("", sent = "amo", focused = true))
    }
}

/** A verse's note, opened again. */
class NoteFieldTest {
    @Test
    fun putsTheCursorAfterTheNote() {
        // At the start, what was typed went before the old text.
        assertEquals(TextRange(5), noteField("Antes").selection)
        assertEquals(TextRange.Zero, noteField("").selection)
    }
}

/** The search field and the page's query: its echo, or text shared in. */
class SearchEchoTest {
    @Test
    fun keepsWhatIsBeingTypedFromItsEcho() {
        assertFalse(searchTakesQuery("am", sent = "amo", focused = true, sinceTypedMs = 1600))
        // Nor when the page goes back to no query at all.
        assertFalse(searchTakesQuery("", sent = "amo", focused = true, sinceTypedMs = 1600))
    }

    @Test
    fun showsAQuerySharedIntoTheOpenScreen() {
        // The field keeps its focus after a search, so focus alone can't tell.
        assertTrue(searchTakesQuery("amor", sent = "", focused = true, sinceTypedMs = 60_000))
        assertTrue(searchTakesQuery("amor", sent = "paz", focused = true, sinceTypedMs = 3000))
        assertTrue(searchTakesQuery("amor", sent = "paz", focused = false, sinceTypedMs = 0))
    }

    @Test
    fun opensWithTheKeyboardOnlyToTypeIn() {
        assertTrue(searchOpensKeyboard(""))
        // Back from a result: the keyboard covered the results it came back to.
        assertFalse(searchOpensKeyboard("amor"))
    }

    @Test
    fun leavesTheFieldAloneWhenItAlreadyHoldsTheQuery() {
        assertFalse(searchTakesQuery("amor", sent = "amor", focused = true, sinceTypedMs = 60_000))
        assertFalse(searchTakesQuery("amor", sent = "amor", focused = false, sinceTypedMs = 60_000))
    }
}

/** The picker's book list, and its filter. */
class PickerRowsTest {
    private val data = PassagePickerData(
        sections = listOf(
            PassagePickerData.Section(
                "Antigo Testamento",
                listOf(
                    PassagePickerData.Group(
                        "Pentateuco",
                        listOf(book("intro-pent", "Introdução", ""), book("gn", "Génesis", "Gn", 50)),
                    ),
                    PassagePickerData.Group("Livros Sapienciais", listOf(book("sl", "Salmos", "Sl", 150))),
                ),
            ),
            PassagePickerData.Section(
                "Novo Testamento",
                listOf(PassagePickerData.Group("Evangelhos", listOf(book("mt", "Mateus", "Mt", 28)))),
            ),
        ),
        currentBookId = "mt",
        currentChapter = 5,
    )

    private fun book(id: String, label: String, abbreviation: String, chapters: Int = 0) =
        PassagePickerData.Book(
            id = id,
            label = label,
            name = label,
            abbreviation = abbreviation,
            chapters = (1..chapters).map { PassagePickerData.Chapter(it, "$it", null, null, null, null) },
        )

    private fun List<PickerRow>.keys() = map { it.key }

    @Test
    fun listsTheBooksUnderTheirHeadings() {
        assertEquals(
            listOf(
                "testament:Antigo Testamento", "group:Pentateuco", "book:intro-pent", "book:gn",
                "group:Livros Sapienciais", "book:sl",
                "testament:Novo Testamento", "group:Evangelhos", "book:mt",
            ),
            pickerRows(data, "").keys(),
        )
    }

    // Accents and case don't count, and headings left without books go.
    @Test
    fun filtersByNameOrAbbreviation() {
        assertEquals(listOf("testament:Antigo Testamento", "group:Pentateuco", "book:gn"), pickerRows(data, "GENESIS").keys())
        assertEquals(listOf("testament:Novo Testamento", "group:Evangelhos", "book:mt"), pickerRows(data, "mt").keys())
    }

    // A group's own introduction is listed as "Introdução": its group's name finds it.
    @Test
    fun findsAGroupsBooksByItsName() {
        assertEquals(
            listOf("testament:Antigo Testamento", "group:Pentateuco", "book:intro-pent", "book:gn"),
            pickerRows(data, "pentateuco").keys(),
        )
    }

    // The index follows Apocalipse untitled: under its own heading, not Apocalipse's.
    @Test
    fun givesAnUntitledEntryAfterTheBooksItsOwnHeading() {
        val withIndex = data.copy(
            sections = data.sections.map { section ->
                if (section.title != "Novo Testamento") section
                else section.copy(
                    groups = listOf(PassagePickerData.Group(null, listOf(book("intro-nt", "Introdução", "")))) +
                        section.groups +
                        PassagePickerData.Group(null, listOf(book("indice", "Índice Bíblico-Pastoral", "IBP"))),
                )
            },
        )
        assertEquals(
            listOf(
                "testament:Novo Testamento", "book:intro-nt", "group:Evangelhos", "book:mt",
                "group:Índice Bíblico-Pastoral", "book:indice",
            ),
            pickerRows(withIndex, "").keys().dropWhile { it != "testament:Novo Testamento" },
        )
    }

    @Test
    fun findsNothingForNoMatch() {
        assertEquals(emptyList<PickerRow>(), pickerRows(data, "Apocalipse"))
    }

    // "Est" is in "Testamento": every book of both testaments answered to it, and
    // Ester was lost among them. The testament's name is not searched at all.
    @Test
    fun doesNotSearchTheTestamentsName() {
        val history = PassagePickerData(
            sections = listOf(
                PassagePickerData.Section(
                    "Antigo Testamento",
                    listOf(PassagePickerData.Group("Livros Históricos", listOf(book("rt", "Rute", "Rt"), book("est", "Ester", "Est")))),
                ),
            ),
            currentBookId = "rt",
            currentChapter = 1,
        )
        assertEquals(listOf("testament:Antigo Testamento", "group:Livros Históricos", "book:est"), pickerRows(history, "est").keys())
        for (query in listOf("test", "tament", "antigo")) assertEquals(emptyList<PickerRow>(), pickerRows(history, query))
        // A group's name still finds its books, by the beginning of a word.
        assertEquals(
            listOf("testament:Antigo Testamento", "group:Livros Históricos", "book:rt", "book:est"),
            pickerRows(history, "hist").keys(),
        )
        assertEquals(emptyList<PickerRow>(), pickerRows(history, "stóricos"))
    }
}

/** The picker's books as tiles, big with the names or small with the abbreviations, as on iOS. */
class BookTilesTest {
    // Saved as the iOS app saves its mode ("names", "abbreviations"); the list until one is chosen.
    @Test
    fun remembersTheView() {
        for (view in BookView.entries) assertEquals(view, BookView.fromPreference(view.preference))
        assertEquals(BookView.Names, BookView.fromPreference("names"))
        assertEquals(BookView.Abbreviations, BookView.fromPreference("abbreviations"))
        assertEquals(BookView.List, BookView.fromPreference(null))
        assertEquals(BookView.List, BookView.fromPreference("tiles"))
    }

    @Test
    fun smallTilesAreNarrower() {
        assertEquals(104.dp, bookTileMinWidth(compact = false, textScale = 1f))
        assertEquals(56.dp, bookTileMinWidth(compact = true, textScale = 1f))
    }

    // Larger text widens the tiles, up to twice; smaller text never narrows them.
    @Test
    fun tilesGrowWithTheText() {
        assertEquals(156.dp, bookTileMinWidth(compact = false, textScale = 1.5f))
        assertEquals(208.dp, bookTileMinWidth(compact = false, textScale = 3f))
        assertEquals(56.dp, bookTileMinWidth(compact = true, textScale = 0.85f))
    }

    @Test
    fun keepsANumberWithItsBook() {
        assertEquals("1 Tessalonicenses", tileLabel("1 Tessalonicenses"))
        assertEquals("Atos dos Apóstolos", tileLabel("Atos dos Apóstolos"))
        assertEquals("Génesis", tileLabel("Génesis"))
    }

    // A line may end after a space, not inside a word: "Tessalonic|enses" means smaller text.
    @Test
    fun tellsABreakBetweenWordsFromOneInsideAWord() {
        assertTrue(breaksBetweenWords("Atos dos Apóstolos", listOf("Atos dos ".length)))
        assertTrue(breaksBetweenWords("Génesis", emptyList()))
        assertFalse(breaksBetweenWords("Tessalonicenses", listOf(10)))
        assertFalse(breaksBetweenWords("1 Tessalonicenses", listOf(2)))
    }
}

/** The page's colour as CSS declares it. */
class CssHexColorTest {
    @Test
    fun readsSixAndThreeDigitHex() {
        assertEquals(0xFFFFFFFF.toInt(), cssHexColor("#ffffff"))
        assertEquals(0xFF121212.toInt(), cssHexColor(" #121212 "))
        assertEquals(0xFFFFFFFF.toInt(), cssHexColor("#fff"))
    }

    @Test
    fun leavesAnythingElse() {
        assertNull(cssHexColor("white"))
        assertNull(cssHexColor("rgb(18, 18, 18)"))
        assertNull(cssHexColor("#12121"))
        assertNull(cssHexColor("#zzzzzz"))
    }
}

/** The line under the ribbons: how to mark, how to go back, what can't be marked. */
class BookmarksHintTest {
    private fun ribbon(color: String, label: String? = null, current: Boolean = false) =
        BookmarksSheetState.Ribbon(color, color, label, current)

    private fun state(vararg ribbons: BookmarksSheetState.Ribbon, canMark: Boolean = true) =
        BookmarksSheetState("Mateus 5", ribbons.toList(), move = null, canMark = canMark)

    // The first time, it also says how to come back.
    @Test
    fun saysHowToComeBackBeforeAnyIsUsed() {
        assertEquals(
            "Escolha uma cor para marcar Mateus 5. Para voltar, abra Marcadores e toque nessa fita.",
            bookmarksHint(state(ribbon("red"), ribbon("blue")), editing = false),
        )
    }

    @Test
    fun saysANamedRibbonGoesBack() {
        assertEquals(
            "Toque numa fita com nome para voltar a essa passagem, ou numa fita livre para marcar Mateus 5.",
            bookmarksHint(state(ribbon("red", "Gn 1"), ribbon("blue")), editing = false),
        )
    }

    // "Sobre a Bíblia 1" was offered to be marked.
    @Test
    fun saysWhenThePageCantBeMarked() {
        assertEquals("Esta página não se pode marcar.", bookmarksHint(state(ribbon("red"), canMark = false), editing = false))
        assertEquals(
            "Esta página não se pode marcar. Toque numa fita com nome para abrir essa passagem.",
            bookmarksHint(state(ribbon("red", "Gn 1"), canMark = false), editing = false),
        )
    }

    @Test
    fun saysWhatEditingDoes() {
        assertEquals("Toque numa fita para a retirar.", bookmarksHint(state(ribbon("red", "Gn 1")), editing = true))
    }
}

/** The bars' colours: the wallpaper's from Android 12, the website's brown before. */
class BibleColorSchemeTest {
    private val wallpaper = lightColorScheme(primary = Color(0xFF3F5F90))
    private val wallpaperDark = darkColorScheme(primary = Color(0xFFA8C8FF))

    private fun contrast(a: Color, b: Color): Float {
        val (lighter, darker) = listOf(a.luminance(), b.luminance()).sortedDescending()
        return (lighter + 0.05f) / (darker + 0.05f)
    }

    @Test
    fun takesTheWallpapersFromAndroid12() {
        assertSame(wallpaper, bibleColorScheme(dark = false, sdkInt = 31) { if (it) wallpaperDark else wallpaper })
        assertSame(wallpaperDark, bibleColorScheme(dark = true, sdkInt = 36) { if (it) wallpaperDark else wallpaper })
    }

    @Test
    fun keepsTheBrownBefore() {
        assertSame(BrownLight, bibleColorScheme(dark = false, sdkInt = 30) { wallpaper })
        assertSame(BrownDark, bibleColorScheme(dark = true, sdkInt = 26) { wallpaper })
    }

    // The website's brown is the accent: selected buttons, the current
    // chapter, ▶. Their text and icons, and the corner arrows', read at 7:1.
    @Test
    fun keepsTheBrownsAccentReadable() {
        assertEquals(0xFF543D27.toInt(), BrownLight.primary.toArgb())
        for (scheme in listOf(BrownLight, BrownDark)) {
            assertTrue(contrast(scheme.primary, scheme.onPrimary) >= 7f)
            assertTrue(contrast(scheme.secondaryContainer, scheme.onSecondaryContainer) >= 6.5f)
        }
        assertTrue(contrast(BrownLight.primaryContainer, BrownLight.onPrimaryContainer) >= 7f)
    }

    // The chapter's own ribbon sits on primaryContainer: its tone, chosen for
    // the tile, keeps 3:1 (it was 1.3–2:1 on the old dark container).
    @Test
    fun showsTheRibbonsOnTheCurrentTile() {
        val tile = BrownLight.primaryContainer
        for (name in listOf("red", "orange", "teal", "green", "blue", "indigo", "violet", "grey")) {
            val tone = ribbonTone(name, dark = tile.luminance() < 0.5f)!!
            assertTrue("$name: ${contrast(tone, tile)}", contrast(tone, tile) >= 3f)
        }
    }
}

/** Where auto-scroll's control floats: the iOS app's AutoScrollControl, on Android. */
class AutoScrollControlTest {
    // A 400 x 600 px reading area, a 56 px button; paused, the control is the
    // button alone; playing, 176 px wide.
    private val area = 400 to 600

    private fun origin(x: Float, y: Float, width: Int = 56, height: Int = 56) =
        autoScrollControlOrigin(x, y, area.first, area.second, 56, width, height)

    @Test
    fun startsInTheBottomRightCorner() {
        assertEquals(344 to 544, origin(1f, 1f))
    }

    // Play stays where it was: − and + come out to its left.
    @Test
    fun growsLeftwardFromTheButton() {
        assertEquals(344 + 56 - 176 to 544, origin(1f, 1f, width = 176))
        assertEquals(172 + 56 - 176 to 272, origin(0.5f, 0.5f, width = 176))
    }

    // Near the left side it is pushed right, never off the screen.
    @Test
    fun staysOnScreenNearTheLeftSide() {
        assertEquals(0 to 0, origin(0f, 0f, width = 176))
        assertEquals(0 to 0, origin(0f, 0f))
    }

    // The same place relative to the area, whatever its size: turned, unfolded.
    @Test
    fun keepsItsPlaceWhenTheAreaChanges() {
        val (x, y) = autoScrollControlOrigin(0.5f, 0.25f, 800, 300, 56, 56, 56)
        assertEquals((800 - 56) / 2 to ((300 - 56) * 0.25f).toInt(), x to y)
    }

    @Test
    fun readsADropAsWhereTheButtonIs() {
        // The button's centre in the middle of the area.
        assertEquals(0.5f to 0.5f, autoScrollControlFraction(200f, 300f, 400, 600, 56))
        // Dropped past the edges: kept at them.
        assertEquals(0f to 1f, autoScrollControlFraction(-50f, 900f, 400, 600, 56))
        // There and back: the drop's place is where it is laid out again.
        val (fx, fy) = autoScrollControlFraction(100f + 28f, 200f + 28f, 400, 600, 56)
        assertEquals(100 to 200, autoScrollControlOrigin(fx, fy, 400, 600, 56, 56, 56))
    }
}

/** The band behind the navigation bar where the page stops short of it (Android 7 to 9). */
class NavigationBarBandTest {
    private val white = 0xFFFFFFFF.toInt()
    private val dark = 0xFF121212.toInt()
    private val brown = 0xFF543D27.toInt()

    // The Moto G5 Plus (Android 8.1): the web app's light icons, for its brown, sat on the white page.
    @Test
    fun darkIconsOnALightPage() {
        assertEquals(NavigationBarBand(white, darkIcons = true), navigationBarBand(white, sdkInt = 27))
        assertEquals(NavigationBarBand(white, darkIcons = true), navigationBarBand(white, sdkInt = 28))
    }

    @Test
    fun lightIconsOnADarkPageOrTheBrown() {
        assertEquals(NavigationBarBand(dark, darkIcons = false), navigationBarBand(dark, sdkInt = 27))
        assertEquals(NavigationBarBand(brown, darkIcons = false), navigationBarBand(brown, sdkInt = 27))
        assertEquals(NavigationBarBand(dark, darkIcons = false), navigationBarBand(dark, sdkInt = 24))
    }

    // Android 7's icons are always light: black behind them, not the white page.
    @Test
    fun blackUnderLightIconsOnAndroid7() {
        assertEquals(NavigationBarBand(0xFF000000.toInt(), darkIcons = false), navigationBarBand(white, sdkInt = 25))
    }
}

/** The text sheet, made compact where it would hide the page it changes. */
class TextSheetTest {
    @Test
    fun compactOnShortScreens() {
        assertTrue(compactTextSheet(640f)) // Moto G5 Plus, 360 × 640
        assertTrue(compactTextSheet(411f)) // a phone on its side
        assertTrue(compactTextSheet(851f)) // Pixel 4a
        assertTrue(compactTextSheet(915f)) // Pixel 9
        assertTrue(compactTextSheet(800f)) // a 10-inch tablet on its side
        assertFalse(compactTextSheet(1280f)) // and upright
    }

    // The label, the icon with its gap, and the padding on either side.
    @Test
    fun putsTheIconBesideOnlyWhereTheLabelFits() {
        assertTrue(fitsBesideIcon(buttonWidth = 155f, labelWidth = 95f, icon = 24f, padding = 8f))
        assertTrue(fitsBesideIcon(buttonWidth = 135f, labelWidth = 95f, icon = 24f, padding = 8f))
        assertFalse(fitsBesideIcon(buttonWidth = 102f, labelWidth = 75f, icon = 24f, padding = 8f))
    }
}

/** The report's details field takes a paste up to the limit instead of refusing it. */
class ClampDetailsTest {
    @Test
    fun cutsALongPasteToTheLimit() {
        assertEquals("abcde", nextDetails("", "abcdefgh", 5))
    }

    @Test
    fun takesWhatFitsOfAPasteAtTheEnd() {
        assertEquals("abcXY", nextDetails("abc", "abcXYZ!", 5))
    }

    @Test
    fun cutsAPasteInTheMiddleNotTheTextAfterIt() {
        assertEquals("abXcde", nextDetails("abcde", "abXYZcde", 6))
    }

    // A key typed mid-text in a full field is refused, as before: the end is not pushed off.
    @Test
    fun ignoresAKeyTypedInAFullField() {
        assertEquals("abcde", nextDetails("abcde", "abXcde", 5))
    }

    @Test
    fun passesAnEditWithinTheLimit() {
        assertEquals("abXcd", nextDetails("abcd", "abXcd", 5))
        assertEquals("abd", nextDetails("abcd", "abd", 5))
    }

    @Test
    fun replacesASelectionWithALongerPasteUpToTheLimit() {
        assertEquals("aXYZe", nextDetails("abcde", "aXYZWe", 5))
    }

    @Test
    fun doesNotSplitASurrogatePair() {
        assertEquals("ab", clampDetails("ab\uD83D\uDE00", 3))
    }

    @Test
    fun aNegativeLimitKeepsNothing() {
        assertEquals("", clampDetails("abc", -1))
    }
}

/** The +365 scrubber between the web's once-a-second states. */
class PodcastPositionTest {
    @Test
    fun runsOnByTheRateWhilePlaying() {
        assertEquals(41.25, podcastPosition(40.0, 1.0, 1.25, 210.4, playing = true), 1e-9)
        assertEquals(40.0, podcastPosition(40.0, 1.0, 1.25, 210.4, playing = false), 1e-9)
    }

    @Test
    fun neverRunsPastTheEnd() {
        assertEquals(210.4, podcastPosition(210.0, 5.0, 2.0, 210.4, playing = true), 1e-9)
        // A length not yet known (0) doesn't hold it at 0.
        assertEquals(3.0, podcastPosition(2.0, 1.0, 1.0, 0.0, playing = true), 1e-9)
    }

    // With the decimal comma, as the slider's tenths (owner), whatever the
    // device's language.
    @Test
    fun namesTheSpeedWithTheDecimalComma() {
        val device = java.util.Locale.getDefault()
        try {
            java.util.Locale.setDefault(java.util.Locale.US)
            assertEquals("1×", podcastSpeedTitle(1.0))
            assertEquals("1,1×", podcastSpeedTitle(1.1))
            assertEquals("0,5×", podcastSpeedTitle(0.5))
            assertEquals("2×", podcastSpeedTitle(2.0))
            // The slider's stops: tenths, within ½× and 2×.
            assertEquals(1.25f, snapSpeed(1.234f), 0.001f)
            assertEquals(1.05f, snapSpeed(1.04f), 0.001f)
            assertEquals("1,05×", podcastSpeedTitle(1.05))
            assertEquals(2f, snapSpeed(3f), 0.001f)
            assertEquals(0.5f, snapSpeed(0.1f), 0.001f)
            // The usual speeds a tap each, as the web's (owner: B).
            assertEquals(listOf(0.8f, 1f, 1.2f, 1.5f, 2f), SPEED_PRESETS)
        } finally {
            java.util.Locale.setDefault(device)
        }
    }

    @Test
    fun readsAsTheWebsClock() {
        assertEquals("0:00", podcastClock(-3.0))
        assertEquals("1:03", podcastClock(63.9))
        assertEquals("62:03", podcastClock(3723.0))
    }

    // optBoolean would read a null (or missing) sticky as false, and show the switch off.
    @Test
    fun readsStickyAsOnOffOrHidden() {
        fun sticky(extra: String) = PodcastState.from(org.json.JSONObject("{$extra}")).sticky
        assertEquals(true, sticky("\"sticky\":true"))
        assertEquals(false, sticky("\"sticky\":false"))
        assertEquals(null, sticky("\"sticky\":null"))
        assertEquals(null, sticky(""))
    }

    @Test
    fun readsContinuousAsOnOffOrHidden() {
        fun continuous(extra: String) = PodcastState.from(org.json.JSONObject("{$extra}")).continuous
        assertEquals(true, continuous("\"continuous\":true"))
        assertEquals(false, continuous("\"continuous\":false"))
        assertEquals(null, continuous("\"continuous\":null"))
        assertEquals(null, continuous(""))
    }

    @Test
    fun theMoonSaysWhatTheTimerDoes() {
        assertEquals("12 min", sleepShortLabel("12 min"))
        assertEquals("Fim", sleepShortLabel("Fim do capítulo"))
        assertEquals("Fim", sleepShortLabel("Fim do dia"))
        assertEquals("Temporizador", sleepDescription(null))
        assertEquals("Temporizador: parar em 12 min", sleepDescription("12 min"))
        assertEquals("Temporizador: parar no fim do dia", sleepDescription("Fim do dia"))
        assertEquals("Restam 12 min", sleepLeftLine("12 min"))
        assertEquals("Até ao fim do dia", sleepLeftLine("Fim do dia"))
    }

    @Test
    fun sleepChoicesSendTheirMinutes() {
        assertEquals(listOf(15, 30, 45, 60, -1, -2), SLEEP_CHOICES.map { it.second })
        assertEquals("Fim do dia", SLEEP_CHOICES.last().first)
    }

    @Test
    fun podcastSleepParsesValueNullOrAbsent() {
        val base = org.json.JSONObject("{\"caption\":\"x\"}")
        assertEquals(null, PodcastState.from(base).sleep)
        assertEquals(null, PodcastState.from(org.json.JSONObject("{\"sleep\":null}")).sleep)
        assertEquals("12 min", PodcastState.from(org.json.JSONObject("{\"sleep\":\"12 min\"}")).sleep)
    }
}
