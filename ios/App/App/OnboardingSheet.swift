import UIKit
import Capacitor

/// One page of the onboarding. Built by the web app (nativeOnboardingSteps in
/// onboarding-content.ts), which keeps the text and decides what to show.
struct OnboardingStepData {
    struct Feature {
        let symbol: String
        let text: String
    }

    let id: String
    let title: String
    let intro: String
    let symbol: String
    /// Shows the app's logo instead of the symbol.
    let logo: Bool
    /// The bar button the page names ("passage", "search", "text"), shown
    /// ringed instead of the symbol.
    let highlight: String?
    let features: [Feature]

    static func parse(_ call: CAPPluginCall) -> [OnboardingStepData] {
        (call.getArray("steps", JSObject.self) ?? []).map { step in
            OnboardingStepData(
                id: step["id"] as? String ?? "",
                title: step["title"] as? String ?? "",
                intro: step["intro"] as? String ?? "",
                symbol: step["symbol"] as? String ?? "circle",
                logo: step["logo"] as? Bool ?? false,
                highlight: step["highlight"] as? String,
                features: ((step["features"] as? JSArray) ?? []).compactMap { $0 as? JSObject }.map {
                    Feature(symbol: $0["symbol"] as? String ?? "circle", text: $0["text"] as? String ?? "")
                })
        }
    }
}

/// The onboarding as a sheet: a page per step, swiped through or stepped with
/// the prominent button. Close, or a swipe down, skips it.
final class OnboardingController: UIViewController, UIScrollViewDelegate, UIAdaptivePresentationControllerDelegate {
    /// An SF Symbol, or the +365 star (the app's own asset, tinted like one).
    static func glyph(_ name: String, _ configuration: UIImage.SymbolConfiguration) -> UIImage? {
        if name == "mais365" { return UIImage(named: "Mais365Star")?.withRenderingMode(.alwaysTemplate) }
        return UIImage(systemName: name, withConfiguration: configuration)
    }

    private let steps: [OnboardingStepData]
    private let onFinish: (_ completed: Bool, _ lastStep: String) -> Void
    /// A copy of a bar button, by its key (ChromeViewController.barReplica).
    private let barButton: (String) -> UIView?
    private let pager = UIScrollView()
    private let pageControl = UIPageControl()
    private let primary = UIButton(type: .system)
    private var pageViews: [UIView] = []
    private var pageTitles: [UILabel] = []
    /// What each page does to fit a short pager, or to return to full size.
    private var compactAdapters: [(Bool) -> Void] = []
    private var page = 0
    private var pagerWidth: CGFloat = 0
    private var finished = false

