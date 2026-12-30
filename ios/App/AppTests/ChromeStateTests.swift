import Capacitor
import FamilyControls
import ManagedSettings
import XCTest

@testable import App

/// The bars over a page that never loads. Each one's web app would boot along
/// with the test: it takes the main thread the sheets' animations need, and as
/// its page starts loading Capacitor drops the plugin's listeners.
private func chromeWithoutWebApp() -> ChromeViewController {
    let chrome = ChromeViewController()
    chrome.loadViewIfNeeded()
    // Before it stops: the start of the load may already be on its way.
    chrome.bridgeController.webView?.navigationDelegate = nil
    chrome.bridgeController.webView?.stopLoading()
    return chrome
}

/// What the web app sends the bars (native-chrome.service.ts), as ChromeState
/// reads it. The payloads in native-contract/ are shared with the Android and
/// web tests. The iOS bars ignore `scrolled`, `subtitle`, `textSize` and
/// `pageColor`, which only the Android bars use.
final class ChromeStateTests: XCTestCase {
    // The bridge coerces what the web view sends the same way.
    private func call(_ options: [String: Any]) -> CAPPluginCall {
        CAPPluginCall(
            callbackId: "1", methodName: "setState",
            options: JSTypes.coerceDictionaryToJSObject(options) ?? [:], success: { _, _ in }, error: { _ in })!
    }

    private func state(_ options: [String: Any]) -> ChromeState {
        ChromeState(call(options))
    }

