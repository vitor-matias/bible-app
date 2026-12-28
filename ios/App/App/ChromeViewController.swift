import UIKit
import Capacitor

/// Window root: the web view fills the screen and the bars float above it as
/// siblings. Unlike a navigation controller's bars, these leave the web view's
/// safe area alone, so hiding them never shifts the page. The page pads its
/// scrolling content by `insets` instead, and the text scrolls under the glass.
/// Text in the bars grows to the largest standard text size, XXXL (23 pt body
/// text against 17), as in Apple's own bars; larger shows in the Large Content
/// Viewer on a long press.
let barTextScaleLimit: CGFloat = 23 / 17

final class ChromeViewController: UIViewController, UINavigationBarDelegate, UIToolbarDelegate,
    UIGestureRecognizerDelegate, UIPopoverPresentationControllerDelegate {
    let bridgeController = MainViewController()

    let topBar = UINavigationBar()
    let readerItem = UINavigationItem()
    private let searchBackItem = UINavigationItem()
    private let searchItem = UINavigationItem(title: "Pesquisar")
    private let pageBackItem = UINavigationItem()
    private let pageItem = UINavigationItem()
    let toolbar = CentredToolbar()
    /// Auto-scroll's controls, while ⋯ shows them: floating over the text,
    /// where the reader drags them.
    let autoScrollControl = AutoScrollControl()
    /// The +365 player, in auto-scroll's place while the reader listens: above
    /// the toolbar, the width of its glass.
    let podcastControl = PodcastControl()
    /// The player tucked by its ⌄, in the card's place.
    let podcastPill = PodcastPill()
    /// The same player floating in the chrome's view instead of the sheet: where the sheet can't
    /// stay out of the vertical bar's column, which it spans (the folded Duo; half open, where the
    /// bars are right of the fold). Its own pair: the sheet's have dropped their glass.
    let floatCard = PodcastControl()
    let floatPill = PodcastPill()
    /// From iOS 16 the card and the pill are the detents of a system sheet.
    lazy var playerSheet = PlayerSheetController(card: podcastControl, pill: podcastPill)
    var usesPlayerSheet: Bool {
        if #available(iOS 16.0, *) { return !usesVerticalBar && !sideways }
        return false
    }
    /// An iPad wider than tall (it is regular both ways, so not a size class): the passage moves up to the top
    /// bar and the player to the right edge, as Android's landscape. Not on the Duo's vertical bar, and not on an
    /// iPhone (owner, Dec 8): turned, it keeps the passage and the sheet at the foot.
    var sideways = false
    static func isSideways(size: CGSize, verticalBar: Bool, pad: Bool) -> Bool {
        pad && !verticalBar && size.width > size.height
    }
    /// The floating player's two places: at the foot (upright) and on the right (sideways).
    var playerFoot: [NSLayoutConstraint] = []
    var playerSide: [NSLayoutConstraint] = []
    var sideWidth: NSLayoutConstraint!
    var sideMiniWidth: NSLayoutConstraint!
    var cardTrailing: NSLayoutConstraint!
    var pillTrailing: NSLayoutConstraint!
    /// Between the top bar and the safe area's foot: the side player centres on it.
    let sideArea = UILayoutGuide()
    /// The player's sheet is sliding away: the bars and insets keep its layout till it has gone.
    var playerClosing = false
    /// The phone turned with its home bar on the left has the Dynamic Island on the right edge.
    var islandOnRight: Bool {
        view.window?.windowScene?.interfaceOrientation == .landscapeLeft && traitCollection.userInterfaceIdiom == .phone
    }
    /// The side player's glass reaches the screen's edge, except beside the island, where it stops short of it:
    /// the gap is the island's own, not a margin. Inside the glass a little of the safe margin is padded (a wide
    /// strip was a slab).
    var sideEdge: CGFloat { islandOnRight ? 0 : min(view.safeAreaInsets.right, 8) }
    /// What the text leaves on the right for the player: the island's gap too.
    var sideRightInset: CGFloat { islandOnRight ? view.safeAreaInsets.right : sideEdge }
    /// A refused present of the player's sheet is waiting for the sheet in its way to go.
    var playerSheetWaiting = false
    /// The card and pill floating in the chrome's view (iOS 15); none in a sheet.
    var floatingPlayer: [UIView] { usesPlayerSheet ? [] : [floatCard, floatPill] }
    let searchField = SearchFieldView()
    /// The search's filter list, while it is up.
    weak var searchFilterSheet: UIViewController?
    let toast = ToastView()
    var toastBottom: NSLayoutConstraint!
    private var topBarTop: NSLayoutConstraint!
    private var topBarRight: NSLayoutConstraint!
    private var compactPassageBottom: NSLayoutConstraint!
    /// Sideways the passage is up top, so the small one stays there while the bars are hidden (owner).
    private var compactPassageTop: NSLayoutConstraint!
    /// Where the toolbar, auto-scroll's bar and the toast go: the safe area's
    /// width, or, on an iPhone Duo folded part way, the screen right of the fold.
    let bottomBars = UILayoutGuide()
    private var bottomBarsLeft: NSLayoutConstraint!
    private var toolbarLeft: NSLayoutConstraint!
    private var toolbarRight: NSLayoutConstraint!
    /// Narrower by the arrows either side, while they flank it (configureReader).
    var podcastPillWidth: NSLayoutConstraint!
    var podcastPillCenter: NSLayoutConstraint!
    /// The arrows' room left of the tucked pill, while they are beside it.
    var podcastArrowsRoom: CGFloat = 0

    private(set) var state = ChromeState()
    /// The buttons are in the navigation controller's bars, which iOS 27.1
    /// stands up in the vertical bar beside the status bar (the iPhone Duo),
    /// leaving the top and bottom of the screen to the page. Elsewhere those
    /// bars stay hidden and the floating ones above are used.
    var usesVerticalBar = false
    var collapsed = false
    /// The tip over the passage, while it shows (PassageHint.swift).
    var passageHintView: PassageHintView?
    /// The web app asked for it and the reader hasn't yet used the passage.
    var passageHintPending = false
    /// A toast took a visible tip away: a scroll meanwhile still ends it for the launch (review).
    var passageHintCovered = false
    /// What the reader's menus were last built for (configureReader).
    var menusShownFor: ChromeState?
    var menusCompact = false
    var menusPlayerOn = false
    /// Which way up the bars' alphas were last set.
    private var collapsedSideways = false
    var menusOnBar = Set<ReaderMenu.BarButton>()
    var barButtonsShown = Set<ReaderMenu.BarButton>()
    /// What each side of the sideways top bar takes, and the spacer that evens the left with the right.
    var sideExtent = ChromeViewController.sideButtonsRoom
    let leftSpace = UIBarButtonItem.fixedSpace(0)
    let rightSpace = UIBarButtonItem.fixedSpace(0)
    var balancedBar = false
    var barSearch = false
    var barListen: [UIBarButtonItem] = []
    /// The tip had its time on screen: not again until the next launch.
    var passageHintSpent = false
    /// Bars meant to be on screen; a fade-out may still be running for others.
    var shownBars = Set<ObjectIdentifier>()
    var reportedInsets = ChromeInsets()
    /// The width the toolbar's passage button was last fitted to.
    var fittedToolbarWidth: CGFloat = 0
    /// How far the toolbar reaches past the safe area on the left, where the
    /// wider side inset is there (CentredToolbar), and the space its leading
    /// items keep for it.
    var toolbarLeadingInset: CGFloat = 0
    var leadingInsetSpace = UIBarButtonItem.fixedSpace(0)
    /// The same on the right (the open iPhone Duo's status bar), which only
    /// the selection's items, ending in buttons, keep clear.
    var toolbarTrailingInset: CGFloat = 0
    var trailingInsetSpace = UIBarButtonItem.fixedSpace(0)
    var plugin: NativeChromePlugin { bridgeController.chromePlugin }

    /// Written only when it changes: rewritten, the idle timer restarts and the screen wakes.
    @objc private func applyScreenAwake() {
        let awake = ChromeState.keepsScreenAwake(state, active: UIApplication.shared.applicationState == .active)
        if UIApplication.shared.isIdleTimerDisabled != awake { UIApplication.shared.isIdleTimerDisabled = awake }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        addChild(bridgeController)
        bridgeController.view.frame = view.bounds
        bridgeController.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(bridgeController.view)
        bridgeController.didMove(toParent: self)
        plugin.chrome = self
        // The vertical bar's title over the page, as Apple's: told what scrolls under it, it draws
        // the soft edge over the page's own colour. The automatic style is a solid white band
        // there (iPhone Duo).
        if #available(iOS 26.0, *), let scroll = bridgeController.webView?.scrollView {
            setContentScrollView(scroll, for: .top)
            scroll.topEdgeEffect.style = .soft
        }

        topBar.delegate = self
        toolbar.delegate = self
        autoScrollControl.send = { [weak self] id in self?.plugin.send(id) }
        autoScrollControl.onMoved = { [weak self] in self?.fadeAutoScrollForToast() }
        for card in [podcastControl, floatCard] {
            card.send = { [weak self] id, extra in self?.plugin.send(id, extra) }
            // As the toolbar's passage: used, the tip is done with.
            card.onPassage = { [weak self] in
                self?.endPassageHint()
                self?.plugin.send("passage")
            }
        }
        for pill in [podcastPill, floatPill] {
            pill.send = { [weak self] id, extra in
                // As the toolbar's passage: used, the tip is done with.
                if id == "passage" { self?.endPassageHint() }
                self?.plugin.send(id, extra)
            }
        }
        floatCard.floatsLikeTheSheet()
        floatPill.floatsLikeTheSheet()
        playerSheet.send = { [weak self] id, extra in self?.plugin.send(id, extra) }
        playerSheet.onSettled = { [weak self] in
            self?.reportInsets()
            if self?.toastShowing == true { self?.placeToast() }
        }
        // Bar glyphs stay monochrome, like the rest of the native parts.
        topBar.tintColor = .label
        toolbar.tintColor = .label
        searchBackItem.backButtonDisplayMode = .minimal
        pageBackItem.backButtonDisplayMode = .minimal
        searchField.onSubmit = { [weak self] text in self?.plugin.send("search-submit", ["text": text]) }
        searchField.onChange = { [weak self] text in self?.plugin.send("search-input", ["text": text]) }

        // The pill over the toolbar, whose arrows flank it: its taps reach it.
        for bar in [topBar, autoScrollControl, floatCard, toolbar, floatPill, compactPassage, searchField] as [UIView] {
            bar.translatesAutoresizingMaskIntoConstraints = false
            bar.alpha = 0
            bar.isHidden = true
            view.addSubview(bar)
        }
        toast.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(toast)
        toastBottom = toast.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        topBarTop = topBar.topAnchor.constraint(equalTo: view.topAnchor, constant: topBarOffset)
        compactPassageBottom = compactPassage.bottomAnchor.constraint(equalTo: view.bottomAnchor,
                                                                      constant: -compactPassageInset)
        compactPassageTop = compactPassage.topAnchor.constraint(equalTo: view.topAnchor, constant: topBarOffset)

        // Dragging the page closes the search keyboard, as iOS search screens do.
        let drag = UIPanGestureRecognizer(target: self, action: #selector(pageDragged(_:)))
        drag.cancelsTouchesInView = false
        drag.delegate = self
        bridgeController.view.addGestureRecognizer(drag)
        // So does a tap on a filtered list: the row opens above the keyboard.
        let tap = UITapGestureRecognizer(target: self, action: #selector(pageTapped))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        bridgeController.view.addGestureRecognizer(tap)

        // The page scrolls in an element of its own, which the web view's
        // scroll-to-top can't reach: the web app scrolls it (scroll-top).
        NotificationCenter.default.addObserver(self, selector: #selector(statusBarTapped),
                                               name: .capacitorStatusBarTapped, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(voiceOverChanged),
                                               name: UIAccessibility.voiceOverStatusDidChangeNotification,
                                               object: nil)
        for name in [UIApplication.didBecomeActiveNotification, UIApplication.willResignActiveNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(applyScreenAwake), name: name, object: nil)
        }
        // The selection's words may no longer fit: the bars are applied again.
        NotificationCenter.default.addObserver(self, selector: #selector(voiceOverChanged),
                                               name: UIContentSizeCategory.didChangeNotification, object: nil)

        let safeArea = view.safeAreaLayoutGuide
        topBarRight = topBar.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor)
        view.addLayoutGuide(bottomBars)
        // Left and right, not leading and trailing: the fold's place is physical.
        bottomBarsLeft = bottomBars.leftAnchor.constraint(equalTo: safeArea.leftAnchor)
        toolbarLeft = toolbar.leftAnchor.constraint(equalTo: bottomBars.leftAnchor)
        toolbarRight = toolbar.rightAnchor.constraint(equalTo: bottomBars.rightAnchor)
        podcastPillCenter = floatPill.centerXAnchor.constraint(equalTo: toolbar.centerXAnchor)
        podcastPillCenter.priority = .init(999)
        podcastPillWidth = floatPill.widthAnchor.constraint(lessThanOrEqualTo: bottomBars.widthAnchor,
                                                              constant: -2 * Glass.barMargin)
        NSLayoutConstraint.activate([
            bottomBarsLeft,
            bottomBars.rightAnchor.constraint(equalTo: safeArea.rightAnchor),
            bottomBars.topAnchor.constraint(equalTo: safeArea.topAnchor),
            bottomBars.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
            toastBottom,
            // Over the passage, which centres on the screen: in the safe area
            // alone it sat left of it on the open iPhone Duo (layoutBars).
            // Below required: a toast too long to centre there keeps its
            // width within the safe area and moves toward the wider side.
            {
                let centre = toast.centerXAnchor.constraint(equalTo: toolbar.centerXAnchor)
                centre.priority = .init(999)
                return centre
            }(),
            toast.leadingAnchor.constraint(greaterThanOrEqualTo: bottomBars.leadingAnchor, constant: 24),
            toast.trailingAnchor.constraint(lessThanOrEqualTo: bottomBars.trailingAnchor, constant: -24),
            topBarTop,
            topBar.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
            topBarRight,
            toolbar.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
            toolbarLeft,
            toolbarRight,
            compactPassageBottom,
            // Under the toolbar's passage, which centres on the screen.
            compactPassage.centerXAnchor.constraint(equalTo: toolbar.centerXAnchor),
            compactPassage.widthAnchor.constraint(lessThanOrEqualTo: bottomBars.widthAnchor, constant: -32),
            // The reading area, between the bars (where they rest, whether
            // shown or not), for the reader to move it about in.
            autoScrollControl.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            autoScrollControl.bottomAnchor.constraint(equalTo: toolbar.topAnchor),
            autoScrollControl.leadingAnchor.constraint(equalTo: bottomBars.leadingAnchor),
            autoScrollControl.trailingAnchor.constraint(equalTo: bottomBars.trailingAnchor),
            searchField.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor, constant: 16),
            searchField.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor, constant: -16),
            // Rests above the home indicator, and rides up with the keyboard.
            searchField.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -8),
        ])

        // The floating player at the foot, where the toolbar rests; swapped for `side` while sideways.
        playerFoot = [
            // Where the toolbar rests, in its place, as wide as its glass up
            // to a column's width.
            floatCard.bottomAnchor.constraint(equalTo: toolbar.bottomAnchor),
            {
                let centre = floatCard.centerXAnchor.constraint(equalTo: toolbar.centerXAnchor)
                centre.priority = .init(999)
                return centre
            }(),
            {
                let width = floatCard.widthAnchor.constraint(equalTo: bottomBars.widthAnchor,
                                                                  constant: -2 * Glass.barMargin)
                width.priority = .init(998)
                return width
            }(),
            floatCard.widthAnchor.constraint(lessThanOrEqualToConstant: 520),
            floatCard.leadingAnchor.constraint(greaterThanOrEqualTo: bottomBars.leadingAnchor,
                                                    constant: Glass.barMargin),
            floatCard.trailingAnchor.constraint(lessThanOrEqualTo: bottomBars.trailingAnchor,
                                                     constant: -Glass.barMargin),
            floatPill.bottomAnchor.constraint(equalTo: toolbar.bottomAnchor),
            floatPill.heightAnchor.constraint(equalTo: toolbar.heightAnchor),
            podcastPillCenter,
            podcastPillWidth,
            // Within the bars' room: centred on the screen, the pill ran under the vertical bar's column.
            {
                // As wide as the column, less its margins, so the title shows whole.
                let width = floatPill.widthAnchor.constraint(equalTo: bottomBars.widthAnchor, constant: -2 * Glass.barMargin)
                width.priority = .init(800)
                return width
            }(),
            floatPill.leadingAnchor.constraint(greaterThanOrEqualTo: bottomBars.leadingAnchor, constant: Glass.barMargin),
            floatPill.trailingAnchor.constraint(lessThanOrEqualTo: bottomBars.trailingAnchor, constant: -Glass.barMargin),
        ]
        // Sideways: the card on the right of the reading area, as tall as its content, anchored like Android's
        // PodcastSidePanel (flush to the safe area's edge, centred between the bars); the strip likewise.
        view.addLayoutGuide(sideArea)
        sideWidth = floatCard.widthAnchor.constraint(equalToConstant: 300)
        sideMiniWidth = floatPill.widthAnchor.constraint(equalToConstant: PlayerSide.mini(300))
        cardTrailing = floatCard.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        pillTrailing = floatPill.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        playerSide = [
            sideArea.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            sideArea.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
            // To the screen's edge: the glass reaches it, and its controls keep the safe area's width clear inside.
            cardTrailing,
            sideWidth,
            sideCentre(floatCard),
            floatCard.topAnchor.constraint(greaterThanOrEqualTo: sideArea.topAnchor),
            floatCard.bottomAnchor.constraint(lessThanOrEqualTo: sideArea.bottomAnchor),
            pillTrailing,
            sideMiniWidth,
            sideCentre(floatPill),
            floatPill.topAnchor.constraint(greaterThanOrEqualTo: sideArea.topAnchor),
            floatPill.bottomAnchor.constraint(lessThanOrEqualTo: sideArea.bottomAnchor),
        ]
        NSLayoutConstraint.activate(playerFoot)

        if #available(iOS 27.1, *) {
            // The fold's region turns on and off with the hinge: lay the bars
            // out again each time.
            view.addInteraction(UIHingeInteraction { [weak self] _, _ in self?.view.setNeedsLayout() })
        }
    }

    /// Whether the bottom bars and the player centre on the screen, as the page's text does. Not in the
    /// vertical bar on the folded Duo (466 pt): there the page keeps left of its column, so they centre
    /// on that column, the text's own. On a wide screen (the web's desktop layout from 768 pt, the Duo
    /// turned) the text is centred on the screen again, column or not: the player sat 42 pt left of it.
    static func centresOnScreen(fold: CGFloat, verticalBar: Bool, width: CGFloat) -> Bool {
        fold == 0 && (!verticalBar || width >= 768)
    }

    /// The side player on the screen's own middle on a phone, in line with the Dynamic Island on its edge (owner);
    /// between the top bar and the foot on an iPad. The room still wins: it gives way where the card is tall.
    private func sideCentre(_ player: UIView) -> NSLayoutConstraint {
        let phone = UIDevice.current.userInterfaceIdiom == .phone
        let centre = player.centerYAnchor.constraint(equalTo: phone ? view.centerYAnchor : sideArea.centerYAnchor)
        centre.priority = UILayoutPriority(750)
        return centre
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        // Folding or unfolding the Duo turns the vertical bar on or off: the
        // reader's buttons move bars, outside this layout pass.
        let turned = Self.isSideways(size: view.bounds.size, verticalBar: verticalBarActive,
                                     pad: traitCollection.userInterfaceIdiom == .pad)
        // The glass reaches the screen's edge; a little of the safe area's margin is padded inside it.
        // Only a little of it: the panel is vertically centred, far from the corner, and the whole 60 pt made the strip a wide slab.
        let edge = sideways ? sideEdge : 0
        sideWidth?.constant = PlayerSide.width(view.bounds.width, view.bounds.height) + edge
        sideMiniWidth?.constant = PlayerSide.mini(300) + edge
        let gap = sideways && islandOnRight ? -view.safeAreaInsets.right : 0
        cardTrailing?.constant = gap
        pillTrailing?.constant = gap
        floatCard.setFlush(!(sideways && islandOnRight))
        floatPill.setFlush(!(sideways && islandOnRight))
        floatCard.setSideInset(edge)
        floatPill.setSideInset(edge)
        if verticalBarActive != usesVerticalBar || turned != sideways {
            usesVerticalBar = verticalBarActive
            sideways = turned
            NSLayoutConstraint.deactivate(turned ? playerFoot : playerSide)
            NSLayoutConstraint.activate(turned ? playerSide : playerFoot)
            floatPill.setStrip(turned)
            floatCard.setSideways(turned)
            // Its constraints are made when it shows: it comes back under the right bar.
            dismissPassageHint(keepPending: true)
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.apply(self.state)
            }
        }
        topBarTop.constant = topBarOffset
        topBarRight.constant = statusRowRegion.map { $0.minX - view.bounds.maxX } ?? 0
        compactPassageBottom.constant = -compactPassageInset
        compactPassageTop.constant = topBarOffset
        compactPassageBottom.isActive = !sideways
        compactPassageTop.isActive = sideways
        let fold = foldInset
        bottomBarsLeft.constant = fold
        // The open iPhone Duo's status bar runs down its right side: in the
        // safe area alone, the passage sat left of the text, which the page
        // centres on the screen. The bar reaches into the wider side inset as
        // far as the narrower one goes, so its centre is the screen's, and
        // centres its passage there (CentredToolbar). Folded part way, it
        // stays right of the fold.
        let insets = view.safeAreaInsets
        let even = min(insets.left, insets.right)
        let centred = Self.centresOnScreen(fold: fold, verticalBar: usesVerticalBar, width: view.bounds.width)
        toolbarLeft.constant = centred ? even - insets.left : 0
        toolbarRight.constant = centred ? insets.right - even : 0
        toolbarLeadingInset = -toolbarLeft.constant
        toolbarTrailingInset = toolbarRight.constant
    }

    /// The vertical bar's title can grow the system bar after a mode change,
    /// once the reader's scroller has gone (it kept the bar minimized), with
    /// no layout pass here to follow: the page would keep the smaller top
    /// inset, under the title.
    /// A half turn (island left to right) is no change of size: nothing lays the side player out again, so it
    /// is asked once the screen has turned, and it keeps clear of the island on its new side.
    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in
            self?.view.setNeedsLayout()
            self?.view.layoutIfNeeded()
            self?.reportInsets()
        }
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        // A half turn (island left to right) changes the margins and not the size: the side player's edge follows.
        view.setNeedsLayout()
        reportInsets()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Folded, unfolded or turned: the sheet's card, width and side follow.
        if state.podcast != nil {
            fitPlayerSheet()
            if presentedViewController === playerSheet { playerSheet.remeasure() }
        }
        reportInsets()
        placeToast()
        // Turned, or an iPad window resized: the book's name may fit now, or not.
        // Turned the other way, the wider inset may have changed sides.
        if state.mode == .reader
            && (toolbarWidth != fittedToolbarWidth || toolbarLeadingInset != leadingInsetSpace.width
                || toolbarTrailingInset != trailingInsetSpace.width) {
            UIView.performWithoutAnimation { configureReader(state) }
        }
        // Hidden, the small passage waits where the toolbar's is, ready to
        // shrink from it: the first time too, and after a turn.
        if !collapsed && !UIAccessibility.isReduceMotionEnabled {
            compactPassage.transform = passageMorph().pill
        }
    }

    // MARK: - State

    func apply(_ next: ChromeState) {
        let previous = state
        state = next
        let animated = previous.mode != .none || next.mode != .none
        // The +365 card takes the toolbar's place: the tip would point at nothing.
        if next.mode != .reader || next.collapsed || next.inert || next.filterOpen || next.selectionTitle != nil
            || usesVerticalBar || next.podcast != nil || next.passageLabel != previous.passageLabel {
            dismissPassageHint()
        }

        // The in-app theme can differ from the device's. Applied to the whole
        // window, so sheets, menus and the keyboard match it, not just the bars.
        // Pages without bars send no theme; they keep the last one.
        if next.mode != .none {
            view.window?.overrideUserInterfaceStyle = Self.interfaceStyle(next.themeMode)
        }
        for bar in [topBar, autoScrollControl, toolbar, compactPassage, searchField] + floatingPlayer {
            bar.isUserInteractionEnabled = !next.inert
            bar.accessibilityElementsHidden = next.inert
        }

        if usesVerticalBar {
            // The system bar isn't in the loop above: keep Voltar inert too.
            systemBackItem.isEnabled = !next.inert
        } else {
            setSystemBarItems(title: nil, left: [], right: [])
        }
        // Off the reader the card is hidden: its scrubber's timer stops too.
        if next.mode == .reader || next.mode == .page { configurePodcast(next) } else { podcastControl.stop(); floatCard.stop() }
        // Left from under its list, as a pending reference opens the reader.
        if next.mode != .search { searchFilterSheet?.dismiss(animated: true) }
        // The vertical bar shows the navigation item's own.
        if #available(iOS 26.0, *) {
            navigationItem.subtitle = next.mode == .search && usesVerticalBar ? next.searchFilter?.chosenLabel : nil
        }
        switch next.mode {
        case .reader:
            configureReader(next)
            setTopBarItems([readerItem], animated: previous.mode == .search)
            announceChanges(from: previous, to: next)
            if previous.selectionTitle != nil, next.selectionTitle != nil, previous.selectionTitle != next.selectionTitle {
                selectionFeedback.selectionChanged()
            }
            if let placeholder = next.filterPlaceholder, next.filterOpen {
                searchField.placeholder = placeholder
                searchField.onClose = { [weak self] in self?.plugin.send("filter-close") }
                if let text = ChromeState.filterText(from: previous, to: next, editing: searchField.isEditing) {
                    searchField.text = text
                }
            }
        case .search:
            searchField.placeholder = "Procurar na Bíblia"
            searchField.onClose = nil
            setTopBarItems([searchBackItem, searchItem], animated: previous.mode == .reader)
            configureSearchFilter(next)
            let filter = next.searchFilter == nil ? nil : searchFilterItem
            if searchItem.rightBarButtonItem !== (usesVerticalBar ? nil : filter) {
                searchItem.rightBarButtonItem = usesVerticalBar ? nil : filter
            }
            if usesVerticalBar {
                setSystemBarItems(title: searchItem.title, left: [systemBackItem], right: filter.map { [$0] } ?? [])
            }
            if previous.mode != .search {
                searchField.text = next.query
            } else if next.query != previous.query && !searchField.isEditing {
                // Not while typing: a search that ran on a pause echoes its query.
                searchField.text = next.query
            }
        case .page:
            // No arrows here: the pill takes the width, not the room the reader left them.
            podcastArrowsRoom = 0
            placePodcastPill()
            pageItem.title = next.title
            // A page with a large title of its own: the bar's fades in as
            // that one goes under it, and out as it comes back.
            let titleView = next.largeTitle == nil ? nil : pageTitleView
            if pageItem.titleView !== titleView { pageItem.titleView = titleView }
            if let largeTitle = next.largeTitle {
                pageTitleLabel.text = next.title
                pageTitleLabel.sizeToFit()
                pageTitleView.frame.size = pageTitleLabel.bounds.size
                let alpha: CGFloat = largeTitle ? 0 : 1
                if previous.largeTitle == nil {
                    pageTitleLabel.alpha = alpha
                } else {
                    UIView.animate(withDuration: 0.2, delay: 0, options: [.beginFromCurrentState]) {
                        self.pageTitleLabel.alpha = alpha
                    }
                }
            }
            pageSearchItem.isEnabled = !next.inert
            pageReminderItem.isEnabled = !next.inert
            if let on = next.reminder {
                // Ringing while a reminder is set, as the web's bell.
                pageReminderItem.image = UIImage(systemName: on ? "bell.fill" : "bell.slash")
                pageReminderItem.accessibilityValue = on ? "Ligado" : "Desligado"
            }
            let right = [next.search ? pageSearchItem : nil,
                         next.reminder == nil ? nil : pageReminderItem].compactMap { $0 }
            if usesVerticalBar {
                pageItem.rightBarButtonItems = nil
                setSystemBarItems(title: Self.verticalBarTitle(next), left: [systemBackItem], right: right)
            } else if pageItem.rightBarButtonItems ?? [] != right {
                pageItem.rightBarButtonItems = right
            }
            setTopBarItems([pageBackItem, pageItem], animated: previous.mode != .none)
        case .none:
            break
        }
        if previous.showsSearchField && !next.showsSearchField {
            searchField.endEditing(true)
        }

        // VoiceOver users find the bars by swiping through the screen, not by
        // tapping where they were: for them the bars stay. So they do in the
        // vertical bar, beside the text rather than over it.
        let collapse = next.mode == .reader && next.collapsed && !UIAccessibility.isVoiceOverRunning
            && !usesVerticalBar
        let collapseChanged = collapse != collapsed
        collapsed = collapse
        let systemBars = usesVerticalBar && next.mode != .none
        setShown(topBar, next.mode != .none && !systemBars, animated: animated)
        setShown(toolbar, Self.toolbarShows(next, verticalBar: usesVerticalBar, playerSheet: usesPlayerSheet,
                                                 sideways: sideways)
                 && !playerClosing, animated: animated)
        setShown(compactPassage, next.mode == .reader && !next.filterOpen, animated: animated)
        navigationController?.setNavigationBarHidden(!systemBars, animated: animated)
        navigationController?.setToolbarHidden(!(systemBars && Self.systemToolbarShows(next)), animated: animated)
        setShown(searchField, next.showsSearchField, animated: animated)
        // Once shown: hidden, the field may not take the keyboard.
        if ChromeState.focusesSearchField(from: previous, to: next) {
            searchField.focus()
        }
        // One at a time: the +365 player while the reader listens.
        setShown(autoScrollControl, next.mode == .reader && next.autoScroll != nil && next.podcast == nil,
                 animated: animated)
        let podcast = Self.podcastShows(next)
        if usesPlayerSheet {
            syncPlayerSheet(from: previous, to: next)
            setShown(floatCard, false, animated: false)
            setShown(floatPill, false, animated: false)
        } else {
            // Folded (or half open) while the sheet is up: it gives way to the floating player.
            if presentedViewController === playerSheet { dismiss(animated: false) }
            setShown(floatCard, podcast.card, animated: animated)
            setShown(floatPill, podcast.pill, animated: animated)
        }
        // Playing or paused, auto-scroll's controls and the player stay or go
        // with the bars.
        // A turn too: the passage pill shows only sideways while the player is up.
        if collapseChanged || sideways != collapsedSideways || previous.inert != next.inert
            || previous.autoScroll?.playing != next.autoScroll?.playing
            || previous.podcast?.playing != next.podcast?.playing
            || previous.podcast?.collapsed != next.podcast?.collapsed {
            collapsedSideways = sideways
            animateCollapse(animated: animated)
        }
        // The insets depend on the collapse too, which no layout pass
        // follows; the player shown for the first time needs its height first.
        view.layoutIfNeeded()
        reportInsets()

        // The web's wake lock aside.
        applyScreenAwake()

        setNeedsStatusBarAppearanceUpdate()
        // A toast shown before the bars changed (the +365 card arriving under
        // «Voltar ao plano»): moved above them, not left on the scrubber.
        if toastShowing { placeToast() }
        view.layoutIfNeeded()
        // Still wanted, and its passage is back on screen.
        if passageHintPending, passageHintView == nil {
            DispatchQueue.main.async { [weak self] in self?.presentPassageHint() }
        }
    }

    lazy var moreItem: UIBarButtonItem = {
        let item = UIBarButtonItem(image: UIImage(systemName: "ellipsis"), menu: nil)
        item.accessibilityLabel = "Mais"
        return item
    }()

    /// Marcadores, left of search.
    lazy var bookmarksItem = barButton("bookmark", "Marcadores", "bookmarks")

    /// Text size, theme and page or scroll, right of ⋯.
    lazy var fontItem: UIBarButtonItem = {
        let item = UIBarButtonItem(image: UIImage(systemName: "textformat.size"), menu: nil)
        item.accessibilityLabel = "Texto e aparência"
        return item
    }()

    /// «Ouvir este capítulo», left of Marcadores: a button of its own, not in ⋯ (owner).

    lazy var listenItem = barButton("headphones", "Ouvir este capítulo", "listen")


    /// Auto-scroll and Share, bar buttons when there is room (else in ⋯).
    lazy var autoScrollItem: UIBarButtonItem = {
        let item = barButton("chevron.down.2", "Deslocamento automático", "auto-scroll")
        item.changesSelectionAsPrimaryAction = false
        return item
    }()
    /// +365, the reading plan and its podcast: a button of its own beside «Ouvir este capítulo».
    lazy var podcastItem: UIBarButtonItem = {
        let item = barButton("calendar", "+365: ler um pouco por dia", "plan")
        item.image = UIImage(named: "Mais365Star")?.withRenderingMode(.alwaysTemplate) ?? item.image
        return item
    }()
    lazy var shareItem = barButton("square.and.arrow.up", "Partilhar", "share")

    /// Pesquisar, in the top bar's right corner, as in the web header.
    lazy var readerSearchItem = barButton("magnifyingglass", "Pesquisar", "search")

    /// Filters a list, in the chapter arrows' place on a page without them.
    lazy var filterItem = barButton("line.3.horizontal.decrease", "Filtrar", "filter")

    /// The search's book filter, as Mail's filter button: it opens the list.
    private lazy var searchFilterItem = UIBarButtonItem(primaryAction: UIAction(image: UIImage(systemName: "line.3.horizontal.decrease")) { [weak self] _ in
        guard let self, let filter = state.searchFilter else { return }
        presentSearchFilter(filter)
    })

    private func configureSearchFilter(_ state: ChromeState) {
        searchFilterItem.isEnabled = !state.inert
        let chosen = state.searchFilter?.chosenLabel
        // What is chosen is read under the title, not only in the sheet.
        if #available(iOS 26.0, *) { searchItem.subtitle = chosen }
        searchFilterItem.image = UIImage(systemName: chosen == nil ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
        searchFilterItem.accessibilityLabel = "Filtrar"
        searchFilterItem.accessibilityValue = chosen ?? "Toda a Bíblia"
    }

    /// Pesquisar, on a plain page.
    private lazy var pageSearchItem = barButton("magnifyingglass", "Pesquisar", "search")

    /// The page's daily reminder (the +365 plan), as the web's bell.
    private lazy var pageReminderItem = barButton("bell.slash", "Notificações", "reminder")

    /// A page's title in the bar, where the page has a large one of its own
    /// (ChromeState.largeTitle): a view, so that it can fade.
    private lazy var pageTitleLabel: UILabel = {
        let label = UILabel()
        label.font = limitedFont(.headline, limit: barTextScaleLimit)
        label.adjustsFontForContentSizeCategory = true
        label.accessibilityTraits = .header
        return label
    }()

    /// The bar sets its title view's own alpha as its items change: the
    /// label fades inside this.
    private lazy var pageTitleView: UIView = {
        let view = UIView()
        view.addSubview(pageTitleLabel)
        return view
    }()

    // The toolbars' items too are made once and updated in place. Made anew
    // with each update, the one VoiceOver was on (an arrow, +) was gone after
    // a tap, and VoiceOver lost its place.

    /// The bar while verses are chosen, as Photos': close, the count, Copiar,
    /// Partilhar. Made once, like the rest.
    lazy var selectionDoneItem = barButton("xmark", "Cancelar seleção", "selection-done")
    /// Its menu opens on tap and is rebuilt with each state.
    lazy var selectionHighlightItem: UIBarButtonItem = {
        let item = UIBarButtonItem(title: "Sublinhar", image: UIImage(systemName: "highlighter"), menu: nil)
        item.accessibilityLabel = "Sublinhar"
        return item
    }()
    lazy var selectionNoteItem = barButton("square.and.pencil", "Nota", "selection-note")
    lazy var selectionCopyItem = barButton("doc.on.doc", "Copiar", "selection-copy")
    lazy var selectionShareItem = barButton("square.and.arrow.up", "Partilhar", "selection-share")
    /// The last Partilhar tapped ("share" in ⋯ or "selection-share"), which the
    /// share sheet grows from.
    var shareTapped: String?
    /// Read by VoiceOver, not tappable.
    lazy var selectionTitleLabel: UILabel = {
        let label = UILabel()
        // As the system draws a bar's title.
        label.font = limitedFont(.systemFont(ofSize: 17, weight: .semibold), .headline, limit: barTextScaleLimit)
        label.adjustsFontForContentSizeCategory = true
        label.textColor = .label
        label.lineBreakMode = .byTruncatingTail
        label.accessibilityTraits = .staticText
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return label
    }()
    /// Keep the two words in capsules of their own, apart from each other and
    /// from the symbols: side by side they read as one.
    let selectionWordSpaces: [UIBarButtonItem] = {
        // Liquid Glass keeps its own gap between capsules: any width added to it.
        var width = ChromeViewController.Glass.gap
        if #available(iOS 26.0, *) { width = 0 }
        return [.fixedSpace(width), .fixedSpace(width)]
    }()
    /// The system toolbar's own space: an item shows in one bar at a time.
    let selectionSpace = UIBarButtonItem.flexibleSpace()
    let selectionFeedback = UISelectionFeedbackGenerator()

    lazy var previousItem = barButton("chevron.backward", "Capítulo anterior", "previous")
    lazy var nextItem = barButton("chevron.forward", "Capítulo seguinte", "next")
    /// Either side of the passage, which they centre. The same two each time,
    /// so that an unchanged toolbar compares equal.
    let passageSpaces = [UIBarButtonItem.flexibleSpace(), UIBarButtonItem.flexibleSpace()]

    /// "Marcos 1", which opens the passage picker.
    /// The passage button's look: plain in the bottom toolbar, whose item the system draws in glass; in the top
    /// bar (sideways) a glass capsule of its own, a title view having none (owner: it should look like a button).
    static func passageConfiguration(glass: Bool) -> UIButton.Configuration {
        var config = UIButton.Configuration.plain()
        if glass, #available(iOS 26.0, *) { config = UIButton.Configuration.glass() }
        config.baseForegroundColor = .label
        config.titleLineBreakMode = .byTruncatingTail
        if glass { config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16) }
        // As Apple's bars do, it stops growing at the largest standard size
        // (XXXL); past it, a long press shows it large.
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = limitedFont(.systemFont(ofSize: 17, weight: .medium), .body, limit: barTextScaleLimit)
            return attributes
        }
        return config
    }

    lazy var passageButton: UIButton = {
        let config = Self.passageConfiguration(glass: false)
        let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
            self?.endPassageHint()
            self?.plugin.send("passage")
        })
        button.accessibilityHint = "Escolher livro e capítulo"
        button.showsLargeContentViewer = true
        // It gives way to its room (passageWidth), not to the bar: iOS 27.1's
        // toolbar, wide on the unfolded iPhone Duo, squeezed it to "Liv…".
        button.setContentCompressionResistancePriority(UILayoutPriority(999), for: .horizontal)
        return button
    }()

    /// At the largest text sizes even the shortest label may not fit: it's cut short.
    lazy var passageWidth: NSLayoutConstraint = {
        let width = passageButton.widthAnchor.constraint(lessThanOrEqualToConstant: 0)
        width.isActive = true
        return width
    }()

    /// Up in the top bar the button is as tall as its neighbours' circles (44 pt, owner); at the foot the system sizes it.
    lazy var passageHeight: NSLayoutConstraint = passageButton.heightAnchor.constraint(equalToConstant: 44)

    lazy var passageItem = UIBarButtonItem(customView: passageButton)

    /// Shared, and set afresh with each title: copied back from a configuration, UIKit wraps it anew
    /// every time, until the main thread's stack runs out (see PodcastControl.pillText).
    static let compactPassageText = UIConfigurationTextAttributesTransformer { attributes in
        var attributes = attributes
        attributes.font = limitedFont(.systemFont(ofSize: 13, weight: .medium), .footnote, limit: barTextScaleLimit)
        return attributes
    }

    /// While the bars are hidden for reading, the passage stays at the bottom,
    /// small, as Safari keeps the site's name: a tap brings the bars back.
    lazy var compactPassage: UIButton = {
        var config: UIButton.Configuration
        if #available(iOS 26.0, *) {
            config = .glass()
        } else {
            config = .plain()
            config.background.visualEffect = UIBlurEffect(style: .systemThickMaterial)
        }
        config.cornerStyle = .capsule
        config.baseForegroundColor = .label
        config.titleLineBreakMode = .byTruncatingTail
        // Snug around the passage: the bar visibly shrinks into it (owner chose this over Safari's size).
        config.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16)
        config.titleTextAttributesTransformer = Self.compactPassageText
        let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
            self?.plugin.send("show-bars")
        })
        button.accessibilityHint = "Mostrar os controlos"
        button.showsLargeContentViewer = true
        return button
    }()

    /// In the home indicator's strip, as Safari's; with none, clear of the edge.
    private var compactPassageInset: CGFloat { max(view.safeAreaInsets.bottom - 20, 8) }

    /// The passage the reader's bars last showed.
    var shownPassage: String?

    /// Back, in the vertical bar: the system bar there has no page under this
    /// one to go back to, so it gets the floating bar's back button as an item.
    private lazy var systemBackItem = barButton("chevron.backward", "Voltar", "back")

    /// A sheet asked for while the last one was on its way out, and its answer.
    var waitingSheet: (sheet: UIViewController, done: (Bool) -> Void)?

    var toastShowing = false

    weak var bookmarksSheet: BookmarksController?

    weak var notesSheet: NotesController?
    /// The page's toast is a Desfazer the notes sheet left as it closed.
    var undoFromNotes = false
    /// The number of the Desfazer offered over the notes sheet.
    var undoSeq: Int?

    weak var reportSheet: ReportController?

    @objc private func voiceOverChanged() {
        apply(state)
    }

    @objc private func statusBarTapped() {
        // A sheet scrolls its own list; the player's has none.
        guard sheetHost.presentedViewController == nil, state.mode != .none else { return }
        plugin.send("scroll-top")
    }

    @objc private func pageDragged(_ drag: UIPanGestureRecognizer) {
        guard drag.state == .began, state.showsSearchField, searchField.isEditing else { return }
        searchField.endEditing(true)
    }

    @objc private func pageTapped() {
        guard state.filterOpen, searchField.isEditing else { return }
        searchField.endEditing(true)
    }

    /// The drag only watches: the page keeps scrolling as usual.
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    // MARK: - Delegates

    func position(for bar: UIBarPositioning) -> UIBarPosition {
        bar === topBar ? .topAttached : .bottom
    }

    /// The Back button of the search page: the web app does the navigating.
    func navigationBar(_ navigationBar: UINavigationBar, shouldPop item: UINavigationItem) -> Bool {
        plugin.send("back")
        return false
    }

    // MARK: - System appearance

    /// With no native bars the page's brown header is under the status bar, and
    /// the web app sets the style through Capacitor's SystemBars plugin.
    override var preferredStatusBarStyle: UIStatusBarStyle {
        state.mode == .none ? bridgeController.preferredStatusBarStyle : Self.statusBarStyle(state.themeMode)
    }
    override var childForStatusBarHidden: UIViewController? { bridgeController }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        bridgeController.supportedInterfaceOrientations
    }

    // While reading, the only colour on screen is the text's red, so the bars
    // stay monochrome. The current item and the main buttons are the brand's
    // cream with brown, reversed in the dark theme, with a thin ring: the
    // website's --accent. Explicit colours: in glass sheets the system
    // background colours resolve to clear.
    private static let cream = UIColor(red: 246 / 255, green: 223 / 255, blue: 187 / 255, alpha: 1)
    private static let brown = UIColor(red: 84 / 255, green: 61 / 255, blue: 39 / 255, alpha: 1)

    /// Fill for the current item and the main buttons.
    static let selectionFill = UIColor { traits in
        traits.userInterfaceStyle == .dark ? brown : cream
    }

    /// Text and symbols on `selectionFill`, and the onboarding's pointing ring.
    static let onSelection = UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(red: 250 / 255, green: 235 / 255, blue: 215 / 255, alpha: 1) : brown
    }

    /// The line around `selectionFill`.
    static let selectionRing = UIColor { traits in
        onSelection.resolvedColor(with: traits).withAlphaComponent(0.45)
    }

    /// A capsule main-action button: glass on iOS 26, filled before.
    static func prominentButton() -> UIButton {
        var config: UIButton.Configuration
        if #available(iOS 26.0, *) {
            config = .prominentGlass()
        } else {
            config = .borderedProminent()
            config.baseBackgroundColor = selectionFill
        }
        config.baseForegroundColor = onSelection
        config.cornerStyle = .capsule
        config.background.strokeColor = selectionRing
        config.background.strokeWidth = 1
        let button = UIButton(configuration: config)
        button.tintColor = selectionFill
        return button
    }

    /// The in-app theme can differ from the device's; "system" follows the device.
    static func interfaceStyle(_ mode: String) -> UIUserInterfaceStyle {
        switch mode {
        case "light": return .light
        case "dark": return .dark
        default: return .unspecified
        }
    }

    private static func statusBarStyle(_ mode: String) -> UIStatusBarStyle {
        switch mode {
        case "light": return .darkContent
        case "dark": return .lightContent
        default: return .default
        }
    }
}

