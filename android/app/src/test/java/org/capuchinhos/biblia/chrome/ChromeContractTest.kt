package org.capuchinhos.biblia.chrome

import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The payloads in native-contract/, which the iOS tests and the web app's
 * specs read too: what the web app really sends, as these bars read it.
 */
class ChromeContractTest {
    private fun fixture(name: String) = ChromeState.from(
        PluginCall(
            null,
            "NativeChrome",
            "1",
            "setState",
            JSObject(javaClass.classLoader!!.getResource("$name.json")!!.readText()),
        ),
    )

    @Test
    fun readsTheReader() {
        val state = fixture("reader")
        assertEquals(ChromeMode.Reader, state.mode)
        assertEquals("dark", state.themeMode)
        assertEquals("Deuteronómio 3", state.passageLabel)
        assertEquals(listOf("Dt 3"), state.passageShortLabels)
        assertEquals("Deuteronómio, capítulo 3", state.passageAccessibilityLabel)
        assertTrue(state.chapterNavigation)
        assertTrue(state.canGoPrevious)
        assertTrue(state.canGoNext)
        assertTrue(state.search)
        assertEquals("paged", state.viewMode)
        assertEquals(true, state.raggedText)
        assertEquals("atkinson", state.readingFont)
        assertEquals("wide", state.textSpacing)
        assertTrue(state.autoScrollVisible)
        assertTrue(state.autoScrollAvailable)
        // «Ouvir este capítulo», apart from auto-scroll (owner).
        assertTrue(state.listenAvailable)
        assertEquals(false, state.listening)
        assertTrue(state.canShare)
        assertTrue(state.canReport)
        assertEquals("red", state.bookmarkColor)
        assertEquals("vermelho", state.bookmarkName)
        assertEquals("20261018-120000Z", state.buildVersion)
        assertEquals(TextSize(percent = 120, min = 80, max = 200, canReset = true), state.textSize)
        assertTrue(state.inert)
        assertTrue(state.collapsed)
        assertTrue(state.scrolled)
        assertEquals(
            AutoScrollState(
                true, "1,5", "1,5 linhas por segundo", canSlower = true, canFaster = true, canPlay = false, canListen = true,
            ),
            state.autoScroll,
        )
        assertNull(state.podcast)
        assertEquals("As bem-aventuranças", state.subtitle)
        assertEquals(0xFF121212.toInt(), state.pageColor)
    }

    @Test
    fun readsTheReaderWithNothingOptional() {
        val state = fixture("reader-minimal")
        assertEquals(ChromeMode.Reader, state.mode)
        assertEquals("system", state.themeMode)
        assertEquals("Génesis 1", state.passageLabel)
        assertEquals(emptyList<String>(), state.passageShortLabels)
        assertEquals("Génesis 1", state.passageAccessibilityLabel)
        assertFalse(state.chapterNavigation)
        assertFalse(state.canGoPrevious)
        assertFalse(state.search)
        assertNull(state.viewMode)
        assertNull(state.raggedText)
        assertNull(state.readingFont)
        assertNull(state.textSpacing)
        assertNull(state.bookmarkColor)
        assertNull(state.bookmarkName)
        assertNull(state.buildVersion)
        assertNull(state.textSize)
        assertNull(state.autoScroll)
        assertNull(state.podcast)
        assertNull(state.subtitle)
        assertNull(state.pageColor)
    }

    @Test
    fun readsThePodcastHeadingAndKickerAsNullWhenMissing() {
        val json = org.json.JSONObject("""{"caption":"Génesis 2"}""")
        assertNull(PodcastState.from(json).heading)
        assertNull(PodcastState.from(json).kicker)
        val sent = PodcastState.from(org.json.JSONObject("""{"caption":"x","heading":"Génesis 3","kicker":"+365 · Dia 2"}"""))
        assertEquals("Génesis 3", sent.heading)
        assertEquals("+365 · Dia 2", sent.kicker)
    }

