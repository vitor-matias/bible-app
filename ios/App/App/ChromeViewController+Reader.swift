import UIKit

extension ChromeViewController {
    /// The player's card and mini, for the reader and the +365 page. On the page there is no passage
    /// to pick: the title is what's heard, plain text.
    func configurePodcast(_ state: ChromeState) {
        guard let podcast = state.podcast else {
            // Gone (the page left, the player closed): its scrubber stops
            // running on, though the card only fades and stays in the window.
            podcastControl.stop()
            floatCard.stop()
            return
        }
        // A +365 day plays its own readings, not the chapter open behind it (owner, Dec 8): the title is what is
        // heard, as on the page, and isn't the picker's.
        let page = state.mode == .page || podcast.inPlan
        let title = page ? podcast.pageTitle : state.passageLabel
        let spoken = page ? title : state.passageAccessibilityLabel
        for card in [podcastControl, floatCard] {
            card.configure(podcast, passage: title, passageAccessibility: spoken, enabled: !state.inert, picker: !page)
        }
        // The cover leads the side card unless the screen is too short for it (Android: 440 pt of controls).
        floatCard.setCover(podcast.art, show: sideways && view.bounds.height - 440 >= 120)
        // ⏮ ⏭ in the mini's row: the arrows' stand-ins wherever the player replaces them.
        for pill in [podcastPill, floatPill] {
            pill.configure(podcast, passage: title, passageAccessibility: spoken, enabled: !state.inert,
                           skips: true, picker: !page)
        }
    }

    func configureReader(_ state: ChromeState) {
        let enabled = !state.inert
        // The same item throughout, its menu updated: replacing the item
        // would close the menu while a choice that keeps it open is applied.
        let send: (String) -> Void = { [weak self] id in self?.plugin.send(id) }
        // Only when what they show changed: +365's time and auto-scroll's
        // come several times a second, and a menu given anew while open
        // redraws (the aA menu twitched while a podcast played).
        var shown = state
        shown.podcast = nil
        shown.autoScroll = nil
        let compact = traitCollection.verticalSizeClass == .compact
        if shown != menusShownFor || compact != menusCompact {
            menusShownFor = shown
            menusCompact = compact
            moreItem.menu = ReaderMenu.make(state, send: send)
            fontItem.menu = ReaderMenu.font(state, compact: compact, send: send)
        }
        moreItem.isEnabled = enabled
        bookmarksItem.isEnabled = enabled
        // The chapter's ribbon, in its colour; the bars are otherwise monochrome.
        if let color = state.bookmarkColor.flatMap(ribbonColor) {
            bookmarksItem.image = UIImage(systemName: "bookmark.fill")?
                .withTintColor(color, renderingMode: .alwaysOriginal)
        } else {
            bookmarksItem.image = UIImage(systemName: "bookmark")
        }
        bookmarksItem.accessibilityValue = state.bookmarkName.map { "marcador \($0) neste capítulo" }
        fontItem.isEnabled = enabled
        // An item shows in one bar at a time: the other bar lets go of it.
        let barItem = usesVerticalBar ? navigationItem : readerItem
        if usesVerticalBar {
            readerItem.leftBarButtonItems = nil
            readerItem.rightBarButtonItems = nil
            navigationItem.title = nil
        }
        if barItem.leftBarButtonItems?.first !== moreItem {
            // As the web header: its menu in the left corner, here ⋯, then the
            // text button, each in a glass circle of its own rather than one
            // shared capsule.
            let items = [moreItem, fontItem]
            if #available(iOS 26.0, *) {
                for item in items { item.sharesBackground = false }
            }
            barItem.leftBarButtonItems = items
        }
        readerSearchItem.isEnabled = enabled
        setReaderRightItems()

        if let autoScroll = state.autoScroll {
            autoScrollControl.configure(autoScroll, enabled: enabled)
        }
        // The passage alone, as Safari's address pill: a tap shows the bars,
        // the player's card among them (owner: a ▶ here made the same pill
        // resume audio sometimes and show the bars other times).
        if var config = compactPassage.configuration {
            config.title = state.passageLabel
            config.image = nil
            compactPassage.configuration = config
        }
        compactPassage.accessibilityLabel = state.passageAccessibilityLabel
        compactPassage.accessibilityHint = "Mostrar os controlos"
        compactPassage.largeContentTitle = state.passageLabel

