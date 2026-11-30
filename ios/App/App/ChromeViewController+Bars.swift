import UIKit

extension ChromeViewController {
    // MARK: - Showing and hiding

    func setShown(_ bar: UIView, _ shown: Bool, animated: Bool) {
        let id = ObjectIdentifier(bar)
        guard shownBars.contains(id) != shown else { return }
        if bar === podcastControl, animated, morphPlayer(shown) { return }
        if shown {
            shownBars.insert(id)
            bar.isHidden = false
        } else {
            shownBars.remove(id)
        }
        let changes = { bar.alpha = self.targetAlpha(bar) }
        let done: (Bool) -> Void = { _ in
            if !self.shownBars.contains(id) { bar.isHidden = true }
            // The 🎧's slot was kept while the card showed.
            if bar === self.podcastControl, !shown { self.setReaderRightItems() }
        }
        if animated {
            UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState], animations: changes, completion: done)
        } else {
            changes()
            done(true)
        }
    }

    /// The player grown out of the 🎧 that opened it, or shrunk back into it as it closes and the 🎧 returns, as
    /// Marcadores' sheet does from its button (owner). False where there's no 🎧 to morph from or to.
    private func morphPlayer(_ shown: Bool) -> Bool {
        let bar = podcastControl
        let id = ObjectIdentifier(bar)
        // A 🎧 on screen to morph from or to, and motion wanted: else the plain fade.
        let barShown = usesVerticalBar || !collapsed
        guard barShown, !UIAccessibility.isReduceMotionEnabled else {
            listenMorphPending = false
            return false
        }
        if shown {
            guard listenMorphPending, let from = listenFrame else { return false }
            listenMorphPending = false
            shownBars.insert(id)
            bar.isHidden = false
            bar.transform = .identity
            view.layoutIfNeeded()
            let card = bar.convert(bar.bounds, to: view)
            // The 🎧's glass stretched into the card, the card growing out of it, as Marcadores' sheet does.
            let standIn = listenStandIn(at: from)
            bar.transform = morph(bar, to: from)
            bar.alpha = 0
            UIView.animate(withDuration: 0.5, delay: 0, usingSpringWithDamping: 0.86, initialSpringVelocity: 0,
                           options: [.beginFromCurrentState]) {
                bar.transform = .identity
                standIn.transform = self.morph(standIn, to: card)
            }
            // The 🎧 itself gone early, before it's drawn large over the card.
            UIView.animate(withDuration: 0.2) { bar.alpha = self.targetAlpha(bar) }
            UIView.animate(withDuration: 0.12, delay: 0, options: []) {
                standIn.alpha = 0
            } completion: { _ in standIn.removeFromSuperview() }
            return true
        }
        listenMorphPending = false
        guard state.listenAvailable, !state.listening, bar.alpha > 0 else { return false }
        guard let to = listenButtonFrame() ?? listenFrame else { return false }
        listenFrame = to
        shownBars.remove(id)
        let card = bar.convert(bar.bounds, to: view)
        // The card shrunk into a 🎧 that is its glass drawn back in; the real one takes its place at the end.
        let standIn = listenStandIn(at: to)
        standIn.transform = morph(standIn, to: card)
        standIn.alpha = 0
        UIView.animate(withDuration: 0.2, delay: 0.1, options: []) { bar.alpha = 0 }
        // Drawn in late, once small: not large over the card.
        UIView.animate(withDuration: 0.12, delay: 0.26, options: []) { standIn.alpha = 1 }
        UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0,
                       options: [.beginFromCurrentState]) {
            bar.transform = self.morph(bar, to: to)
            standIn.transform = .identity
        } completion: { _ in
            bar.transform = .identity
            if !self.shownBars.contains(id) { bar.isHidden = true }
            self.setReaderRightItems()
            DispatchQueue.main.async { standIn.removeFromSuperview() }
        }
        return true
    }

    /// A 🎧 drawn as the bar draws it (a toolbar of its own: hand-made glass looked nothing like it), for the morph.
    private func listenStandIn(at rect: CGRect) -> UIView {
        let bar = UIToolbar(frame: CGRect(x: rect.midX - 60, y: rect.midY - 25, width: 120, height: 50))
        bar.items = [.flexibleSpace(), UIBarButtonItem(image: listenItem.image), .flexibleSpace()]
        bar.isUserInteractionEnabled = false
        bar.setBackgroundImage(UIImage(), forToolbarPosition: .any, barMetrics: .default)
        bar.setShadowImage(UIImage(), forToolbarPosition: .any)
        view.addSubview(bar)
        bar.layoutIfNeeded()
        // Sized so its glass, not the toolbar, lands on the 🎧's.
        return bar
    }

    /// What takes the view, as laid out, onto `rect` (in the controller's view).
    private func morph(_ bar: UIView, to rect: CGRect) -> CGAffineTransform {
        let centre = bar.superview?.convert(bar.center, to: view) ?? bar.center
        let size = bar.bounds.size
        guard size.width > 0, size.height > 0 else { return .identity }
        return CGAffineTransform(translationX: rect.midX - centre.x, y: rect.midY - centre.y)
            .scaledBy(x: rect.width / size.width, y: rect.height / size.height)
    }

    /// The top bar's round glass buttons on the right, from the edge (search, Marcadores, then the 🎧). A bar
    /// button item has no public view, and hit-testing finds the bar.
    private func roundBarButtons() -> [(frame: CGRect, view: UIView)] {
        guard let bar = usesVerticalBar ? navigationController?.navigationBar : topBar, bar.window != nil else { return [] }
        var circles: [(frame: CGRect, view: UIView)] = []
        func walk(_ root: UIView) {
            for sub in root.subviews where !sub.isHidden {
                let frame = sub.convert(sub.bounds, to: view)
                // The outermost of each button's nested views comes first: that's its glass.
                if abs(frame.width - frame.height) < 4, (34...66).contains(frame.width), frame.midX > view.bounds.midX,
                   !circles.contains(where: { abs($0.frame.midX - frame.midX) < 8 && abs($0.frame.midY - frame.midY) < 8 }) {
                    circles.append((frame, sub))
                }
                walk(sub)
            }
        }
        walk(bar)
        return circles.sorted { $0.frame.midX > $1.frame.midX }
    }

    /// Where the 🎧 is, or its slot while a space keeps it: one step past Marcadores, the steps the bar's own.
    func listenButtonFrame() -> CGRect? {
        let fromEdge = roundBarButtons().map(\.frame)
        let index = state.search ? 2 : 1
        if fromEdge.count > index { return fromEdge[index] }
        guard fromEdge.count == index, let last = fromEdge.last else { return nil }
        let step = fromEdge.count > 1 ? fromEdge[0].minX - fromEdge[1].minX : last.width + 12
        return last.offsetBy(dx: -step, dy: 0)
    }

    private func targetAlpha(_ bar: UIView) -> CGFloat {
        guard shownBars.contains(ObjectIdentifier(bar)) else { return 0 }
        // Auto-scroll's pause stays within reach while the bars are hidden for
        // reading (not its play button), but not over a panel, as the other
        // bars don't, nor under a toast.
        if bar === autoScrollControl { return state.inert || autoScrollTucked || toastCoversAutoScroll ? 0 : 1 }
        // So does the player's, while it plays.
        if bar === podcastControl { return state.inert || podcastTucked ? 0 : 1 }
        // Tucked by its ⌄, the pill stays, the bars shown or not.
        if bar === podcastPill { return state.inert ? 0 : 1 }
        // Not over a panel, which hides the bars too.
        // Nor while the player shows the passage itself.
        if bar === compactPassage {
            let playerHasIt = state.podcast.map { $0.collapsed || !podcastTucked } ?? false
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
        Self.podcastInset(state.podcast, card: podcastControl.bounds.height, toolbar: toolbar.bounds.height)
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
    static func toolbarShows(_ state: ChromeState, verticalBar: Bool) -> Bool {
        guard state.mode == .reader, !state.filterOpen else { return false }
        guard let podcast = state.podcast else { return true }
        return podcast.collapsed && !verticalBar
    }

    /// The +365 card in the reader, or the pill its ⌄ leaves in its place.
    static func podcastShows(_ state: ChromeState) -> (card: Bool, pill: Bool) {
        guard state.mode == .reader, let podcast = state.podcast else { return (false, false) }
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
            for bar in [self.topBar, self.autoScrollControl, self.podcastControl, self.podcastPill] { bar.alpha = self.targetAlpha(bar) }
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

    /// Transforms that lay the toolbar's passage capsule over the small one,
    /// and the small one over the capsule, so the bar seems to shrink into it
    /// and grow back out of it. About each view's centre, as transforms are.
    func passageMorph() -> (toolbar: CGAffineTransform, pill: CGAffineTransform) {
        let pill = compactPassage.bounds.size
        let capsule = CGSize(width: passageButton.bounds.width + 2 * Glass.padding, height: toolbar.bounds.height)
        // With the +365 player in the bar the capsule isn't there: off the
        // window, its old bounds would send the pill in from a wrong place.
        guard state.podcast == nil, passageButton.window != nil,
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
        // In the vertical bar the system bars are part of the safe area.
        let top = usesVerticalBar ? safeArea.top : topBarOffset + topBar.bounds.height
        switch state.mode {
        case .none:
            return ChromeInsets(top: safeArea.top, bottom: safeArea.bottom)
        case .reader:
            // Auto-scroll's controls float over the text: the page leaves
            // them no room, and the reader moves them off what they cover. A
            // filter's field stands in for the toolbar, over the keyboard.
            return ChromeInsets(top: top,
                                bottom: state.filterOpen
                                    ? view.bounds.height - searchField.frame.minY
                                    : safeArea.bottom + toolbar.bounds.height + podcastInset,
                                collapsed: collapsed)
        case .search:
            return ChromeInsets(top: top, bottom: view.bounds.height - searchField.frame.minY)
        case .page:
            return ChromeInsets(top: top, bottom: safeArea.bottom)
        }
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
        max(view.safeAreaInsets.top, systemMinimumLayoutMargins.leading)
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

    func reportInsets() {
        let current = insets
        guard current != reportedInsets else { return }
        reportedInsets = current
        plugin.sendInsets(current)
    }

    // MARK: - Toast

    /// As a `button`, the toast is one (led by `symbol`), and tapping it
    /// sends toast-action.
    func showToast(_ message: String, button: Bool = false, symbol: String? = nil) {
        view.layoutIfNeeded()
        let onTap: (() -> Void)? = button ? { [weak self] in self?.plugin.send("toast-action") } : nil
        toast.onHide = { [weak self] in self?.setToastShowing(false) }
        placeToast()
        toast.show(message, symbol: symbol, onTap: onTap)
        toast.layoutIfNeeded()
        setToastShowing(true)
    }

    func hideToast() {
        toast.dismissNow()
    }

    /// One glass layer, not two: auto-scroll's controls step aside while a
    /// toast shows where they are, as the passage's tip does.
    private func setToastShowing(_ showing: Bool) {
        toastShowing = showing
        view.layoutIfNeeded()
        fadeAutoScrollForToast()
        // The passage's tip sits where a toast does: it steps aside, and comes back.
        if showing { dismissPassageHint() } else { presentPassageHint() }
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