    private func fixture(_ name: String) throws -> ChromeState {
        let url = try XCTUnwrap(
            Bundle(for: Self.self).url(forResource: name, withExtension: "json", subdirectory: "native-contract"))
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: url))
        return state(try XCTUnwrap(json as? [String: Any]))
    }

    // MARK: The shared payloads

    func testReadsTheReader() throws {
        let state = try fixture("reader")
        XCTAssertEqual(state.mode, .reader)
        XCTAssertEqual(state.themeMode, "dark")
        XCTAssertEqual(state.passageLabel, "Deuteronómio 3")
        XCTAssertEqual(state.passageShortLabels, ["Dt 3"])
        XCTAssertEqual(state.passageAccessibilityLabel, "Deuteronómio, capítulo 3")
        XCTAssertTrue(state.chapterNavigation)
        XCTAssertTrue(state.canGoPrevious)
        XCTAssertTrue(state.canGoNext)
        XCTAssertTrue(state.search)
        XCTAssertEqual(state.viewMode, "paged")
        XCTAssertEqual(state.raggedText, true)
        XCTAssertEqual(state.readingFont, "atkinson")
        XCTAssertEqual(state.textSpacing, "wide")
        XCTAssertTrue(state.autoScrollVisible)
        XCTAssertTrue(state.autoScrollAvailable)
        XCTAssertTrue(state.canShare)
        XCTAssertTrue(state.canReport)
        XCTAssertEqual(state.bookmarkColor, "red")
        XCTAssertEqual(state.bookmarkName, "vermelho")
        XCTAssertEqual(state.buildVersion, "20261018-120000Z")
        XCTAssertTrue(state.inert)
        XCTAssertTrue(state.collapsed)
        let autoScroll = try XCTUnwrap(state.autoScroll)
        XCTAssertTrue(autoScroll.playing)
        XCTAssertEqual(autoScroll.speedLabel, "1,5")
        XCTAssertEqual(autoScroll.speedAccessibilityLabel, "1,5 linhas por segundo")
        XCTAssertTrue(autoScroll.canSlower)
        XCTAssertTrue(autoScroll.canFaster)
        XCTAssertFalse(autoScroll.canPlay)
    }

    func testReadsTheReaderWithNothingOptional() throws {
        let state = try fixture("reader-minimal")
        XCTAssertEqual(state.mode, .reader)
        XCTAssertEqual(state.themeMode, "system")
        XCTAssertEqual(state.passageLabel, "Génesis 1")
        XCTAssertEqual(state.passageShortLabels, [])
        XCTAssertEqual(state.passageAccessibilityLabel, "Génesis 1")
        XCTAssertFalse(state.chapterNavigation)
        XCTAssertFalse(state.search)
        XCTAssertNil(state.viewMode)
        XCTAssertNil(state.raggedText)
        XCTAssertNil(state.readingFont)
        XCTAssertNil(state.textSpacing)
        XCTAssertNil(state.bookmarkColor)
        XCTAssertNil(state.bookmarkName)
        XCTAssertNil(state.buildVersion)
        XCTAssertNil(state.autoScroll)
    }

    func testReadsTheSearchPage() throws {
        let state = try fixture("search")
        XCTAssertEqual(state.mode, .search)
        XCTAssertEqual(state.themeMode, "dark")
        XCTAssertEqual(state.query, "amor")
        XCTAssertEqual(state.searchFilter?.value, "gen")
        XCTAssertEqual(state.searchFilter?.sections.map(\.title), ["", "Pentateuco"])
        XCTAssertEqual(state.searchFilter?.chosenLabel, "Génesis")
        XCTAssertEqual(SearchFilter.books("gen,exo"), ["gen", "exo"])
        XCTAssertTrue(state.inert)
    }

    func testReadsAPlainPage() throws {
        let state = try fixture("page")
        XCTAssertEqual(state.mode, .page)
        XCTAssertEqual(state.themeMode, "light")
        XCTAssertEqual(state.title, "Livros")
        XCTAssertTrue(state.search)
    }

    func testReadsAPageWithAFilter() throws {
        let state = try fixture("reader-filter")
        XCTAssertEqual(state.mode, .reader)
        XCTAssertEqual(state.passageLabel, "Índice Bíblico-Pastoral")
        XCTAssertEqual(state.filterPlaceholder, "Filtrar temas")
        XCTAssertTrue(state.filterOpen)
        XCTAssertEqual(state.query, "amor")
        XCTAssertTrue(state.showsSearchField)
        XCTAssertFalse(state.chapterNavigation)
    }

    func testTheFilterKeepsWhatIsTypedFromItsEcho() {
        let open = state(["mode": "reader", "filterPlaceholder": "Filtrar temas", "filterOpen": true, "query": "am"])
        let echo = state(["mode": "reader", "filterPlaceholder": "Filtrar temas", "filterOpen": true, "query": "a"])
        let cleared = state(["mode": "reader", "filterPlaceholder": "Filtrar temas", "filterOpen": true, "query": ""])
        let closed = state(["mode": "reader", "filterPlaceholder": "Filtrar temas"])
        XCTAssertEqual(ChromeState.filterText(from: closed, to: open, editing: false), "am")
        XCTAssertNil(ChromeState.filterText(from: open, to: echo, editing: true))
        XCTAssertEqual(ChromeState.filterText(from: open, to: echo, editing: false), "a")
        XCTAssertEqual(ChromeState.filterText(from: open, to: cleared, editing: true), "")
        XCTAssertNil(ChromeState.filterText(from: open, to: open, editing: false))
    }

    func testSearchFromTheFilterTakesTheKeyboard() {
        let filter = state(["mode": "reader", "filterPlaceholder": "Filtrar temas", "filterOpen": true])
        let search = state(["mode": "search"])
        let reader = state(["mode": "reader"])
        XCTAssertTrue(ChromeState.focusesSearchField(from: filter, to: search))
        XCTAssertTrue(ChromeState.focusesSearchField(from: reader, to: filter))
        XCTAssertFalse(ChromeState.focusesSearchField(from: filter, to: filter))
        XCTAssertFalse(ChromeState.focusesSearchField(from: search, to: search))
        XCTAssertFalse(ChromeState.focusesSearchField(from: filter, to: reader))
    }

    func testASearchComeBackToLeavesTheKeyboardDown() {
        let reader = state(["mode": "reader"])
        let results = state(["mode": "search", "query": "bom pastor"])
        XCTAssertFalse(ChromeState.focusesSearchField(from: reader, to: results))
    }

    func testAPageWithoutAFilterHasNoSearchField() throws {
        let state = try fixture("reader")
        XCTAssertNil(state.filterPlaceholder)
        XCTAssertFalse(state.showsSearchField)
    }

    func testAnEntryWithNoGroupAfterTheTestamentsIntroKeepsItsOwnSection() {
        let book = { (id: String, name: String) in
            PassagePickerData.Book(id: id, label: name, name: name, abbreviation: id, chapters: [])
        }
        let intro = PassagePickerData.Group(title: nil, books: [book("nt", "Introdução")])
        let index = PassagePickerData.Group(title: nil, books: [book("indice", "Índice Bíblico-Pastoral")])
        let titled = PassagePickerData.Group(title: "Apocalipse", books: [book("ap", "Apocalipse")])
        let testament = PassagePickerData.Section(title: "Novo Testamento", groups: [intro, titled, index])
        XCTAssertEqual(PassagePickerData.sectionTitle(of: intro, in: testament, showing: intro.books, taken: []),
                       "Novo Testamento")
        XCTAssertEqual(PassagePickerData.sectionTitle(of: titled, in: testament, showing: titled.books,
                                                      taken: ["Novo Testamento"]), "Apocalipse")
        XCTAssertEqual(PassagePickerData.sectionTitle(of: index, in: testament, showing: index.books,
                                                      taken: ["Novo Testamento", "Apocalipse"]),
                       "Índice Bíblico-Pastoral")
        // Filtered to it alone, it is not the testament's.
        XCTAssertEqual(PassagePickerData.sectionTitle(of: index, in: testament, showing: index.books, taken: []),
                       "Índice Bíblico-Pastoral")
    }

    func testAToastOffersItsButtonOnlyWhileItIsOne() {
        let toast = ToastView()
        XCTAssertNil(toast.activeButton)
        toast.show("Copiado")
        XCTAssertNil(toast.activeButton)

        var tapped = false
        toast.show("Voltar para o Índice", symbol: "arrow.uturn.backward") { tapped = true }
        XCTAssertEqual(toast.activeButton?.message, "Voltar para o Índice")
        XCTAssertEqual(toast.activeButton?.symbol, "arrow.uturn.backward")

        toast.tapped()
        XCTAssertTrue(tapped)
        XCTAssertNil(toast.activeButton)
    }

    // At the largest text sizes "Voltar para o Índice" was truncated to one line.
    func testAToastButtonWrapsRatherThanTruncating() throws {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        let toast = ToastView()
        toast.translatesAutoresizingMaskIntoConstraints = false
        window.addSubview(toast)
        NSLayoutConstraint.activate([
            toast.widthAnchor.constraint(lessThanOrEqualToConstant: 180),
            toast.centerXAnchor.constraint(equalTo: window.centerXAnchor),
            toast.centerYAnchor.constraint(equalTo: window.centerYAnchor),
        ])
        window.isHidden = false
        toast.show("Voltar para o Índice Bíblico-Pastoral", symbol: "arrow.uturn.backward", onTap: {})
        window.layoutIfNeeded()

        let button = try XCTUnwrap(subviews(of: toast, UIButton.self).first { $0.configuration?.title == "Voltar para o Índice Bíblico-Pastoral" })
        let title = try XCTUnwrap(button.titleLabel)
        XCTAssertGreaterThan(title.bounds.height, title.font.lineHeight * 1.5)
    }

    func testTheNotesWayBackWrapsAtTheRoomItHas() {
        var config = UIButton.Configuration.plain()
        config.title = "Voltar para o Índice Bíblico-Pastoral"
        config.titleLineBreakMode = .byWordWrapping
        let button = UIButton(configuration: config)
        let line = FootnotesController.wayBackSize(button, room: 1000)
        let wrapped = FootnotesController.wayBackSize(button, room: 150)
        XCTAssertLessThanOrEqual(wrapped.width, 150)
        XCTAssertGreaterThan(wrapped.height, line.height * 1.5)
    }

    // Wrapped, a capsule's radius (half its height) put the lines' ends outside the glass.
    func testTheNotesWayBackIsACapsuleOnlyOnOneLine() {
        func capsule() -> UIButton {
            var config = UIButton.Configuration.plain()
            config.title = "Voltar para o Índice Bíblico-Pastoral"
            config.titleLineBreakMode = .byWordWrapping
            config.cornerStyle = .capsule
            return UIButton(configuration: config)
        }
        let line = capsule()
        FootnotesController.fitWayBack(line, room: 1000)
        XCTAssertEqual(line.configuration?.cornerStyle, .capsule)

        let wrapped = capsule()
        FootnotesController.fitWayBack(wrapped, room: 150)
        XCTAssertGreaterThan(wrapped.frame.height, 48)
        XCTAssertEqual(wrapped.configuration?.cornerStyle, .fixed)
        XCTAssertEqual(wrapped.configuration?.background.cornerRadius, 24)

        // At the sheet's foot it covered the last note: the inset grows with it.
        XCTAssertEqual(FootnotesController.notesBottomInset(wayBackHeight: line.frame.height), 88)
        XCTAssertGreaterThanOrEqual(FootnotesController.notesBottomInset(wayBackHeight: wrapped.frame.height),
                                    wrapped.frame.height + 12 + 28)
    }

    func testAToastClosedOffersNothing() {
        let toast = ToastView()
        toast.show("Voltar para o Índice", onTap: {})
        toast.dismissNow()
        XCTAssertNil(toast.activeButton)
    }

    private let wayBackSize = CGSize(width: 200, height: 44)
    private let screen = CGRect(x: 0, y: 0, width: 402, height: 874)
    private let phoneSafeArea = UIEdgeInsets(top: 62, left: 0, bottom: 34, right: 0)

    func testTheWayBackFloatsAboveAHalfHeightSheet() {
        let sheet = CGRect(x: 0, y: 430, width: 402, height: 444)
        let center = FootnotesController.wayBackCenter(sheet: sheet, size: wayBackSize,
                                                       container: screen, safeArea: phoneSafeArea)
        // Its lower edge clears the sheet's top.
        XCTAssertEqual(center.y + wayBackSize.height / 2, sheet.minY - 12)
        XCTAssertEqual(center.x, sheet.midX)
    }

    func testTheWayBackStaysAtTheFootOfASheetThatFillsTheScreen() {
        let sheet = CGRect(x: 0, y: 72, width: 402, height: 802)
        let center = FootnotesController.wayBackCenter(sheet: sheet, size: wayBackSize,
                                                       container: screen, safeArea: phoneSafeArea)
        XCTAssertEqual(center.y + wayBackSize.height / 2, screen.maxY - phoneSafeArea.bottom - 12)
    }

    func testTheWayBackStaysOnScreenWhenASheetRunsPastItsFoot() {
        let sheet = CGRect(x: 0, y: 72, width: 402, height: 1200)
        let center = FootnotesController.wayBackCenter(sheet: sheet, size: wayBackSize,
                                                       container: screen, safeArea: phoneSafeArea)
        XCTAssertLessThan(center.y + wayBackSize.height / 2, screen.maxY)
    }

    func testReadsNoBars() throws {
        XCTAssertEqual(try fixture("none"), ChromeState())
    }

    // MARK: Defaults and malformed input

    func testNothingSentIsAnEmptyInactiveState() {
        XCTAssertEqual(state([:]), ChromeState())
        XCTAssertEqual(ChromeState().themeMode, "system")
    }

    func testAnUnknownModeHidesTheBars() {
        XCTAssertEqual(state(["mode": "carousel"]).mode, .none)
    }

    // Spoken as shown, when no spoken form comes.
    func testThePassageIsSpokenAsShownByDefault() {
        XCTAssertEqual(state(["passageLabel": "Mt 5"]).passageAccessibilityLabel, "Mt 5")
        XCTAssertEqual(state(["passageLabel": "Mt 5", "passageAccessibilityLabel": "Mateus 5"]).passageAccessibilityLabel, "Mateus 5")
    }

    func testNullIsAbsent() {
        let state = state(["mode": "reader", "viewMode": NSNull(), "bookmarkColor": NSNull(), "buildVersion": NSNull(), "autoScroll": NSNull()])
        XCTAssertEqual(state.mode, .reader)
        XCTAssertNil(state.viewMode)
        XCTAssertNil(state.bookmarkColor)
        XCTAssertNil(state.buildVersion)
        XCTAssertNil(state.autoScroll)
    }

    func testValuesOfTheWrongTypeFallBackToTheDefaults() {
        let state = state([
            "mode": 3, "inert": "yes", "themeMode": false, "passageLabel": 1, "passageShortLabels": "Dt 3",
            "canGoNext": "yes", "viewMode": 5, "query": ["amor"], "autoScroll": "playing",
        ])
        XCTAssertEqual(state, ChromeState())
    }

    // At the page's end there's nothing to play; older web bundles don't say.
    func testAutoScrollCanPlayUnlessTheEndIsReached() {
        let atEnd = state(["autoScroll": ["playing": false, "speedLabel": "1", "canPlay": false]]).autoScroll
        XCTAssertEqual(atEnd?.canPlay, false)
        let older = state(["autoScroll": ["playing": false, "speedLabel": "1"]]).autoScroll
        XCTAssertEqual(older?.canPlay, true)
    }

    func testAutoScrollIsSpokenAsShownByDefault() throws {
        let autoScroll = try XCTUnwrap(state(["autoScroll": ["speedLabel": "2"]]).autoScroll)
        XCTAssertEqual(autoScroll.speedAccessibilityLabel, "2")
        XCTAssertFalse(autoScroll.playing)
        XCTAssertFalse(autoScroll.canSlower)
        XCTAssertFalse(autoScroll.canFaster)
    }

    // MARK: Picker and index bars

    // An image item's title is what VoiceOver reads (and the bar's overflow
    // menu shows): the index's filter is «Filtrar», not its symbol's name.
    func testTheIndexFilterButtonIsLabelled() {
        let item = ChromeViewController().filterItem
        XCTAssertEqual(item.title, "Filtrar")
        XCTAssertNotNil(item.image)
    }

    // In page view the arrows turn pages, and VoiceOver must say so.
    func testTheArrowsAreNamedForWhatTheyTurn() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        let chapters = ["Capítulo anterior", "Capítulo seguinte"]
        let pages = ["Página anterior", "Página seguinte"]
        // The same chapter open throughout, its view switched in place.
        for (viewMode, names) in [("paged", pages), ("scrolling", chapters), ("paged", pages), (nil, chapters)] {
            var options: [String: Any] = ["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true]
            options["viewMode"] = viewMode
            chrome.apply(state(options))
            XCTAssertEqual([chrome.previousItem.title, chrome.nextItem.title], names, viewMode ?? "no view mode")
        }
    }

    // MARK: Verse selection

    func testReadsTheSelectionTitleOrNone() {
        XCTAssertEqual(state(["mode": "reader", "selection": ["title": "3 versículos"]]).selectionTitle, "3 versículos")
        // VoiceOver says the reference in full, not "G n 1 1".
        let cited = state(["mode": "reader", "selection": ["title": "Gn 1,1", "label": "Génesis 1,1"]])
        XCTAssertEqual(cited.selectionTitle, "Gn 1,1")
        XCTAssertEqual(cited.selectionLabel, "Génesis 1,1")
        XCTAssertNil(state(["mode": "reader"]).selectionTitle)
        XCTAssertNil(state(["mode": "reader", "selection": NSNull()]).selectionTitle)
        XCTAssertNil(state(["mode": "reader", "selection": "3"]).selectionTitle)
    }

    private static let colors: [[String: String]] = [
        ["id": "yellow", "name": "Amarelo", "swatch": "#f2c200"], ["id": "blue", "name": "Azul", "swatch": "#3d8bfd"],
        ["id": "orange", "name": "Laranja", "swatch": "#f08c00"], ["id": "purple", "name": "Roxo", "swatch": "#9c6ade"],
    ]

    func testReadsTheSelectionColours() {
        let chosen = state(["mode": "reader", "selection": ["title": "1 versículo", "colors": Self.colors, "color": "blue"]])
        XCTAssertEqual(chosen.selectionColors.map(\.id), ["yellow", "blue", "orange", "purple"])
        XCTAssertEqual(chosen.selectionColors[0].name, "Amarelo")
        XCTAssertEqual(chosen.selectionColors[0].swatch, "#f2c200")
        XCTAssertEqual(chosen.selectionColor, "blue")
        let bare = state(["mode": "reader", "selection": ["title": "1 versículo", "colors": "x", "color": NSNull()]])
        XCTAssertEqual(bare.selectionColors, [])
        XCTAssertNil(bare.selectionColor)
    }

    func testSublinharComesFirstOfTheActionsWithItsMenu() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        chrome.configureReader(state(["mode": "reader", "selection": ["title": "1 versículo", "colors": Self.colors, "color": "blue"]]))
        let items = chrome.toolbar.items ?? []
        let at = { (item: UIBarButtonItem) in items.firstIndex(of: item) ?? -1 }
        XCTAssertFalse(items.contains(chrome.selectionDoneItem))
        XCTAssertLessThan(at(chrome.selectionHighlightItem), at(chrome.selectionNoteItem))
        XCTAssertLessThan(at(chrome.selectionNoteItem), at(chrome.selectionCopyItem))
        XCTAssertEqual(chrome.selectionHighlightItem.title, "Sublinhar")
        let menu = chrome.selectionHighlightItem.menu?.children.compactMap { $0 as? UIAction }
        XCTAssertEqual(menu?.map(\.title), ["Sem cor", "Amarelo", "Azul", "Laranja", "Roxo"])
        XCTAssertEqual(chrome.selectionHighlightItem.menu?.title, "1 versículo")
        XCTAssertEqual(menu?.map(\.state), [.off, .off, .on, .off, .off])
    }

    // On iPad the popover pointed at ⋯ in the top bar, not at the selection's
    // Partilhar that was tapped.
    func testTheShareSheetGrowsFromThePartilharTapped() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        let plugin = NativeChromePlugin()
        plugin.chrome = chrome

        plugin.send("selection-share")
        XCTAssertEqual(chrome.shareSource(for: chrome.shareTapped), chrome.selectionShareItem)
        // ⋯ keeps the chapter's Partilhar while verses are chosen.
        plugin.send("share")
        XCTAssertEqual(chrome.shareSource(for: chrome.shareTapped), chrome.moreItem)
        XCTAssertEqual(chrome.shareSource(for: nil), chrome.moreItem)
    }

    // The swap is animated: the passage button was still on screen as the tip
    // was asked for again, and it came back over the selection's bar.
    func testNoPassageHintWhileVersesAreChosen() {
        let chrome = chromeWithoutWebApp()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        window.rootViewController = chrome
        window.makeKeyAndVisible()
        chrome.apply(state(["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true]))
        chrome.view.layoutIfNeeded()
        chrome.showPassageHint()
        XCTAssertNotNil(chrome.passageHintView)

        chrome.apply(state(["mode": "reader", "passageLabel": "Mt 5", "selection": ["title": "1 versículo"]]))
        chrome.presentPassageHint()

        XCTAssertNil(chrome.passageHintView)
    }

    func testTheToolbarSwapsItsItemsWhileVersesAreChosen() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        let reader = state(["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true])
        let chosen = state(["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true,
                            "selection": ["title": "3 versículos"]])

        chrome.configureReader(chosen)
        let items = chrome.toolbar.items ?? []
        XCTAssertEqual(items.dropFirst().dropLast().filter { !chrome.selectionWordSpaces.contains($0) },
                       [chrome.selectionHighlightItem, chrome.selectionNoteItem,
                        chrome.selectionCopyItem, chrome.selectionShareItem])
        // The top bar has only ✕ and the reference, as in Photos' select mode.
        XCTAssertEqual(chrome.readerItem.leftBarButtonItems, [chrome.selectionDoneItem])
        XCTAssertEqual(chrome.readerItem.rightBarButtonItems ?? [], [])
        XCTAssertEqual(chrome.selectionNoteItem.title, "Nota")
        // The reference is in the top bar: below, a long one pushed Copiar and
        // Partilhar into a ⋯ menu.
        XCTAssertFalse(items.contains { $0.customView != nil })
        XCTAssertEqual(chrome.readerItem.titleView, chrome.selectionTitleLabel)
        XCTAssertFalse(items.contains(chrome.passageItem))
        XCTAssertEqual(chrome.selectionTitleLabel.text, "3 versículos")
        XCTAssertEqual(chrome.selectionDoneItem.title, "Cancelar seleção")
        XCTAssertEqual(chrome.selectionCopyItem.title, "Copiar")
        XCTAssertEqual(chrome.selectionShareItem.title, "Partilhar")

        chrome.configureReader(reader)
        let normal = chrome.toolbar.items ?? []
        XCTAssertNil(chrome.readerItem.titleView)
        XCTAssertEqual(chrome.readerItem.leftBarButtonItems, [chrome.moreItem, chrome.fontItem])
        XCTAssertEqual(chrome.readerItem.rightBarButtonItems?.contains(chrome.bookmarksItem), true)
        XCTAssertTrue(normal.contains(chrome.passageItem))
        XCTAssertFalse(normal.contains(chrome.selectionDoneItem))
    }

    // The bar reaches into a wider side inset (the open Duo's status bar on
    // the right): Sublinhar or Partilhar sat in it, past the safe area.
    func testTheSelectionKeepsItsButtonsOutOfAWiderSideInset() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        let chosen = state(["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true,
                            "selection": ["title": "1 versículo"]])

        chrome.toolbarLeadingInset = 30
        chrome.configureReader(chosen)
        XCTAssertEqual(chrome.toolbar.items?.first, chrome.leadingInsetSpace)
        XCTAssertEqual(chrome.leadingInsetSpace.width, 30)
        XCTAssertEqual(chrome.toolbar.items?.last, chrome.passageSpaces[1])

        chrome.toolbarLeadingInset = 0
        chrome.toolbarTrailingInset = 84
        chrome.configureReader(chosen)
        XCTAssertEqual(chrome.toolbar.items?.first, chrome.passageSpaces[0])
        XCTAssertEqual(chrome.toolbar.items?.last, chrome.trailingInsetSpace)
        XCTAssertEqual(chrome.trailingInsetSpace.width, 84)
    }

    // Highlighter and pencil read as two pencils: Sublinhar and Nota are words,
    // apart from each other and from Copiar and Partilhar's symbols (HIG, Toolbars).
    func testSublinharAndNotaAreWordsWhereTheyFit() {
        for width in [375.0, 390, 440, 834] {
            let chrome = selecting(width: width)
            let items = chrome.toolbar.items ?? []
            XCTAssertEqual(items, [chrome.passageSpaces[0], chrome.selectionHighlightItem, chrome.selectionWordSpaces[0],
                                   chrome.selectionNoteItem, chrome.selectionWordSpaces[1],
                                   chrome.selectionCopyItem, chrome.selectionShareItem, chrome.passageSpaces[1]], "\(width)")
            XCTAssertNil(chrome.selectionHighlightItem.image, "\(width)")
            XCTAssertNil(chrome.selectionNoteItem.image, "\(width)")
            XCTAssertNotNil(chrome.selectionCopyItem.image)
            XCTAssertNotNil(chrome.selectionShareItem.image)
            XCTAssertEqual(chrome.selectionHighlightItem.title, "Sublinhar")
            XCTAssertEqual(chrome.selectionNoteItem.title, "Nota")
            XCTAssertNotNil(chrome.selectionHighlightItem.menu)
        }
    }

    // Words are never cut short, nor sent to a ⋯ menu: without room, the
    // same items show their symbols again.
    func testWithoutRoomForTheWordsAllFourAreSymbols() {
        let chrome = selecting(width: 390)
        let note = chrome.selectionNoteItem
        chrome.toolbarTrailingInset = 100
        chrome.configureReader(selectionState)
        assertSymbols(chrome)
        XCTAssertFalse((chrome.toolbar.items ?? []).contains(chrome.selectionWordSpaces[0]))
        XCTAssertTrue((chrome.toolbar.items ?? []).contains(note))

        chrome.toolbarTrailingInset = 0
        chrome.configureReader(selectionState)
        XCTAssertNil(note.image)
    }

    func testATextSizeChangeFitsTheWordsAgain() {
        let chrome = selecting(width: 390)
        XCTAssertNil(chrome.selectionNoteItem.image)
        chrome.toolbarTrailingInset = 100
        NotificationCenter.default.post(name: UIContentSizeCategory.didChangeNotification, object: nil)
        assertSymbols(chrome)
    }

    // The Duo's vertical bar is a narrow column.
    func testTheVerticalBarKeepsTheSymbols() {
        let chrome = selecting(width: 390)
        XCTAssertNil(chrome.selectionNoteItem.image)
        chrome.usesVerticalBar = true
        chrome.configureReader(selectionState)
        assertSymbols(chrome)
        XCTAssertFalse((chrome.toolbarItems ?? []).contains(chrome.selectionWordSpaces[0]))
    }

    // A title in the Duo's vertical bar takes a strip over the text, which
    // laid the pages out anew as a verse was chosen.
    func testTheVerticalBarNamesTheVersesInThePassagePill() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        chrome.usesVerticalBar = true
        let reader = state(["mode": "reader", "passageLabel": "Marcos 6", "passageAccessibilityLabel": "Marcos 6",
                            "passageShortLabels": ["Mc 6"], "chapterNavigation": true])

        chrome.configureReader(state(["mode": "reader", "passageLabel": "Marcos 6", "passageShortLabels": ["Mc 6"],
                                      "selection": ["title": "Mc 6,40", "label": "Marcos 6, versículo 40"]]))

        XCTAssertNil(chrome.navigationItem.title)
        XCTAssertNil(chrome.navigationItem.titleView)
        XCTAssertEqual(chrome.passageButton.configuration?.title, "Mc 6,40")
        XCTAssertEqual(chrome.passageButton.accessibilityLabel, "Marcos 6, versículo 40")
        XCTAssertFalse(chrome.passageButton.isUserInteractionEnabled)

        chrome.configureReader(reader)

        XCTAssertEqual(chrome.passageButton.configuration?.title, "Marcos 6")
        XCTAssertEqual(chrome.passageButton.accessibilityLabel, "Marcos 6")
        XCTAssertTrue(chrome.passageButton.isUserInteractionEnabled)
    }

    private var selectionState: ChromeState {
        state(["mode": "reader", "passageLabel": "Mt 5", "chapterNavigation": true,
               "selection": ["title": "1 versículo"]])
    }

    private func selecting(width: CGFloat) -> ChromeViewController {
        let chrome = chromeWithoutWebApp()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: width, height: 844))
        window.rootViewController = chrome
        window.makeKeyAndVisible()
        chrome.view.layoutIfNeeded()
        chrome.apply(selectionState)
        chrome.view.layoutIfNeeded()
        addTeardownBlock { @MainActor in window.isHidden = true }
        return chrome
    }

    private func assertSymbols(_ chrome: ChromeViewController, line: UInt = #line) {
        for item in [chrome.selectionHighlightItem, chrome.selectionNoteItem,
                     chrome.selectionCopyItem, chrome.selectionShareItem] {
            XCTAssertNotNil(item.image, item.title ?? "", line: line)
        }
    }

    // MARK: Onboarding

    // A page naming a bar button shows that button, ringed, instead of its symbol.
    func testReadsTheButtonAnOnboardingPageNames() {
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "books", "title": "Escolher um livro", "intro": "…", "symbol": "book",
             "logo": false, "highlight": "passage", "features": []],
            ["id": "welcome", "title": "Bem-vindo", "intro": "…", "symbol": "book",
             "logo": true, "features": []],
        ]]))
        XCTAssertEqual(steps.map(\.highlight), ["passage", nil])
    }

    // The copy is decoration: VoiceOver skips it and taps don't reach it.
    // The ring goes round the item in the toolbar's middle, not the bar.
    func testRingsTheButtonInTheMiddleOfItsBar() {
        let bar = UIToolbar()
        bar.items = [.flexibleSpace(), UIBarButtonItem(image: UIImage(systemName: "magnifyingglass")), .flexibleSpace()]
        let ringed = RingedBarButton(bar)
        // The bar lays its item out only in a window.
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        window.addSubview(ringed)
        window.isHidden = false
        ringed.frame = CGRect(x: 0, y: 0, width: 402, height: 120)
        ringed.layoutIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        ringed.layoutIfNeeded()
        XCTAssertTrue(ringed.accessibilityElementsHidden)
        XCTAssertFalse(ringed.isUserInteractionEnabled)
        let button = ringed.buttonFrame
        XCTAssertLessThan(button.width, 120)
        XCTAssertEqual(button.midX, 201, accuracy: 2)
    }

    // On the iPhone Duo a turn left the ring round the whole bar, a capsule
    // the screen's width: the bar (SwiftUI-hosted) lays its item out for the
    // new width after the ring's own layout, with the item still at the old
    // middle. A bar that does the same, a turn of the run loop late:
    final class LateBar: UIView {
        let item = UIView()
        let itemWidth: CGFloat
        init(itemWidth: CGFloat = 48) {
            self.itemWidth = itemWidth
            super.init(frame: .zero)
            addSubview(item)
        }
        required init?(coder: NSCoder) { fatalError() }
        override func layoutSubviews() {
            super.layoutSubviews()
            let width = bounds.width
            DispatchQueue.main.async { [self] in
                item.frame = CGRect(x: (width - itemWidth) / 2, y: 0, width: itemWidth, height: 48)
            }
        }
    }

    func testRingsTheButtonOnceTheBarHasLaidItOutAfterATurn() {
        let bar = LateBar()
        let ringed = RingedBarButton(bar)
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 678, height: 678))
        window.addSubview(ringed)
        window.isHidden = false
        for width in [CGFloat(454), 530] {
            ringed.frame = CGRect(x: 0, y: 0, width: width, height: 88)
            ringed.layoutIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        }

        func rings() -> [CGRect] { ringed.subviews.filter { $0 !== bar }.map(\.frame) }
        // A slow machine may take longer over the late layout than the wait above.
        let deadline = Date().addingTimeInterval(10)
        while rings().contains(where: { $0.width > 61 }), Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        XCTAssertFalse(rings().isEmpty)
        for ring in rings() {
            XCTAssertEqual(ring.width, 60, accuracy: 1, "the ring went round the bar")
            XCTAssertEqual(ring.midX, 265, accuracy: 1)
        }
    }

    // On iPad the passage's glass is wider than half the bar: still the glass,
    // not the label inside it.
    func testRingsAPassageWiderThanHalfTheBar() {
        let label = UIButton(configuration: .plain())
        label.configuration?.title = "Sobre a Bíblia dos Capuchinhos"
        let bar = UIToolbar()
        bar.items = [.flexibleSpace(), UIBarButtonItem(customView: label), .flexibleSpace()]
        let ringed = RingedBarButton(bar)
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 874))
        window.addSubview(ringed)
        window.isHidden = false
        ringed.frame = CGRect(x: 0, y: 0, width: 400, height: 120)
        ringed.layoutIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        ringed.layoutIfNeeded()
        let glass = ringed.buttonFrame
        let text = label.convert(label.bounds, to: ringed)
        XCTAssertGreaterThan(glass.width, 200)
        XCTAssertTrue(glass.contains(text))
        XCTAssertGreaterThan(glass.width, text.width)
    }

    // MARK: The passage picker

    // The system's Back drew «Livros» a second time once the push had settled
    // (iOS 27): the label blinked out and faded back in. The chapters have their
    // own, drawn once, and the swipe back still works.
    func testThePickersChaptersHaveTheirOwnBackToTheBooks() throws {
        let data = PassagePickerData(call([
            "currentBookId": "gn", "currentChapter": 1,
            "sections": [["title": "Antigo Testamento", "groups": [["books": [[
                "id": "gn", "label": "Génesis", "name": "Livro do Génesis", "abbreviation": "Gn",
                "chapters": [["number": 1, "label": "1"], ["number": 2, "label": "2"]],
            ]]]]]],
        ]))
        let picker = PassagePickerController(data: data, onSelect: { _, _ in })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        window.rootViewController = picker
        window.isHidden = false
        picker.loadViewIfNeeded()

        let chapters = try XCTUnwrap(picker.topViewController)
        chapters.loadViewIfNeeded()
        XCTAssertEqual(picker.viewControllers.count, 2)
        XCTAssertTrue(chapters.navigationItem.hidesBackButton)
        let back = try XCTUnwrap(chapters.navigationItem.leftBarButtonItem?.customView as? UIButton)
        XCTAssertEqual(back.configuration?.title, "Livros")
        let swipe = try XCTUnwrap(picker.interactivePopGestureRecognizer)
        XCTAssertTrue(swipe.delegate === picker)

        back.sendActions(for: .primaryActionTriggered)
        // Polled: on a busy machine the pop outlasts any fixed wait.
        let deadline = Date().addingTimeInterval(10)
        while picker.viewControllers.count > 1, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        XCTAssertEqual(picker.viewControllers.count, 1)
        // Nothing to go back to from the books.
        XCTAssertFalse(picker.gestureRecognizerShouldBegin(swipe))
    }

    // Nor while a book's chapters are still sliding in: a pop begun over the
    // running push can break the stack.
    func testThePickersSwipeBackWaitsForAPushToEnd() throws {
        // On a book with no chapters, the picker opens on the books alone.
        let data = PassagePickerData(call([
            "currentBookId": "x", "currentChapter": 0,
            "sections": [["title": "Antigo Testamento", "groups": [["books": [[
                "id": "gn", "label": "Génesis", "name": "Livro do Génesis", "abbreviation": "Gn",
                "chapters": [["number": 1, "label": "1"]],
            ]]]]]],
        ]))
        let picker = PassagePickerController(data: data, onSelect: { _, _ in })
        // In the host's scene, so the push really animates.
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = picker
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        // On screen before the push, or it doesn't animate: a slow CI runner
        // pushed before then, with no transition to wait for.
        let shown = Date().addingTimeInterval(5)
        while picker.view.window == nil || picker.topViewController?.view.window == nil,
              Date() < shown {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        let swipe = RightwardPan()

        // Asked at once: a fixed wait could outlast a fast push, or a slow
        // runner's start.
        picker.pushViewController(UIViewController(), animated: true)
        XCTAssertEqual(picker.viewControllers.count, 2)
        XCTAssertNotNil(picker.transitionCoordinator)
        XCTAssertFalse(picker.gestureRecognizerShouldBegin(swipe))

        // Polled, not a fixed wait: a slow CI runner was still mid-push at 5 s.
        let deadline = Date().addingTimeInterval(30)
        while picker.transitionCoordinator != nil, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        XCTAssertNil(picker.transitionCoordinator)
        XCTAssertTrue(picker.gestureRecognizerShouldBegin(swipe))
    }

    /// A drag to the right, as the swipe back would see it.
    private final class RightwardPan: UIPanGestureRecognizer {
        override func velocity(in view: UIView?) -> CGPoint { CGPoint(x: 500, y: 0) }
    }

    // MARK: The sheets

    private func subviews<T: UIView>(of view: UIView, _ type: T.Type) -> [T] {
        ((view as? T).map { [$0] } ?? []) + view.subviews.flatMap { subviews(of: $0, type) }
    }

    // The notes stayed justified, with rivers on a phone, beside the reader's
    // ragged-right verses: they are set as the reader's text is now.
    func testSetsTheNotesAsTheReadersText() throws {
        func style(_ options: [String: Any]) throws -> NSParagraphStyle {
            var payload: [String: Any] = [
                "title": "João 3,16",
                "notes": [["reference": "16.", "parts": [["text": "Ver Gn 22,1-14."]]]],
            ]
            payload.merge(options) { $1 }
            let sheet = FootnotesController(state: FootnotesSheetState(call(payload)), onLink: { _ in }, onClose: {})
            sheet.loadViewIfNeeded()
            let text = try XCTUnwrap(subviews(of: sheet.view, UITextView.self).first)
            let style = text.attributedText.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle
            return try XCTUnwrap(style)
        }
        func alignment(_ options: [String: Any]) throws -> NSTextAlignment { try style(options).alignment }
        XCTAssertEqual(try alignment(["raggedText": true]), .natural)
        XCTAssertEqual(try alignment(["raggedText": false, "fontScale": 2.2]), .justified)
        // A web app that doesn't say: by the size, as before.
        XCTAssertEqual(try alignment([:]), .justified)
        XCTAssertEqual(try alignment(["fontScale": 2.2]), .natural)
        // Hyphenated as the reader's text: a ragged default still is, the
        // reader's own ragged choice isn't, and so is a web app that doesn't say.
        XCTAssertGreaterThan(try style(["raggedText": true, "hyphenate": true]).hyphenationFactor, 0)
        XCTAssertEqual(try style(["raggedText": true, "hyphenate": false]).hyphenationFactor, 0)
        XCTAssertGreaterThan(try style(["fontScale": 2.2]).hyphenationFactor, 0)
    }

    // The reader's typeface and spacing reach the notes; a web app that
    // doesn't say leaves them as before.
    func testSetsTheNotesInTheReadersTypefaceAndSpacing() throws {
        func attributes(_ options: [String: Any], at index: Int = 5) -> [NSAttributedString.Key: Any] {
            let notes = [["reference": "16.", "parts": [["text": "Ver Gn 22,1-14."]]]]
            let state = FootnotesSheetState(call(["title": "João 3,16", "notes": notes].merging(options) { $1 }))
            return state.attributedText.attributes(at: index, effectiveRange: nil)
        }
        func spacing(_ attributes: [NSAttributedString.Key: Any]) throws -> CGFloat {
            try XCTUnwrap(attributes[.paragraphStyle] as? NSParagraphStyle).lineSpacing
        }
        let before = attributes([:])
        let styled = attributes(["readingFont": "atkinson", "leading": 1.3, "tracking": 0.08])
        XCTAssertEqual(before[.tracking] as? CGFloat, 0)
        XCTAssertGreaterThan(try XCTUnwrap(styled[.tracking] as? CGFloat), 0)
        XCTAssertGreaterThan(try spacing(styled), try spacing(before))
        // Between words too: the space after «Ver».
        let space = attributes(["tracking": 0.08], at: 8)
        XCTAssertGreaterThan(try XCTUnwrap(space[.tracking] as? CGFloat), try XCTUnwrap(styled[.tracking] as? CGFloat) * 4)
        XCTAssertNotEqual((styled[.font] as? UIFont)?.familyName, (before[.font] as? UIFont)?.familyName)
        XCTAssertEqual((attributes(["readingFont": "literata"])[.font] as? UIFont)?.familyName,
                       (before[.font] as? UIFont)?.familyName)
    }

    // Spaced with a kern, the notes lost the font's own kerning at the normal
    // spacing: a kern of 0 turns it off.
    func testKeepsTheFontsKerningInTheNotes() throws {
        let text = "ToTaVaTeAVAToVe"
        for font in ["literata", "atkinson"] {
            func notes(_ tracking: Double) -> NSAttributedString {
                let notes = [["reference": "", "parts": [["text": text]]]]
                let all = FootnotesSheetState(call(["title": "", "notes": notes, "readingFont": font, "tracking": tracking]))
                    .attributedText
                return all.attributedSubstring(from: (all.string as NSString).range(of: text))
            }
            let face = try XCTUnwrap(notes(0).attribute(.font, at: 0, effectiveRange: nil) as? UIFont)
            let kerned = NSAttributedString(string: text, attributes: [.font: face]).size().width
            XCTAssertEqual(notes(0).size().width, kerned, accuracy: 0.1)
            XCTAssertEqual(notes(0.08).size().width, kerned + CGFloat(text.count) * face.pointSize * 0.08, accuracy: 0.5)
        }
    }

    // The menu marks the typeface and spacing in use, and sends the one tapped.
    func testOffersTheTypefaceAndSpacing() throws {
        func choices(_ menu: UIMenu) -> [UIAction] {
            menu.children.flatMap { ($0 as? UIMenu).map(choices) ?? [$0 as? UIAction].compactMap { $0 } }
        }
        let menu = ReaderMenu.font(state(["mode": "reader", "readingFont": "atkinson", "textSpacing": "wider"])) { _ in }
        let marked = choices(menu).filter { $0.state == .on }.map(\.title)
        XCTAssertEqual(marked, ["Atkinson", "Muito amplo", "Automático"])
        // Rows throughout: no menu within the menu.
        XCTAssertTrue(menu.children.allSatisfy { ($0 as? UIMenu)?.options.contains(.displayInline) == true })
        XCTAssertTrue(menu.children.allSatisfy { ($0 as? UIMenu)?.children.allSatisfy { $0 is UIAction } == true })
        XCTAssertFalse(choices(ReaderMenu.font(state(["mode": "reader"])) { _ in }).contains { $0.title == "Atkinson" })
    }

    // Found by name in the web build: a renamed file would leave the plain icon.
    func testPreviewsEachTypeface() throws {
        try XCTSkipIf(Bundle.main.url(forResource: "public/media", withExtension: nil) == nil, "No web build in the app")
        XCTAssertEqual(Set(ReaderMenu.fontPreviews.keys), ["literata", "atkinson", "opendyslexic"])
    }

    // A wide item («Génesis 1», 160 pt) still covered the new middle where
    // the bar had left it: taken as laid out, the ring stayed 38 pt off.
    func testRingsAWideButtonWhereTheBarMovesItAfterATurn() {
        let bar = LateBar(itemWidth: 160)
        let ringed = RingedBarButton(bar)
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 678, height: 678))
        window.addSubview(ringed)
        window.isHidden = false
        for width in [CGFloat(454), 530] {
            ringed.frame = CGRect(x: 0, y: 0, width: width, height: 88)
            ringed.layoutIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        }

        let rings = ringed.subviews.filter { $0 !== bar }.map(\.frame)
        XCTAssertFalse(rings.isEmpty)
        for ring in rings {
            XCTAssertEqual(ring.midX, 265, accuracy: 1, "the ring stayed where the item was")
        }
    }

    // The folded iPhone Duo turned sideways puts Close down the left side,
    // inside the sheet's safe area: it covered the note's «16.» and «Ver».
    func testFootnotesStayClearOfASideSafeArea() throws {
        let state = FootnotesSheetState(call([
            "title": "João 3,16",
            "notes": [["reference": "16.", "parts": [["text": "Ver Gn 22,1-14."]]]],
        ]))
        let sheet = FootnotesController(state: state, onLink: { _ in }, onClose: {})
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 678, height: 466))
        window.rootViewController = sheet
        window.isHidden = false
        sheet.additionalSafeAreaInsets = UIEdgeInsets(top: 0, left: 84, bottom: 0, right: 0)
        sheet.view.layoutIfNeeded()

        let text = try XCTUnwrap(subviews(of: sheet.view, UITextView.self).first)
        XCTAssertGreaterThanOrEqual(text.convert(text.bounds, to: sheet.view).minX, 84 - 0.5)
    }

    // On the folded iPhone Duo the status bar and Close run down the right
    // side, inside the safe area: the ringed copy and the intro ran under them.
    func testOnboardingPagesStayClearOfASideSafeArea() throws {
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "welcome", "title": "Bem-vindo", "intro": "…", "symbol": "book",
             "logo": false, "features": []],
        ]]))
        let sheet = OnboardingController(steps: steps, onFinish: { _, _ in })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 466, height: 678))
        window.rootViewController = sheet
        window.isHidden = false
        sheet.additionalSafeAreaInsets = UIEdgeInsets(top: 0, left: 0, bottom: 0, right: 84)
        sheet.view.layoutIfNeeded()

        let pager = try XCTUnwrap(subviews(of: sheet.view, UIScrollView.self).first { $0.isPagingEnabled })
        let frame = pager.convert(pager.bounds, to: sheet.view)
        XCTAssertLessThanOrEqual(frame.maxX, 466 - 84 + 0.5)
    }

    // At the largest text size a title's word was broken without a hyphen
    // ("Escolh/er"), and "Começar a ler", wrapped, sat to the left.
    @available(iOS 17.0, *)
    func testOnboardingAtTheLargestTextSize() throws {
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "passage", "title": "Escolher um livro", "intro": "…", "symbol": "book",
             "logo": false, "features": []],
        ]]))
        let sheet = OnboardingController(steps: steps, onFinish: { _, _ in })
        sheet.traitOverrides.preferredContentSizeCategory = .accessibilityExtraExtraExtraLarge
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        window.rootViewController = sheet
        window.isHidden = false
        sheet.view.layoutIfNeeded()

        let title = try XCTUnwrap(subviews(of: sheet.view, UILabel.self).first { $0.accessibilityTraits.contains(.header) })
        XCTAssertEqual(title.text, "Escolher um livro")
        let paragraph = try XCTUnwrap(title.attributedText?.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle)
        XCTAssertGreaterThan(paragraph.hyphenationFactor, 0)
        XCTAssertEqual(paragraph.alignment, .center)

        let start = try XCTUnwrap(subviews(of: sheet.view, UIButton.self).first { $0.configuration?.title == "Começar a ler" })
        let label = try XCTUnwrap(start.titleLabel?.attributedText)
        let alignment = (label.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle)?.alignment
        XCTAssertEqual(alignment, .center)
    }

    @available(iOS 16.0, *)
    func testRemovingARibbonEndsEditing() throws {
        let ribbons: [[String: Any]] = [
            ["color": "red", "name": "Vermelho", "label": "Mt 5", "current": false],
            ["color": "blue", "name": "Azul", "label": "Mt 6", "current": false],
        ]
        var sent: [String] = []
        let sheet = BookmarksController(
            state: BookmarksSheetState(call(["currentLabel": "Mateus 7", "ribbons": ribbons])),
            send: { action, color in sent.append("\(action) \(color)") }, onClose: {})
        sheet.loadViewIfNeeded()
        let removable = { [self] in subviews(of: sheet.view, UIButton.self).filter { $0.accessibilityHint == "Retira o marcador" } }

        sheet.navigationItem.leftBarButtonItem?.primaryAction?.performWithSender(nil, target: nil)
        XCTAssertEqual(removable().count, 2)
        removable()[0].sendActions(for: .primaryActionTriggered)

        XCTAssertEqual(sent, ["bookmark-remove red"])
        XCTAssertEqual(removable().count, 0)
        XCTAssertEqual(sheet.navigationItem.leftBarButtonItem?.title, "Editar")
    }

    @available(iOS 16.0, *)
    func testReportGivesUpOnlyOnTheSendStillWaiting() throws {
        let topics: [[String: Any]] = [["value": "typo", "label": "Erro"]]
        let report = ReportController(
            state: ReportSheetState(call(["topics": topics, "maxLength": 500])), onSubmit: { _, _ in }, onClose: {})
        report.sendTimeout = 0.2
        report.loadViewIfNeeded()
        report.tableView(report.tableView, didSelectRowAt: IndexPath(row: 0, section: 0))
        let cell = report.tableView(report.tableView, cellForRowAt: IndexPath(row: 0, section: 1))
        try XCTUnwrap(subviews(of: cell.contentView, UITextView.self).first).text = "Falta uma palavra"
        let send = try XCTUnwrap(report.navigationItem.rightBarButtonItem)
        let waiting = { report.navigationItem.leftBarButtonItem?.isEnabled == false }
        let wait = { RunLoop.main.run(until: Date().addingTimeInterval($0)) }

        send.primaryAction?.performWithSender(nil, target: nil)
        XCTAssertTrue(waiting())
        report.finish(sent: false, message: "")
        XCTAssertFalse(waiting())

        // No timing window to hit on a slow runner: this send's limit is far
        // off, so only the first send's timer could end it.
        report.sendTimeout = 600
        send.primaryAction?.performWithSender(nil, target: nil)
        wait(1)
        XCTAssertTrue(waiting())
        report.finish(sent: false, message: "")

        report.sendTimeout = 0.2
        send.primaryAction?.performWithSender(nil, target: nil)
        let deadline = Date().addingTimeInterval(20)
        while waiting() && Date() < deadline { wait(0.05) }
        XCTAssertFalse(waiting())
    }

    // MARK: The text selection's menu items

    func testTextSelectionMenu() {
        XCTAssertTrue(TextSelectionMenu.items(verses: 0).isEmpty)
        XCTAssertEqual(TextSelectionMenu.items(verses: 1).map(\.title), ["Sublinhar versículo", "Nota"])
        XCTAssertEqual(TextSelectionMenu.items(verses: 3).map(\.title), ["Sublinhar versículos", "Nota"])
        XCTAssertEqual(TextSelectionMenu.items(verses: 3).map(\.action), ["text-highlight", "text-note"])
    }
}