    init(steps: [OnboardingStepData], barButton: @escaping (String) -> UIView? = { _ in nil },
         onFinish: @escaping (Bool, String) -> Void) {
        self.steps = steps
        self.barButton = barButton
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in
            self?.finish(completed: false)
        })

        pager.isPagingEnabled = true
        pager.showsHorizontalScrollIndicator = false
        pager.contentInsetAdjustmentBehavior = .never
        pager.delegate = self
        let pages = UIStackView()
        pages.axis = .horizontal
        pages.translatesAutoresizingMaskIntoConstraints = false
        pager.addSubview(pages)
        for step in steps {
            let page = makePage(step)
            pageViews.append(page)
            pages.addArrangedSubview(page)
            page.widthAnchor.constraint(equalTo: pager.frameLayoutGuide.widthAnchor).isActive = true
        }

        pageControl.numberOfPages = steps.count
        pageControl.currentPageIndicatorTintColor = .label
        pageControl.pageIndicatorTintColor = .tertiaryLabel
        pageControl.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.show(self.pageControl.currentPage)
        }, for: .valueChanged)

        primary.configuration = ChromeViewController.prominentButton().configuration
        primary.configuration?.buttonSize = .large
        // Centred when it wraps at large text sizes, as on one line
        // (`titleAlignment` alone left the lines to the left).
        primary.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            let paragraph = NSMutableParagraphStyle()
            paragraph.alignment = .center
            attributes.paragraphStyle = paragraph
            return attributes
        }
        primary.tintColor = ChromeViewController.selectionFill
        primary.addAction(UIAction { [weak self] _ in self?.next() }, for: .primaryActionTriggered)

        for subview in [pager, pageControl, primary] as [UIView] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            pager.topAnchor.constraint(equalTo: safeArea.topAnchor),
            // The safe area, not the edges: on the folded iPhone Duo the
            // status bar and Close run down the side, over the pages.
            pager.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
            pager.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor),
            pager.bottomAnchor.constraint(equalTo: pageControl.topAnchor, constant: -8),
            pages.topAnchor.constraint(equalTo: pager.contentLayoutGuide.topAnchor),
            pages.bottomAnchor.constraint(equalTo: pager.contentLayoutGuide.bottomAnchor),
            pages.leadingAnchor.constraint(equalTo: pager.contentLayoutGuide.leadingAnchor),
            pages.trailingAnchor.constraint(equalTo: pager.contentLayoutGuide.trailingAnchor),
            pages.heightAnchor.constraint(equalTo: pager.frameLayoutGuide.heightAnchor),
            pageControl.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            pageControl.bottomAnchor.constraint(equalTo: primary.topAnchor, constant: -12),
            primary.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor, constant: 24),
            primary.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor, constant: -24),
            primary.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor, constant: -16),
        ])
        updateControls()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        flashCurrentPage()
    }

    /// Flashes the scroll indicator of the page in view if it is cut off.
    private func flashCurrentPage() {
        guard pageViews.indices.contains(page), let scroll = pageViews[page] as? UIScrollView else { return }
        scroll.layoutIfNeeded()
        if scroll.contentSize.height > scroll.bounds.height { scroll.flashScrollIndicators() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        adaptToHeight()
        // Keeps the page in view when the sheet resizes or rotates. Only then:
        // setting the offset during a paging animation would add to it.
        guard pager.bounds.width != pagerWidth else { return }
        pagerWidth = pager.bounds.width
        pager.contentOffset.x = CGFloat(page) * pagerWidth
    }

    /// The pager and text size the fit was last measured for.
    private var measured: (CGSize, UIContentSizeCategory)?

    /// A pager that can't hold the full pages gets pages that fit it (the picture goes or shrinks, the
    /// type steps down a size, the gaps close) rather than text cut mid-line under a scroll: the folded
    /// Duo's outer screen, a phone on its side. Decided by measuring the full pages, not by a height:
    /// the open Duo's form sheet is short too, but has room for them. Dynamic Type still scales every
    /// size; what still overflows scrolls.
    private func adaptToHeight() {
        let key = (pager.bounds.size, traitCollection.preferredContentSizeCategory)
        guard pager.bounds.height > 0, measured?.0 != key.0 || measured?.1 != key.1 else { return }
        measured = key
        fit()
        // A resize (the Duo unfolding) lays the text out again after this pass: measure once more
        // when it has settled, or the full pages were chosen for text that then wrapped and was cut.
        DispatchQueue.main.async { [weak self] in self?.fit() }
    }

    private func fit() {
        setCompact(false)
        let room = pager.bounds.height
        let short = pageViews.contains { page in
            guard let scroll = page as? UIScrollView else { return false }
            scroll.layoutIfNeeded()
            return scroll.contentSize.height > room + 0.5
        }
        setCompact(short)
        flashCurrentPage()
    }

    private func setCompact(_ short: Bool) {
        for adapt in compactAdapters { adapt(short) }
        view.layoutIfNeeded()
    }

    private func makePage(_ step: OnboardingStepData) -> UIView {
        let hero: UIView
        var logoHeight: NSLayoutConstraint?
        if let key = step.highlight, let button = barButton(key) {
            // The button itself, as the bar shows it: the sheet covers the bar.
            hero = RingedBarButton(button)
        } else if step.logo, let logo = UIImage(named: "OnboardingLogo") {
            let image = UIImageView(image: logo)
            logoHeight = image.heightAnchor.constraint(equalToConstant: 96)
            logoHeight?.isActive = true
            // The app's icon, which Smart Invert leaves alone on the Home Screen.
            image.accessibilityIgnoresInvertColors = true
            image.contentMode = .scaleAspectFit
            hero = image
        } else {
            let symbol = UIImage.SymbolConfiguration(pointSize: 52, weight: .regular)
            let image = UIImageView(image: Self.glyph(step.symbol, symbol))
            // Decoration stays neutral: the accent colour marks selection and actions only.
            image.tintColor = .label
            image.contentMode = .scaleAspectFit
            hero = image
        }
        hero.isAccessibilityElement = false

        let title = label(step.title, style: .largeTitle, weight: .bold, color: .label)
        let titleFont = { (compact: Bool) -> UIFont in
            let style: UIFont.TextStyle = compact ? .title2 : .largeTitle
            let base = UIFont.preferredFont(forTextStyle: style)
            return UIFontMetrics(forTextStyle: style).scaledFont(for: .systemFont(ofSize: base.pointSize, weight: .bold))
        }
        // At the largest text sizes a word can be wider than the page:
        // hyphenated, in Portuguese, rather than broken anywhere ("Escolh/er").
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        paragraph.hyphenationFactor = 0.5
        let titleText = { (font: UIFont) in
            NSAttributedString(string: step.title, attributes: [
                .font: font,
                .foregroundColor: UIColor.label,
                .paragraphStyle: paragraph,
                NSAttributedString.Key(kCTLanguageAttributeName as String): "pt-PT",
            ])
        }
        title.attributedText = titleText(title.font)
        title.accessibilityTraits = .header
        pageTitles.append(title)
        let intro = label(step.intro, style: .body, color: .secondaryLabel)
        intro.textAlignment = .center

        let content = UIStackView(arrangedSubviews: [hero, title, intro])
        content.axis = .vertical
        content.spacing = 16
        content.setCustomSpacing(24, after: hero)
        content.setCustomSpacing(32, after: intro)
        var rows: [(UIStackView, UIImageView, UILabel)] = []

        for feature in step.features {
            let symbol = UIImageView(image: Self.glyph(
                feature.symbol,
                UIImage.SymbolConfiguration(textStyle: .title2)))
            symbol.tintColor = .secondaryLabel
            symbol.contentMode = .center
            symbol.widthAnchor.constraint(equalToConstant: 40).isActive = true
            symbol.isAccessibilityElement = false
            let text = label(feature.text, style: .body, color: .label)
            let row = UIStackView(arrangedSubviews: [symbol, text])
            row.spacing = 16
            row.alignment = .center
            content.addArrangedSubview(row)
            content.setCustomSpacing(20, after: row)
            rows.append((row, symbol, text))
        }
        let ringed = hero as? RingedBarButton
        compactAdapters.append { [weak content, weak title, weak intro] short in
            guard let content, let title, let intro else { return }
            // The symbols that only decorate go; the app's logo stays, smaller (owner: the tour had no
            // logo on the outer screen); the ringed button is what the text points at.
            if let logoHeight {
                logoHeight.constant = short ? 56 : 96
            } else if ringed == nil {
                hero.isHidden = short
            }
            ringed?.compact = short
            title.attributedText = titleText(titleFont(short))
            content.spacing = short ? 10 : 16
            content.setCustomSpacing(short ? 12 : 24, after: hero)
            content.setCustomSpacing(short ? 16 : 32, after: intro)
            intro.font = .preferredFont(forTextStyle: short ? .subheadline : .body)
            for (row, symbol, text) in rows {
                text.font = .preferredFont(forTextStyle: short ? .subheadline : .body)
                symbol.preferredSymbolConfiguration = UIImage.SymbolConfiguration(textStyle: short ? .body : .title2)
                content.setCustomSpacing(short ? 10 : 20, after: row)
            }
        }

        content.translatesAutoresizingMaskIntoConstraints = false
        let scroll = UIScrollView()
        // A page taller than the screen (the folded Duo's, large text) scrolls:
        // its indicator and a soft edge show where it is cut, flashed when the
        // page comes into view (`flashCurrentPage`).
        scroll.showsVerticalScrollIndicator = true
        if #available(iOS 26.0, *) {
            scroll.bottomEdgeEffect.style = .soft
        }
        scroll.addSubview(content)
        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 8),
            content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -16),
            content.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 28),
            content.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -28),
        ])
        return scroll
    }

    private func label(_ text: String, style: UIFont.TextStyle, weight: UIFont.Weight? = nil,
                       color: UIColor) -> UILabel {
        let label = UILabel()
        label.text = text
        label.numberOfLines = 0
        label.textColor = color
        label.adjustsFontForContentSizeCategory = true
        if let weight {
            let base = UIFont.preferredFont(forTextStyle: style)
            label.font = UIFontMetrics(forTextStyle: style).scaledFont(
                for: .systemFont(ofSize: base.pointSize, weight: weight))
        } else {
            label.font = .preferredFont(forTextStyle: style)
        }
        return label
    }

    // MARK: - Paging

    private func show(_ index: Int) {
        page = index
        pager.setContentOffset(CGPoint(x: CGFloat(index) * pager.bounds.width, y: 0), animated: true)
        updateControls()
    }

    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
        settle()
    }

    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) {
        settle()
    }

    /// The page is wherever the pager came to rest. Only then is the new page
    /// announced: moving VoiceOver's focus mid-scroll would scroll the pager too.
    private func settle() {
        guard pager.bounds.width > 0 else { return }
        page = min(max(Int((pager.contentOffset.x / pager.bounds.width).rounded()), 0), steps.count - 1)
        updateControls()
        flashCurrentPage()
        UIAccessibility.post(notification: .screenChanged, argument: pageTitles[page])
    }

    private func updateControls() {
        pageControl.currentPage = page
        // VoiceOver reads the page in view, then the dots and the button, as
        // in a UIPageViewController; not every page in turn before them.
        for (index, view) in pageViews.enumerated() {
            view.accessibilityElementsHidden = index != page
        }
        let last = page == steps.count - 1
        primary.configuration?.title = last ? "Começar a ler" : "Seguinte"
    }

    private func next() {
        if page >= steps.count - 1 {
            finish(completed: true)
        } else {
            show(page + 1)
        }
    }

    // MARK: - Finishing

    private var currentStepId: String {
        steps.indices.contains(page) ? steps[page].id : ""
    }

    private func finish(completed: Bool) {
        guard !finished else { return }
        finished = true
        onFinish(completed, currentStepId)
        dismiss(animated: true)
    }

    /// Swiped down: skipped, like Close.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard !finished else { return }
        finished = true
        onFinish(false, currentStepId)
    }
}