        filterItem.isEnabled = enabled
        previousItem.isEnabled = enabled && state.canGoPrevious
        nextItem.isEnabled = enabled && state.canGoNext
        fittedToolbarWidth = toolbarWidth
        // A list's filter takes the arrows' place, on a page without them.
        let arrows = state.chapterNavigation ? [previousItem, nextItem]
            : state.filterPlaceholder != nil ? [filterItem] : []
        // Sideways the passage is the top bar's title, between its buttons (three right, two left).
        let room = sideways ? max(toolbarWidth - 2 * Self.sideButtonsRoom, 0)
            : toolbarWidth - 2 * (Glass.barMargin + Glass.padding)
            - (arrows.isEmpty || usesVerticalBar ? 0 : Glass.pair + Glass.gap)
        configurePassage(state, enabled: enabled, room: room)
        // The bar reaches into a wider left inset: a space as wide keeps the
        // arrows out of it, while the passage, between flexible spaces, still
        // centres on the bar. A new item, so the toolbar lays out again.
        if leadingInsetSpace.width != toolbarLeadingInset {
            leadingInsetSpace = .fixedSpace(toolbarLeadingInset)
        }
        // In the vertical bar the arrows join its column. The passage stays in
        // the floating toolbar, which centres it on the screen, under the page;
        // the system toolbar would centre it in its own strip, off the text.
        let inset = toolbarLeadingInset > 0 ? [leadingInsetSpace] : []
        let leading = usesVerticalBar ? [] : inset + arrows
        // While the reader listens the passage is the player's: tucked, its
        // pill takes the passage's place. The arrows stay together where they
        // are (owner: they split either side of the pill), the pill centred in
        // the room right of them.
        let beside = state.podcast != nil && arrows.count == 2 && !usesVerticalBar && !sideways
        // A flexible space after them keeps them at the leading edge. Sideways the passage is up in the top
        // bar (a view has one owner: the toolbar lets go of it first, and takes it back after).
        let floating = leading + (state.podcast == nil && !sideways ? [passageSpaces[0], passageItem, passageSpaces[1]] : [passageSpaces[0]])
        podcastArrowsRoom = beside ? toolbarLeadingInset + Glass.pair + Glass.gap : 0
        placePodcastPill()
        let system = usesVerticalBar ? arrows : []
        // An item shows in one bar at a time: the bar losing it lets go first.
        if !(sideways && !usesVerticalBar) && readerItem.titleView != nil { readerItem.titleView = nil }
        let setFloating = { if self.toolbar.items ?? [] != floating { self.toolbar.setItems(floating, animated: false) } }
        let setSystem = { if self.toolbarItems ?? [] != system { self.setToolbarItems(system, animated: false) } }
        if usesVerticalBar {
            setFloating()
            setSystem()
        } else {
            setSystem()
            setFloating()
        }
        if sideways && !usesVerticalBar && readerItem.titleView !== passageButton { readerItem.titleView = passageButton }
    }

    /// Where the book's name doesn't fit in `room`, "Dt 3": too wide a toolbar
    /// runs past the screen's edges (iOS 26) or moves its last items, this one
    /// too, into a ⋯ menu (27). The arrows and the name must always show, so
    /// the name gives way, never them: don't lean on the ⋯ menu instead.
    private func configurePassage(_ state: ChromeState, enabled: Bool, room: CGFloat) {
        var config = Self.passageConfiguration(glass: sideways && !usesVerticalBar)
        config.title = state.passageLabel
        passageButton.configuration = config
        // Each shorter form only while the one applied so far is too wide: at
        // 390 pt "Sl 23 (22)" stays, "Sl 103 (102)" gives way to "Sl 103".
        for label in state.passageShortLabels where passageButton.intrinsicContentSize.width > room {
            config.title = label
            passageButton.configuration = config
        }
        passageWidth.constant = max(room, 0)
        passageHeight.isActive = sideways && !usesVerticalBar
        passageButton.accessibilityLabel = state.passageAccessibilityLabel
        passageButton.largeContentTitle = state.passageLabel
        passageButton.isEnabled = enabled
        // Should it still land in a ⋯ menu, where a custom view shows as nothing.
        if #available(iOS 16.0, *) {
            passageItem.menuRepresentation = UIAction(title: state.passageLabel,
                                                      image: UIImage(systemName: "book")) { [weak self] _ in
                self?.endPassageHint()
                self?.plugin.send("passage")
            }
        }
    }

    /// VoiceOver stays on what was tapped, an arrow or +, whose label doesn't
    /// change: it's told what did, and keeps its place.
    func announceChanges(from previous: ChromeState, to next: ChromeState) {
        if next.passageLabel != shownPassage {
            // The first passage the reader shows is no change.
            if shownPassage != nil { announce(next.passageAccessibilityLabel) }
            shownPassage = next.passageLabel
        } else if let speed = next.autoScroll?.speedAccessibilityLabel,
                  let before = previous.autoScroll?.speedAccessibilityLabel, speed != before {
            announce(speed)
        } else if let rate = next.podcast?.rateAccessibilityLabel,
                  let before = previous.podcast?.rateAccessibilityLabel, rate != before {
            announce(rate)
        }
    }

    private func announce(_ text: String) {
        guard UIAccessibility.isVoiceOverRunning else { return }
        UIAccessibility.post(notification: .announcement, argument: text)
    }

    /// The bar shows the symbol; the title names it to VoiceOver and in the
    /// ⋯ menu iOS 27 makes of whatever doesn't fit.
    /// The reader's right items, set again only when they change.
    func setReaderRightItems() {
        guard state.mode == .reader else { return }
        let barItem = usesVerticalBar ? navigationItem : readerItem
        let rightItems = readerRightItems(state)
        if barItem.rightBarButtonItems ?? [] != rightItems {
            if #available(iOS 26.0, *) {
                for item in rightItems { item.sharesBackground = false }
            }
            barItem.rightBarButtonItems = rightItems
        }
    }

    /// Rightmost first: search in the corner, as in the web header, then Marcadores, then the chapter's audio
    /// where it has some. While its player is open the 🎧 stays, selected, and a tap closes the player: the
    /// button that opened it undoes it (owner), so the player's own ✕ is gone from the chapter's player.
    func readerRightItems(_ state: ChromeState) -> [UIBarButtonItem] {
        // Never disabled while listening: it is the player's close. Set only on a change: state comes
        // several times a second while audio plays, and a bar item touched mid-press can lose the tap.
        let enabled = !state.inert || state.listening
        if listenItem.isEnabled != enabled { listenItem.isEnabled = enabled }
        // Selected, as Liquid Glass draws it: the tinted glass. Bar items ignore isSelected unless they toggle.
        if #available(iOS 26.0, *) {
            let style: UIBarButtonItem.Style = state.listening ? .prominent : .plain
            if listenItem.style != style { listenItem.style = style }
        } else if listenItem.isSelected != state.listening {
            listenItem.isSelected = state.listening
        }
        let title = Self.listenTitle(listening: state.listening)
        if listenItem.title != title { listenItem.title = title }
        let listen: [UIBarButtonItem] = state.listenAvailable ? [listenItem] : []
        // No picker button of its own while the player is up: the player's title opens it (owner).
        return (state.search ? [readerSearchItem] : []) + [bookmarksItem] + listen
    }

    static func listenTitle(listening: Bool) -> String { listening ? "Fechar o leitor" : "Ouvir este capítulo" }

    func barButton(_ symbol: String, _ label: String, _ action: String) -> UIBarButtonItem {
        UIBarButtonItem(title: label, image: UIImage(systemName: symbol), primaryAction: UIAction { [weak self] _ in
            self?.plugin.send(action)
        })
    }

    /// The floating top bar's items, set again only when they change: the
    /// vertical bar may have stood in for it in the meantime.
    func setTopBarItems(_ items: [UINavigationItem], animated: Bool) {
        if topBar.items ?? [] != items {
            topBar.setItems(items, animated: animated)
        }
    }

    /// The system bar's items, where the vertical bar is used.
    func setSystemBarItems(title: String?, left: [UIBarButtonItem], right: [UIBarButtonItem]) {
        navigationItem.title = title
        if navigationItem.leftBarButtonItems ?? [] != left { navigationItem.leftBarButtonItems = left }
        if navigationItem.rightBarButtonItems ?? [] != right { navigationItem.rightBarButtonItems = right }
    }

    /// The toolbar's width, as it is pinned to the bottom bars' guide.
    var toolbarWidth: CGFloat { bottomBars.layoutFrame.width }

    /// Right of the arrows while the bars show them; centred on the screen while
    /// they are hidden for reading (it sat off to the right, beside nothing).
    func placePodcastPill() {
        let room = collapsed ? 0 : podcastArrowsRoom
        podcastPillWidth.constant = -2 * Glass.barMargin - room
        podcastPillCenter.constant = room / 2
    }

    /// What the top bar's buttons take of each side, the passage's room between them being the rest.
    static let sideButtonsRoom: CGFloat = 200

    /// Liquid Glass toolbar metrics, the same on iOS 26 and 27: the bar's side
    /// margins, two icons sharing a capsule (the arrows), the gap between glass
    /// shapes, and a custom view's padding inside its own glass.
    enum Glass {
        static let barMargin: CGFloat = 16
        static let pair: CGFloat = 100
        static let gap: CGFloat = 12
        static let padding: CGFloat = 5
    }
}