/// The book picker's filter.
final class PassagePickerFilterTests: XCTestCase {
    private func book(_ id: String, _ name: String, _ abbreviation: String) -> PassagePickerData.Book {
        PassagePickerData.Book(id: id, label: name, name: name, abbreviation: abbreviation, chapters: [])
    }

    private let history = PassagePickerData.Group(title: "Livros Históricos", books: [])

    private func finds(_ query: String, _ book: PassagePickerData.Book) -> Bool {
        PassagePickerData.filter(query, matches: book, in: history)
    }

    // "Est" is in "Testamento": every book of both testaments answered to it, and
    // Ester was lost among them. The testament's name is not searched at all.
    func testTheTestamentsNameIsNotSearched() {
        let rute = book("rt", "Rute", "Rt")
        XCTAssertTrue(finds("est", book("est", "Ester", "Est")))
        for query in ["est", "test", "tament", "antigo"] {
            XCTAssertFalse(finds(query, rute), query)
        }
    }

    func testAGroupsNameFindsItsBooksByTheBeginningOfAWord() {
        let rute = book("rt", "Rute", "Rt")
        XCTAssertTrue(finds("hist", rute))
        XCTAssertTrue(finds("livros hist", rute))
        XCTAssertTrue(finds("HISTÓR", rute))
        XCTAssertFalse(finds("stóricos", rute))
        XCTAssertTrue(finds("", rute))
    }