/// A copy of the bar button a page names (a toolbar holding it), ringed as
/// the web app rings the real one, with a pulse unless Reduce Motion is on.
/// Decoration only: the page's text names the button, and taps don't reach it.
final class RingedBarButton: UIView {
    private let bar: UIView
    private var barInsets: [NSLayoutConstraint] = []
    /// A short pager: less room round the button.
    var compact = false {
        didSet {
            barInsets[0].constant = compact ? 8 : 20
            barInsets[1].constant = compact ? -8 : -20
        }
    }
    private let ring = UIView()
    private let pulse = UIView()

    init(_ bar: UIView) {
        self.bar = bar
        super.init(frame: .zero)
        accessibilityElementsHidden = true
        isUserInteractionEnabled = false
        bar.translatesAutoresizingMaskIntoConstraints = false
        addSubview(bar)
        for view in [ring, pulse] {
            view.isUserInteractionEnabled = false
            view.layer.borderWidth = 3
            addSubview(view)
        }
        barInsets = [
            bar.topAnchor.constraint(equalTo: topAnchor, constant: 20),
            bar.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -20),
        ]
        NSLayoutConstraint.activate(barInsets + [
            bar.leadingAnchor.constraint(equalTo: leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: trailingAnchor),
        ])
        updateColors()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// Further looks for the item while the bar hasn't laid it out, for the
    /// width it was last laid out at.
    private var looksLeft = 10
    private var lookedAtWidth: CGFloat = 0

