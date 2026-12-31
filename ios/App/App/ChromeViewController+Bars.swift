import UIKit

extension ChromeViewController {
    // MARK: - Showing and hiding

    func setShown(_ bar: UIView, _ shown: Bool, animated: Bool) {
        let id = ObjectIdentifier(bar)
        guard shownBars.contains(id) != shown else { return }
        if shown {
            shownBars.insert(id)
            bar.isHidden = false
        } else {
            shownBars.remove(id)
        }
        let changes = { bar.alpha = self.targetAlpha(bar) }
        let done: (Bool) -> Void = { _ in
            if !self.shownBars.contains(id) { bar.isHidden = true }
        }
        if animated {
            UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState], animations: changes, completion: done)
        } else {
            changes()
            done(true)
        }
    }

    private func targetAlpha(_ bar: UIView) -> CGFloat {
        guard shownBars.contains(ObjectIdentifier(bar)) else { return 0 }
        // Auto-scroll's pause stays within reach while the bars are hidden for
        // reading (not its play button), but not over a panel, as the other
        // bars don't, nor under a toast.
        if bar === autoScrollControl { return state.inert || autoScrollTucked || toastCoversAutoScroll ? 0 : 1 }
        // So does the player's, while it plays; the side player (on the right, out of the bars' way) always stays (owner).
        if bar === floatCard { return state.inert || (!sideways && podcastTucked) ? 0 : 1 }
        // Tucked by its ⌄, the pill stays, the bars shown or not.
        if bar === floatPill { return state.inert ? 0 : 1 }
        // Not over a panel, which hides the bars too.
        // Nor while the player shows the passage itself.
        if bar === compactPassage {
            // The side player names nothing (the strip has no title, the card's is the picker's): not "hers" sideways.
            let playerHasIt = !sideways && (state.podcast.map { $0.collapsed || !podcastTucked } ?? false)
            return collapsed && !state.inert && !playerHasIt ? 1 : 0
        }
        return collapsed && bar !== searchField ? 0 : 1
    }

    /// The bars are hidden for reading while auto-scroll is paused: its play
    /// button goes with them, as nothing is scrolling to pause.
    private var autoScrollTucked: Bool { collapsed && state.autoScroll?.playing != true }

    /// The same for the +365 player, paused.
    private var podcastTucked: Bool { collapsed && state.podcast?.playing != true }

    /// The player's card and its gap, while the reader listens: the
    /// read-along keeps the line being read above it. Tucked away or behind a
    /// dialog too, as the toolbar's room is kept while hidden: the paged
    /// view, sized by it, laid its pages out again each time the bars hid.
    private var podcastInset: CGFloat {
        // Sideways the player is beside the text, not under it: it has no foot (`sideInsets`).
        guard !sideways else { return 0 }
        guard usesPlayerSheet else {
            return Self.podcastInset(state.podcast, card: floatCard.bounds.height, toolbar: toolbar.bounds.height)
        }
        return max(0, playerSheetHeight - toolbar.bounds.height)
    }

    /// The sheet's mini or card, with the card's gap, while there is a podcast.
    private var playerSheetHeight: CGFloat {
        guard let podcast = state.podcast else { return 0 }
        return podcast.collapsed ? PlayerSheetController.miniHeight : playerSheet.measuredCard + PodcastControl.gap
    }

    /// In the toolbar's place: only what the card stands taller than the
    /// toolbar, and the gap above it, as Android's floatingGap. Tucked into its
    /// pill, which is the toolbar's height, nothing more than the toolbar.
    static func podcastInset(_ podcast: PodcastState?, card: CGFloat, toolbar: CGFloat) -> CGFloat {
        guard let podcast, !podcast.collapsed else { return 0 }
        return max(0, card - toolbar) + PodcastControl.gap
    }

    /// While the reader listens the card takes the toolbar's place: its
    /// passage, and ⏮ ⏭ through the episode in the arrows' stead. Tucked into
    /// the pill, the arrows come back either side of it; in the vertical bar
    /// they are in its column, and the floating toolbar would be empty.
    static func toolbarShows(_ state: ChromeState, verticalBar: Bool, playerSheet: Bool = false,
                             sideways: Bool = false) -> Bool {
        guard state.mode == .reader, !state.filterOpen else { return false }
        // Sideways the passage is in the top bar: the toolbar is only the arrows, which stay with the side
        // player up too (owner), in the corner beside the copyright.
        if sideways { return state.chapterNavigation || state.filterPlaceholder != nil }
        guard let podcast = state.podcast else { return true }
        // With the player's sheet up the bar stays away: its mini has ⏮ ⏭ of its own.
        return podcast.collapsed && !verticalBar && !playerSheet
    }

    /// The vertical bar's toolbar (‹ › or a list's filter): not while the player's sheet is up, whose
    /// ⏮ ⏭ stand in for the arrows (as on Android) and which would cover the column's foot.
    static func systemToolbarShows(_ state: ChromeState) -> Bool {
        state.mode == .reader && !state.filterOpen && state.podcast == nil
            && (state.chapterNavigation || state.filterPlaceholder != nil || state.selectionTitle != nil)
    }

    /// The +365 card in the reader or on the +365 page, or the pill its ⌄ leaves in its place. (The
    /// page's player is iOS 15's card too, as the sheet takes it on 16+: review.)
    static func podcastShows(_ state: ChromeState) -> (card: Bool, pill: Bool) {
        guard state.mode == .reader || state.mode == .page, let podcast = state.podcast else { return (false, false) }
        return (!podcast.collapsed, podcast.collapsed)
    }

    /// Slides the top bar off screen and shrinks the toolbar into the small
    /// passage, as Safari's bar does; showing them, the passage grows back into
    /// the toolbar. The page keeps its padding, so the text doesn't move; it
    /// simply shows where the bars were.
    func animateCollapse(animated: Bool) {
        let motion = !UIAccessibility.isReduceMotionEnabled
        let slide = collapsed && motion
        let morph = passageMorph()
        let changes = {
            self.topBar.transform = slide ? CGAffineTransform(translationX: 0, y: -self.insets.top) : .identity
            self.toolbar.transform = slide ? morph.toolbar : .identity
            self.compactPassage.transform = motion && !self.collapsed ? morph.pill : .identity
            for bar in [self.topBar, self.autoScrollControl] + self.floatingPlayer { bar.alpha = self.targetAlpha(bar) }
            self.placePodcastPill()
            self.view.layoutIfNeeded()
        }
        // The bar going fades in the first part of the move, and the one
        // coming in the rest, so the two never show as a double image.
        let fade = { (bar: UIView) in
            let showing = self.targetAlpha(bar) > 0
            UIView.animate(withDuration: showing ? 0.25 : 0.15, delay: showing ? 0.05 : 0,
                           options: [.overrideInheritedDuration, .overrideInheritedCurve, .beginFromCurrentState]) {
                bar.alpha = self.targetAlpha(bar)
            }
        }
        if animated {
            // Lay out what this state update changed first, outside the
            // animation: the speed's new text, the passage's. Laid out inside
            // the animation below, they grew and slid into place, their text
            // cut off on the way, whenever the bars hid or showed.
            view.layoutIfNeeded()
            UIView.animate(withDuration: 0.45, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0,
                           options: [.beginFromCurrentState, .allowUserInteraction]) {
                changes()
                fade(self.toolbar)
                fade(self.compactPassage)
            }
        } else {
            changes()
            for bar in [toolbar, compactPassage] { bar.alpha = targetAlpha(bar) }
        }
    }

    /// Sideways the passage is the top bar's title: the small pill grows back out of it and shrinks into it as the
    /// bar slides away, as at the foot upright. The title's place is read in the top bar's own space, so the bar
    /// being slid off screen doesn't move it.
    private func sidewaysPassageMorph() -> (toolbar: CGAffineTransform, pill: CGAffineTransform) {
        let pill = compactPassage.bounds.size
        guard passageButton.window != nil, passageButton.isDescendant(of: topBar), pill.width > 0, pill.height > 0,
              passageButton.bounds.width > 0 else { return (.identity, .identity) }
        let local = passageButton.convert(passageButton.bounds, to: topBar)
        let origin = CGPoint(x: topBar.center.x - topBar.bounds.width / 2, y: topBar.center.y - topBar.bounds.height / 2)
        let target = CGPoint(x: origin.x + local.midX, y: origin.y + local.midY)
        let sx = local.width / pill.width
        let sy = local.height / pill.height
        let moved = CGAffineTransform(translationX: target.x - compactPassage.center.x, y: target.y - compactPassage.center.y)
            .scaledBy(x: sx, y: sy)
        return (.identity, moved)
    }

    /// Transforms that lay the toolbar's passage capsule over the small one,
    /// and the small one over the capsule, so the bar seems to shrink into it
    /// and grow back out of it. About each view's centre, as transforms are.
    func passageMorph() -> (toolbar: CGAffineTransform, pill: CGAffineTransform) {
        if sideways && !usesVerticalBar { return sidewaysPassageMorph() }
        let pill = compactPassage.bounds.size
        let capsule = CGSize(width: passageButton.bounds.width + 2 * Glass.padding, height: toolbar.bounds.height)
        // With the +365 player in the bar the capsule isn't there: off the
        // window, its old bounds would send the pill in from a wrong place.
        guard state.podcast == nil, !sideways, passageButton.window != nil,
              pill.width > 0, pill.height > 0, capsule.width > 0, capsule.height > 0 else {
            return (.identity, .identity)
        }
        // Where the capsule's centre is with the toolbar untransformed:
        // centres and bounds ignore transforms.
        let inToolbar = passageButton.convert(CGPoint(x: passageButton.bounds.midX, y: passageButton.bounds.midY),
                                              to: toolbar)
        let bar = toolbar.center
        let passage = CGPoint(x: bar.x + inToolbar.x - toolbar.bounds.midX, y: bar.y + inToolbar.y - toolbar.bounds.midY)
        let target = compactPassage.center
        let sx = pill.width / capsule.width
        let sy = pill.height / capsule.height
        let toolbarMorph = CGAffineTransform(translationX: target.x - bar.x - sx * (passage.x - bar.x),
                                             y: target.y - bar.y - sy * (passage.y - bar.y))
            .scaledBy(x: sx, y: sy)
        let pillMorph = CGAffineTransform(translationX: passage.x - target.x, y: passage.y - target.y)
            .scaledBy(x: 1 / sx, y: 1 / sy)
        return (toolbarMorph, pillMorph)
    }

    // MARK: - Insets

    /// Measured from the layout, not the frames, which the collapse transforms.
    /// Without bars, only the status bar and home indicator cover the page.
    var insets: ChromeInsets {
        let safeArea = view.safeAreaInsets
        // Turned, the copyright sits closer to the screen's edge (owner): 12 pt of the home indicator's room are given back.
        let foot = sideways ? max(safeArea.bottom - 12, 0) : safeArea.bottom
        // In the vertical bar the system bars are part of the safe area.
        let top = usesVerticalBar ? safeArea.top : topBarOffset + topBar.bounds.height
        switch state.mode {
        case .none:
            return ChromeInsets(top: safeArea.top, bottom: safeArea.bottom)
        case .reader where sideInsets != nil:
            let side = sideInsets!
            return ChromeInsets(top: top, bottom: foot, collapsed: collapsed, right: side.right, shift: side.shift,
                                side: true)
        case .page where sideInsets != nil:
            let side = sideInsets!
            return ChromeInsets(top: top, bottom: foot, right: side.right, shift: side.shift, side: true)
        case .reader:
            // Auto-scroll's controls float over the text: the page leaves
            // them no room, and the reader moves them off what they cover. A
            // filter's field stands in for the toolbar, over the keyboard.
            return ChromeInsets(top: top,
                                bottom: state.filterOpen
                                    ? view.bounds.height - searchField.frame.minY
                                    : foot + arrowsRow + podcastInset,
                                collapsed: collapsed)
        case .search:
            return ChromeInsets(top: top, bottom: view.bounds.height - searchField.frame.minY)
        case .page:
            // The +365 page has no toolbar: the player is all that covers its foot, the sheet, or on
            // iOS 15 the card or pill in the toolbar's place.
            let player = usesPlayerSheet
                ? playerSheetHeight
                : state.podcast == nil ? 0 : toolbar.bounds.height + podcastInset
            return ChromeInsets(top: top, bottom: foot + player)
        }
    }

    /// The arrows' row under the text. Sideways they sit in the foot's corner, beside the copyright (which the page
    /// keeps clear of them), and take no row: the text runs to the foot as without them (owner).
    private var arrowsRow: CGFloat {
        sideways ? 0 : toolbar.bounds.height
    }

    /// The side player's room beside the text, in the reader and on the +365 page: nil upright or without a player.
    private var sideInsets: (right: CGFloat, shift: CGFloat)? {
        guard sideways, let podcast = state.podcast, state.mode == .reader || state.mode == .page else { return nil }
        return PlayerSide.insets(side: PlayerSide.width(view.bounds.width, view.bounds.height),
                                 collapsed: podcast.collapsed, reader: state.mode == .reader,
                                 // Only what the glass covers of the safe area (a little: it is padded in `sideInset`).
                                 screenWidth: view.bounds.width, systemRight: sideRightInset,
                                 scrolling: state.viewMode == "scrolling")
    }

    /// iOS 27.1 places bars vertically here: the iPhone Duo, beside its status
    /// bar.
    var verticalBarActive: Bool {
        #if canImport(UIKit, _version: 9127.0.85)
        if #available(iOS 27.1, *) {
            return traitCollection.verticalBarEdge != .unspecified
        }
        #endif
        return false
    }

    /// The top bar's distance from the top of the screen: under the status
    /// bar, or, with none above it (a phone turned sideways, or the folded
    /// iPhone Duo, whose status bar runs down its side), the system's side
    /// margin, so the glass sits as far from the top edge as from the side
    /// rather than touching it.
    var topBarOffset: CGFloat {
        max(statusRowRegion == nil ? view.safeAreaInsets.top : 0, systemMinimumLayoutMargins.leading)
    }

    /// The status bar's block at the top of the open iPhone Duo held upright:
    /// the system keeps its whole row (safe area top 82 pt) although the clock
    /// and indicators fill only the right end. Apple's own bars share that
    /// row, so ours start at the top and stop where the block begins.
    var statusRowRegion: CGRect? {
        guard #available(iOS 27.1, *) else { return nil }
        return view.reservedRegions(kind: .occlusion)
            .first { $0.isActive && $0.frame.minY <= 0 && $0.frame.minX > view.bounds.midX
                && $0.frame.height <= view.safeAreaInsets.top + 1 }?.frame
    }

    /// How far in from the safe area's left edge the fold of an iPhone Duo,
    /// folded part way, ends: the bottom bars stay right of it, together.
    /// Apple keeps buttons out of the crease; its toolbars nudge each button
    /// aside on its own, which split the passage from its arrows and left
    /// auto-scroll's speed on the fold. Its region is the crease plus the
    /// margin interactive content keeps.
    var foldInset: CGFloat {
        if #available(iOS 27.1, *),
           let fold = view.reservedRegions(kind: .division)
            .first(where: { $0.isActive && $0.frame.height > $0.frame.width }) {
            return max(fold.frame.maxX - view.safeAreaLayoutGuide.layoutFrame.minX, 0)
        }
        return 0
    }

    /// What the page is told: the closing player's room is kept until its sheet has gone.
    var settledInsets: ChromeInsets { playerClosing ? reportedInsets : insets }

    func reportInsets() {
        // The text reflows once the closing player's sheet has gone, not under it.
        guard !playerClosing else { return }
        let current = insets
        guard current != reportedInsets else { return }
        reportedInsets = current
        plugin.sendInsets(current)
    }

    // MARK: - Toast

    /// As a `button`, the toast is one (led by `symbol`), and tapping it
    /// sends toast-action.
    func showToast(_ message: String, button: Bool = false, symbol: String? = nil, seq: Int? = nil) {
        undoFromNotes = false
        // What the notes sheet's own actions say, while it stays open: over it,
        // as the page's would be under it.
        let onTap: (() -> Void)? = button ? { [weak self] in self?.plugin.send("toast-action") } : nil
        let onClose: () -> Void = { [weak self] in
            self?.plugin.send("toast-closed", seq.map { ["seq": $0] } ?? [:])
        }
        if let notes = notesSheet, let host = notes.navigationController,
           sheetHost.presentedViewController === host, !host.isBeingDismissed {
            showToast(message, symbol: symbol, onTap: onTap, in: notes)
            notes.toast.onClose = onClose
            // Raised again on the page if the sheet closes, under the same number.
            if button { undoSeq = seq }
            return
        }
        // A closing sheet's Desfazer is replaced too, or `onClose` would bring it back over this toast.
        notesSheet?.toast.dismissNow()
        view.layoutIfNeeded()
        toast.onHide = { [weak self] in self?.setToastShowing(false) }
        placeToast()
        toast.onClose = onClose
        toast.show(message, symbol: symbol, onTap: onTap)
        toast.layoutIfNeeded()
        setToastShowing(true)
    }

    /// The page's own toast goes first: the web app takes every toast for
    /// the last one's replacement, so a way back left on the page would do nothing.
    func showToast(_ message: String, symbol: String?, onTap: (() -> Void)? = nil, in notes: NotesController) {
        toast.dismissNow()
        notes.showToast(message, symbol: symbol, onTap: onTap)
    }

    func hideToast() {
        toast.dismissNow()
        notesSheet?.toast.dismissNow()
    }

    /// One glass layer, not two: auto-scroll's controls step aside while a
    /// toast shows where they are, as the passage's tip does.
    private func setToastShowing(_ showing: Bool) {
        toastShowing = showing
        view.layoutIfNeeded()
        fadeAutoScrollForToast()
        // The passage's tip sits where a toast does: it steps aside, and comes back.
        if showing { dismissPassageHint(keepPending: true) } else { presentPassageHint() }
    }

    /// Also once the reader drops auto-scroll's control onto a toast, or off one.
    func fadeAutoScrollForToast() {
        UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState]) {
            self.autoScrollControl.alpha = self.targetAlpha(self.autoScrollControl)
        }
    }

    /// The toast and auto-scroll's glass meet. The toast's frame is off while it
    /// scales in, so its size about its centre.
    private var toastCoversAutoScroll: Bool {
        guard toastShowing else { return false }
        let size = toast.bounds.size
        let shown = CGRect(x: toast.center.x - size.width / 2, y: toast.center.y - size.height / 2,
                           width: size.width, height: size.height)
        return shown.insetBy(dx: -8, dy: -8).intersects(autoScrollControl.glassFrame(in: view))
    }

    /// Just above whatever is at the bottom: the toolbar, the search field; in the
    /// pages with the +365 card up, above the copyright over it too (playtest).
    func placeToast() {
        let pagedFooter: CGFloat =
            state.mode == .reader && state.viewMode == "paged" && state.podcast != nil ? 48 : 0
        toastBottom.constant = -(insets.bottom + 12 + pagedFooter)
    }
}