    @Test
    fun readsThePodcast() {
        val state = fixture("reader-podcast")
        assertTrue(state.podcastUpToDate)
        assertNull(state.autoScroll)
        assertEquals(
            PodcastState(
                caption = "+365 · Dia 1 · Génesis 2",
                context = "+365 · Dia 1",
                heading = "Génesis 2",
                kicker = "+365 · Dia 1",
                playing = true,
                canPlay = true,
                loaded = true,
                elapsed = 40.0,
                length = 210.4,
                rate = 1.25,
                rateAccessibilityLabel = "1,25 vezes",
                canSlower = true,
                canFaster = true,
                inPlan = true,
                previousLabel = "Voltar a Génesis 1",
                nextLabel = "Saltar para Salmo 19",
                canScroll = false,
                canClose = true,
                continuous = null,
                verses = listOf(VerseMark(1, 0.0), VerseMark(2, 12.5)),
                ticks = listOf(VerseMark(1, 0.0)),
            ),
            state.podcast,
        )
    }

    @Test
    fun readsTheSearchPage() {
        val state = fixture("search")
        assertEquals("gen", state.searchFilter?.value)
        assertEquals("Génesis", state.searchFilter?.label)
        assertEquals("Procurar em toda a Bíblia", state.searchFilter?.offer?.label)
        assertEquals(ChromeMode.Search, state.mode)
        assertEquals("dark", state.themeMode)
        assertEquals("amor", state.query)
        assertTrue(state.inert)
        assertEquals(0xFF121212.toInt(), state.pageColor)
    }

    @Test
    fun readsAPlainPage() {
        val state = fixture("page")
        assertEquals(ChromeMode.Page, state.mode)
        assertEquals("light", state.themeMode)
        assertEquals("Livros", state.title)
        assertTrue(state.search)
        assertNull(state.reminder)
        assertTrue(state.scrolled)
        assertEquals(0xFFFFFFFF.toInt(), state.pageColor)
    }

    /** The large title is the iOS page's: here the bar keeps the page's title, as on any page. */
    @Test
    fun readsAPageWithALargeTitleAsAPlainPage() {
        val state = fixture("page-large-title")
        assertEquals(ChromeMode.Page, state.mode)
        assertEquals("+365", state.title)
        assertEquals(fixture("page").copy(themeMode = "dark", title = "+365", search = false, reminder = true, scrolled = false, pageColor = 0xFF000000.toInt()), state)
    }

    @Test
    fun readsAPageWithThePlayer() {
        val state = fixture("page-podcast")
        assertEquals(ChromeMode.Page, state.mode)
        assertEquals("+365", state.title)
        assertEquals("+365 · Dia 1 · Reflexão", state.podcast?.caption)
        assertEquals("+365 · Dia 1 · Reflexão", state.podcast?.context)
        assertTrue(state.podcast!!.inPlan)
        assertTrue(state.podcast!!.collapsed)
        assertTrue(state.podcast!!.canClose)
        assertTrue(podcastSheetShows(state))
        // The page's title is what plays, the day under it (owner).
        assertEquals("Reflexão", podcastTitle(state, state.podcast!!))
        assertEquals("+365 · Dia 1", state.podcast?.kicker)
    }

    @Test
    fun readsAPageWithAFilter() {
        val state = fixture("reader-filter")
        assertEquals(ChromeMode.Reader, state.mode)
        assertEquals("Índice Bíblico-Pastoral", state.passageLabel)
        assertEquals("Filtrar temas", state.filterPlaceholder)
        assertTrue(state.filterOpen)
        assertEquals("amor", state.query)
        assertFalse(state.chapterNavigation)
    }

    @Test
    fun aPageWithoutAFilterHasNone() {
        val state = fixture("reader")
        assertNull(state.filterPlaceholder)
        assertFalse(state.filterOpen)
    }

    @Test
    fun readsNoBars() {
        val state = fixture("none")
        assertEquals(ChromeMode.None, state.mode)
        assertEquals(ChromeState(), state)
    }
}