    func testABookIsFoundWhereverItsOwnNameMatches() {
        XCTAssertTrue(finds("ute", book("rt", "Rute", "Rt")))
        XCTAssertTrue(finds("genesis", book("gn", "Génesis", "Gn")))
    }
}

final class NoteTests: XCTestCase {
    private func call(_ options: [String: Any]) -> CAPPluginCall {
        CAPPluginCall(
            callbackId: "1", methodName: "showNote",
            options: JSTypes.coerceDictionaryToJSObject(options) ?? [:], success: { _, _ in }, error: { _ in })!
    }

    
    func testReadsTheNoteSheetState() {
        let note = NoteSheetState(CAPPluginCall(
            callbackId: "1", methodName: "showNote",
            options: JSTypes.coerceDictionaryToJSObject([
                "title": "Mateus 5,3-4", "text": "olá", "placeholder": "Escreva…", "footnote": "Só aqui.", "canDelete": true,
            ]) ?? [:], success: { _, _ in }, error: { _ in })!)
        XCTAssertEqual(note.title, "Mateus 5,3-4")
        XCTAssertEqual(note.text, "olá")
        XCTAssertEqual(note.placeholder, "Escreva…")
        XCTAssertEqual(note.footnote, "Só aqui.")
        XCTAssertTrue(note.canDelete)
    }