    override func layoutSubviews() {
        super.layoutSubviews()
        bar.layoutIfNeeded()
        if bounds.width != lookedAtWidth {
            lookedAtWidth = bounds.width
            looksLeft = 10
        }
        let item = itemFrame
        let around = (item ?? bar.frame).insetBy(dx: -6, dy: -6)
        for view in [ring, pulse] {
            view.bounds = CGRect(origin: .zero, size: around.size)
            view.center = CGPoint(x: around.midX, y: around.midY)
            view.layer.cornerRadius = around.height / 2
        }
        // The bar lays its item out for a new width in a pass of its own, after
        // this one: turned on the iPhone Duo, the item was still at the old
        // middle, and the ring went round the whole bar. Look again shortly.
        if item == nil, looksLeft > 0 {
            looksLeft -= 1
            DispatchQueue.main.async { [weak self] in
                self?.setNeedsLayout()
                self?.layoutIfNeeded()
            }
        }
    }

    /// The button the bar draws in its middle: the largest view there that
    /// stays clear of the bar's edges, i.e. the item's glass between the
    /// flexible spaces, not the bar's own views, which reach its sides (a
    /// long iPad title is wider than half the bar). Before the bar has laid
    /// its item out, the bar itself.
    var buttonFrame: CGRect { itemFrame ?? bar.frame }

