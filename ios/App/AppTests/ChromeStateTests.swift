import AVKit
import Capacitor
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
        XCTAssertTrue(state.listenAvailable)
        XCTAssertFalse(state.listening)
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
        XCTAssertTrue(autoScroll.canListen)
        XCTAssertNil(state.podcast)
    }

    func testReadsThePodcastPlayer() throws {
        let state = try fixture("reader-podcast")
        XCTAssertEqual(state.mode, .reader)
        XCTAssertNil(state.autoScroll)
        let podcast = try XCTUnwrap(state.podcast)
        XCTAssertEqual(podcast.caption, "+365 · Dia 1 · Génesis 2")
        XCTAssertTrue(podcast.playing)
        XCTAssertTrue(podcast.canPlay)
        XCTAssertTrue(podcast.loaded)
        XCTAssertEqual(podcast.elapsed, 40)
        XCTAssertEqual(podcast.length, 210.4, accuracy: 0.001)
        XCTAssertEqual(podcast.rate, 1.25, accuracy: 0.001)
        XCTAssertEqual(podcast.rateAccessibilityLabel, "1,25 vezes")
        XCTAssertTrue(podcast.canSlower)
        XCTAssertTrue(podcast.canFaster)
        XCTAssertTrue(podcast.inPlan)
        XCTAssertEqual(podcast.previousLabel, "Voltar a Génesis 1")
        XCTAssertEqual(podcast.nextLabel, "Saltar para Salmo 19")
        XCTAssertFalse(podcast.canScroll)
        XCTAssertEqual(podcast.context, "+365 · Dia 1")
        XCTAssertTrue(podcast.canClose)
    }

    func testReadsThePagePodcastPlayer() throws {
        let state = try fixture("page-podcast")
        XCTAssertEqual(state.mode, .page)
        XCTAssertEqual(state.title, "+365")
        let podcast = try XCTUnwrap(state.podcast)
        XCTAssertEqual(podcast.caption, "+365 · Dia 1 · Reflexão")
        XCTAssertEqual(podcast.context, "+365 · Dia 1 · Reflexão")
        XCTAssertTrue(podcast.inPlan)
        XCTAssertTrue(podcast.canClose)
        XCTAssertTrue(podcast.collapsed)
        XCTAssertNil(podcast.sticky)
        XCTAssertNil(podcast.continuous)
    }

    /// One player: the sheet is in the reader and on the +365 page, and a mode switch with the
    /// podcast unchanged keeps it up instead of closing and presenting it again.
    func testThePlayerSheetStaysAcrossAReaderToPageSwitch() throws {
        let reader = try fixture("reader-podcast")
        var page = try fixture("page-podcast")
        page.podcast = reader.podcast
        var readerUp = reader
        readerUp.inert = false
        page.inert = false
        typealias Chrome = ChromeViewController
        XCTAssertEqual(Chrome.playerSheetStep(up: false, previous: readerUp, next: page), .open, "shown on the page too")
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: readerUp, next: page), .stay)
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: page, next: readerUp), .stay)
        var tucked = page
        tucked.podcast?.collapsed.toggle()
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: page, next: tucked),
                       .move(collapsed: tucked.podcast?.collapsed == true))
        var none = page
        none.podcast = nil
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: page, next: none), .close)
        var inert = page
        inert.inert = true
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: page, next: inert), .close)
        var search = page
        search.mode = .search
        XCTAssertEqual(Chrome.playerSheetStep(up: true, previous: page, next: search), .close)
    }

    /// On the +365 page there is no passage: the title is plain text and sends no `passage`.
    func testThePagePlayerTitleIsPlainTextWithNoPassageAction() throws {
        let podcast = try XCTUnwrap(try fixture("page-podcast").podcast)
        var sent: [String] = []
        let control = PodcastControl()
        control.send = { id, _ in sent.append(id) }
        control.onPassage = { sent.append("passage") }
        control.configure(podcast, passage: "+365 · Dia 1 · Reflexão", passageAccessibility: "+365 · Dia 1 · Reflexão",
                          enabled: true, picker: false)
        XCTAssertEqual(control.passageButton.configuration?.title, "+365 · Dia 1 · Reflexão")
        XCTAssertFalse(control.passageButton.isUserInteractionEnabled)
        control.passageButton.sendActions(for: .primaryActionTriggered)

        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        pill.dropsGlass()
        pill.configure(podcast, passage: "+365 · Dia 1 · Reflexão", passageAccessibility: "", enabled: true,
                       skips: true, picker: false)
        XCTAssertFalse(pill.tapZone.isUserInteractionEnabled)
        XCTAssertEqual(pill.tapZone.accessibilityLabel, "+365 · Dia 1 · Reflexão")
        pill.tapZone.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, [])

        // The reader's still opens the picker.
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "", enabled: true, skips: true)
        XCTAssertTrue(pill.tapZone.isUserInteractionEnabled)
        pill.tapZone.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["passage"])
    }

    // Review: closing with 🎧 ends `listening` first, the player after: the
    // second update looked like the first, and the item stayed greyed out.
    func testAutoScrollComesBackInTheMenuAsThePlayerCloses() throws {
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        var reader = state(["mode": "reader", "passageLabel": "Mt 5", "autoScrollAvailable": true])
        reader.listening = true
        reader.podcast = try fixture("page-podcast").podcast
        chrome.apply(reader)
        reader.listening = false
        chrome.apply(reader)
        reader.podcast = nil
        chrome.apply(reader)
        let actions = try XCTUnwrap(chrome.moreItem.menu).children
            .compactMap { $0 as? UIMenu }.flatMap(\.children).compactMap { $0 as? UIAction }
        let autoScroll = try XCTUnwrap(actions.first { $0.title == "Deslocamento automático" })
        XCTAssertFalse(autoScroll.attributes.contains(.disabled))
    }

    /// The +365 page's bottom inset counts the player's sheet (there is no toolbar there).
    func testThePageCountsThePlayersSheetInItsBottomInset() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("the sheet is iOS 16+") }
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        try XCTSkipIf(chrome.verticalBarActive, "the folded Duo floats the player instead of the sheet")
        var page = try fixture("page-podcast")
        page.inert = false
        page.podcast = nil
        chrome.apply(page)
        let bare = chrome.reportedInsets.bottom
        page.podcast = try fixture("page-podcast").podcast
        page.podcast?.collapsed = true
        chrome.apply(page)
        XCTAssertEqual(chrome.reportedInsets.bottom, bare + PlayerSheetController.miniHeight)
        XCTAssertTrue(chrome.toolbar.isHidden, "the reader's ‹ › toolbar is reader-only")
        XCTAssertFalse(ChromeViewController.toolbarShows(page, verticalBar: false))
    }

    /// A plan day ends where its part does: «Fim do dia» for «Fim do capítulo» in the 🌙 menu (the web's too).
    func testTheSleepMenuHasTheDaysEndNotTheChapterEndInAPlanDay() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("UIAction.performWithSender is iOS 16+") }
        var podcast = try XCTUnwrap(try fixture("page-podcast").podcast)
        XCTAssertEqual(PodcastControl.sleepLengths(inPlan: true).map(\.0), ["15 minutos", "30 minutos", "45 minutos", "60 minutos", "Fim do dia"])
        let control = card(podcast)
        func titles(_ menu: UIMenu?) -> [String] {
            (menu?.children ?? []).flatMap { ($0 as? UIMenu).map(titles) ?? [($0 as? UIAction)?.title ?? ""] }
        }
        XCTAssertFalse(titles(try button(control, label: "Temporizador").menu).contains("Fim do capítulo"))
        XCTAssertTrue(titles(try button(control, label: "Temporizador").menu).contains("Fim do dia"))
        XCTAssertEqual(PodcastControl.sleepTitle("Fim do dia"), "Fim")
        XCTAssertEqual(PodcastControl.sleepAccessibilityLabel("Fim do dia"), "Temporizador: parar no fim do dia")
        XCTAssertEqual(PodcastControl.sleepLeftTitle("Fim do dia"), "Até ao fim do dia")
        podcast.inPlan = false
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "", enabled: true)
        XCTAssertTrue(titles(try button(control, label: "Temporizador").menu).contains("Fim do capítulo"))
    }

    /// Owner: the card counted the stream's load as heard (0:03 as the voice began).
    func testThePodcastScrubberHoldsWhileTheStreamLoads() throws {
        let podcast = { (extra: [String: Any]) in
            self.state(["mode": "reader", "podcast": ["caption": "Génesis 2", "playing": true].merging(extra) { $1 }]).podcast
        }
        XCTAssertEqual(podcast(["buffering": true])?.running, false)
        XCTAssertEqual(podcast(["buffering": true])?.playing, true)
        XCTAssertEqual(podcast(["buffering": false])?.running, true)
        // An older web app, which doesn't say: as before.
        XCTAssertEqual(podcast([:])?.running, true)
        XCTAssertFalse(try XCTUnwrap(try fixture("reader-podcast").podcast).buffering)
    }

    func testThePodcastPlayerWithNowhereToGoHasNoLabels() {
        let podcast = state(["mode": "reader", "podcast": ["caption": "Génesis 2", "context": NSNull(), "previousLabel": NSNull(),
                                                         "nextLabel": NSNull(), "elapsed": 0, "length": 0]]).podcast
        XCTAssertNil(podcast?.previousLabel)
        XCTAssertNil(podcast?.nextLabel)
        XCTAssertEqual(podcast?.length, 0)
        XCTAssertEqual(podcast?.rate, 1)
        XCTAssertNil(podcast?.context)
        XCTAssertFalse(podcast?.canClose ?? true)
    }

    func testTheStickySwitchIsOnOffOrAbsent() {
        func sticky(_ value: Any?) -> Bool? {
            var podcast: [String: Any] = ["caption": "Génesis 2"]
            if let value { podcast["sticky"] = value }
            return state(["mode": "reader", "podcast": podcast]).podcast?.sticky
        }
        XCTAssertEqual(sticky(true), true)
        XCTAssertEqual(sticky(false), false)
        XCTAssertNil(sticky(NSNull()))
        XCTAssertNil(sticky(nil))
    }

    func testTheContinuousSwitchIsOnOffOrAbsent() {
        func continuous(_ value: Any?) -> Bool? {
            var podcast: [String: Any] = ["caption": "Génesis 2"]
            if let value { podcast["continuous"] = value }
            return state(["mode": "reader", "podcast": podcast]).podcast?.continuous
        }
        XCTAssertEqual(continuous(true), true)
        XCTAssertEqual(continuous(false), false)
        XCTAssertNil(continuous(NSNull()))
        XCTAssertNil(continuous(nil))
    }

    // MARK: The player's speed

    func testATapOnTheTimelineSeeksThatFarAlongIt() {
        let track = CGRect(x: 10, y: 0, width: 200, height: 4)
        XCTAssertEqual(PodcastControl.trackShare(at: 110, of: track), 0.5)
        XCTAssertEqual(PodcastControl.trackShare(at: 0, of: track), 0)
        XCTAssertEqual(PodcastControl.trackShare(at: 400, of: track), 1)
        XCTAssertEqual(PodcastControl.trackShare(at: 50, of: .zero), 0)
    }

    func testTheSpeedButtonSaysTheRateAsWrittenInPortuguese() {
        XCTAssertEqual(PodcastControl.speedTitle(1), "1×")
        XCTAssertEqual(PodcastControl.speedTitle(1.1), "1,1×")
        XCTAssertEqual(PodcastControl.speedTitle(0.5), "0,5×")
        XCTAssertEqual(PodcastControl.speedTitle(2), "2×")
        // The slider's stops: tenths, within ½× and 2× (owner).
        XCTAssertEqual(SpeedPicker.snap(1.234), 1.25, accuracy: 0.0001)
        XCTAssertEqual(SpeedPicker.snap(1.04), 1.05, accuracy: 0.0001)
        XCTAssertEqual(PodcastControl.speedTitle(1.05), "1,05×")
        XCTAssertEqual(SpeedPicker.snap(3), 2)
        XCTAssertEqual(SpeedPicker.snap(0.1), 0.5)
        // The usual speeds a tap each, as the web's (owner: B).
        XCTAssertEqual(SpeedPicker.presets, [0.8, 1, 1.2, 1.5, 2])
    }

    func testThePlayerIsTuckedOnlyWhenSaidSo() throws {
        XCTAssertFalse(try XCTUnwrap(try fixture("reader-podcast").podcast).collapsed)
        XCTAssertFalse(state(["mode": "reader", "podcast": ["caption": "Génesis 2"]]).podcast?.collapsed ?? true)
        XCTAssertTrue(state(["mode": "reader", "podcast": ["caption": "Génesis 2", "collapsed": true]])
            .podcast?.collapsed ?? false)
    }

    func testTuckedThePlayerLeavesAPillAndGivesTheTextTheCardsRoom() throws {
        var reader = try fixture("reader-podcast")
        XCTAssertTrue(ChromeViewController.podcastShows(reader) == (card: true, pill: false))
        let podcast = try XCTUnwrap(reader.podcast)
        XCTAssertEqual(ChromeViewController.podcastInset(podcast, card: 160, toolbar: 48), 112 + PodcastControl.gap)
        XCTAssertEqual(ChromeViewController.podcastInset(nil, card: 160, toolbar: 48), 0)

        reader.podcast?.collapsed = true
        XCTAssertTrue(ChromeViewController.podcastShows(reader) == (card: false, pill: true))
        XCTAssertEqual(ChromeViewController.podcastInset(reader.podcast, card: 160, toolbar: 48), 0)
        reader.mode = .search
        XCTAssertTrue(ChromeViewController.podcastShows(reader) == (card: false, pill: false))
    }

    /// Review: on iOS 15 (no sheet) the +365 page's player never showed: only the reader's did.
    func testThePlanPageShowsThePlayerToo() throws {
        let page = try fixture("page-podcast")
        XCTAssertNotNil(page.podcast)
        XCTAssertTrue(ChromeViewController.podcastShows(page) == (card: !page.podcast!.collapsed, pill: page.podcast!.collapsed))
        var none = page
        none.podcast = nil
        XCTAssertTrue(ChromeViewController.podcastShows(none) == (card: false, pill: false))
    }

    func testTheArrowsComeBackEitherSideOfThePill() throws {
        var reader = try fixture("reader-podcast")
        XCTAssertFalse(ChromeViewController.toolbarShows(reader, verticalBar: false), "the card has the toolbar's place")
        reader.podcast?.collapsed = true
        XCTAssertTrue(ChromeViewController.toolbarShows(reader, verticalBar: false))
        // In the vertical bar the arrows are in its column: no empty glass.
        XCTAssertFalse(ChromeViewController.toolbarShows(reader, verticalBar: true))
        reader.podcast = nil
        XCTAssertTrue(ChromeViewController.toolbarShows(reader, verticalBar: true))
        reader.filterOpen = true
        XCTAssertFalse(ChromeViewController.toolbarShows(reader, verticalBar: false))
    }

    func testThePlanPageGivesThePillTheArrowsRoomBack() throws {
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        var reader = try fixture("reader-podcast")
        reader.chapterNavigation = true
        reader.inert = false
        chrome.apply(reader)
        XCTAssertGreaterThan(chrome.podcastArrowsRoom, 0, "beside the reader's arrows")
        var page = try fixture("page-podcast")
        page.podcast?.collapsed = true
        chrome.apply(page)
        XCTAssertEqual(chrome.podcastArrowsRoom, 0)
        XCTAssertEqual(chrome.podcastPillCenter.constant, 0)
        XCTAssertEqual(chrome.podcastPillWidth.constant, -32, "the screen less the bar margins")
    }

    /// The folded Duo: the player covers the column's foot, and its ⏮ ⏭ stand in for ‹ ›.
    func testTheVerticalBarsToolbarGivesWayToThePlayer() throws {
        var reader = try fixture("reader-podcast")
        reader.chapterNavigation = true
        XCTAssertFalse(ChromeViewController.systemToolbarShows(reader), "a player is up")
        reader.podcast = nil
        XCTAssertTrue(ChromeViewController.systemToolbarShows(reader))
        reader.filterOpen = true
        XCTAssertFalse(ChromeViewController.systemToolbarShows(reader))
    }

    /// Short screens (the folded Duo, half open, a phone on its side) get the tighter card.
    func testTheCardIsTighterOnShortScreens() {
        XCTAssertTrue(PodcastControl.isCompact(height: 678))
        XCTAssertTrue(PodcastControl.isCompact(height: 390))
        XCTAssertFalse(PodcastControl.isCompact(height: 874))
        let tight = PodcastControl()
        let loose = PodcastControl()
        tight.setCompact(true)
        func height(_ card: PodcastControl) -> CGFloat {
            card.systemLayoutSizeFitting(CGSize(width: 360, height: UIView.layoutFittingCompressedSize.height),
                                         withHorizontalFittingPriority: .required,
                                         verticalFittingPriority: .fittingSizeLevel).height
        }
        XCTAssertLessThan(height(tight), height(loose))
    }

    /// The 🎧 closes a chapter's player: its ✕ stays only on the +365 page and in a plan day («Terminar»).
    func testTheCloseIsOnlyWhereNoHeadphonesCloseThePlayer() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.canClose = true
        podcast.inPlan = false
        XCTAssertFalse(PodcastPill.showsClose(podcast, picker: true))
        XCTAssertTrue(PodcastPill.showsClose(podcast, picker: false))
        podcast.inPlan = true
        XCTAssertTrue(PodcastPill.showsClose(podcast, picker: true))
        podcast.canClose = false
        XCTAssertFalse(PodcastPill.showsClose(podcast, picker: false))
    }

    /// The player's sheet keeps its content on the screen's centre, as the page's text is: the open Duo's
    /// status column on the right left it 42 pt off.
    func testThePlayerSheetCentresOnTheScreenNotTheSafeArea() {
        let extra = PlayerSheetController.centring(left: 0, right: 84)
        XCTAssertEqual(extra.leading, 84)
        XCTAssertEqual(extra.trailing, 0)
        let even = PlayerSheetController.centring(left: 20, right: 20)
        XCTAssertEqual(even.leading, 0)
        XCTAssertEqual(even.trailing, 0)
    }

    /// The floating card's grabber, as the sheet's: a drag down tucks the card, a drag up shows the mini's card.
    func testTheGrabbersDragGoesTheRightWayAndFarEnough() {
        XCTAssertTrue(Grabber.settles(translation: 60, velocity: 0, down: true))
        XCTAssertTrue(Grabber.settles(translation: 5, velocity: 900, down: true))
        XCTAssertFalse(Grabber.settles(translation: -60, velocity: -900, down: true))
        XCTAssertFalse(Grabber.settles(translation: 10, velocity: 100, down: true))
        XCTAssertTrue(Grabber.settles(translation: -60, velocity: 0, down: false))
        XCTAssertFalse(Grabber.settles(translation: 60, velocity: 900, down: false))
    }

    /// The bars and the player centre on the screen, as the text, except in the folded Duo's narrow column.
    func testTheBarsCentreOnTheScreenExceptInTheFoldedDuosColumn() {
        XCTAssertTrue(ChromeViewController.centresOnScreen(fold: 0, verticalBar: false, width: 390))
        XCTAssertFalse(ChromeViewController.centresOnScreen(fold: 0, verticalBar: true, width: 466))
        XCTAssertTrue(ChromeViewController.centresOnScreen(fold: 0, verticalBar: true, width: 951))
        XCTAssertFalse(ChromeViewController.centresOnScreen(fold: 40, verticalBar: true, width: 951))
    }

    /// The player's side panel and how the text yields, with Android's numbers (ChromeStateTest.kt).
    func testTheSidePlayerIsOnTheRightOfAScreenWiderThanTall() {
        XCTAssertEqual(PlayerSide.width(914, 411), 300)
        XCTAssertEqual(PlayerSide.width(411, 914), 0)
        XCTAssertEqual(PlayerSide.width(640, 360), 256, "a small phone: 40% of its width")
        XCTAssertEqual(PlayerSide.mini(300), 80)
        XCTAssertEqual(PlayerSide.mini(120), 60)
        XCTAssertTrue(PlayerSide.inMargin(1100, 80))
        XCTAssertFalse(PlayerSide.inMargin(900, 80))
        XCTAssertFalse(PlayerSide.inMargin(700, 80))
        XCTAssertFalse(PlayerSide.inMargin(1100, 300))
        XCTAssertTrue(PlayerSide.inMargin(1920, 300))
        XCTAssertEqual(PlayerSide.shift(1100, 80), 0)
        XCTAssertEqual(try XCTUnwrap(PlayerSide.shift(914, 80)), 8 + 80 - 0.095 * 914, accuracy: 0.01)
        XCTAssertEqual(try XCTUnwrap(PlayerSide.shift(1450, 300)), 300 + 8 - 0.205 * 1450, accuracy: 0.01)
        XCTAssertNil(PlayerSide.shift(1100, 300), "even the whole left margin can't clear the card: it reflows")
        XCTAssertNil(PlayerSide.shift(700, 80))
    }

    func testTheSidePlayersInsetsTiltTheTextBeforeTheyReflowIt() throws {
        let tilted = PlayerSide.insets(side: 300, collapsed: false, reader: true, screenWidth: 1450, systemRight: 20)
        XCTAssertEqual(tilted.right, 20, "only the system bar")
        XCTAssertEqual(tilted.shift, try XCTUnwrap(PlayerSide.shift(1450, 300, gap: 16)), accuracy: 0.01, "the card's 16 of air")
        let reflowed = PlayerSide.insets(side: 300, collapsed: false, reader: true, screenWidth: 1100, systemRight: 20)
        XCTAssertEqual(reflowed.right, 336, "the card, 16 of air, the system bar")
        XCTAssertEqual(reflowed.shift, 0)
        // Review: scrolling, the column's margin is wider: an iPad 11"'s text shifts, pages reflow.
        let scrolled = PlayerSide.insets(side: 300, collapsed: false, reader: true, screenWidth: 1194, systemRight: 0, scrolling: true)
        XCTAssertEqual(scrolled.right, 0)
        XCTAssertEqual(scrolled.shift, 316 - 0.225 * 1194, accuracy: 0.01)
        XCTAssertEqual(PlayerSide.insets(side: 300, collapsed: false, reader: true, screenWidth: 1194, systemRight: 0).right, 316)
        // Tucked to the strip on a phone: its width on the right.
        let strip = PlayerSide.insets(side: 300, collapsed: true, reader: true, screenWidth: 700, systemRight: 0)
        XCTAssertEqual(strip.right, 96)
        // A page reflows, never tilts.
        let page = PlayerSide.insets(side: 300, collapsed: false, reader: false, screenWidth: 1450, systemRight: 0)
        XCTAssertEqual(page.right, 316)
        XCTAssertEqual(page.shift, 0)
        // The tucked strip leaves a wide page alone (owner), a narrow page keeps its room.
        let wideStrip = PlayerSide.insets(side: 300, collapsed: true, reader: false, screenWidth: 1210, systemRight: 20)
        XCTAssertEqual(wideStrip.right, 20)
        XCTAssertEqual(PlayerSide.insets(side: 300, collapsed: true, reader: false, screenWidth: 874, systemRight: 0).right, 96)
        XCTAssertEqual(ChromeInsets(top: 1, bottom: 2, collapsed: true, right: 3, shift: 4).dictionary["right"] as? CGFloat, 3)
        XCTAssertEqual(ChromeInsets(top: 1, bottom: 2, collapsed: true, right: 3, shift: 4).dictionary["shift"] as? CGFloat, 4)
    }

    /// Wider than tall, not a size class (an iPad is regular both ways); never in the Duo's vertical bar.
    func testSidewaysIsWiderThanTallOutsideTheVerticalBar() {
        XCTAssertTrue(ChromeViewController.isSideways(size: CGSize(width: 1210, height: 834), verticalBar: false, pad: true))
        XCTAssertFalse(ChromeViewController.isSideways(size: CGSize(width: 834, height: 1210), verticalBar: false, pad: true))
        XCTAssertFalse(ChromeViewController.isSideways(size: CGSize(width: 951, height: 466), verticalBar: true, pad: true))
        // An iPhone turned keeps the passage and the sheet at the foot (owner).
        XCTAssertFalse(ChromeViewController.isSideways(size: CGSize(width: 874, height: 402), verticalBar: false, pad: false))
    }

    /// The passage is centred beside the arrows, so its room is twice the way from the centre to them (iPhone Air: Macabeus 10).
    func testAutoScrollWaitsWhileThePlayerIsOn() throws {
        var state = try fixture("reader")
        state.autoScrollAvailable = true
        state.podcast = nil
        state.listening = false
        state.inert = false
        let chrome = ChromeViewController()
        chrome.barButtonsShown = Set(ReaderMenu.BarButton.allCases)
        _ = chrome.readerRightItems(state)
        XCTAssertTrue(chrome.autoScrollItem.isEnabled)
        state.listening = true
        _ = chrome.readerRightItems(state)
        XCTAssertTrue(chrome.barSplit.left.contains(.autoScroll), "it keeps its place, beside ⋯")
        XCTAssertFalse(chrome.autoScrollItem.isEnabled)
    }

    func testPodcastBadgeFollowsTheState() throws {
        var state = try fixture("reader")
        state.podcastBadge = true
        let chrome = ChromeViewController()
        chrome.barButtonsShown = Set(ReaderMenu.BarButton.allCases)
        _ = chrome.readerRightItems(state)
        XCTAssertTrue(chrome.podcastItem.accessibilityLabel?.contains("por ler hoje") == true)
        if #available(iOS 26.0, *) { XCTAssertNotNil(chrome.podcastItem.badge) }
        state.podcastBadge = false
        _ = chrome.readerRightItems(state)
        if #available(iOS 26.0, *) { XCTAssertNil(chrome.podcastItem.badge) }
    }

    func testPodcastStarShinesWhileUpToDate() throws {
        var state = try fixture("reader-podcast")
        XCTAssertTrue(state.podcastUpToDate)
        let chrome = ChromeViewController()
        chrome.barButtonsShown = Set(ReaderMenu.BarButton.allCases)
        _ = chrome.readerRightItems(state)
        let lit = try XCTUnwrap(UIImage(named: "Mais365StarLit"))
        XCTAssertEqual(chrome.podcastItem.image?.size, lit.size)
        // Its own colours: tinted, the glow would be the star's, a shadow on light.
        XCTAssertEqual(chrome.podcastItem.image?.renderingMode, .alwaysOriginal)
        XCTAssertTrue(chrome.podcastItem.accessibilityLabel?.contains("leituras em dia") == true)
        state.podcastUpToDate = false
        _ = chrome.readerRightItems(state)
        XCTAssertNotEqual(chrome.podcastItem.image?.size, lit.size)
        XCTAssertEqual(chrome.podcastItem.accessibilityLabel, "+365: ler um pouco por dia")
    }

    func testSidewaysButtonsAreSharedEvenly() {
        let all = Set(ReaderMenu.BarButton.allCases)
        // 852 pt: ⋯ and all seven fit; at 600 pt, Share and Auto-scroll go first.
        let shown = ReaderMenu.barButtons(width: 852, reserve: 200, available: all, sideways: true)
        XCTAssertEqual(shown, all)
        XCTAssertEqual(ReaderMenu.barButtons(width: 600, reserve: 200, available: all, sideways: true),
                       [.search, .bookmarks, .listen, .podcast, .appearance])
        let sides = ReaderMenu.split(shown, balanced: true)
        // ⋯ counts on the left: 1 + left == right, or one more on the left.
        XCTAssertTrue(1 + sides.left.count - sides.right.count >= 0 && 1 + sides.left.count - sides.right.count <= 1)
        XCTAssertEqual(Set(sides.left + sides.right), shown)
        XCTAssertEqual(sides.right.first, .search, "search keeps the corner")
        XCTAssertEqual(sides.left, [.appearance, .autoScroll, .podcast])
        XCTAssertEqual(sides.right, [.search, .bookmarks, .share, .listen])
        // Upright with Auto-scroll and Share in ⋯, Listen stays right.
        let narrow = ReaderMenu.split([.search, .bookmarks, .listen, .podcast, .appearance], balanced: false)
        XCTAssertEqual(narrow.left, [.appearance, .podcast])
        XCTAssertEqual(narrow.right, [.search, .bookmarks, .listen])
        let upright = ReaderMenu.split(shown, balanced: false)
        XCTAssertEqual(upright.left, [.appearance, .autoScroll, .podcast])
        XCTAssertEqual(upright.right, [.search, .bookmarks, .share, .listen])
    }

    func testBarButtonsFollowPriorityAsWidthShrinks() {
        let all = Set(ReaderMenu.BarButton.allCases)
        XCTAssertEqual(ReaderMenu.barButtons(width: 900, reserve: 160, available: all), all)
        // 393 pt portrait: five slots, Share goes to ⋯ first.
        XCTAssertEqual(ReaderMenu.barButtons(width: 393, reserve: 0, available: all), all.subtracting([.share, .autoScroll]))
        XCTAssertEqual(ReaderMenu.barButtons(width: 200, reserve: 0, available: all), [.search, .bookmarks])
        XCTAssertEqual(Array(ReaderMenu.BarButton.allCases.prefix(5)), [.search, .bookmarks, .listen, .podcast, .appearance])
        // Absent buttons don't take a slot.
        XCTAssertTrue(ReaderMenu.barButtons(width: 393, reserve: 0, available: [.bookmarks, .appearance, .share]).contains(.share))
    }

    func testThePassageRoomIsWhatIsLeftOfTheCentreBesideTheArrows() {
        XCTAssertEqual(ChromeViewController.passageRoom(toolbarWidth: 420, arrows: true, sideways: false), 420 - 2 * (16 + 100 + 12 + 5))
        XCTAssertEqual(ChromeViewController.passageRoom(toolbarWidth: 420, arrows: false, sideways: false), 420 - 2 * (16 + 5))
        XCTAssertEqual(ChromeViewController.passageRoom(toolbarWidth: 1000, arrows: true, sideways: true), 600)
        XCTAssertEqual(ChromeViewController.passageRoom(toolbarWidth: 100, arrows: true, sideways: false), 0)
    }

    /// Sideways the toolbar is only the arrows: the passage is up top; they stay with the side player up (owner).
    func testSidewaysTheToolbarIsOnlyTheArrows() throws {
        var reader = try fixture("reader")
        reader.podcast = nil
        reader.chapterNavigation = true
        XCTAssertTrue(ChromeViewController.toolbarShows(reader, verticalBar: false, sideways: true))
        reader.chapterNavigation = false
        reader.filterPlaceholder = nil
        XCTAssertFalse(ChromeViewController.toolbarShows(reader, verticalBar: false, sideways: true), "no arrows")
        reader.chapterNavigation = true
        reader.podcast = try fixture("page-podcast").podcast
        reader.podcast?.collapsed = true
        XCTAssertTrue(ChromeViewController.toolbarShows(reader, verticalBar: false, sideways: true), "the arrows stay with the strip up")
    }

    // Review: turned with the bars hidden and +365 playing, the pill kept the
    // other way up's alpha. Only an iPad goes sideways, which the simulator's
    // traits are told it is.
    func testThePassagePillFollowsATurnWithThePlayerUp() throws {
        guard #available(iOS 17.0, *) else { throw XCTSkip("trait overrides are iOS 17+") }
        let chrome = ChromeViewController()
        chrome.traitOverrides.userInterfaceIdiom = .pad
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = chrome
        window.frame = CGRect(x: 0, y: 0, width: 820, height: 1180)
        window.isHidden = false
        defer { window.isHidden = true }
        window.layoutIfNeeded()
        var reader = try fixture("reader")
        reader.podcast = try fixture("page-podcast").podcast
        reader.podcast?.collapsed = true
        reader.collapsed = true
        reader.inert = false
        chrome.apply(reader)
        XCTAssertFalse(chrome.sideways)
        XCTAssertEqual(chrome.compactPassage.alpha, 0, "the player names the passage upright")
        window.frame = CGRect(x: 0, y: 0, width: 1180, height: 820)
        window.layoutIfNeeded()
        // The bars are applied again on a later turn of the run loop: a slow runner outran a fixed wait.
        let deadline = Date().addingTimeInterval(5)
        while chrome.compactPassage.alpha != 1, Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
        XCTAssertTrue(chrome.sideways)
        XCTAssertEqual(chrome.compactPassage.alpha, 1)
    }

    /// The floating card has no ⌄: its grabber tucks it, and VoiceOver has the action.
    func testTheFloatingCardHasAGrabberNotAChevron() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.context = nil
        var sent: [String] = []
        let control = PodcastControl()
        control.send = { id, _ in sent.append(id) }
        control.floatsLikeTheSheet()
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        XCTAssertTrue(try button(control, label: "Esconder o leitor").isHidden)
        try button(control, label: "Minimizar o leitor").sendActions(for: .primaryActionTriggered)
        let action = try XCTUnwrap(control.accessibilityCustomActions?.first { $0.name == "Minimizar o leitor" })
        _ = action.actionHandler?(action)
        XCTAssertEqual(sent, ["podcast-collapse", "podcast-collapse"])
    }

    /// Blind playtest: the picker was not found while the player was up. The card's title and the mini
    /// each have a VoiceOver action that chooses book and chapter.
    func testTheCardsTitleAndTheMiniHaveAChooseBookAndChapterAction() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        var sent: [String] = []
        let card = PodcastControl()
        card.onPassage = { sent.append("card") }
        card.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        XCTAssertEqual(card.passageButton.accessibilityHint, "Escolher livro e capítulo")
        let cardAction = try XCTUnwrap(card.passageButton.accessibilityCustomActions?.first)
        XCTAssertEqual(cardAction.name, "Escolher livro e capítulo")
        _ = cardAction.actionHandler?(cardAction)
        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        pill.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        let zone = try button(pill, label: "Mostrar o leitor")
        let pillAction = try XCTUnwrap(zone.accessibilityCustomActions?.first)
        XCTAssertEqual(pillAction.name, "Escolher livro e capítulo")
        _ = pillAction.actionHandler?(pillAction)
        XCTAssertEqual(sent, ["card", "passage"])
        // The +365 page has no picker: no action.
        pill.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        XCTAssertNil(zone.accessibilityCustomActions)
    }

    /// +365 page: tapping the floating mini's title expands it, as it does in the reader.
    func testTheFloatingMiniExpandsOnThePageToo() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        var sent: [String] = []
        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        pill.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        let zone = try button(pill, label: "Mostrar o leitor")
        XCTAssertTrue(zone.isUserInteractionEnabled)
        zone.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-expand"])
        // In the sheet the page's title stays plain text: its grabber opens the card.
        pill.dropsGlass()
        pill.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        XCTAssertFalse(views(UIButton.self, in: pill).contains { $0.isUserInteractionEnabled && $0.accessibilityLabel == "Mostrar o leitor" })
    }

    /// Blind playtest: a chapter's own audio was «Ouvir o +365».
    func testPlaySaysWhatItPlays() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        XCTAssertEqual(podcast.toggleLabel, "Pausar o +365")
        podcast.context = nil
        podcast.caption = "Mateus 5"
        podcast.playing = false
        XCTAssertEqual(podcast.toggleLabel, "Ouvir Mateus 5")
    }

    /// Owner: the chapter's audio is a top bar button of its own, not in ⋯.
    func testListeningIsATopBarButtonNotInTheMenu() throws {
        var state = try fixture("reader")
        func titles(_ menu: UIMenu) -> [String] {
            menu.children.flatMap { ($0 as? UIMenu).map(titles) ?? [($0 as? UIAction)?.title ?? ""] }
        }
        let all = Set(ReaderMenu.BarButton.allCases)
        XCTAssertFalse(titles(ReaderMenu.make(state, onBar: all) { _ in }).contains("Ouvir este capítulo"))
        XCTAssertTrue(titles(ReaderMenu.make(state, onBar: all.subtracting([.listen])) { _ in }).contains("Ouvir este capítulo") == state.listenAvailable)
        let chrome = ChromeViewController()
        chrome.barButtonsShown = all
        XCTAssertTrue(chrome.readerRightItems(state).contains(chrome.listenItem))
        XCTAssertEqual(chrome.listenItem.title, "Ouvir este capítulo")
        // Owner: kept while its player is open, selected, and a tap on it closes the player.
        state.listening = true
        XCTAssertTrue(chrome.readerRightItems(state).contains(chrome.listenItem))
        if #available(iOS 26.0, *) { XCTAssertEqual(chrome.listenItem.style, .prominent) }
        state.inert = true
        _ = chrome.readerRightItems(state)
        XCTAssertTrue(chrome.listenItem.isEnabled, "it stays tappable while listening: it is the player's close")
        XCTAssertEqual(chrome.listenItem.title, "Fechar o leitor")
        state.inert = false
        state.listening = false
        _ = chrome.readerRightItems(state)
        if #available(iOS 26.0, *) { XCTAssertEqual(chrome.listenItem.style, .plain) }
        XCTAssertEqual(chrome.listenItem.title, "Ouvir este capítulo")
        state.listenAvailable = false
        XCTAssertFalse(chrome.readerRightItems(state).contains(chrome.listenItem))
    }

    func testTheCardsChevronTucksItAndThePillsBringsItBack() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        var sent: [String] = []
        let control = PodcastControl()
        control.send = { id, _ in sent.append(id) }
        control.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        try XCTUnwrap(views(UIButton.self, in: control).first { $0.accessibilityLabel == "Esconder o leitor" })
            .sendActions(for: .primaryActionTriggered)

        podcast.collapsed = true
        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        let buttons = views(UIButton.self, in: pill)
        let pause = try XCTUnwrap(buttons.first { $0.accessibilityLabel == "Pausar o +365" })
        pause.sendActions(for: .primaryActionTriggered)
        // One tap zone brings the card back; the passage lives in it.
        try XCTUnwrap(buttons.first { $0.accessibilityLabel == "Mostrar o leitor" })
            .sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-collapse", "podcast-toggle", "podcast-expand"])

        podcast.playing = false
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        XCTAssertEqual(pause.accessibilityLabel, "Ouvir o +365")
    }

    /// Owner: on iOS the card's buttons gave no feedback when pressed.
    func testTheCardsButtonsShowAPress() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let control = PodcastControl()
        control.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        let back = try XCTUnwrap(views(UIButton.self, in: control).first { $0.accessibilityLabel == "Recuar 15 segundos" })
        let fill = { back.configuration?.background.backgroundColor ?? .clear }
        XCTAssertEqual(fill(), .clear)
        // Out of a window UIKit doesn't run it on its own: run as it would.
        let update = try XCTUnwrap(back.configurationUpdateHandler)
        back.isHighlighted = true
        update(back)
        XCTAssertNotEqual(fill(), .clear)
        back.isHighlighted = false
        update(back)
        XCTAssertEqual(fill(), .clear)
    }

    /// iPhone Air, Dec 4: playback died ~40 minutes in, three times. Each state (once a second while
    /// playing) copied the pills' title transformer back from their configuration, and UIKit wraps it
    /// anew every time (4 stack frames a copy): 2468 layers deep, laying a pill out overflowed the stack.
    func testStatesDontNestThePillsTitleTransformer() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let control = card(podcast)
        let auto = try XCTUnwrap(views(UIButton.self, in: control).first { $0.accessibilityLabel == "Reprodução contínua" })
        // A probe in the pill's place: how deep the stack is when the pill's transformer reaches it.
        var depth = 0
        auto.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            depth = Thread.callStackSymbols.count
            return attributes
        }
        _ = auto.configuration?.titleTextAttributesTransformer?(AttributeContainer())
        let start = depth
        for i in 0..<300 {
            podcast.continuous = i % 2 == 0
            control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        }
        depth = 0
        let styled = try XCTUnwrap(auto.configuration?.titleTextAttributesTransformer?(AttributeContainer()))
        // Copied back, the probe sat 1200 frames deeper; set afresh, it's gone, the shared style in its place.
        XCTAssertLessThanOrEqual(depth, start + 8)
        XCTAssertEqual(styled.uiKit.font?.pointSize, 13)
    }

    /// Review: the sleep and output pills were still written back with each state.
    func testStatesDontNestTheSleepAndOutputPillsTransformers() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let control = card(podcast)
        let buttons = views(UIButton.self, in: control)
        let sleep = try XCTUnwrap(buttons.first { $0.accessibilityLabel?.hasPrefix("Temporizador") == true })
        let output = try XCTUnwrap(buttons.first { $0.accessibilityLabel == "Reproduzir em" })
        for button in [sleep, output] {
            var depth = 0
            button.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
                depth = Thread.callStackSymbols.count
                return attributes
            }
            _ = button.configuration?.titleTextAttributesTransformer?(AttributeContainer())
            let start = depth
            for _ in 0..<300 {
                control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
            }
            depth = 0
            _ = button.configuration?.titleTextAttributesTransformer?(AttributeContainer())
            XCTAssertLessThanOrEqual(depth, start + 8)
        }
    }

    /// Review: the hidden bars' small passage was rewritten the same way with each state.
    func testStatesDontNestTheCompactPassagesTransformer() throws {
        var reader = try fixture("reader")
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        chrome.configureReader(reader)
        let pill = chrome.compactPassage
        var depth = 0
        pill.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            depth = Thread.callStackSymbols.count
            return attributes
        }
        _ = pill.configuration?.titleTextAttributesTransformer?(AttributeContainer())
        let start = depth
        for i in 0..<300 {
            // A new passage each time: the unchanged one isn't written at all.
            reader.passageLabel = "Génesis \(i % 2 + 1)"
            chrome.configureReader(reader)
        }
        depth = 0
        _ = pill.configuration?.titleTextAttributesTransformer?(AttributeContainer())
        XCTAssertLessThanOrEqual(depth, start + 8)
    }

    /// Owner: pressed, the title's grey reached the grabber and the output's name under it.
    func testTheTitlesPressHugsTheTitle() throws {
        let control = card(try XCTUnwrap(try fixture("reader-podcast").podcast))
        let title = control.passageButton
        title.isHighlighted = true
        title.updateConfiguration()
        XCTAssertEqual(title.configuration?.background.backgroundInsets.bottom, 8)
        XCTAssertGreaterThanOrEqual(title.bounds.height, 44)
    }

    /// Owner: dragging on iOS showed «a black or white bar», not the verse (a label floating over the
    /// scrubber, flattened by iOS 26's glass). The verse now takes the line under the title while the
    /// drag lasts, through the state's updates, and the output's name comes back on release.
    func testADragNamesTheVerseUnderTheTitle() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.verses = [PodcastVerse(verse: 1, at: 0), PodcastVerse(verse: 2, at: 60), PodcastVerse(verse: 3, at: 120)]
        let control = card(podcast)
        let slider = try XCTUnwrap(views(UISlider.self, in: control).first)
        let line = { self.views(UILabel.self, in: control).first { ($0.text ?? "").hasPrefix("Versículo") }?.text }
        slider.sendActions(for: .touchDown)
        slider.value = 70
        slider.sendActions(for: .valueChanged)
        XCTAssertEqual(line(), "Versículo 2")
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        XCTAssertEqual(line(), "Versículo 2")
        slider.sendActions(for: .touchUpInside)
        XCTAssertNil(line())
    }

    /// Owner: dragged to the end, it sought to unknown places. After the finger lifted, iOS went on sending
    /// the raw position: each sought again, the last ones in the next chapter, the first one having gone on.
    func testTheSlidersEchoesAfterAReleaseDontSeek() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.verses = [PodcastVerse(verse: 1, at: 0), PodcastVerse(verse: 2, at: 60), PodcastVerse(verse: 3, at: 120)]
        var sought: [Double] = []
        let control = card(podcast) { id, data in
            if id == "podcast-seek", let seconds = data["seconds"] as? Double { sought.append(seconds) }
        }
        let slider = try XCTUnwrap(views(UISlider.self, in: control).first)
        slider.sendActions(for: .touchDown)
        slider.value = slider.maximumValue
        slider.sendActions(for: .touchUpInside)
        XCTAssertEqual(sought.map { $0.rounded() }, [120])
        // The echo, after a state has come in.
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        slider.value = slider.maximumValue
        slider.sendActions(for: .valueChanged)
        XCTAssertEqual(sought.map { $0.rounded() }, [120])
        XCTAssertLessThan(slider.value, slider.maximumValue)
        // Later, a change is a new one (VoiceOver's swipe).
        RunLoop.current.run(until: Date().addingTimeInterval(PodcastControl.releaseEcho + 0.1))
        slider.value = 30
        slider.sendActions(for: .valueChanged)
        XCTAssertEqual(sought.map { $0.rounded() }, [120, 30])
    }

    /// Owner: changing the speed on iOS changed the speed pill's size (and so the row around it).
    func testTheSpeedPillKeepsItsWidthWhateverTheSpeed() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.rate = 1
        let control = card(podcast)
        let speed = try XCTUnwrap(views(UIButton.self, in: control).first { $0.accessibilityLabel == "Velocidade" })
        let one = speed.bounds.width
        for rate in [0.55, 1.25, 2.0] {
            podcast.rate = rate
            control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
            control.layoutIfNeeded()
            XCTAssertEqual(speed.bounds.width, one, accuracy: 0.5, "\(rate)")
        }
    }

    private func card(_ podcast: PodcastState, send: ((String, [String: Any]) -> Void)? = nil) -> PodcastControl {
        let control = PodcastControl()
        control.send = send
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        control.frame = CGRect(x: 0, y: 0, width: 370, height: 300)
        control.layoutIfNeeded()
        return control
    }

    /// Out of a window a hidden pill's stack isn't laid out again by layoutIfNeeded alone.
    private func relayout(_ control: UIView) {
        control.setNeedsUpdateConstraints()
        control.updateConstraintsIfNeeded()
        control.setNeedsLayout()
        control.layoutIfNeeded()
    }

    private func box(_ view: UIView, in control: UIView) -> CGRect { view.convert(view.bounds, to: control) }

    private func button(_ control: UIView, label: String? = nil, title: String? = nil) throws -> UIButton {
        try XCTUnwrap(views(UIButton.self, in: control).first {
            (label == nil || $0.accessibilityLabel == label) && (title == nil || $0.configuration?.title == title)
        }, "no button \(label ?? title ?? "")")
    }

    func testTheCardsHeaderHasTheChevronLeadingAndTheTitleCentred() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.context = nil
        let control = card(podcast)
        let collapse = try button(control, label: "Esconder o leitor")
        let sleep = try button(control, label: "Temporizador")
        let passage = try button(control, title: "Génesis 5")
        XCTAssertLessThan(box(collapse, in: control).minX, 16)
        // 🌙 is a pill in the chips row with the others (owner), not top right.
        XCTAssertGreaterThan(box(sleep, in: control).minY, box(passage, in: control).maxY)
        XCTAssertEqual(box(passage, in: control).midX, 185, accuracy: 1)
        XCTAssertEqual(box(collapse, in: control).midY, box(passage, in: control).midY, accuracy: 1)
        // The card's ✕ only where no 🎧 closes the player (testTheCloseIsInTheCardNotTheMini): none for a
        // chapter's own audio in the reader.
        podcast.inPlan = false
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        let labels = views(UIButton.self, in: control).filter { !$0.isHidden }.compactMap(\.accessibilityLabel)
        XCTAssertFalse(labels.contains("Fechar o leitor"))
        XCTAssertFalse(labels.contains("Terminar"))
        XCTAssertFalse(labels.contains("Deslocar o texto em vez de ouvir"))
    }

    func testTheSleepMenuSendsTheMinutes() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("UIAction.performWithSender is iOS 16+") }
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.sleep = nil
        podcast.inPlan = false  // a plan day has no «Fim do capítulo»
        var sent: [(String, Int?)] = []
        let control = card(podcast) { id, extra in sent.append((id, extra["minutes"] as? Int)) }
        let sleep = try button(control, label: "Temporizador")
        func actions(_ menu: UIMenu?) -> [UIAction] {
            (menu?.children ?? []).flatMap { ($0 as? UIMenu).map { actions($0) } ?? [$0 as? UIAction].compactMap { $0 } }
        }
        XCTAssertTrue(sleep.showsMenuAsPrimaryAction)
        XCTAssertEqual(actions(sleep.menu).map(\.title),
                       ["15 minutos", "30 minutos", "45 minutos", "60 minutos", "Fim do capítulo"])
        XCTAssertEqual(sleep.accessibilityLabel, "Temporizador")
        XCTAssertNil(sleep.configuration?.title)
        XCTAssertEqual(sleep.configuration?.image, UIImage(systemName: "moon"))
        for action in actions(sleep.menu) { action.performWithSender(nil, target: nil) }
        XCTAssertEqual(sent.map(\.0), Array(repeating: "podcast-sleep", count: 5))
        XCTAssertEqual(sent.map(\.1), [15, 30, 45, 60, -1])

        sent = []
        podcast.sleep = "12 min"
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        XCTAssertEqual(sleep.menu?.title, "Restam 12 min")
        XCTAssertEqual(sleep.accessibilityLabel, "Temporizador: parar em 12 min")
        XCTAssertEqual(sleep.configuration?.title, "12 min")
        XCTAssertEqual(sleep.configuration?.image, UIImage(systemName: "moon.fill"))
        let off = try XCTUnwrap(actions(sleep.menu).first { $0.title == "Desligar" })
        off.performWithSender(nil, target: nil)
        XCTAssertEqual(sent.map(\.1), [0])
    }

    func testTheTransportRowHasTheFiveButtonsAndPlayInTheMiddle() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.continuous = false
        podcast.sticky = false
        let control = card(podcast)
        let play = try button(control, label: "Pausar o +365")
        let row = ["Anterior", "Recuar 15 segundos", "Pausar o +365", "Avançar 15 segundos", "Seguinte"]
        let found = views(UIButton.self, in: control).filter { b in
            let label = b.accessibilityLabel ?? ""
            return row.contains(label) || label == "Voltar a Génesis 1" || label == "Saltar para Salmo 19"
        }
        XCTAssertEqual(found.count, 5)
        XCTAssertEqual(box(play, in: control).midX, 185, accuracy: 1)
        let ys = found.map { box($0, in: control).midY }
        XCTAssertEqual(ys.max()! - ys.min()!, 0, accuracy: 1)
        // Nothing but them in the row: the pills are below it.
        let pill = try button(control, label: "Velocidade")
        XCTAssertGreaterThan(box(pill, in: control).minY, box(play, in: control).maxY - 1)
    }

    func testThePillsRowHidesAutoAndSincronizarWhenTheyAreNotOffered() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        var sent: [String] = []
        podcast.continuous = false
        podcast.sticky = false
        let control = card(podcast) { id, _ in sent.append(id) }
        let auto = try button(control, label: "Reprodução contínua")
        let sync = try button(control, label: "O áudio segue a leitura")
        let speed = try button(control, label: "Velocidade")
        let output = try button(control, label: "Reproduzir em")
        let sleep = try button(control, label: "Temporizador")
        // «Auto ⏭» in both states; on/off is the filled (selected) state alone.
        XCTAssertEqual(auto.configuration?.title, "Auto")
        XCTAssertEqual(auto.configuration?.imagePlacement, .trailing)
        XCTAssertEqual(auto.configuration?.image, UIImage(systemName: "forward.end.fill"))
        XCTAssertEqual(sync.configuration?.title, "Sincronizar")
        XCTAssertEqual(speed.configuration?.title, "1,25×")
        XCTAssertFalse(auto.isHidden)
        XCTAssertFalse(sync.isHidden)
        XCTAssertFalse(auto.isSelected)
        XCTAssertFalse(sync.isSelected)
        // Left to right, on one line, centred together.
        XCTAssertLessThan(box(auto, in: control).maxX, box(sync, in: control).minX)
        XCTAssertLessThan(box(sync, in: control).maxX, box(speed, in: control).minX)
        XCTAssertLessThan(box(speed, in: control).maxX, box(output, in: control).minX)
        XCTAssertLessThan(box(output, in: control).maxX, box(sleep, in: control).minX)
        XCTAssertLessThanOrEqual(box(sleep, in: control).maxX, 370)
        XCTAssertEqual(box(auto, in: control).midY, box(speed, in: control).midY, accuracy: 1)
        XCTAssertEqual(box(sleep, in: control).midY, box(speed, in: control).midY, accuracy: 1)
        XCTAssertEqual((box(auto, in: control).minX + box(sleep, in: control).maxX) / 2, 185, accuracy: 1)
        auto.sendActions(for: .primaryActionTriggered)
        sync.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-continuous", "podcast-sticky"])

        podcast.continuous = true
        podcast.sticky = true
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        XCTAssertEqual(auto.configuration?.title, "Auto")
        XCTAssertEqual(auto.configuration?.imagePlacement, .trailing)
        XCTAssertEqual(auto.largeContentTitle, "Auto")
        XCTAssertTrue(auto.accessibilityTraits.contains(.selected))
        XCTAssertTrue(auto.isSelected)
        XCTAssertTrue(sync.isSelected)
        XCTAssertTrue(sync.accessibilityTraits.contains(.selected))

        podcast.sticky = nil
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        relayout(control)
        XCTAssertTrue(sync.isHidden)
        XCTAssertFalse(auto.isHidden)
        XCTAssertEqual((box(auto, in: control).minX + box(sleep, in: control).maxX) / 2, 185, accuracy: 1)

        // A plan day: the speed and the output, centred together.
        podcast.continuous = nil
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        relayout(control)
        XCTAssertTrue(auto.isHidden)
        control.layoutIfNeeded()
        XCTAssertEqual((box(speed, in: control).minX + box(sleep, in: control).maxX) / 2, 185, accuracy: 1)
    }

    /// Owner: no ✕ in the mini; the card has it where no 🎧 closes the player.
    func testTheCloseIsInTheCardNotTheMini() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let pill = PodcastPill()
        podcast.inPlan = true
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        XCTAssertTrue(try button(pill, label: "Terminar").isHidden)
        pill.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        XCTAssertTrue(try button(pill, label: "Terminar").isHidden)
        var sent: [String] = []
        let control = card(podcast)
        control.send = { id, _ in sent.append(id) }
        control.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        let end = try button(control, label: "Terminar")
        XCTAssertFalse(end.isHidden)
        end.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-close"])
        // A chapter's own player in the reader: its 🎧 closes it.
        podcast.inPlan = false
        control.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        XCTAssertTrue(try button(control, label: "Fechar o leitor").isHidden)
    }

    func testTheOutputPillIsLastInThePillsRowWithTheDevice() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let control = card(podcast)
        let output = try button(control, label: "Reproduzir em")
        XCTAssertFalse((output.accessibilityValue ?? "").isEmpty)
        // The glyph alone: the device is named in the card's subtitle, not twice.
        XCTAssertNil(output.configuration?.title)
        XCTAssertNotNil(output.configuration?.image)
        XCTAssertTrue(views(AVRoutePickerView.self, in: output).count == 1)
        let speed = try button(control, label: "Velocidade")
        XCTAssertGreaterThan(box(output, in: control).minX, box(speed, in: control).maxX - 1)
        XCTAssertEqual(box(output, in: control).midY, box(speed, in: control).midY, accuracy: 2)
    }

    func testTheMiniPlayerHasTheTapZoneToggleCloseAndAProgressBar() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        var sent: [String] = []
        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        podcast.inPlan = false
        podcast.elapsed = 30
        podcast.length = 120
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        let zone = try button(pill, label: "Mostrar o leitor")
        XCTAssertTrue(zone.accessibilityValue?.hasPrefix("Génesis, capítulo 2, ") == true)
        // The passage alone: where the sound goes is the card's subtitle (owner).
        XCTAssertTrue(views(UILabel.self, in: zone).contains { $0.text == "Génesis 2" })
        zone.sendActions(for: .primaryActionTriggered)
        XCTAssertTrue(try button(pill, label: "Fechar o leitor").isHidden, "no ✕ in the mini")
        try button(pill, label: "Pausar o +365").sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-expand", "podcast-toggle"])
        // In the sheet, its grabber opens the card: the passage picks the chapter (owner).
        pill.dropsGlass()
        sent = []
        try button(pill, label: "Escolher livro e capítulo").sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["passage"])
        // No progress line in the mini (owner, Dec 17): the card has the scrubber.
        XCTAssertTrue(views(UIProgressView.self, in: pill).isEmpty)
    }

    func testTheSleepTimerSaysWhatIsLeftBesideTheMoon() {
        XCTAssertNil(PodcastControl.sleepTitle(nil))
        XCTAssertEqual(PodcastControl.sleepTitle("12 min"), "12 min")
        XCTAssertEqual(PodcastControl.sleepTitle("Fim do capítulo"), "Fim")
        XCTAssertEqual(PodcastControl.sleepAccessibilityLabel(nil), "Temporizador")
        XCTAssertEqual(PodcastControl.sleepAccessibilityLabel("Fim do capítulo"), "Temporizador: parar no fim do capítulo")
        XCTAssertEqual(PodcastControl.sleepAccessibilityLabel("12 min"), "Temporizador: parar em 12 min")
    }

    /// The card on a 375 pt iPhone (16 pt margins): Auto, Sincronizar and the speed
    /// whole on one row, and the passage still centred with the timer's text beside 🌙.
    func testOnANarrowPhoneThePillsAndTheTimerFitAndThePassageStaysCentred() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.context = nil
        podcast.continuous = false
        podcast.sticky = true
        podcast.sleep = "Fim do capítulo"
        let control = PodcastControl()
        control.configure(podcast, passage: "1 Tessalonicenses 5", passageAccessibility: "", enabled: true)
        control.frame = CGRect(x: 0, y: 0, width: 343, height: 300)
        relayout(control)
        let pills = try ["Reprodução contínua", "O áudio segue a leitura", "Velocidade"].map { try button(control, label: $0) }
        let output = try button(control, label: "Reproduzir em")
        for pill in pills {
            let label = try XCTUnwrap(pill.titleLabel)
            XCTAssertGreaterThanOrEqual(label.bounds.width + 0.5, label.intrinsicContentSize.width, pill.configuration?.title ?? "")
        }
        let sleep = try button(control, label: "Temporizador: parar no fim do capítulo")
        let all = pills + [output, sleep]
        XCTAssertEqual(Set(all.map { box($0, in: control).midY.rounded() }).count, 1)
        XCTAssertGreaterThanOrEqual(box(pills[0], in: control).minX, 6)
        XCTAssertLessThanOrEqual(box(sleep, in: control).maxX, 343 - 6)
        // The output keeps at least its glyph.
        XCTAssertGreaterThanOrEqual(box(output, in: control).width, 28)

        let passage = try button(control, title: "1 Tessalonicenses 5")
        XCTAssertEqual(sleep.configuration?.title, "Fim")
        XCTAssertEqual(box(passage, in: control).midX, 343 / 2, accuracy: 1)
    }

    /// The timer is a pill in the chips row now, so a long title has the header's whole width.
    func testALongTitleKeepsTheWholeHeaderWidth() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.sleep = "14 min"
        let control = PodcastControl()
        let title = "Introdução à Criação do Mundo"
        control.configure(podcast, passage: title, passageAccessibility: "", enabled: true, picker: false)
        control.frame = CGRect(x: 0, y: 0, width: 380, height: 300)
        relayout(control)
        let passage = try button(control, title: title)
        XCTAssertGreaterThanOrEqual(box(passage, in: control).minX, 0)
        XCTAssertLessThanOrEqual(box(passage, in: control).maxX, 380)
        XCTAssertEqual(box(passage, in: control).midX, 190, accuracy: 1)
    }

    /// Owner: tucked, with the bars hidden for reading, the pill sat right of centre,
    /// beside arrows that weren't there.
    func testTheTuckedPillCentresOnTheScreenWhileTheArrowsAreHidden() {
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        chrome.podcastArrowsRoom = 112
        chrome.collapsed = false
        chrome.placePodcastPill()
        XCTAssertEqual(chrome.podcastPillCenter.constant, 56)
        chrome.collapsed = true
        chrome.placePodcastPill()
        XCTAssertEqual(chrome.podcastPillCenter.constant, 0)
        XCTAssertEqual(chrome.podcastPillWidth.constant, -32)
    }

    /// Owner: an «Auto» or «Sincronizar» switched on was white on white, unreadable.
    func testAPillSwitchedOnReadsDarkOnTheSelectionFill() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.context = nil
        podcast.continuous = true
        let control = PodcastControl()
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis, capítulo 5", enabled: true)
        let auto = try XCTUnwrap(views(UIButton.self, in: control).first { $0.configuration?.title?.hasPrefix("Auto") == true })
        // As UIKit draws it: the press's handler over the pill's own colours.
        auto.configurationUpdateHandler?(auto)
        XCTAssertTrue(auto.isSelected)
        do {
            let traits = auto.traitCollection
            func seen(_ color: UIColor?) -> UIColor? { color?.resolvedColor(with: traits) }
            XCTAssertEqual(seen(auto.configuration?.baseForegroundColor), seen(ChromeViewController.onSelection))
            XCTAssertEqual(seen(auto.configuration?.background.backgroundColor), seen(ChromeViewController.selectionFill))
            XCTAssertNotEqual(seen(ChromeViewController.onSelection), seen(ChromeViewController.selectionFill))
        }
        // No «A seguir» any more (owner).
        XCTAssertFalse(views(UILabel.self, in: control).contains { $0.text?.hasPrefix("A seguir") == true })
    }

    // MARK: The player's passage row and left slot

    private func views<T: UIView>(_ type: T.Type, in view: UIView) -> [T] {
        view.subviews.flatMap { ([$0 as? T].compactMap { $0 }) + views(type, in: $0) }
    }

    func testThePlayerShowsWhatPlaysInAPlanDay() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        // The shared fixture says continuous: false; a plan day sends none.
        podcast.continuous = nil
        // Paused: the day's line alone (playing, the device follows it).
        podcast.playing = false
        let control = card(podcast)
        let subtitle = try XCTUnwrap(views(UILabel.self, in: control).first { $0.text == "+365 · Dia 1" })
        XCTAssertGreaterThanOrEqual(try button(control, title: "Génesis 5").bounds.height, 44)
        // A line of its own under the passage, centred with it.
        let passage = try button(control, title: "Génesis 5")
        XCTAssertGreaterThan(box(subtitle, in: control).midY, box(passage, in: control).midY)
        XCTAssertEqual(box(subtitle, in: control).midX, box(passage, in: control).midX, accuracy: 1)

        // Outside a plan the subtitle names where the sound goes.
        podcast.inPlan = false
        control.configure(podcast, passage: "Génesis 2", passageAccessibility: "Génesis, capítulo 2", enabled: true)
        XCTAssertTrue(views(UILabel.self, in: control).contains { $0.text == AudioRoute.name })
    }

    /// Owner (Dec 8): the pill always says the book and chapter, a +365 day's too, not «+365 · Dia N».
    func testTheMiniSaysTheBookAndChapter() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.inPlan = true
        podcast.context = "+365 · Dia 1 · Génesis 2"
        XCTAssertEqual(PodcastPill.miniLine(podcast, passage: "Génesis 2"), "Génesis 2")
        podcast.inPlan = false
        XCTAssertEqual(PodcastPill.miniLine(podcast, passage: "Mateus 5"), "Mateus 5")
    }

    /// Owner: the card's subtitle is the output device outside a plan day; a plan day keeps its own.
    func testTheSubtitleIsTheDeviceOutsideAPlanDay() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.playing = false
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "AirPods"), "+365 · Dia 1")
        // Playing, where it plays after the day (owner).
        podcast.playing = true
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "AirPods"), "+365 · Dia 1 · AirPods")
        podcast.context = nil
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "AirPods"), "AirPods")
        podcast.inPlan = false
        podcast.context = "Reflexão"
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "iPhone"), "iPhone")
    }

    /// The page's title is the heading, else what it said before (older web); the subtitle its kicker.
    func testThePagePlaysItsHeadingUnderItsKicker() throws {
        var podcast = try XCTUnwrap(try fixture("page-podcast").podcast)
        podcast.heading = nil
        podcast.kicker = nil
        XCTAssertEqual(podcast.pageTitle, "+365 · Dia 1 · Reflexão")
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "iPhone", page: true), "iPhone")
        podcast.heading = "Reflexão"
        podcast.kicker = "+365 · Dia 1"
        podcast.playing = true
        XCTAssertEqual(podcast.pageTitle, "Reflexão")
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "iPhone", page: true), "+365 · Dia 1 · iPhone")
        podcast.playing = false
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "iPhone", page: true), "+365 · Dia 1")
        XCTAssertEqual(PodcastPill.miniLine(podcast, passage: podcast.pageTitle, page: true), "Reflexão")
        // The reader keeps its own line.
        XCTAssertEqual(PodcastControl.subtitle(podcast, device: "iPhone"), "+365 · Dia 1 · Reflexão")
    }

    func testReadsTheHeadingAndKicker() {
        let podcast = PodcastState(["heading": "Génesis 3", "kicker": "+365 · Dia 2"])
        XCTAssertEqual(podcast.heading, "Génesis 3")
        XCTAssertEqual(podcast.kicker, "+365 · Dia 2")
        XCTAssertNil(PodcastState([:]).heading)
        XCTAssertNil(PodcastState([:]).kicker)
    }

    func testTheTitleScrollsOnlyWhenItOverflowsAndMotionIsOn() {
        XCTAssertTrue(MarqueeTitle.shouldScroll(textWidth: 300, width: 200, reduceMotion: false))
        XCTAssertFalse(MarqueeTitle.shouldScroll(textWidth: 200, width: 200, reduceMotion: false))
        XCTAssertFalse(MarqueeTitle.shouldScroll(textWidth: 100, width: 200, reduceMotion: false))
        XCTAssertFalse(MarqueeTitle.shouldScroll(textWidth: 300, width: 200, reduceMotion: true))
        XCTAssertFalse(MarqueeTitle.shouldScroll(textWidth: 300, width: 0, reduceMotion: false))
    }

    // MARK: The player's sheet (iOS 16+)

    private func sheet(collapsed: Bool) throws -> (PlayerSheetController, () -> [String]) {
        guard #available(iOS 16.0, *) else { throw XCTSkip("custom detents are iOS 16+") }
        var sent: [String] = []
        let player = PlayerSheetController(card: PodcastControl(), pill: PodcastPill())
        player.send = { id, _ in sent.append(id) }
        player.loadViewIfNeeded()
        player.prepare(collapsed: collapsed)
        return (player, { sent })
    }

    func testAUserDragBetweenTheDetentsSendsCollapseAndExpand() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("custom detents are iOS 16+") }
        let (player, sent) = try sheet(collapsed: false)
        let controller = try XCTUnwrap(player.sheetPresentationController)
        XCTAssertEqual(controller.detents.map(\.identifier), [PlayerSheetController.mini, PlayerSheetController.cardDetent])
        XCTAssertEqual(controller.selectedDetentIdentifier, PlayerSheetController.cardDetent)
        XCTAssertTrue(controller.delegate === player)
        controller.selectedDetentIdentifier = PlayerSheetController.mini
        player.sheetPresentationControllerDidChangeSelectedDetentIdentifier(controller)
        controller.selectedDetentIdentifier = PlayerSheetController.cardDetent
        player.sheetPresentationControllerDidChangeSelectedDetentIdentifier(controller)
        XCTAssertEqual(sent(), ["podcast-collapse", "podcast-expand"])
    }

    /// The web's `collapsed` moves the sheet without being sent back as a drag would.
    func testTheWebsCollapsedMovesTheSheetWithoutAnEcho() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("custom detents are iOS 16+") }
        let (player, sent) = try sheet(collapsed: false)
        player.show(collapsed: true, animated: false)
        XCTAssertEqual(player.sheetPresentationController?.selectedDetentIdentifier, PlayerSheetController.mini)
        player.show(collapsed: false, animated: false)
        XCTAssertEqual(player.sheetPresentationController?.selectedDetentIdentifier, PlayerSheetController.cardDetent)
        XCTAssertEqual(sent(), [])
    }

    /// Owner: a swipe down at the mini mustn't close it; only ✕ does. The text under it stays live.
    func testTheSheetCantBeSweptAwayAndLeavesTheTextLive() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("custom detents are iOS 16+") }
        let (player, _) = try sheet(collapsed: true)
        let controller = try XCTUnwrap(player.sheetPresentationController)
        XCTAssertTrue(player.isModalInPresentation)
        XCTAssertFalse(player.presentationControllerShouldDismiss(controller))
        XCTAssertEqual(controller.largestUndimmedDetentIdentifier, PlayerSheetController.cardDetent)
        XCTAssertTrue(controller.prefersGrabberVisible)
        // No hand-made grabber or drag of our own any more.
        XCTAssertTrue(views(UIView.self, in: player.view).allSatisfy { $0.accessibilityIdentifier != "grabber" })
        XCTAssertTrue((player.card.gestureRecognizers ?? []).allSatisfy { !($0 is UIPanGestureRecognizer) })
        XCTAssertTrue((player.pill.gestureRecognizers ?? []).allSatisfy { !($0 is UIPanGestureRecognizer) })
    }

    /// Owner: in the sheet the mini has the player's ⏮ ⏭, not the reader bar's ‹ ›, in the row's
    /// order [passage] ⏮ ⏯ ⏭ ✕. The bar stays away.
    func testTheMiniHasThePlayersSkipsAndTheBarStaysAway() throws {
        var reader = try fixture("reader-podcast")
        reader.podcast?.collapsed = true
        XCTAssertFalse(ChromeViewController.toolbarShows(reader, verticalBar: false, playerSheet: true))
        XCTAssertTrue(ChromeViewController.toolbarShows(reader, verticalBar: false, playerSheet: false), "iOS 15 keeps the bar's")

        var podcast = try XCTUnwrap(reader.podcast)
        podcast.previousLabel = nil
        var sent: [String] = []
        let pill = PodcastPill()
        pill.send = { id, _ in sent.append(id) }
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "", enabled: true, skips: true)
        pill.frame = CGRect(x: 0, y: 0, width: 402, height: 50)
        pill.layoutIfNeeded()
        // The card's labels and rules: nowhere to go back to, disabled but kept.
        let previous = try button(pill, label: "Anterior")
        let next = try button(pill, label: "Saltar para Salmo 19")
        XCTAssertFalse(previous.isHidden)
        XCTAssertFalse(previous.isEnabled)
        XCTAssertTrue(next.isEnabled)
        XCTAssertEqual(next.configuration?.image, UIImage(systemName: "forward.end.fill"))
        XCTAssertFalse(views(UIButton.self, in: pill).contains { $0.accessibilityLabel?.hasPrefix("Capítulo") == true })
        let zone = try button(pill, label: "Mostrar o leitor")
        let play = try button(pill, label: "Pausar o +365")
        let close = try button(pill, label: "Terminar")
        let order = [zone, previous, play, next, close].map { box($0, in: pill).midX }
        XCTAssertEqual(order, order.sorted())
        XCTAssertGreaterThanOrEqual(previous.bounds.width, 44)
        // Pressed, the system's own dim, not the card's grey box (owner).
        XCTAssertNil(previous.configurationUpdateHandler)
        XCTAssertNil(play.configurationUpdateHandler)
        next.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(sent, ["podcast-next"])

        // The floating pill on iOS 15 leaves them to the card.
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "", enabled: true)
        XCTAssertTrue(previous.isHidden)
        XCTAssertTrue(next.isHidden)
    }

    /// While the stream loads after ▶, the card's ▶ and the mini's ⏯ show the system's spinner.
    func testLoadingShowsTheSpinnerOnPlay() throws {
        var podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        podcast.buffering = true
        let control = card(podcast)
        let pill = PodcastPill()
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "", enabled: true, skips: true)
        let plays = [try button(control, label: "Pausar o +365"), try button(pill, label: "Pausar o +365")]
        for play in plays {
            XCTAssertEqual(play.configuration?.showsActivityIndicator, true)
            XCTAssertEqual(play.accessibilityValue, "A carregar")
        }
        let size = plays[0].bounds.size
        podcast.buffering = false
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "", enabled: true)
        pill.configure(podcast, passage: "Génesis 2", passageAccessibility: "", enabled: true, skips: true)
        control.layoutIfNeeded()
        for play in plays {
            XCTAssertEqual(play.configuration?.showsActivityIndicator, false)
            XCTAssertNil(play.accessibilityValue)
        }
        XCTAssertEqual(plays[0].bounds.size, size, "the ▶ keeps its size")
    }

    /// Owner: ✕ made a weird animation. The closing sheet slides away over the page as it was:
    /// the toolbar and the text's new room wait till it has gone.
    func testTheBarsAndInsetsWaitForTheClosingSheet() throws {
        let chrome = ChromeViewController()
        chrome.loadViewIfNeeded()
        try XCTSkipIf(chrome.verticalBarActive, "the folded Duo floats the player instead of the sheet")
        var reader = try fixture("reader-podcast")
        reader.inert = false
        reader.collapsed = false
        reader.podcast?.collapsed = true
        chrome.apply(reader)
        let insets = chrome.reportedInsets
        XCTAssertTrue(chrome.toolbar.isHidden, "the sheet's mini has the passage and ⏮ ⏭")

        chrome.playerClosing = true
        reader.podcast = nil
        chrome.apply(reader)
        XCTAssertTrue(chrome.toolbar.isHidden)
        XCTAssertEqual(chrome.reportedInsets, insets)
        XCTAssertEqual(chrome.settledInsets, insets, "setState resolves with these")

        chrome.playerClosing = false
        chrome.apply(reader)
        XCTAssertFalse(chrome.toolbar.isHidden)
        XCTAssertNotEqual(chrome.reportedInsets, insets)
    }

    /// Owner: the speed opens as the output's picker does, the system's popover on its pill,
    /// on the iPhone too; the +365 page's, with no native button, stays a sheet.
    func testTheSpeedIsAPopoverOnItsPill() throws {
        let pill = UIButton()
        let picker = SpeedPicker.make(rate: 1.2, from: pill, popover: true) { _ in }
        let popover = try XCTUnwrap(picker.popoverPresentationController)
        XCTAssertEqual(picker.modalPresentationStyle, .popover)
        XCTAssertTrue(popover.sourceView === pill)
        XCTAssertEqual(popover.permittedArrowDirections, [.down, .up])
        let compact = UITraitCollection(horizontalSizeClass: .compact)
        XCTAssertEqual(picker.adaptivePresentationStyle(for: popover, traitCollection: compact), .none)

        let page = SpeedPicker.make(rate: 1, from: UIView(), rect: .zero, popover: false) { _ in }
        let sheet = try XCTUnwrap(page.popoverPresentationController)
        XCTAssertNotEqual(page.adaptivePresentationStyle(for: sheet, traitCollection: compact), .none)
    }

    /// Owner: in the sheet its grabber tucks the card, so no ⌄ there; the iOS 15 floating card keeps it.
    func testTheCardHasNoChevronInTheSheet() throws {
        let podcast = try XCTUnwrap(try fixture("reader-podcast").podcast)
        let floating = card(podcast)
        XCTAssertFalse(try button(floating, label: "Esconder o leitor").isHidden)
        let inSheet = card(podcast)
        inSheet.dropsGlass()
        relayout(inSheet)
        XCTAssertTrue(try button(inSheet, label: "Esconder o leitor").isHidden)
        // The title still centred.
        XCTAssertEqual(box(try button(inSheet, title: "Génesis 5"), in: inSheet).midX, 185, accuracy: 1)
    }

    /// Records how it went, as the footnotes sheet sends footnotes-closed.
    private final class StackedSheet: UIViewController {
        var closed = false
        override func viewDidDisappear(_ animated: Bool) {
            super.viewDidDisappear(animated)
            if isBeingDismissed || navigationController?.isBeingDismissed == true { closed = true }
        }
    }

    /// Other sheets stack on the player's, which stays under them; the player closing (the
    /// chrome dismisses from below) takes the stacked one too, and it still reports closing.
    func testSheetsStackOnThePlayerAndStillReportClosingWithIt() throws {
        guard #available(iOS 16.0, *) else { throw XCTSkip("custom detents are iOS 16+") }
        // A plain host in the app's scene (a window without one presents nothing; the chrome
        // would load the web app, whose own states would race the test).
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        let host = UIViewController()
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        func wait(until done: () -> Bool) {
            // Polled, not a fixed wait: transitions take longer on a slow runner.
            let deadline = Date().addingTimeInterval(5)
            while !done(), Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
        }
        let (player, _) = try sheet(collapsed: true)
        XCTAssertTrue(ChromeViewController.sheetHost(over: host, player: player) === host)
        host.present(player, animated: true)
        wait { player.transitionCoordinator == nil && player.presentingViewController != nil }
        XCTAssertEqual(player.sheetPresentationController?.selectedDetentIdentifier, PlayerSheetController.mini)
        XCTAssertTrue(ChromeViewController.sheetHost(over: host, player: player) === player)

        // In a navigation controller, as the footnotes are.
        let stacked = StackedSheet()
        let navigation = UINavigationController(rootViewController: stacked)
        ChromeViewController.sheetHost(over: host, player: player).present(navigation, animated: true)
        wait { navigation.transitionCoordinator == nil && navigation.presentingViewController != nil }
        XCTAssertTrue(player.presentedViewController === navigation)
        XCTAssertTrue(host.presentedViewController === player, "the player stays under it")

        host.dismiss(animated: true)
        wait { host.presentedViewController == nil }
        XCTAssertTrue(stacked.closed)
        XCTAssertNil(host.presentedViewController)
    }

    // MARK: The player's scrubber

    /// Owner: the card shrank for a moment on ⏭, the next chapter's ticks not known while it loads.
    func testTheTicksKeepTheirRoomWhileTheNextChapterLoads() {
        XCTAssertTrue(PodcastControl.keepsTickRoom(false, loaded: true, ticks: true, length: 200))
        XCTAssertTrue(PodcastControl.keepsTickRoom(true, loaded: false, ticks: false, length: 0))
        XCTAssertFalse(PodcastControl.keepsTickRoom(false, loaded: false, ticks: false, length: 0))
        // Loaded without ticks: no room.
        XCTAssertFalse(PodcastControl.keepsTickRoom(true, loaded: true, ticks: false, length: 200))
    }

    func testTheScrubberKeepsItsOwnPositionWhileItAgreesWithTheSecondsSent() {
        // Run on to 40.7 s, the web's 40 is no reason to jump back.
        XCTAssertEqual(PodcastControl.resting(shown: 40.7, elapsed: 40, length: 210), 40.7)
        // A seek elsewhere, or a new part, takes what was sent.
        XCTAssertEqual(PodcastControl.resting(shown: 40.7, elapsed: 90, length: 210), 90)
        XCTAssertEqual(PodcastControl.resting(shown: 41.2, elapsed: 40, length: 210), 40)
        XCTAssertEqual(PodcastControl.resting(shown: nil, elapsed: 40, length: 210), 40)
        // Never past the end, nor before the start.
        XCTAssertEqual(PodcastControl.resting(shown: nil, elapsed: 300, length: 210), 210)
        XCTAssertEqual(PodcastControl.resting(shown: nil, elapsed: -1, length: 210), 0)
    }

    func testTheScrubberRunsOnByTheRateUpToTheEnd() {
        XCTAssertEqual(PodcastControl.advanced(40, by: 0.5, rate: 1.25, length: 210), 40.625)
        XCTAssertEqual(PodcastControl.advanced(209.5, by: 2, rate: 1, length: 210), 210)
        XCTAssertEqual(PodcastControl.advanced(40, by: -1, rate: 1, length: 210), 40)
    }

    func testTheScrubberShowsMinutesAndSeconds() {
        XCTAssertEqual(PodcastControl.clock(0), "0:00")
        XCTAssertEqual(PodcastControl.clock(67.9), "1:07")
        XCTAssertEqual(PodcastControl.clock(610), "10:10")
        XCTAssertEqual(PodcastControl.clock(-3), "0:00")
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
        XCTAssertNil(state.podcast)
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
        XCTAssertNil(state.largeTitle)
        XCTAssertNil(state.reminder)
    }

    func testReadsAPageWithALargeTitle() throws {
        let state = try fixture("page-large-title")
        XCTAssertEqual(state.mode, .page)
        XCTAssertEqual(state.title, "+365")
        XCTAssertEqual(state.largeTitle, true)
        XCTAssertEqual(state.reminder, true)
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

    func testScreenStaysAwakeWhileAutoScrollOrThePodcastPlays() {
        let podcast = { (mode: String, playing: Bool) in
            self.state(["mode": mode, "podcast": ["caption": "Génesis 2", "playing": playing]])
        }
        XCTAssertTrue(ChromeState.keepsScreenAwake(podcast("reader", true)))
        // Owner: on the +365 page, nothing to follow, the phone locks as usual.
        XCTAssertFalse(ChromeState.keepsScreenAwake(podcast("page", true)))
        // Owner, Dec 8: but not while a day's introduction plays there.
        let intro = { (playing: Bool) in
            self.state(["mode": "page", "podcast": ["caption": "+365 · Dia 3", "playing": playing, "intro": true]])
        }
        XCTAssertTrue(ChromeState.keepsScreenAwake(intro(true)))
        XCTAssertFalse(ChromeState.keepsScreenAwake(intro(false)))
        XCTAssertFalse(ChromeState.keepsScreenAwake(podcast("page", false)))
        XCTAssertFalse(ChromeState.keepsScreenAwake(podcast("reader", false)))
        XCTAssertFalse(ChromeState.keepsScreenAwake(podcast("search", true)))
        XCTAssertFalse(ChromeState.keepsScreenAwake(state(["mode": "page"])))
        XCTAssertFalse(ChromeState.keepsScreenAwake(state(["mode": "reader"])))
        // Owner: a chapter turned in the background woke the screen over another app.
        XCTAssertTrue(ChromeState.keepsScreenAwake(podcast("reader", true), active: true))
        XCTAssertFalse(ChromeState.keepsScreenAwake(podcast("reader", true), active: false))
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

    /// Review: the web heard nothing when the reader closed a way back with its ✕.
    func testOnlyTheToastsCloseReportsClosing() throws {
        let toast = ToastView()
        var closed = 0
        toast.onClose = { closed += 1 }
        func showButton() { toast.show("Voltar para o Índice", symbol: "arrow.uturn.backward") {} }
        let close = try XCTUnwrap(subviews(of: toast, UIButton.self).first { $0.accessibilityLabel == "Fechar" })

        showButton()
        close.sendActions(for: .primaryActionTriggered)
        close.sendActions(for: .primaryActionTriggered)
        XCTAssertEqual(closed, 1, "once, however often it is pressed while going")

        showButton()
        toast.tapped()
        showButton()
        toast.dismissNow()  // the web's hideToast, and the timeout
        XCTAssertEqual(closed, 1)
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

        chrome.configureReader(reader)
        let left = chrome.readerItem.leftBarButtonItems ?? []
        let right = chrome.readerItem.rightBarButtonItems ?? []
        XCTAssertEqual(left.first, chrome.moreItem)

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
        // Back as it was: what each side holds goes by the bar's width.
        XCTAssertEqual(chrome.readerItem.leftBarButtonItems ?? [], left)
        XCTAssertEqual(chrome.readerItem.rightBarButtonItems ?? [], right)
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
        // A slow simulator (CI) lays the bar out later: waited for, up to 3 s,
        // rather than a fixed 0.3 s that failed there.
        let settled = Date().addingTimeInterval(3)
        while Date() < settled,
              ringed.subviews.filter({ $0 !== bar }).contains(where: { abs($0.frame.width - 60) > 1 }) {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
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
        // A headless runner may finish (or never run) the animation inside the 0.05 s: nothing to wait for then.
        try XCTSkipIf(picker.transitionCoordinator == nil, "the push did not animate on this runner")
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

    // iPhone Duo's outer screen (466x678 pt): the pages' text was cut mid-line
    // under a scroll. Each now fits the pager, without scrolling.
    func testOnboardingPagesFitTheDuosOuterScreen() throws {
        let feature = { (text: String) -> [String: Any] in ["symbol": "touch_app", "text": text] }
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "books", "title": "Escolher um livro", "symbol": "menu_book", "logo": false,
             "intro": "O botão acima está na barra inferior e mostra o que está a ler: o livro e o capítulo. Toque nele e aparecem os capítulos desse livro: toque em «Livros» para escolher outro livro.",
             "features": [
                feature("Para mudar de capítulo, toque no número do capítulo."),
                feature("Para ler o capítulo seguinte, deslize o texto para o lado."),
                feature("Não encontra o livro? Escreva parte do nome em «Filtrar livros»: «cor» mostra as cartas aos Coríntios."),
             ]],
        ]]))
        let sheet = OnboardingController(steps: steps, onFinish: { _, _ in })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 466, height: 678))
        window.rootViewController = sheet
        window.isHidden = false
        // The status bar and the sheet's Close bar above the pages.
        sheet.additionalSafeAreaInsets = UIEdgeInsets(top: 96, left: 0, bottom: 0, right: 0)
        sheet.view.layoutIfNeeded()
        sheet.view.layoutIfNeeded()

        let pager = try XCTUnwrap(subviews(of: sheet.view, UIScrollView.self).first { $0.isPagingEnabled })
        let page = try XCTUnwrap(subviews(of: pager, UIScrollView.self).first)
        XCTAssertLessThanOrEqual(page.contentSize.height, page.bounds.height + 0.5)
    }

    /// The tour's logo shrinks only where the page can't hold it full size: the open Duo's sheet is
    /// short too (landscape) but has the room, the outer screen has not.
    func testTheTourLogoShrinksOnlyWhereThePageCannotFit() throws {
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "welcome", "title": "Bem-vindo", "symbol": "menu_book", "logo": true,
             "intro": "A Bíblia Sagrada, sempre consigo.",
             "features": [["symbol": "touch_app", "text": "Ao abrir a app, volta ao livro onde ficou."]]],
        ]]))
        func logoHeight(_ size: CGSize) throws -> CGFloat {
            let sheet = OnboardingController(steps: steps, onFinish: { _, _ in })
            let window = UIWindow(frame: CGRect(origin: .zero, size: size))
            window.rootViewController = sheet
            window.isHidden = false
            sheet.additionalSafeAreaInsets = UIEdgeInsets(top: 60, left: 0, bottom: 0, right: 0)
            sheet.view.layoutIfNeeded()
            sheet.view.layoutIfNeeded()
            return try XCTUnwrap(subviews(of: sheet.view, UIImageView.self).first { $0.accessibilityIgnoresInvertColors }).bounds.height
        }
        XCTAssertEqual(try logoHeight(CGSize(width: 640, height: 600)), 96, accuracy: 0.5)
        XCTAssertEqual(try logoHeight(CGSize(width: 300, height: 300)), 56, accuracy: 0.5)
    }

    /// Owner: on the Duo's outer screen the +365 page's title band took room its artwork already names.
    func testAPageWithItsOwnTitleHasNoVerticalBarTitle() throws {
        var state = try fixture("page-large-title")
        state.largeTitle = true
        XCTAssertNil(ChromeViewController.verticalBarTitle(state))
        state.largeTitle = false
        XCTAssertNil(ChromeViewController.verticalBarTitle(state), "scrolled, still none")
        // A page without one (Livros) keeps its title.
        state.largeTitle = nil
        state.reminder = nil
        XCTAssertEqual(ChromeViewController.verticalBarTitle(state), "+365")
        // The +365 page as the web sends it: no largeTitle, but the bell. Playtest: «+365» still showed.
        state.reminder = false
        XCTAssertNil(ChromeViewController.verticalBarTitle(state))
    }

    /// Owner: the tour had no logo on the Duo's outer screen (the short layout hid it): it stays, smaller.
    func testTheTourKeepsItsLogoOnTheDuosOuterScreen() throws {
        let steps = OnboardingStepData.parse(call(["steps": [
            ["id": "welcome", "title": "Bem-vindo à Bíblia Sagrada", "symbol": "menu_book", "logo": true,
             "intro": "A Bíblia Sagrada, traduzida pela Difusora Bíblica, sempre consigo.", "features": []],
        ]]))
        let sheet = OnboardingController(steps: steps, onFinish: { _, _ in })
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 466, height: 678))
        window.rootViewController = sheet
        window.isHidden = false
        sheet.additionalSafeAreaInsets = UIEdgeInsets(top: 96, left: 0, bottom: 0, right: 0)
        sheet.view.layoutIfNeeded()
        sheet.view.layoutIfNeeded()
        let logo = try XCTUnwrap(subviews(of: sheet.view, UIImageView.self)
            .first { $0.image != nil && $0.image == UIImage(named: "OnboardingLogo") })
        XCTAssertFalse(logo.isHidden)
        XCTAssertGreaterThan(logo.bounds.height, 40)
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

    // MARK: Sharing

    /// Owner: one share button, the size by where it goes.
    func testEachAppGetsItsShapeOfThePicture() {
        let (story, post, square) = (UIImage(), UIImage(), UIImage())
        let picture = SizedPicture(story: story, post: post, square: square)
        func given(_ name: String) -> UIImage { picture.picture(for: UIActivity.ActivityType(name)) }
        XCTAssertTrue(given("net.whatsapp.WhatsApp.ShareExtension") === story)
        XCTAssertTrue(given("com.burbn.instagram.shareextension") === story)
        XCTAssertTrue(picture.picture(for: .message) === square)
        XCTAssertTrue(given("ph.telegra.Telegraph.Share") === square)
        XCTAssertTrue(given("com.facebook.Messenger.ShareExtension") === square)
        XCTAssertTrue(given("com.facebook.Facebook.ShareExtension") === post)
        XCTAssertTrue(picture.picture(for: nil) === story)
    }

    private func shareState(_ options: [String: Any]) -> ShareSheetState {
        ShareSheetState(call(options))
    }

    /// Owner: some apps got the link alone, its words dropped.
    func testSharesTheTextAndThePreviewedLink() throws {
        let items = shareState([
            "title": "+365", "text": "Dia 1 do +365.", "url": "https://biblia.capuchinhos.org/mais365?dia=1",
            "linkTitle": "+365 | Bíblia Sagrada",
        ]).activityItems
        XCTAssertEqual(items.count, 1)
        let link = try XCTUnwrap(items.first as? SharedLink)
        let address = "https://biblia.capuchinhos.org/mais365?dia=1"
        XCTAssertEqual(link.url.absoluteString, address)
        let whatsApp = UIActivity.ActivityType("net.whatsapp.WhatsApp.ShareExtension")
        XCTAssertEqual(link.item(for: whatsApp) as? String, "Dia 1 do +365.\n" + address)
        XCTAssertEqual(link.item(for: .airDrop) as? URL, link.url)
    }

    // Given a link item beside a picture, targets keep the link and drop the text.
    func testSharesAPictureCaptionedByTheTextAloneWithoutALinkItem() throws {
        let png = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).pngData { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        let text = "Há 30 dias seguidos que leio a Bíblia com o +365. https://biblia.capuchinhos.org/mais365"
        let items = shareState([
            "title": "+365", "text": text, "url": "https://biblia.capuchinhos.org/mais365",
            "linkTitle": "+365 | Bíblia Sagrada", "image": png.base64EncodedString(),
        ]).activityItems
        XCTAssertEqual(items.count, 2)
        XCTAssertNotNil(items.first as? UIImage)
        XCTAssertEqual(items.last as? String, text)
    }

    func testAnUnreadablePictureSharesAsBefore() {
        let items = shareState([
            "text": "Dia 1.", "url": "https://biblia.capuchinhos.org/mais365", "image": "not a png",
        ]).activityItems
        XCTAssertEqual(items.count, 1)
        XCTAssertNotNil(items.first as? SharedLink)
    }

    // MARK: Verse seeking

    private func verseState(skipBy: String?, verses: Bool = true) throws -> PodcastState {
        var object: [String: Any] = ["caption": "Génesis 5", "loaded": true, "length": 100]
        if let skipBy { object["skipBy"] = skipBy }
        if verses { object["verses"] = [["verse": 1, "at": 0], ["verse": 2, "at": 10.5], ["verse": 3, "at": 30]] }
        return try XCTUnwrap(state(["mode": "reader", "podcast": object]).podcast)
    }

    func testThePodcastStateReadsTheVerseFieldsAndDefaultsWithout() throws {
        let full = try verseState(skipBy: "verse")
        XCTAssertEqual(full.skipBy, "verse")
        XCTAssertEqual(full.verses, [PodcastVerse(verse: 1, at: 0), PodcastVerse(verse: 2, at: 10.5),
                                     PodcastVerse(verse: 3, at: 30)])
        XCTAssertTrue(full.skipsByVerse)
        let bare = try verseState(skipBy: nil, verses: false)
        XCTAssertEqual(bare.skipBy, "time")
        XCTAssertEqual(bare.verses, [])
        // Preferred, but no timings: stays 15 s.
        XCTAssertFalse(try verseState(skipBy: "verse", verses: false).skipsByVerse)
        XCTAssertFalse(try verseState(skipBy: "time").skipsByVerse)
    }

    func testThePodcastStateReadsTheTicksAndDefaultsWithout() throws {
        let object: [String: Any] = ["caption": "Génesis 5", "ticks": [["verse": 1, "at": 0], ["verse": 6, "at": 40.5]]]
        let full = try XCTUnwrap(state(["mode": "reader", "podcast": object]).podcast)
        XCTAssertEqual(full.ticks, [PodcastVerse(verse: 1, at: 0), PodcastVerse(verse: 6, at: 40.5)])
        XCTAssertEqual(try verseState(skipBy: nil).ticks, [])
    }

    // Review: a layer's colour is fixed; the ticks kept the launch theme's.
    func testTheScrubberTicksFollowTheTheme() throws {
        let ticks = ScrubberTicks(frame: CGRect(x: 0, y: 0, width: 200, height: 30))
        let slider = UISlider(frame: ticks.frame)
        ticks.slider = slider
        // In a window: out of one, a view keeps the traits it was made with.
        let window = UIWindow(frame: ticks.frame)
        window.addSubview(ticks)
        window.isHidden = false
        defer { window.isHidden = true }
        for style in [UIUserInterfaceStyle.dark, .light] {
            ticks.overrideUserInterfaceStyle = style
            ticks.setNeedsLayout()
            ticks.layoutIfNeeded()
            let marks = try XCTUnwrap(ticks.layer.sublayers?.compactMap { $0 as? CAShapeLayer }.first)
            XCTAssertEqual(
                marks.fillColor,
                UIColor.tertiaryLabel.resolvedColor(with: UITraitCollection(userInterfaceStyle: style)).cgColor)
        }
    }

    func testTheTicksLayoutFollowsTheTimeAndSkipsOverlappingNumbers() {
        let ticks = [PodcastVerse(verse: 1, at: 0), PodcastVerse(verse: 2, at: 1),
                     PodcastVerse(verse: 6, at: 50), PodcastVerse(verse: 9, at: 100),
                     PodcastVerse(verse: 99, at: 500)]
        let placed = ScrubberTicks.layout(ticks, length: 100, minX: 10, maxX: 210) { _ in 10 }
        // Past the length: dropped. The 2nd is 2 pt from the 1st: tick kept, number skipped.
        XCTAssertEqual(placed.map(\.tick.verse), [1, 2, 6, 9])
        XCTAssertEqual(placed.map(\.x), [10, 12, 110, 210])
        XCTAssertEqual(placed.map(\.number), [true, false, true, true])
        XCTAssertTrue(ScrubberTicks.layout(ticks, length: 0, minX: 0, maxX: 100) { _ in 10 }.isEmpty)
    }

    func testTheCardShowsTheTickNumbersOnlyWithTicks() throws {
        let object: [String: Any] = ["caption": "Génesis 5", "loaded": true, "length": 100,
                                     "ticks": [["verse": 1, "at": 0], ["verse": 6, "at": 50], ["verse": 11, "at": 100]]]
        let with = card(try XCTUnwrap(state(["mode": "reader", "podcast": object]).podcast))
        func ticksView(_ control: UIView) -> UIView? {
            views(UIView.self, in: control).first { $0.accessibilityIdentifier == "scrubber-ticks" }
        }
        func numbers(_ control: UIView) -> [String] {
            (ticksView(control)?.subviews ?? []).compactMap { ($0 as? UILabel).flatMap { $0.isHidden ? nil : $0.text } } ?? []
        }
        XCTAssertEqual(numbers(with), ["1", "6", "11"])
        XCTAssertEqual(ticksView(with)?.accessibilityElementsHidden, true)
        XCTAssertEqual(numbers(card(try verseState(skipBy: nil))), [])
    }

    func testTheSideCardDropsItsTitleOnlyForAChaptersOwnAudioAndRoundsOnlyTheTextsCorners() throws {
        let podcast = try XCTUnwrap(state(["mode": "reader", "podcast": ["caption": "Génesis 5", "loaded": true,
                                                                         "length": 100]]).podcast)
        let control = card(podcast)
        XCTAssertFalse(control.passageButton.isHidden)
        control.setSideways(true)
        XCTAssertTrue(control.passageButton.isHidden, "the passage is in the top bar")
        control.configure(podcast, passage: "Dia 2", passageAccessibility: "Dia 2", enabled: true, picker: false)
        XCTAssertFalse(control.passageButton.isHidden, "a plan day's title is what is heard")
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis 5", enabled: true)
        XCTAssertTrue(control.passageButton.isHidden)
        control.setSideways(false)
        XCTAssertFalse(control.passageButton.isHidden)
        XCTAssertEqual(PodcastControl.corners(sideways: true), [.layerMinXMinYCorner, .layerMinXMaxYCorner])
        XCTAssertEqual(PodcastControl.corners(sideways: false).rawValue, CACornerMask(rawValue: 15).rawValue)
    }

    func testTheTickRoomStaysUnderTheHeaderRowWithTheCoverAbove() throws {
        let object: [String: Any] = ["caption": "Génesis 5", "loaded": true, "length": 100,
                                     "ticks": [["verse": 1, "at": 0], ["verse": 6, "at": 50]]]
        let podcast = try XCTUnwrap(state(["mode": "reader", "podcast": object]).podcast)
        let control = card(podcast)
        let art = CoverArt(["kind": "plan", "title": "Dia 2"])
        control.setCover(art, show: true)
        control.configure(podcast, passage: "Génesis 5", passageAccessibility: "Génesis 5", enabled: true)
        let column = try XCTUnwrap(views(UIStackView.self, in: control).first { $0.axis == .vertical })
        // The cover leads the column: the room is after the header row (second), not after the cover.
        XCTAssertEqual(column.customSpacing(after: column.arrangedSubviews[0]), 8)
        XCTAssertEqual(column.customSpacing(after: column.arrangedSubviews[1]), 18)
    }

    func testADragSnapsToTheVerseUnderTheThumb() throws {
        let verses = try verseState(skipBy: nil).verses
        XCTAssertEqual(PodcastControl.verse(at: 12, in: verses)?.at, 10.5)
        XCTAssertEqual(PodcastControl.verse(at: 10.5, in: verses)?.verse, 2)
        XCTAssertEqual(PodcastControl.verse(at: 99, in: verses)?.verse, 3)
        XCTAssertEqual(PodcastControl.verse(at: 0, in: verses)?.verse, 1)
        // Before the first: the first.
        XCTAssertEqual(PodcastControl.verse(at: 1, in: [PodcastVerse(verse: 4, at: 5)])?.verse, 4)
        XCTAssertNil(PodcastControl.verse(at: 5, in: []))
    }

    func testTheSkipButtonsSendAVerseStepInVerseModeAnd15sOtherwise() throws {
        for (by, verses) in [("verse", true), ("time", true), ("verse", false)] {
            var sent: [(String, [String: Any])] = []
            let control = card(try verseState(skipBy: by, verses: verses)) { sent.append(($0, $1)) }
            let verse = by == "verse" && verses
            let back = try button(control, label: verse ? "Versículo anterior" : "Recuar 15 segundos")
            let forward = try button(control, label: verse ? "Versículo seguinte" : "Avançar 15 segundos")
            back.sendActions(for: .primaryActionTriggered)
            forward.sendActions(for: .primaryActionTriggered)
            XCTAssertEqual(sent.map(\.0), verse ? ["podcast-verse", "podcast-verse"] : ["podcast-skip", "podcast-skip"])
            XCTAssertEqual(sent.map { ($0.1[verse ? "step" : "seconds"] as? Int) ?? 0 }, verse ? [-1, 1] : [-15, 15])
        }
        XCTAssertEqual(PodcastControl.skip(try verseState(skipBy: "verse"), forward: true).symbol, "goforward")
        XCTAssertEqual(PodcastControl.skip(nil, forward: false).symbol, "gobackward.15")
    }

    func testTheSpeedSheetsSkipChoiceSendsSkipBy() throws {
        var sent: [String] = []
        let picker = SpeedPicker.make(rate: 1, from: UIView(), popover: true, skipBy: "time",
                                      chooseSkip: { sent.append($0) }) { _ in }
        picker.loadViewIfNeeded()
        let segments = try XCTUnwrap(views(UISegmentedControl.self, in: picker.view).first)
        XCTAssertEqual((0..<segments.numberOfSegments).map { segments.titleForSegment(at: $0) }, ["15 s", "Versículo"])
        XCTAssertEqual(segments.selectedSegmentIndex, 0)
        segments.selectedSegmentIndex = 1
        segments.sendActions(for: .valueChanged)
        segments.selectedSegmentIndex = 0
        segments.sendActions(for: .valueChanged)
        XCTAssertEqual(sent, ["verse", "time"])
        let none = SpeedPicker.make(rate: 1, from: UIView(), popover: true) { _ in }
        none.loadViewIfNeeded()
        XCTAssertTrue(views(UISegmentedControl.self, in: none.view).isEmpty)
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