    func testTheMenuOffersAsMinhasNotas() {
        var sent: [String] = []
        let menu = ReaderMenu.make(ChromeState(call(["mode": "reader"])), send: { sent.append($0) })
        let actions = menu.children.compactMap { $0 as? UIMenu }.flatMap(\.children).compactMap { $0 as? UIAction }
        let notes = actions.first { $0.title == "As minhas notas" }
        XCTAssertNotNil(notes)
        if #available(iOS 16.0, *) { notes?.performWithSender(nil, target: nil) }
        XCTAssertEqual(sent, ["my-notes"])
    }

    func testTheNoteSheetSendsItsTextAndClosesOnce() {
        var input: [String] = []
        var closed: [String] = []
        var deleted = 0
        let note = NoteController(
            state: NoteSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNote",
                options: ["title": "Mt 5,3", "text": "a", "canDelete": true], success: { _, _ in }, error: { _ in })!),
            onInput: { input.append($0) }, onDelete: { deleted += 1 }, onClose: { closed.append($0) })
        note.loadViewIfNeeded()
        XCTAssertEqual(note.text, "a")
        XCTAssertEqual(note.numberOfSections(in: note.tableView), 2)
        XCTAssertNil(note.tableView(note.tableView, titleForHeaderInSection: 0))
        XCTAssertEqual(note.minimumFieldHeight, 140)
        XCTAssertEqual(note.navigationItem.rightBarButtonItem?.accessibilityLabel, "Fechar")
        let field = note.tableView(note.tableView, cellForRowAt: IndexPath(row: 0, section: 0)).contentView.subviews.compactMap { $0 as? UITextView }.first
        field?.text = "ab"
        field.map(note.textViewDidChange)
        note.finish()
        note.finish()
        XCTAssertEqual(input, ["ab"])
        XCTAssertEqual(closed, ["ab"])
        XCTAssertEqual(deleted, 0)
    }
}

final class SharedFileTests: XCTestCase {
    func testWritesTheTextUnderTheName() throws {
        let url = try SharedFile.write(name: "biblia-notas-2026-12-15.json", text: "{\"a\": \"ç\"}")
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        XCTAssertEqual(url.lastPathComponent, "biblia-notas-2026-12-15.json")
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), "{\"a\": \"ç\"}")
    }

    func testRefusesBadNames() {
        for name in ["", "a/b.json", "a\\b.json", "..", "../x.json"] {
            XCTAssertThrowsError(try SharedFile.write(name: name, text: "x"), name)
        }
    }
}

final class MarksCloudTests: XCTestCase {
    final class MemoryStore: MarksStore {
        var values: [String: Data] = [:]
        var writes: [String] = []
        func data(forKey key: String) -> Data? { values[key] }
        func set(_ data: Data, forKey key: String) { values[key] = data; writes.append(key) }
        func removeObject(forKey key: String) { values[key] = nil }
        var keys: [String] { Array(values.keys) }
        func synchronize() {}
    }

    private var store = MemoryStore()
    private var sent: [(String, [String: Any])] = []
    private lazy var cloud = MarksCloud(store: store) { self.sent.append(($0, $1)) }

    private func mark(_ book: String, _ verse: Int) -> [String: Any] {
        ["bookId": book, "chapter": 1, "verse": verse, "color": "yellow"]
    }

    private func stored(_ book: String, _ verse: Int) -> Data {
        try! JSONSerialization.data(withJSONObject: [mark(book, verse)], options: [.sortedKeys])
    }

    func testFirstSyncOnlyReadsAndSendsTheStoredMarks() {
        store.values["marks.lc"] = stored("lc", 9)
        store.values["marks.bad"] = Data("{nope".utf8)
        cloud.sync([])
        XCTAssertEqual(Set(store.values.keys), ["marks.lc", "marks.bad"])
        XCTAssertTrue(store.writes.isEmpty)
        XCTAssertEqual(sent.map(\.0), ["marks-cloud"])
        XCTAssertEqual((sent[0].1["marks"] as? [[String: Any]])?.compactMap { $0["bookId"] as? String }, ["lc"])
    }

    func testLaterSyncShardsByBookAndNeverRemovesAKey() {
        store.values["other"] = Data("x".utf8)
        cloud.sync([])
        cloud.sync([mark("mt", 1), mark("mt", 2), mark("jo", 3)])
        XCTAssertEqual(Set(store.values.keys), ["marks.mt", "marks.jo", "other"])
        cloud.sync([mark("jo", 3)])
        XCTAssertEqual(Set(store.values.keys), ["marks.mt", "marks.jo", "other"])
        XCTAssertEqual(cloud.all().count, 3)
    }

    func testStoreRecordThePageDidNotSendSurvivesUntouched() {
        var theirs = mark("mt", 2)
        theirs["futureField"] = ["a": 1]
        store.values["marks.mt"] = try! JSONSerialization.data(withJSONObject: [mark("mt", 1), theirs], options: [.sortedKeys])
        cloud.sync([])
        var changed = mark("mt", 1)
        changed["color"] = "green"
        cloud.sync([changed])
        let list = try! JSONSerialization.jsonObject(with: store.values["marks.mt"]!) as! [[String: Any]]
        XCTAssertEqual(list.count, 2)
        XCTAssertEqual(list[0]["color"] as? String, "green")
        XCTAssertEqual(list[1]["verse"] as? Int, 2)
        XCTAssertEqual((list[1]["futureField"] as? [String: Int]), ["a": 1])
    }

    func testBookThePageSentNothingForKeepsItsKey() {
        store.values["marks.lc"] = stored("lc", 9)
        cloud.sync([])
        cloud.sync([mark("mt", 1)])
        XCTAssertEqual(store.values["marks.lc"], stored("lc", 9))
    }

    func testKeyHoldingNonArrayJSONIsLeftAlone() {
        let odd = Data("{\"a\":1}".utf8)
        store.values["marks.mt"] = odd
        cloud.sync([])
        store.writes = []
        cloud.sync([mark("mt", 1)])
        XCTAssertEqual(store.values["marks.mt"], odd)
        XCTAssertTrue(store.writes.isEmpty)
    }

    func testFirstFlagMidRunWritesNothingAndSendsTheStore() {
        store.values["marks.lc"] = stored("lc", 9)
        cloud.sync([])
        sent = []
        cloud.sync([mark("mt", 1)], first: true)
        XCTAssertTrue(store.writes.isEmpty)
        XCTAssertNil(store.values["marks.mt"])
        XCTAssertEqual(sent.map(\.0), ["marks-cloud"])
    }

    func testUnchangedKeysAreNotRewritten() {
        cloud.sync([])
        cloud.sync([mark("mt", 1), mark("jo", 3)])
        store.writes = []
        cloud.sync([mark("mt", 1), mark("jo", 4)])
        XCTAssertEqual(store.writes, ["marks.jo"])
    }

    func testKeyChangedAfterTheLastReadIsNeitherWrittenNorRemoved() {
        store.values["marks.mt"] = stored("mt", 1)
        store.values["marks.jo"] = stored("jo", 1)
        cloud.sync([])
        sent = []
        let theirs = stored("mt", 2)
        store.values["marks.mt"] = theirs
        store.values["marks.lc"] = stored("lc", 1) // created elsewhere, never read
        cloud.sync([mark("mt", 1), mark("mt", 5)]) // jo is gone locally
        XCTAssertEqual(store.values["marks.mt"], theirs)
        XCTAssertNotNil(store.values["marks.lc"])
        XCTAssertNotNil(store.values["marks.jo"])
        XCTAssertEqual(sent.map(\.0), ["marks-cloud"])
        let ids = (sent[0].1["marks"] as? [[String: Any]])?.compactMap { $0["verse"] as? Int }
        XCTAssertEqual(ids, [1, 1, 2]) // jo (kept), mt 1 and 2
        // The read refreshed the baseline, so the merged push now goes through.
        store.writes = []
        cloud.sync([mark("mt", 1), mark("mt", 2), mark("lc", 1)])
        XCTAssertEqual(store.writes.sorted(), ["marks.mt"])
    }

    // Read, so the baseline matches, but not merged by the page yet.
    func testAnOlderCopyNeverGoesOverANewerOne() throws {
        func record(_ colour: Int, _ note: Int) -> [String: Any] {
            var record = mark("mt", 1)
            record["updated"] = colour
            record["note"] = ["text": "n", "updated": note]
            return record
        }
        let theirs = try JSONSerialization.data(withJSONObject: [record(20, 20)], options: [.sortedKeys])
        store.values["marks.mt"] = theirs
        cloud.sync([])
        for older in [record(10, 20), record(20, 10)] {
            sent = []
            cloud.sync([older])
            XCTAssertEqual(store.values["marks.mt"], theirs)
            XCTAssertEqual(sent.map(\.0), ["marks-cloud"])
        }
        cloud.sync([record(30, 20)])
        XCTAssertNotEqual(store.values["marks.mt"], theirs)
    }

    func testARecordDatedFarAheadDoesNotBlockAChange() throws {
        var theirs = mark("mt", 1)
        theirs["updated"] = (Date().timeIntervalSince1970 + 3 * 86_400) * 1000
        var changed = mark("mt", 1)
        changed["updated"] = Date().timeIntervalSince1970 * 1000
        store.values["marks.mt"] = try JSONSerialization.data(withJSONObject: [theirs], options: [.sortedKeys])
        cloud.sync([])
        cloud.sync([changed])
        let list = try JSONSerialization.jsonObject(with: store.values["marks.mt"]!) as! [[String: Any]]
        XCTAssertEqual(list[0]["updated"] as? Double, changed["updated"] as? Double)
    }

    func testReadsBackAllMarksSkippingACorruptKey() {
        store.values["marks.lc"] = stored("lc", 9)
        store.values["marks.mt"] = stored("mt", 1)
        store.values["marks.bad"] = Data("{nope".utf8)
        XCTAssertEqual(cloud.all().compactMap { $0["bookId"] as? String }, ["lc", "mt"])
    }

    func testOversizedBookIsNotWrittenAndSignalsFull() {
        var big = mark("mt", 1)
        big["note"] = ["text": String(repeating: "a", count: MarksCloud.maxValueBytes)]
        cloud.sync([])
        sent = []
        cloud.sync([big, mark("jo", 1)])
        XCTAssertNil(store.values["marks.mt"])
        XCTAssertNotNil(store.values["marks.jo"])
        XCTAssertTrue(sent.map(\.0).contains("marks-cloud-full"))
    }

    func testExternalChangeWaitsForTheFirstSync() {
        cloud.externalChange(reason: NSUbiquitousKeyValueStoreServerChange)
        XCTAssertTrue(sent.isEmpty)
        cloud.sync([])
        sent = []
        cloud.externalChange(reason: NSUbiquitousKeyValueStoreServerChange)
        cloud.externalChange(reason: NSUbiquitousKeyValueStoreInitialSyncChange)
        XCTAssertEqual(sent.map(\.0), ["marks-cloud", "marks-cloud"])
    }

    func testAnotherAccountsMarksAreReadBeforeAnyWrite() {
        cloud.sync([])
        cloud.sync([mark("mt", 1)])
        sent = []
        store.values = ["marks.jo": stored("jo", 3)]
        cloud.externalChange(reason: NSUbiquitousKeyValueStoreAccountChange)
        XCTAssertEqual(sent.map(\.0), ["marks-cloud"])
        XCTAssertEqual((sent[0].1["marks"] as? [[String: Any]])?.compactMap { $0["bookId"] as? String }, ["jo"])
        // The baseline is the new store's: the merged push goes through.
        cloud.sync([mark("mt", 1), mark("jo", 3)])
        XCTAssertEqual(store.values["marks.mt"], stored("mt", 1))
    }