    private var itemFrame: CGRect? {
        let middle = CGPoint(x: bar.bounds.midX, y: bar.bounds.midY)
        var found: CGRect?
        func visit(_ view: UIView) {
            for subview in view.subviews where !subview.isHidden {
                let frame = subview.convert(subview.bounds, to: bar)
                if frame.contains(middle), frame.minX > 20, frame.maxX < bar.bounds.width - 20,
                   frame.width > found?.width ?? 0 {
                    found = frame
                }
                visit(subview)
            }
        }
        visit(bar)
        // Centred on the middle, or not laid out for this width yet: a wide
        // item the bar hasn't moved still covers the new middle.
        guard let found, abs(found.midX - middle.x) <= 2 else { return nil }
        return bar.convert(found, to: self)
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        updateColors()
    }

    /// Layers take a fixed colour: resolved again when the theme changes.
    private func updateColors() {
        // The text's tone, not the fill's: cream would not show on the bar.
        let color = ChromeViewController.onSelection.resolvedColor(with: traitCollection).cgColor
        ring.layer.borderColor = color
        pulse.layer.borderColor = color
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        // The bar lays its item out once in a window: ring it then.
        DispatchQueue.main.async { [weak self] in self?.setNeedsLayout() }
        pulse.layer.removeAllAnimations()
        guard window != nil, !UIAccessibility.isReduceMotionEnabled else {
            pulse.alpha = 0
            return
        }
        pulse.alpha = 1
        let grow = CABasicAnimation(keyPath: "transform.scale")
        grow.fromValue = 1
        grow.toValue = 1.2
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0.6
        fade.toValue = 0
        let beat = CAAnimationGroup()
        beat.animations = [grow, fade]
        beat.duration = 1.6
        beat.timingFunction = CAMediaTimingFunction(name: .easeOut)
        beat.repeatCount = .infinity
        pulse.layer.add(beat, forKey: "pulse")
    }
}
