import UIKit

extension ChromeViewController {
    func configureReader(_ state: ChromeState) {
        let enabled = !state.inert
        // The same item throughout, its menu updated: replacing the item
        // would close the menu while a choice that keeps it open is applied.
        let send: (String) -> Void = { [weak self] id in
            #if ASCETIC_MODE
            // Native throughout: the page only says when a chapter was read.
            if id == "ascetic" {
                self?.presentAsceticMode()
                return
            }
            #endif
            self?.plugin.send(id)
        }
        moreItem.menu = ReaderMenu.make(state, send: send)
        fontItem.menu = ReaderMenu.font(state, compact: traitCollection.verticalSizeClass == .compact, send: send)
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
        readerItem.titleView = selecting ? selectionTitleLabel : nil
        // As the web header: its menu in the left corner, here ⋯, then the
        // text button, each in a glass circle of its own rather than one
        // shared capsule.
        let items = selecting ? [selectionDoneItem] : [moreItem, fontItem]
        if barItem.leftBarButtonItems ?? [] != items {
            if #available(iOS 26.0, *) {
                for item in items { item.sharesBackground = false }
            }
            barItem.leftBarButtonItems = items
        }
        readerSearchItem.isEnabled = enabled
        // Rightmost first: search in the corner, as in the web header, then
        // Marcadores.
        let rightItems = selecting ? [] : (state.search ? [readerSearchItem] : []) + [bookmarksItem]
        if barItem.rightBarButtonItems ?? [] != rightItems {
            if #available(iOS 26.0, *) {
                for item in rightItems { item.sharesBackground = false }
            }
            barItem.rightBarButtonItems = rightItems
        }

        if let autoScroll = state.autoScroll {
            autoScrollControl.configure(autoScroll, enabled: enabled)
        }

        if var config = compactPassage.configuration {
            config.title = state.passageLabel
            compactPassage.configuration = config
        }
        compactPassage.accessibilityLabel = state.passageAccessibilityLabel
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
        let room = toolbarWidth - 2 * (Glass.barMargin + Glass.padding)
            - (arrows.isEmpty || usesVerticalBar ? 0 : Glass.pair + Glass.gap)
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
        let leading = usesVerticalBar ? [] : (toolbarLeadingInset > 0 ? [leadingInsetSpace] : []) + arrows
        var floating = leading + [passageSpaces[0], passageItem, passageSpaces[1]]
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
        let setFloating = { if self.toolbar.items ?? [] != floating { self.toolbar.setItems(floating, animated: swap) } }
        let setSystem = { if self.toolbarItems ?? [] != system { self.setToolbarItems(system, animated: swap) } }
        if usesVerticalBar {
            setFloating()
            setSystem()
        } else {
            setSystem()
            setFloating()
        }
    }

    /// Where the book's name doesn't fit in `room`, "Dt 3": too wide a toolbar
    /// runs past the screen's edges (iOS 26) or moves its last items, this one
    /// too, into a ⋯ menu (27). The arrows and the name must always show, so
    /// the name gives way, never them: don't lean on the ⋯ menu instead.
    private func configurePassage(_ state: ChromeState, enabled: Bool, room: CGFloat) {
        guard var config = passageButton.configuration else { return }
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
        }
    }

    private func announce(_ text: String) {
        guard UIAccessibility.isVoiceOverRunning else { return }
        UIAccessibility.post(notification: .announcement, argument: text)
    }

    /// The bar shows the symbol; the title names it to VoiceOver and in the
    /// ⋯ menu iOS 27 makes of whatever doesn't fit.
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