    func testQuotaViolationSignalsFull() {
        cloud.externalChange(reason: NSUbiquitousKeyValueStoreQuotaViolationChange)
        XCTAssertEqual(sent.map(\.0), ["marks-cloud-full"])
    }
}

@MainActor
final class NotesSheetTests: XCTestCase {
    private func state(_ options: [String: Any]) -> NotesSheetState {
        NotesSheetState(CAPPluginCall(
            callbackId: "1", methodName: "showNotes",
            options: JSTypes.coerceDictionaryToJSObject(options) ?? [:], success: { _, _ in }, error: { _ in })!)
    }

    private let full: [String: Any] = [
        "title": "As minhas notas", "kept": "Guardadas neste aparelho.", "warning": "Só até fechar.",
        "canSave": true, "empty": "Ainda não há notas nem sublinhados. Toque num versículo.",
        "entries": [
            ["key": "mt:5:3", "label": "Mateus 5,3", "title": "Bem-aventuranças", "note": "Os pobres\nem espírito",
             "color": NSNull(), "spoken": "Mateus 5,3, nota"],
            ["key": "jo:3:16", "label": "João 3,16", "title": NSNull(), "note": NSNull(),
             "color": ["id": "blue", "name": "Azul", "swatch": "#3d8bfd"], "spoken": "João 3,16, sublinhado a azul"],
        ],
    ]

    func testReadsTheNotesSheetState() throws {
        let notes = state(full)
        XCTAssertEqual(notes.title, "As minhas notas")
        XCTAssertEqual(notes.kept, "Guardadas neste aparelho.")
        XCTAssertEqual(notes.warning, "Só até fechar.")
        XCTAssertTrue(notes.canSave)
        XCTAssertEqual(notes.entries.count, 2)
        let note = notes.entries[0]
        XCTAssertEqual(note.key, "mt:5:3")
        XCTAssertEqual(note.label, "Mateus 5,3")
        XCTAssertEqual(note.title, "Bem-aventuranças")
        XCTAssertEqual(note.note, "Os pobres\nem espírito")
        XCTAssertNil(note.color)
        let highlight = notes.entries[1]
        XCTAssertNil(highlight.title)
        XCTAssertNil(highlight.note)
        XCTAssertEqual(highlight.color?.id, "blue")
        XCTAssertEqual(highlight.spoken, "João 3,16, sublinhado a azul")
        XCTAssertNil(highlight.text)
    }

    /// The full state with each row's verses, as they are once the chapters load.
    private func loaded(_ text: String = "Felizes os pobres", canSave: Bool = true) -> [String: Any] {
        var options = full
        options["canSave"] = canSave
        options["entries"] = (full["entries"] as! [[String: Any]]).map { entry in
            entry.merging(["text": text]) { $1 }
        }
        return options
    }

    private func row(_ sheet: NotesController, _ index: Int) throws -> NoteEntryCell {
        try XCTUnwrap(sheet.tableView(sheet.tableView, cellForRowAt: IndexPath(row: index, section: 1)) as? NoteEntryCell)
    }

    private func shownText(_ cell: NoteEntryCell) throws -> UIListContentConfiguration {
        try XCTUnwrap(cell.list.configuration as? UIListContentConfiguration)
    }

    func testARowShowsItsVerseThenTheNoteAndNamesItsColour() throws {
        let sheet = NotesController(state: state(loaded()), send: { _, _ in }, onClose: {})
        sheet.loadViewIfNeeded()

        let note = try row(sheet, 0)
        XCTAssertEqual(try shownText(note).secondaryText, "Felizes os pobres")
        XCTAssertEqual(try shownText(note).secondaryTextProperties.numberOfLines, 2)
        XCTAssertEqual(note.noteLabel.text, "Bem-aventuranças\nOs pobres em espírito")
        XCTAssertFalse(note.noteLabel.isHidden)
        XCTAssertEqual(note.accessibilityLabel,
                       "Mateus 5,3, nota, Bem-aventuranças, Os pobres em espírito, Felizes os pobres")

        let highlight = try row(sheet, 1)
        XCTAssertEqual(try shownText(highlight).attributedText?.string, "João 3,16 · Azul")
        XCTAssertTrue(highlight.noteLabel.isHidden)
    }

    // The largest sizes hold a few words a line: twice the lines, so less is cut.
    func testAccessibilityTextSizesGiveARowTwiceTheLines() throws {
        guard #available(iOS 17.0, *) else { return }
        let cell = NoteEntryCell(style: .default, reuseIdentifier: nil)
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
        window.traitOverrides.preferredContentSizeCategory = .accessibilityExtraLarge
        window.addSubview(cell)
        window.isHidden = false
        defer { window.isHidden = true }
        cell.updateTraitsIfNeeded()
        cell.show(state(loaded()).entries[0])

        XCTAssertEqual(try shownText(cell).secondaryTextProperties.numberOfLines, 4)
        XCTAssertEqual(cell.noteLabel.numberOfLines, 6)
    }

    // No chapter (offline): the row as it was, the note in the system's secondary text.
    func testARowWithoutTextIsAsBefore() throws {
        let sheet = NotesController(state: state(full), send: { _, _ in }, onClose: {})
        sheet.loadViewIfNeeded()
        let note = try row(sheet, 0)

        XCTAssertEqual(try shownText(note).secondaryText, "Bem-aventuranças\nOs pobres em espírito")
        XCTAssertTrue(note.noteLabel.isHidden)
    }

    // The verses arrive while the list is read: same cells, same ⋯, same place.
    func testVersesArrivingKeepTheCellsTheMenuAndTheScroll() throws {
        var options = full
        options["entries"] = (0..<40).map { index in
            ["key": "k\(index)", "label": "Mateus 5,\(index)", "note": "Nota \(index)", "spoken": "Mateus 5,\(index), nota"]
        }
        let sheet = NotesController(state: state(options), send: { _, _ in }, onClose: {})
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
        window.rootViewController = UINavigationController(rootViewController: sheet)
        window.isHidden = false
        defer { window.isHidden = true }
        window.layoutIfNeeded()
        let table: UITableView = sheet.tableView
        table.scrollToRow(at: IndexPath(row: 20, section: 1), at: .top, animated: false)
        table.layoutIfNeeded()
        let first = try XCTUnwrap(table.indexPathsForVisibleRows?.first)
        let cell = try XCTUnwrap(table.cellForRow(at: first) as? NoteEntryCell)
        let place = table.rectForRow(at: first).minY - table.contentOffset.y
        let menu = try XCTUnwrap(sheet.moreItem.menu)

        options["entries"] = (options["entries"] as! [[String: Any]]).map { entry in
            entry.merging(["text": String(repeating: "Felizes os pobres ", count: 8)]) { $1 }
        }
        sheet.update(state(options))
        table.layoutIfNeeded()

        XCTAssertTrue(table.cellForRow(at: first) === cell)
        XCTAssertTrue(sheet.moreItem.menu === menu)
        XCTAssertNotNil(try shownText(cell).secondaryText)
        XCTAssertEqual(table.rectForRow(at: first).minY - table.contentOffset.y, place, accuracy: 1)
    }

    func testANullWarningAndNoEntriesReadAsNone() {
        let notes = state(["title": "As minhas notas", "warning": NSNull(), "canSave": false, "entries": []])
        XCTAssertNil(notes.warning)
        XCTAssertFalse(notes.canSave)
        XCTAssertTrue(notes.entries.isEmpty)
    }

    func testARowSaysItsPassageAndOpensItBeforeTheSheetCloses() throws {
        var sent: [String] = []
        let sheet = NotesController(state: state(full), send: { action, extra in
            sent.append("\(action) \(extra["key"] as? String ?? "")")
        }, onClose: { sent.append("closed") })
        sheet.loadViewIfNeeded()
        XCTAssertEqual(sheet.tableView(sheet.tableView, numberOfRowsInSection: 0), 1)
        let row = sheet.tableView(sheet.tableView, cellForRowAt: IndexPath(row: 0, section: 1))
        XCTAssertEqual(row.accessibilityLabel, "Mateus 5,3, nota, Bem-aventuranças, Os pobres em espírito")
        sheet.tableView(sheet.tableView, didSelectRowAt: IndexPath(row: 1, section: 1))
        XCTAssertEqual(sent, ["notes-open jo:3:16"])
    }

    // Only what the row has, what destroys last.
    func testALongPressOffersWhatTheRowHas() throws {
        var options = full
        options["entries"] = (full["entries"] as! [[String: Any]]) + [
            ["key": "both", "label": "Mateus 5,4", "note": "Os que choram", "spoken": "",
             "color": ["id": "blue", "name": "Azul", "swatch": "#3d8bfd"]],
        ]
        let sheet = NotesController(state: state(options), send: { _, _ in }, onClose: {})
        func titles(_ index: Int) throws -> [[String]] {
            let children = sheet.menu(for: state(options).entries[index]).children
            let removals = try XCTUnwrap(children.last as? UIMenu).children.compactMap { $0 as? UIAction }
            XCTAssertTrue(removals.allSatisfy { $0.attributes.contains(.destructive) })
            return [children.compactMap { ($0 as? UIAction)?.title }, removals.map(\.title)]
        }
        XCTAssertEqual(try titles(0), [["Editar nota", "Copiar", "Partilhar"], ["Apagar nota"]])
        XCTAssertEqual(try titles(1), [["Copiar", "Partilhar"], ["Tirar sublinhado"]])
        XCTAssertEqual(try titles(2), [["Editar nota", "Copiar", "Partilhar"], ["Tirar sublinhado", "Apagar nota"]])
    }

    func testGuardarUmaCopiaFollowsCanSave() throws {
        let sheet = NotesController(state: state(full), send: { _, _ in }, onClose: {})
        sheet.loadViewIfNeeded()
        let save = { try XCTUnwrap(sheet.moreItem.menu?.children.first as? UIAction) }
        XCTAssertEqual(try save().title, "Guardar uma cópia")
        XCTAssertFalse(try save().attributes.contains(.disabled))

        var empty = full
        empty["canSave"] = false
        empty["entries"] = []
        sheet.update(state(empty))
        XCTAssertTrue(try save().attributes.contains(.disabled))
        // The warning and where the notes are kept stay above the empty state.
        XCTAssertEqual(sheet.numberOfSections(in: sheet.tableView), 2)
        XCTAssertEqual(sheet.tableView(sheet.tableView, numberOfRowsInSection: 0), 1)
        XCTAssertEqual(sheet.tableView(sheet.tableView, titleForFooterInSection: 0), "Guardadas neste aparelho.")
        XCTAssertEqual(sheet.tableView(sheet.tableView, numberOfRowsInSection: 1), 1)
        XCTAssertFalse(sheet.tableView(sheet.tableView, shouldHighlightRowAt: IndexPath(row: 0, section: 1)))
    }

    func testRestoreRefusesABigOrMissingFile() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let small = folder.appendingPathComponent("copia.json")
        try Data("{\"kind\":1}".utf8).write(to: small)
        let big = folder.appendingPathComponent("grande.json")
        try Data(count: NotesController.maxBackupBytes + 1).write(to: big)

        XCTAssertEqual(NotesController.backupText(at: small), "{\"kind\":1}")
        XCTAssertNil(NotesController.backupText(at: big))
        XCTAssertNil(NotesController.backupText(at: folder.appendingPathComponent("nada.json")))
    }
}

/// The owner: no dead space between the bar and the first section.
final class SheetSpacingTests: XCTestCase {
    func testTheNoteFieldAndTheNotesListStartRightUnderTheBar() {
        let note = NoteController(
            state: NoteSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNote", options: ["title": "Mt 5,3"], success: { _, _ in }, error: { _ in })!),
            onInput: { _ in }, onDelete: {}, onClose: { _ in })
        let notes = NotesController(
            state: NotesSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNotes", options: ["title": "As minhas notas"], success: { _, _ in }, error: { _ in })!),
            send: { _, _ in }, onClose: {})
        for sheet in [note, notes] as [UITableViewController] {
            sheet.loadViewIfNeeded()
            XCTAssertEqual(sheet.tableView(sheet.tableView, heightForHeaderInSection: 0), 8)
            XCTAssertLessThan(sheet.tableView.tableHeaderView?.frame.height ?? 35, 1)
        }
    }
}

final class NotesSheetToastTests: XCTestCase {
    // «Restaurar» answers while the sheet stays open: the page's toast would be under it.
    func testTheNotesSheetShowsAToastOverItsList() {
        let notes = NotesController(
            state: NotesSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNotes", options: ["title": "As minhas notas"], success: { _, _ in }, error: { _ in })!),
            send: { _, _ in }, onClose: {})
        let sheet = UINavigationController(rootViewController: notes)
        notes.showToast("Cópia restaurada: 2 versículos")
        XCTAssertTrue(notes.toast.superview === sheet.view)
        XCTAssertFalse(notes.toast.isHidden)
        XCTAssertEqual(notes.toast.accessibilityLabel, "Cópia restaurada: 2 versículos")
    }
}

final class NotesSheetToastRoutingTests: XCTestCase {
    // «Leitura feita» took «Voltar para …» down for good.
    func testAMessageThatCanWaitKeepsTheWayBack() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        chrome.showToast("Voltar para Mateus 5,3", button: true)
        chrome.showToastWhenFree("Leitura feita.", symbol: "lock.open")
        XCTAssertEqual(chrome.toast.activeButton?.message, "Voltar para Mateus 5,3")

        // Another way back in its place is kept too.
        chrome.showToast("Voltar para o Índice", button: true)
        RunLoop.main.run(until: Date() + 0.7)
        XCTAssertEqual(chrome.toast.activeButton?.message, "Voltar para o Índice")