/// A toolbar that centres its passage on its own width, not in its safe area,
/// which the open iPhone Duo's status bar narrows on the right only. UIKit
/// lays the items out between the safe area's sides and the layout margins
/// it takes from them: both have to give, or the passage stays off centre.
/// Each side keeps the narrower inset, so nothing lands under a notch.
final class CentredToolbar: UIToolbar {
    override init(frame: CGRect) {
        super.init(frame: frame)
        insetsLayoutMarginsFromSafeArea = false
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override var safeAreaInsets: UIEdgeInsets {
        var insets = super.safeAreaInsets
        insets.left = min(insets.left, insets.right)
        insets.right = insets.left
        return insets
    }
}

/// Window root: hosts the chrome so the reader's buttons can use the system
/// bars where iOS stands them up vertically; the chrome decides the bars, the
/// status bar and the orientations.
extension ChromeViewController {
    /// The vertical bar's title for a page: none on a page with a large title of its own (the +365 page,
    /// whose artwork names it): its band took the outer screen's room and pushed the page under the
    /// floating «Dia N» (owner: no header there, whatever the scroll).
    /// The +365 page doesn't say `largeTitle` (the web leaves it out), but it alone has the reminder's bell.
    static func verticalBarTitle(_ state: ChromeState) -> String? {
        state.largeTitle == nil && state.reminder == nil ? state.title : nil
    }
}

final class ChromeNavigationController: UINavigationController {
    override var childForStatusBarStyle: UIViewController? { topViewController }
    override var childForStatusBarHidden: UIViewController? { topViewController }
    override var childForHomeIndicatorAutoHidden: UIViewController? { topViewController }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        topViewController?.supportedInterfaceOrientations ?? .all
    }
}
