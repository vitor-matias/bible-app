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
        // The cover leads the side card; on a short screen (an iPhone turned) as a small square (owner: try it).
        floatCard.setCover(podcast.art, show: sideways, compact: view.bounds.height - 440 < 120)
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
        // Auto-scroll and Share are ⋯'s alone: too many buttons on top otherwise (owner).
        var available: Set<ReaderMenu.BarButton> = [.bookmarks, .appearance]
        if state.podcastButton { available.insert(.podcast) }
        if state.search { available.insert(.search) }
        if state.listenAvailable { available.insert(.listen) }
        // Sideways the passage is the top bar's title and keeps its room first.
        balancedBar = sideways && !usesVerticalBar
        barButtonsShown = ReaderMenu.barButtons(width: view.bounds.width, reserve: balancedBar ? Self.passageMinimum : 0,
                                                available: available, sideways: balancedBar)
        // Sideways the two sides take the same room, so the title stays on the bar's middle.
        let sides = barSplit
        barSearch = state.search
        barListen = state.listenAvailable ? [listenItem] : []
        let leftCount = 1 + sides.left.count, rightCount = sides.right.count
        sideExtent = balancedBar ? Self.barMargin + CGFloat(max(leftCount, rightCount)) * Self.buttonPitch : Self.sideButtonsRoom
        leftSpace.width = balancedBar ? CGFloat(max(rightCount - leftCount, 0)) * Self.buttonPitch : 0
        rightSpace.width = balancedBar ? CGFloat(max(leftCount - rightCount, 0)) * Self.buttonPitch : 0
        // `shown` drops the player with its times; the menu disables auto-scroll while one is on.
        if shown != menusShownFor || compact != menusCompact || barButtonsShown != menusOnBar || state.playerOn != menusPlayerOn {
            menusPlayerOn = state.playerOn
            menusShownFor = shown
            menusCompact = compact
            menusOnBar = barButtonsShown
            moreItem.menu = ReaderMenu.make(state, onBar: barButtonsShown, send: send)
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
            // A title takes a strip over the text, which laid the pages out
            // anew under the verses just chosen: the pill names them instead.
            navigationItem.title = nil
        }
        // Verses chosen: as Photos' select mode, the top bar has only ✕ and
        // what is chosen, the bottom one only what to do with it. Below, a
        // long reference ("Sl 119,103-105") sent Copiar and Partilhar into a
        // ⋯ menu. The vertical bar keeps its column, and its passage pill.
        let selecting = state.selectionTitle != nil && !usesVerticalBar
        selectionTitleLabel.text = state.selectionTitle
        selectionTitleLabel.accessibilityLabel = state.selectionLabel ?? state.selectionTitle
        selectionTitleLabel.sizeToFit()
        if selecting {
            readerItem.titleView = selectionTitleLabel
        } else if readerItem.titleView === selectionTitleLabel {
            readerItem.titleView = nil
        }
        var leftItems = selecting ? [selectionDoneItem] : [moreItem] + sides.left.flatMap(barItems)
        if !selecting && leftSpace.width > 0 { leftItems.append(leftSpace) }
        if barItem.leftBarButtonItems ?? [] != leftItems {
            // As the web header: its menu in the left corner, here ⋯, then the
            // text button, each in a glass circle of its own rather than one
            // shared capsule.
            if #available(iOS 26.0, *) {
                for item in leftItems { item.sharesBackground = false }
            }
            barItem.leftBarButtonItems = leftItems
        }
        readerSearchItem.isEnabled = enabled
        setReaderRightItems()

        if let autoScroll = state.autoScroll {
            autoScrollControl.configure(autoScroll, enabled: enabled)
        }
        // The passage alone, as Safari's address pill: a tap shows the bars,
        // the player's card among them (owner: a ▶ here made the same pill
        // resume audio sometimes and show the bars other times).
        // Once a second while playing: written only for a new passage.
        if var config = compactPassage.configuration, config.title != state.passageLabel {
            config.title = state.passageLabel
            config.image = nil
            config.titleTextAttributesTransformer = Self.compactPassageText
            compactPassage.configuration = config
        }
        compactPassage.accessibilityLabel = state.passageAccessibilityLabel
        compactPassage.accessibilityHint = "Mostrar os controlos"
        compactPassage.largeContentTitle = state.passageLabel

        filterItem.isEnabled = enabled
        previousItem.isEnabled = enabled && state.canGoPrevious
        nextItem.isEnabled = enabled && state.canGoNext
        // In page view they turn pages, and are named for it, as Android's are.
        let unit = state.viewMode == "paged" ? "Página" : "Capítulo"
        previousItem.title = "\(unit) anterior"
        nextItem.title = "\(unit) seguinte"
        fittedToolbarWidth = toolbarWidth
        // A list's filter takes the arrows' place, on a page without them.
        let arrows = state.chapterNavigation ? [previousItem, nextItem]
            : state.filterPlaceholder != nil ? [filterItem] : []
        // Sideways the passage is the top bar's title, between its buttons (three right, two left).
        let room = Self.passageRoom(toolbarWidth: toolbarWidth, arrows: !arrows.isEmpty && !usesVerticalBar,
                                    sideways: sideways, sideExtent: sideExtent)
        configurePassage(state, enabled: enabled, room: room)
        // The bar reaches into a wider left inset: a space as wide keeps the
        // arrows out of it, while the passage, between flexible spaces, still
        // centres on the bar. A new item, so the toolbar lays out again.
        if leadingInsetSpace.width != toolbarLeadingInset {
            leadingInsetSpace = .fixedSpace(toolbarLeadingInset)
        }
        if trailingInsetSpace.width != toolbarTrailingInset {
            trailingInsetSpace = .fixedSpace(toolbarTrailingInset)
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
        var floating = leading + (state.podcast == nil && !sideways ? [passageSpaces[0], passageItem, passageSpaces[1]] : [passageSpaces[0]])
        podcastArrowsRoom = beside ? toolbarLeadingInset + Glass.pair + Glass.gap : 0
        placePodcastPill()
        var system = usesVerticalBar ? arrows : []
        // Verses chosen: the bar swaps its items, as Photos' does. The passage
        // is gone from the floating bar (the small one only shows with the bars
        // hidden, which a selection prevents); in the vertical bar, whose
        // column keeps the selection's buttons, the passage names what is chosen.
        let wasSelecting = (toolbar.items ?? []).contains(selectionCopyItem)
            || (toolbarItems ?? []).contains(selectionCopyItem)
        if state.selectionTitle != nil {
            for item in [selectionDoneItem, selectionHighlightItem, selectionNoteItem, selectionCopyItem, selectionShareItem] { item.isEnabled = enabled }
            selectionHighlightItem.menu = highlightMenu(state)
            // Words where they fit, as two pencils don't say which is which.
            // The titles stay either way: VoiceOver's and the large viewer's.
            let words = !usesVerticalBar
                && selectionWordsFit(room: toolbarWidth - toolbarLeadingInset - toolbarTrailingInset)
            selectionHighlightItem.image = words ? nil : UIImage(systemName: "highlighter")
            selectionNoteItem.image = words ? nil : UIImage(systemName: "square.and.pencil")
            let apart = { (space: Int) in words ? [self.selectionWordSpaces[space]] : [] }
            if usesVerticalBar {
                system = [selectionDoneItem, selectionSpace, selectionHighlightItem, selectionNoteItem, selectionCopyItem, selectionShareItem]
            } else {
                // Centred clear of a wider side inset the bar reaches into.
                floating = (toolbarLeadingInset > 0 ? [leadingInsetSpace] : [])
                    + [passageSpaces[0], selectionHighlightItem] + apart(0) + [selectionNoteItem] + apart(1)
                    + [selectionCopyItem, selectionShareItem, passageSpaces[1]]
                    + (toolbarTrailingInset > 0 ? [trailingInsetSpace] : [])
            }
        }
        let swap = (state.selectionTitle != nil) != wasSelecting && toolbar.window != nil
        // An item shows in one bar at a time: the bar losing it lets go first.
        if state.selectionTitle == nil && !(sideways && !usesVerticalBar) && readerItem.titleView != nil { readerItem.titleView = nil }
        let setFloating = { if self.toolbar.items ?? [] != floating { self.toolbar.setItems(floating, animated: swap) } }
        let setSystem = { if self.toolbarItems ?? [] != system { self.setToolbarItems(system, animated: swap) } }
        if usesVerticalBar {
            setFloating()
            setSystem()
        } else {
            setSystem()
            setFloating()
        }
        if state.selectionTitle == nil && sideways && !usesVerticalBar && readerItem.titleView !== passageButton { readerItem.titleView = passageButton }
    }

    /// Where the book's name doesn't fit in `room`, "Dt 3": too wide a toolbar
    /// runs past the screen's edges (iOS 26) or moves its last items, this one
    /// too, into a ⋯ menu (27). The arrows and the name must always show, so
    /// the name gives way, never them: don't lean on the ⋯ menu instead.
    private func configurePassage(_ state: ChromeState, enabled: Bool, room: CGFloat) {
        var config = Self.passageConfiguration(glass: sideways && !usesVerticalBar)
        // Verses chosen in the vertical bar: a label, not the way to the picker,
        // as the title it stands for elsewhere.
        let chosen = usesVerticalBar ? state.selectionTitle : nil
        config.title = chosen ?? state.passageLabel
        passageButton.configuration = config
        // Each shorter form only while the one applied so far is too wide: at
        // 390 pt "Sl 23 (22)" stays, "Sl 103 (102)" gives way to "Sl 103".
        for label in state.passageShortLabels where chosen == nil && passageButton.intrinsicContentSize.width > room {
            config.title = label
            passageButton.configuration = config
        }
        passageWidth.constant = max(room, 0)
        passageHeight.isActive = sideways && !usesVerticalBar
        passageButton.accessibilityLabel = chosen.map { state.selectionLabel ?? $0 } ?? state.passageAccessibilityLabel
        passageButton.accessibilityHint = chosen == nil ? "Escolher livro e capítulo" : nil
        passageButton.accessibilityTraits = chosen == nil ? .button : .staticText
        passageButton.largeContentTitle = chosen ?? state.passageLabel
        // Not isEnabled, which would grey the words out.
        passageButton.isUserInteractionEnabled = chosen == nil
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

    /// Whether «Sublinhar» and «Nota», each in a capsule of its own, fit
    /// beside Copiar and Partilhar's: too wide a bar moves items into ⋯.
    private func selectionWordsFit(room: CGFloat) -> Bool {
        // As large as the bar's text gets, or larger: err towards symbols.
        let font = limitedFont(.systemFont(ofSize: 17, weight: .medium), .body, limit: barTextScaleLimit)
        let words = [selectionHighlightItem, selectionNoteItem].reduce(0) { width, item in
            let text = (item.title ?? "") as NSString
            return width + ceil(text.size(withAttributes: [.font: font]).width) + 2 * Glass.textPadding
        }
        return words + Glass.symbolPair + 2 * (Glass.gap + Glass.barMargin) <= room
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
        // Verses chosen: the top bar keeps only ✕ and what is chosen.
        let rightItems = state.selectionTitle != nil && !usesVerticalBar ? [] : readerRightItems(state)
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
        autoScrollItem.isEnabled = state.autoScrollAvailable && !state.inert && !state.playerOn
        if #available(iOS 26.0, *) {
            let style: UIBarButtonItem.Style = state.autoScrollVisible ? .prominent : .plain
            if autoScrollItem.style != style { autoScrollItem.style = style }
        }
        shareItem.isEnabled = !state.inert
        barSearch = state.search
        barListen = listen
        if #available(iOS 26.0, *) {
            if state.podcastBadge != (podcastItem.badge != nil) { podcastItem.badge = state.podcastBadge ? Self.unreadBadge : nil }
        }
        let star = ReaderMenu.podcastStar(state)
        if podcastItem.image !== star { podcastItem.image = star }
        podcastItem.accessibilityLabel = "+365: ler um pouco por dia"
            + (state.podcastUpToDate ? ", leituras em dia" : state.podcastBadge ? ", por ler hoje" : "")
        var items = barSplit.right.flatMap(barItems)
        if rightSpace.width > 0 { items.append(rightSpace) }
        return items
    }

    var barSplit: (left: [ReaderMenu.BarButton], right: [ReaderMenu.BarButton]) {
        ReaderMenu.split(barButtonsShown, balanced: balancedBar)
    }

    func barItems(_ button: ReaderMenu.BarButton) -> [UIBarButtonItem] {
        switch button {
        case .search: return barSearch ? [readerSearchItem] : []
        case .bookmarks: return [bookmarksItem]
        case .listen: return barListen
        case .podcast: return [podcastItem]
        case .appearance: return [fontItem]
        case .autoScroll: return [autoScrollItem]
        case .share: return [shareItem]
        }
    }

    /// The unread dot, in the text's own red (the one colour of the reader) rather than alert red.
    @available(iOS 26.0, *)
    static var unreadBadge: UIBarButtonItem.Badge {
        var badge = UIBarButtonItem.Badge.indicator()
        badge.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark ? UIColor(red: 0.86, green: 0.08, blue: 0.24, alpha: 1)
                : UIColor(red: 0.545, green: 0.227, blue: 0.18, alpha: 1)
        }
        return badge
    }

    static func listenTitle(listening: Bool) -> String { listening ? "Fechar o leitor" : "Ouvir este capítulo" }

    /// Sem cor, then one entry per colour, the shared one ticked.
    func highlightMenu(_ state: ChromeState) -> UIMenu {
        let mark = { (id: String, name: String, image: UIImage?, on: Bool) in
            UIAction(title: name, image: image, state: on ? .on : .off) { [weak self] _ in
                self?.plugin.send("selection-mark", ["color": id])
            }
        }
        let none = mark("none", "Sem cor", UIImage(systemName: "circle.slash"), state.selectionColor == "none")
        let colors = state.selectionColors.map {
            mark($0.id, $0.name, UIImage(systemName: "circle.fill")?.withTintColor($0.color, renderingMode: .alwaysOriginal),
                 $0.id == state.selectionColor)
        }
        // Open, it covers the bar's count: the menu says it.
        return UIMenu(title: state.selectionTitle ?? "", children: [none] + colors)
    }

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

    /// How wide the passage can be. Between the arrows on the left and nothing on the right it is centred on the
    /// bar, so it has twice the room from its centre to the arrows' end, not what is left of the bar: a name
    /// that fits the bar but not that gets the toolbar's ⋯ menu, where this wants the shorter name (owner).
    static func passageRoom(toolbarWidth: CGFloat, arrows: Bool, sideways: Bool,
                            sideExtent: CGFloat = sideButtonsRoom) -> CGFloat {
        if sideways { return max(toolbarWidth - 2 * sideExtent, 0) }
        guard arrows else { return toolbarWidth - 2 * (Glass.barMargin + Glass.padding) }
        return max(toolbarWidth - 2 * (Glass.barMargin + Glass.pair + Glass.gap + Glass.padding), 0)
    }

    /// What the top bar's buttons take of each side, the passage's room between them being the rest.
    static let sideButtonsRoom: CGFloat = 200
    static let passageMinimum: CGFloat = 200
    static let barMargin: CGFloat = 16
    /// One round top-bar button and the gap to the next.
    static let buttonPitch: CGFloat = 56

    /// Liquid Glass toolbar metrics, the same on iOS 26 and 27: the bar's side
    /// margins, two icons sharing a capsule (the arrows), the gap between glass
    /// shapes, and a custom view's padding inside its own glass.
    enum Glass {
        static let barMargin: CGFloat = 16
        static let pair: CGFloat = 100
        static let gap: CGFloat = 12
        static let padding: CGFloat = 5
        /// A text item's room either side of its word, in its capsule.
        static let textPadding: CGFloat = 16
        /// Copiar and Partilhar's capsule, at the largest text the bar draws.
        static let symbolPair: CGFloat = 121
    }
}