        // And one the web app brings back once a Desfazer over it is gone.
        chrome.hideToast()
        RunLoop.main.run(until: Date() + 0.1)
        chrome.showToast("Voltar para Mateus 5,3", button: true)
        RunLoop.main.run(until: Date() + 0.7)
        XCTAssertEqual(chrome.toast.activeButton?.message, "Voltar para Mateus 5,3")

        chrome.hideToast()
        wait { chrome.toastShowing }
        XCTAssertEqual(chrome.toast.accessibilityLabel, "Leitura feita.")
        XCTAssertTrue(chrome.toastShowing)
        XCTAssertNil(chrome.waitingToast)

        // The time of a Desfazer already closed is up: not this one's.
        chrome.hideToast()
        XCTAssertTrue(chrome.toastShowing)
        chrome.showToast("Copiado")
        chrome.hideToast()
        XCTAssertFalse(chrome.toastShowing)
    }

    // A way back left on the page after «Restaurar» answered in the sheet only
    // closed when tapped: the web app had already let go of its action.
    func testAToastInTheNotesSheetTakesThePagesToastDown() {
        let chrome = chromeWithoutWebApp()
        chrome.loadViewIfNeeded()
        let notes = NotesController(
            state: NotesSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNotes", options: ["title": "As minhas notas"], success: { _, _ in }, error: { _ in })!),
            send: { _, _ in }, onClose: {})
        _ = UINavigationController(rootViewController: notes)
        chrome.showToast("Voltar para Mateus 5,3", button: true)
        XCTAssertNotNil(chrome.toast.activeButton)

        chrome.showToast("Cópia restaurada: 1 versículo", symbol: nil, in: notes)
        XCTAssertNil(chrome.toast.activeButton)
        XCTAssertEqual(notes.toast.accessibilityLabel, "Cópia restaurada: 1 versículo")
    }

    // Reached under the footnotes, it showed behind their sheet and was gone.
    func testAMessageThatCanWaitIsSaidOnceTheSheetCloses() throws {
        let (chrome, window) = try onScreen()
        defer { window.isHidden = true }
        chrome.present(UIViewController(), animated: false)
        chrome.showToastWhenFree("Leitura feita.", symbol: "lock.open")
        RunLoop.main.run(until: Date() + 0.7)
        XCTAssertFalse(chrome.toastShowing)

        chrome.dismiss(animated: false)
        wait { chrome.toastShowing }
        XCTAssertTrue(chrome.toastShowing)
        XCTAssertEqual(chrome.toast.accessibilityLabel, "Leitura feita.")
    }

    private func onScreen() throws -> (ChromeViewController, UIWindow) {
        let chrome = chromeWithoutWebApp()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = chrome
        window.makeKeyAndVisible()
        return (chrome, window)
    }

    private func openNotes(_ chrome: ChromeViewController) throws -> NotesController {
        var up: Bool?
        chrome.presentNotes(NotesSheetState(CAPPluginCall(
            callbackId: "1", methodName: "showNotes", options: ["title": "As minhas notas"],
            success: { _, _ in }, error: { _ in })!)) { up = $0 }
        XCTAssertEqual(up, true)
        let notes = try XCTUnwrap(chrome.notesSheet)
        wait { !notes.isBeingPresented && notes.navigationController?.isBeingPresented == false && notes.view.window != nil }
        return notes
    }

    private func wait(_ done: () -> Bool) {
        // Only how long a failure takes: a busy CI runner has needed over 10 s.
        let deadline = Date().addingTimeInterval(30)
        while !done(), Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
        XCTAssertTrue(done())
    }

    // «Apagar nota», then «Editar nota» on another row and back: the Desfazer
    // stayed on the page, under the list.
    func testADesfazerGoesFromTheListToThePageAndBack() throws {
        let (chrome, window) = try onScreen()
        defer { window.isHidden = true }
        let first = try openNotes(chrome)
        chrome.showToast("Nota apagada", button: true)
        XCTAssertEqual(first.toast.activeButton?.message, "Nota apagada")

        chrome.dismiss(animated: true)
        wait { chrome.presentedViewController == nil && chrome.toast.activeButton != nil }
        XCTAssertEqual(chrome.toast.activeButton?.message, "Nota apagada")

        let second = try openNotes(chrome)
        XCTAssertEqual(second.toast.activeButton?.message, "Nota apagada")
        XCTAssertNil(chrome.toast.activeButton)
        chrome.dismiss(animated: false)
    }

    // Raised again on the page without its number, a ✕ heard late would
    // have closed whatever toast had taken its place.
    func testTheDesfazerKeepsItsNumberFromTheNotesSheetToThePage() throws {
        let (chrome, window) = try onScreen()
        defer { window.isHidden = true }
        var closed: [Int?] = []
        let listener = CAPPluginCall(callbackId: "1", methodName: "addListener", options: [:], success: { result, _ in
            if result?.data?["id"] as? String == "toast-closed" { closed.append(result?.data?["seq"] as? Int) }
        }, error: { _ in })!
        chrome.plugin.addEventListener("action", listener: listener)
        // Up before it goes: a sheet still coming up is not always taken down.
        _ = try openNotes(chrome)
        chrome.showToast("Nota apagada", button: true, seq: 7)

        chrome.dismiss(animated: false)
        wait { chrome.toast.activeButton != nil }
        let late = chrome.toast.onClose
        chrome.showToast("Voltar para o Índice", button: true, seq: 8)
        late?()

        XCTAssertEqual(closed, [7])
    }

    func testAWayBackStaysOnThePageAsTheListOpens() throws {
        let (chrome, window) = try onScreen()
        defer { window.isHidden = true }
        chrome.undoFromNotes = true
        chrome.showToast("Voltar para Mateus 5,3", button: true)
        let notes = try openNotes(chrome)
        XCTAssertNil(notes.toast.activeButton)
        XCTAssertEqual(chrome.toast.activeButton?.message, "Voltar para Mateus 5,3")
        chrome.dismiss(animated: false)
    }

    // The older Desfazer came back over the newer toast once the sheet was gone.
    func testAToastWhileTheListClosesReplacesItsDesfazer() throws {
        let (chrome, window) = try onScreen()
        defer { window.isHidden = true }
        let notes = try openNotes(chrome)
        chrome.showToast("Nota apagada", button: true)
        chrome.dismiss(animated: true)
        XCTAssertEqual(notes.navigationController?.isBeingDismissed, true)
        chrome.showToast("Sublinhado tirado", button: true)
        wait { chrome.presentedViewController == nil }
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        XCTAssertEqual(chrome.toast.activeButton?.message, "Sublinhado tirado")
    }
}

/// One sheet for a verse's footnotes and the reader's note (notes.service.ts).
final class NoteWithFootnotesTests: XCTestCase {
    private func state(_ options: [String: Any]) -> NoteSheetState {
        NoteSheetState(CAPPluginCall(
            callbackId: "1", methodName: "showNote",
            options: JSTypes.coerceDictionaryToJSObject(options) ?? [:], success: { _, _ in }, error: { _ in })!)
    }

    private let footnotes: [String: Any] = [
        "fontScale": 1.2, "raggedText": true, "hyphenate": false,
        "notes": [["reference": "1.", "parts": [["text": "Ver "], ["text": "Sl 1,1", "link": 0], ["text": "."]]]],
    ]

    func testReadsTheFootnotesAndTheirAbsence() throws {
        let with = try XCTUnwrap(state(["title": "Salmos 119,1", "footnotes": footnotes]).footnotes)
        XCTAssertEqual(with.fontScale, 1.2, accuracy: 0.001)
        XCTAssertEqual(with.raggedText, true)
        XCTAssertEqual(with.hyphenate, false)
        XCTAssertEqual(with.notes.first?.reference, "1.")
        XCTAssertEqual(with.notes.first?.parts.map(\.link), [nil, 0, nil])
        XCTAssertNil(state(["title": "Sl 119,1", "footnotes": NSNull()]).footnotes)
        XCTAssertNil(state(["title": "Sl 119,1"]).footnotes)
    }

    private func sheet(_ options: [String: Any], onLink: @escaping (Int) -> Void = { _ in }) -> NoteController {
        NoteController(state: state(options), onInput: { _ in }, onDelete: {}, onClose: { _ in }, onLink: onLink)
    }

    func testAsceticTimeGoesOnOnlyWhenAFootnoteOpenedIt() {
        func covers(_ options: [String: Any]) -> Bool {
            AsceticModePlugin.coversText(UINavigationController(rootViewController: sheet(options)))
        }
        XCTAssertFalse(covers(["title": "Sl 119,1", "footnotes": footnotes]))
        XCTAssertTrue(covers(["title": "Sl 119,1", "footnotes": footnotes, "noteFirst": true]))
        XCTAssertTrue(covers(["title": "Sl 119,1"]))
    }

    private func textViews(_ view: UIView) -> [UITextView] {
        ((view as? UITextView).map { [$0] } ?? []) + view.subviews.flatMap(textViews)
    }

    func testReadsWhichPartComesFirst() {
        XCTAssertTrue(state(["title": "Sl 119,1", "footnotes": footnotes, "noteFirst": true]).noteFirst)
        // An older web app sends none: footnotes first.
        XCTAssertFalse(state(["title": "Sl 119,1", "footnotes": footnotes]).noteFirst)
        XCTAssertFalse(state(["title": "Sl 119,1", "noteFirst": true]).noteFirst)
    }

    // Testers who tapped the pencil saw only footnotes: the note looked lost.
    func testFromThePencilTheNoteAndDeleteComeFirst() throws {
        let note = sheet(["title": "Sl 119,1", "text": "A minha nota", "canDelete": true, "footnotes": footnotes, "noteFirst": true])
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        window.rootViewController = UINavigationController(rootViewController: note)
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        note.viewDidAppear(false)
        let table = note.tableView!
        XCTAssertEqual(table.numberOfSections, 3)
        XCTAssertEqual(note.tableView(table, titleForHeaderInSection: 0), "Notas pessoais")
        XCTAssertNil(note.tableView(table, titleForHeaderInSection: 1))
        XCTAssertEqual(note.tableView(table, titleForHeaderInSection: 2), "Notas de rodapé")
        XCTAssertEqual(textViews(note.tableView(table, cellForRowAt: IndexPath(row: 0, section: 0)).contentView).first, note.textView)
        XCTAssertFalse(note.textView.isFirstResponder)
    }

    // The whole of a long note, up to a height that leaves the footnotes in sight.
    func testFromThePencilALongNoteGrowsUpToAQuarterOfTheScreen() {
        func fieldHeight(_ text: String) -> CGFloat {
            let note = sheet(["title": "Sl 119,1", "text": text, "canDelete": true, "footnotes": footnotes, "noteFirst": true])
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
            window.rootViewController = UINavigationController(rootViewController: note)
            window.makeKeyAndVisible()
            defer { window.isHidden = true }
            window.layoutIfNeeded()
            note.viewDidAppear(false)
            window.layoutIfNeeded()
            return note.tableView.rectForRow(at: IndexPath(row: 0, section: 0)).height
        }
        XCTAssertEqual(fieldHeight("Curta"), 96, accuracy: 1)
        XCTAssertEqual(fieldHeight(String(repeating: "Uma nota comprida. ", count: 200)), 211, accuracy: 1)
    }

    // A half-height sheet: a long note must not push «Notas de rodapé» out of sight.
    func testFromThePencilALongNoteLeavesTheFootnotesInSightInAShortSheet() {
        let note = sheet(["title": "Sl 119,1", "text": String(repeating: "Uma nota comprida. ", count: 200),
                          "canDelete": true, "footnotes": footnotes, "noteFirst": true])
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        window.rootViewController = UINavigationController(rootViewController: note)
        note.additionalSafeAreaInsets.bottom = 340
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        window.layoutIfNeeded()
        note.viewDidAppear(false)
        window.layoutIfNeeded()
        let table = note.tableView!
        let visible = table.bounds.height - table.adjustedContentInset.top - table.adjustedContentInset.bottom
        XCTAssertLessThan(table.rectForHeader(inSection: 2).maxY, visible)
        XCTAssertGreaterThanOrEqual(table.rectForRow(at: IndexPath(row: 0, section: 0)).height, 96)
    }

    func testFootnotesComeFirstAndTheKeyboardWaitsForATap() throws {
        let note = sheet(["title": "Sl 119,1", "canDelete": true, "footnotes": footnotes])
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        window.rootViewController = UINavigationController(rootViewController: note)
        window.makeKeyAndVisible()
        note.viewDidAppear(false)
        XCTAssertEqual(note.numberOfSections(in: note.tableView), 3)
        XCTAssertEqual(note.tableView(note.tableView, titleForHeaderInSection: 0), "Notas de rodapé")
        XCTAssertEqual(note.tableView(note.tableView, titleForHeaderInSection: 1), "Notas pessoais")
        XCTAssertNil(note.tableView(note.tableView, titleForHeaderInSection: 2))
        XCTAssertEqual(note.minimumFieldHeight, 96)
        let first = note.tableView(note.tableView, cellForRowAt: IndexPath(row: 0, section: 0))
        let shown = try XCTUnwrap(textViews(first.contentView).first)
        XCTAssertFalse(shown.isEditable)
        XCTAssertTrue(shown.attributedText.string.contains("Sl 1,1"))
        XCTAssertFalse(textViews(note.view).contains { $0.isFirstResponder })
        window.isHidden = true
    }

    // Turned sideways with the keyboard up, the line being typed was under the title.
    func testTheFieldComesBackFromUnderTheTitleAsTheKeyboardSettles() {
        let note = sheet(["title": "1 Samuel 17,7", "text": "A minha nota", "canDelete": true])
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 874, height: 402))
        window.rootViewController = UINavigationController(rootViewController: note)
        note.additionalSafeAreaInsets.bottom = 224
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        window.layoutIfNeeded()
        XCTAssertTrue(note.textView.becomeFirstResponder())
        let table = note.tableView!
        let field = IndexPath(row: 0, section: 0)
        table.contentOffset.y = table.rectForRow(at: field).midY
        NotificationCenter.default.post(name: UIResponder.keyboardDidShowNotification, object: nil,
                                        userInfo: [UIResponder.keyboardFrameEndUserInfoKey: CGRect(x: 0, y: 178, width: 874, height: 224)])
        let deadline = Date().addingTimeInterval(10)
        let top = { table.contentOffset.y + table.adjustedContentInset.top }
        while top() > table.rectForRow(at: field).minY, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        XCTAssertLessThanOrEqual(top(), table.rectForRow(at: field).minY)
    }

    func testThePlainEditorIsAsBefore() {
        let note = sheet(["title": "Sl 119,1", "canDelete": true])
        note.loadViewIfNeeded()
        XCTAssertEqual(note.numberOfSections(in: note.tableView), 2)
        XCTAssertNil(note.tableView(note.tableView, titleForHeaderInSection: 0))
        XCTAssertEqual(note.minimumFieldHeight, 140)
        XCTAssertEqual(note.navigationItem.rightBarButtonItem?.accessibilityLabel, "Fechar")
    }

    func testATappedReferenceSendsItsIndex() throws {
        var links: [Int] = []
        let note = sheet(["title": "Sl 119,1", "footnotes": footnotes], onLink: { links.append($0) })
        note.loadViewIfNeeded()
        let cell = note.tableView(note.tableView, cellForRowAt: IndexPath(row: 0, section: 0))
        let view = try XCTUnwrap(textViews(cell.contentView).first as? FootnotesTextView)
        XCTAssertTrue(view.openLink(try XCTUnwrap(URL(string: "nota://0"))))
        XCTAssertFalse(view.openLink(try XCTUnwrap(URL(string: "https://example.org"))))
        XCTAssertEqual(links, [0])
    }
}

final class NoteSheetWayBackTests: XCTestCase {
    // A footnote's reference left «Voltar para …»; the next verse's marker
    // opened the note sheet over it, and the way back could not be tapped.
    func testTheSharedSheetOffersTheWayBackItCovers() throws {
        var tapped = 0
        let note = NoteController(
            state: NoteSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNote",
                options: JSTypes.coerceDictionaryToJSObject([
                    "title": "Sl 1,1", "footnotes": ["fontScale": 1, "notes": [["reference": "1.", "parts": [["text": "Ver"]]]]],
                ]) ?? [:], success: { _, _ in }, error: { _ in })!),
            onInput: { _ in }, onDelete: {}, onClose: { _ in },
            wayBack: ("Voltar para Salmo 119 (118),1", "arrow.uturn.backward"), onWayBack: { tapped += 1 })
        let wayBack = try XCTUnwrap(note.wayBack)
        note.loadViewIfNeeded()
        note.viewWillAppear(false)
        XCTAssertEqual(note.textView.accessibilityCustomActions?.first?.name, "Voltar para Salmo 119 (118),1")
        wayBack.goBack()
        XCTAssertEqual(tapped, 1)
    }

    // Expanded, the sheet had the capsule at its foot, over the last rows and
    // «Apagar nota»; and once a failed save's toast replaced the way back,
    // the copy stayed, and tapping it only closed the sheet.
    func testTheCopyKeepsClearOfTheRowsAndGoesWithTheToast() throws {
        let chrome = chromeWithoutWebApp()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = chrome
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        chrome.toast.show("Voltar para Salmo 119 (118),1", symbol: "arrow.uturn.backward", onTap: {})
        chrome.presentNote(NoteSheetState(CAPPluginCall(
            callbackId: "1", methodName: "showNote",
            options: JSTypes.coerceDictionaryToJSObject([
                "title": "Sl 1,1", "canDelete": true,
                "footnotes": ["fontScale": 1, "notes": [["reference": "1.", "parts": [["text": "Ver"]]]]],
            ]) ?? [:], success: { _, _ in }, error: { _ in })!)) { _ in }
        let note = try XCTUnwrap((chrome.presentedViewController as? UINavigationController)?
            .viewControllers.first as? NoteController)
        let sheet = try XCTUnwrap(note.navigationController)
        func wait(until done: () -> Bool) {
            let deadline = Date().addingTimeInterval(10)
            while !done(), Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
        }
        // The capsule follows the sheet as it comes up, so its place counts only once it is up.
        wait { note.wayBack?.button != nil && !sheet.isBeingPresented }
        let button = try XCTUnwrap(note.wayBack?.button)
        XCTAssertEqual(note.tableView.contentInset.bottom, button.frame.height + 12)

        // Above a half-height sheet the capsule is clear of the keyboard: the room stays.
        let keyboard = CGRect(x: 0, y: window.bounds.height - 336, width: window.bounds.width, height: 336)
        func showKeyboard() {
            NotificationCenter.default.post(name: UIResponder.keyboardDidShowNotification, object: nil,
                                            userInfo: [UIResponder.keyboardFrameEndUserInfoKey: keyboard])
            RunLoop.main.run(until: Date().addingTimeInterval(0.1))
        }
        showKeyboard()
        XCTAssertEqual(note.tableView.contentInset.bottom, button.frame.height + 12)

        // Expanded, as the keyboard makes it, the capsule is at the foot and under
        // the keyboard: its room goes to the field, and comes back after.
        sheet.sheetPresentationController?.selectedDetentIdentifier = .large
        // Told until it takes: once, it was missed on a slow CI runner.
        wait {
            showKeyboard()
            return note.tableView.contentInset.bottom == 0
        }
        XCTAssertEqual(note.tableView.contentInset.bottom, 0)
        // Told until it takes, too: on a CI runner a single one has not.
        wait {
            NotificationCenter.default.post(name: UIResponder.keyboardDidHideNotification, object: nil,
                                            userInfo: [UIResponder.keyboardFrameEndUserInfoKey: keyboard.offsetBy(dx: 0, dy: 336)])
            RunLoop.main.run(until: Date().addingTimeInterval(0.1))
            return note.tableView.contentInset.bottom == button.frame.height + 12
        }
        XCTAssertEqual(note.tableView.contentInset.bottom, button.frame.height + 12,
                       "way back still offered: \(note.wayBack != nil), typing: \(note.textView.isFirstResponder)")

        // The same way back, shown again, keeps it.
        chrome.toast.show("Voltar para Salmo 119 (118),1", symbol: "arrow.uturn.backward", onTap: {})
        XCTAssertNotNil(note.wayBack)

        chrome.toast.show("Não foi possível guardar a nota")
        XCTAssertNil(note.wayBack)
        XCTAssertNil(button.superview)
        XCTAssertEqual(note.textView.accessibilityCustomActions ?? [], [])
        XCTAssertEqual(note.tableView.contentInset.bottom, 0)
        chrome.dismiss(animated: false)
    }

    func testAsceticTimeStopsUnderASheetButNotUnderFootnotes() {
        let footnotes = FootnotesController(state: FootnotesSheetState(title: "", object: [:]),
                                            onLink: { _ in }, onClose: {})
        XCTAssertFalse(AsceticModePlugin.coversText(nil))
        XCTAssertFalse(AsceticModePlugin.coversText(UINavigationController(rootViewController: footnotes)))
        XCTAssertTrue(AsceticModePlugin.coversText(UINavigationController(rootViewController: UIViewController())))
        XCTAssertTrue(AsceticModePlugin.coversText(UIViewController()))
    }

    func testAsceticReadingCountsForItsDayOnly() throws {
        let now = Date()
        let chapter = AsceticState.Reading(day: now, seconds: 30, chapter: true)
        XCTAssertTrue(chapter.on(now).fulfils(minutes: 0))
        XCTAssertFalse(chapter.on(now).fulfils(minutes: 5))
        let tomorrow = try XCTUnwrap(Calendar.current.date(byAdding: .day, value: 1, to: now))
        XCTAssertFalse(chapter.on(tomorrow).fulfils(minutes: 0))

        let timed = AsceticState.Reading(day: now, seconds: 300)
        XCTAssertTrue(timed.on(now).fulfils(minutes: 5))
        XCTAssertFalse(timed.on(now).fulfils(minutes: 10))
        XCTAssertFalse(timed.on(now).fulfils(minutes: 0))
        XCTAssertFalse(timed.on(tomorrow).fulfils(minutes: 5))
    }

    /// What the app saves is what the extension reads on the new day.
    func testAsceticStateBlocksAgainTheNextDay() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ascetic-tests"))
        defer { defaults.removePersistentDomain(forName: "ascetic-tests") }
        XCTAssertFalse(AsceticState.load(from: defaults).enabled)

        let now = Date()
        var state = AsceticState(enabled: true, minutes: 5)
        XCTAssertTrue(state.locked(on: now))
        state.reading = AsceticState.Reading(day: now, seconds: 300)
        state.save(to: defaults)

        var saved = AsceticState.load(from: defaults)
        XCTAssertFalse(saved.locked(on: now))
        let tomorrow = try XCTUnwrap(Calendar.current.date(byAdding: .day, value: 1, to: now))
        XCTAssertTrue(saved.locked(on: tomorrow))
        saved.enabled = false
        XCTAssertFalse(saved.locked(on: tomorrow))
    }

    func testAsceticReadingUnblocksNothingWithoutThePermission() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "ascetic-tests"))
        defer { defaults.removePersistentDomain(forName: "ascetic-tests") }
        var state = AsceticState(enabled: true)
        state.selection.applicationTokens = [try JSONDecoder().decode(ApplicationToken.self, from: Data(#"{"data":"AAAA"}"#.utf8))]

        for (status, unblocks) in [(AuthorizationStatus.approved, true), (.denied, false), (.notDetermined, false)] {
            state.save(to: defaults)
            let mode = AsceticMode(defaults: defaults, status: { status })
            XCTAssertEqual(mode.allowed, unblocks)
            XCTAssertEqual(mode.read(chapter: true), unblocks)
            XCTAssertFalse(mode.locked, "the reading counts all the same")
        }
        if #available(iOS 26.4, *) {
            XCTAssertTrue(AsceticMode(defaults: defaults, status: { .approvedWithDataAccess }).allowed)
        }
    }

    func testAsceticMonitorShipsInsideTheAppAndSharesItsGroup() throws {
        let app = try XCTUnwrap(Bundle.main.bundleIdentifier)
        XCTAssertEqual(AsceticState.group, "group.\(app)")
        let monitor = try XCTUnwrap(Bundle.main.builtInPlugInsURL.flatMap {
            Bundle(url: $0.appendingPathComponent("AsceticMonitor.appex"))
        })
        XCTAssertEqual(monitor.bundleIdentifier, "\(app).ascetic")
        XCTAssertEqual(monitor.infoDictionary?["CFBundleVersion"] as? String,
                       Bundle.main.infoDictionary?["CFBundleVersion"] as? String)
    }

    // A second tap on the pencil was refused, and its freed sheet had taken
    // the toast's hook from the one still showing.
    func testARefusedSecondSheetLeavesTheFirstHearingTheToast() throws {
        let chrome = chromeWithoutWebApp()
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = chrome
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        func state() -> NoteSheetState {
            NoteSheetState(CAPPluginCall(
                callbackId: "1", methodName: "showNote",
                options: JSTypes.coerceDictionaryToJSObject([
                    "title": "Sl 1,1",
                    "footnotes": ["fontScale": 1, "notes": [["reference": "1.", "parts": [["text": "Ver"]]]]],
                ]) ?? [:], success: { _, _ in }, error: { _ in })!)
        }
        chrome.toast.show("Voltar para Salmo 119 (118),1", symbol: "arrow.uturn.backward", onTap: {})
        var first: Bool?
        chrome.presentNote(state()) { first = $0 }
        XCTAssertEqual(first, true)
        let note = try XCTUnwrap((chrome.presentedViewController as? UINavigationController)?
            .viewControllers.first as? NoteController)
        let deadline = Date().addingTimeInterval(10)
        while note.wayBack?.button == nil, Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        XCTAssertNotNil(note.wayBack)

        var second: Bool?
        chrome.presentNote(state()) { second = $0 }
        XCTAssertEqual(second, false)

        chrome.toast.show("Não foi possível guardar a nota")
        XCTAssertNil(note.wayBack)
        chrome.dismiss(animated: false)
    }
}

final class SplashViewTests: XCTestCase {
    func testWhatWouldCoverTheSplashWaitsForItAndItLeavesAtOnce() {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
        SplashView.show(in: window)
        XCTAssertEqual(window.subviews.last?.frame, window.bounds)
        let opened = expectation(description: "opened")
        SplashView.whenGone {
            XCTAssertTrue(window.subviews.isEmpty)
            opened.fulfill()
        }
        XCTAssertFalse(window.subviews.isEmpty)
        SplashView.hide()
        // Its fade and no more: it has no time of its own to be seen for.
        wait(for: [opened], timeout: 0.7)
    }
}
