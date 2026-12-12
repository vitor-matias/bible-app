import AVKit
import UIKit

/// The +365 player, a glass card floating over the text just above the
/// toolbar, in auto-scroll's place while the reader listens. It takes the
/// toolbar's passage into its top row, one glass with the player: the
/// passage (still opening the picker) between ⌄ and 🌙 (the sleep timer's
/// menu), a scrubber, ⏮ ↺15
/// ▶ ↻15 ⏭ (⏮ ⏭ step through the episode's readings, not the book's
/// chapters), then pills: Auto, Sincronizar and the speed. ✕ is on the pill. It sits in the
/// toolbar's place while the reader listens, the toolbar gone: the room it
/// frees is the point of joining them. The web app plays the
/// audio; this shows what it sends (PodcastState) and sends the taps back.
/// From iOS 16 it is the "card" detent of the player's sheet (PlayerSheetController);
/// on iOS 15 it floats in the toolbar's place. The read-along keeps the line
/// being read above it, by the bottom inset the shell reports.
/// Pressed, a plain button on the card's glass says so (owner: no feedback;
/// the plain style's dimmed glyph didn't read): a soft fill behind it, the
/// switches' own shape, and theirs a shade lighter while on.
/// A light tap under the finger for the player's buttons (owner: the mini's, then the card's too).
func tapFeels() {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
}

func showsPress(_ button: UIButton) {
    button.configurationUpdateHandler = { button in
        guard var config = button.configuration else { return }
        let fill: UIColor = button.isSelected ? ChromeViewController.selectionFill : .clear
        config.background.backgroundColor = button.isHighlighted
            ? (button.isSelected ? fill.withAlphaComponent(0.7) : UIColor.label.withAlphaComponent(0.14))
            : fill
        config.background.cornerRadius = 16
        button.configuration = config
    }
}

/// The stream still loading after ▶: the system's spinner in the button's place of the glyph,
/// the button's size unchanged.
func showsLoading(_ button: UIButton, _ loading: Bool) {
    if button.configuration?.showsActivityIndicator != loading { button.configuration?.showsActivityIndicator = loading }
    button.accessibilityValue = loading ? "A carregar" : nil
}

final class PodcastControl: UIView {
    /// The tapped control's action, and the scrubber's seconds for podcast-seek.
    var send: ((String, [String: Any]) -> Void)?
    /// The passage button's tap: the passage picker, as from the toolbar.
    var onPassage: (() -> Void)?
    /// False on the +365 page, which has no passage to pick: the title is plain text.
    private(set) var picker = true

    private let background: UIVisualEffectView
    private let marquee = MarqueeTitle()
    /// The toolbar's passage, while the card shows it: "Génesis 12".
    lazy var passageButton: UIButton = {
        var config = UIButton.Configuration.plain()
        config.baseForegroundColor = .label
        config.titleLineBreakMode = .byTruncatingTail
        config.contentInsets = NSDirectionalEdgeInsets(top: 2, leading: 6, bottom: 2, trailing: 6)
        // The press's fill hugs the title: over the whole 44 pt it reached the grabber and the line
        // under it (owner). The tap area keeps its height.
        config.background.backgroundInsets = NSDirectionalEdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0)
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = limitedFont(.systemFont(ofSize: 17, weight: .medium), .body, limit: 23 / 17)
            return attributes
        }
        let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
            guard self?.picker == true else { return }
            self?.onPassage?()
        })
        button.accessibilityHint = "Escolher livro e capítulo"
        // Scrolls a title too long for its room; the button keeps the tap, the layout and the label.
        marquee.translatesAutoresizingMaskIntoConstraints = false
        button.addSubview(marquee)
        NSLayoutConstraint.activate([
            marquee.leadingAnchor.constraint(equalTo: button.leadingAnchor, constant: 6),
            marquee.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -6),
            // The button's height: sized by its label alone, set before any text, it stayed 0 high and
            // showed nothing while the button's own title stood aside (iPhone).
            marquee.topAnchor.constraint(equalTo: button.topAnchor),
            marquee.bottomAnchor.constraint(equalTo: button.bottomAnchor),
        ])
        marquee.onActive = { [weak button] active in
            // The button's own (truncated) title steps aside while the overlay shows it whole.
            button?.configuration?.baseForegroundColor = active ? .clear : .label
        }
        showsPress(button)
        button.showsLargeContentViewer = true
        return button
    }()
    /// The line under the passage: a plan day's context ("+365 · Dia 6"), else where the sound goes.
    private let context = UILabel()
    private let elapsedLabel = UILabel()
    private let remainingLabel = UILabel()
    private let slider = UISlider()
    /// The section ticks and their verse numbers, drawn in the slider under its thumb.
    private let ticksView = ScrubberTicks()
    private lazy var previousButton = button("backward.end.fill", "", "podcast-previous")
    private lazy var back15Button = skipButton(forward: false)
    private lazy var playButton = playToggle()
    private lazy var forward15Button = skipButton(forward: true)
    /// «v.» inside the arrow where the 15 s buttons have «15», in verse mode.
    private let verseTags: [UILabel] = (0..<2).map { _ in
        let tag = UILabel()
        tag.text = "v."
        tag.font = .systemFont(ofSize: 8, weight: .semibold)
        tag.isUserInteractionEnabled = false
        tag.isAccessibilityElement = false
        tag.isHidden = true
        return tag
    }
    /// A drag of the thumb is on (touch down to touch up): only a drag snaps to a verse.
    private var dragging = false
    private lazy var nextButton = button("forward.end.fill", "", "podcast-next")
    /// What a skip button looks like and sends: ±15 s, or a verse in verse mode.
    static func skip(_ state: PodcastState?, forward: Bool)
        -> (symbol: String, label: String, action: String, extra: [String: Any]) {
        if state?.skipsByVerse == true {
            return (forward ? "goforward" : "gobackward", forward ? "Versículo seguinte" : "Versículo anterior",
                    "podcast-verse", ["step": forward ? 1 : -1])
        }
        return (forward ? "goforward.15" : "gobackward.15", forward ? "Avançar 15 segundos" : "Recuar 15 segundos",
                "podcast-skip", ["seconds": forward ? 15 : -15])
    }

    /// The verse under `seconds`: the last one starting at or before it, else the first.
    static func verse(at seconds: Double, in verses: [PodcastVerse]) -> PodcastVerse? {
        verses.last { $0.at <= seconds } ?? verses.first
    }

    /// A symbol's name as an image.
    private static func icon(_ name: String) -> UIImage? {
        UIImage(systemName: name)
    }
    /// ⌄ tucks the card into a pill (PodcastPill), top left.
    private lazy var collapseButton = button("chevron.down", "Esconder o leitor", "podcast-collapse")
    /// ✕ where no 🎧 closes the player (the +365 page, a plan day's «Terminar»): in the card, not the mini (owner).
    private lazy var cardCloseButton = button("xmark", "Fechar o leitor", "podcast-close")
    /// The title and its line start after ⌄; from the row's edge once ⌄ is hidden (dropsGlass).
    /// The chips are 28–34 pt tall: a touch within 44 pt of one, that no other control took, goes to it
    /// (the containers between would otherwise drop what falls outside their bounds).
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        if let hit, hit is UIControl || hit.superview is UIControl { return hit }
        guard bounds.insetBy(dx: -8, dy: -16).contains(point), !isHidden, alpha > 0.01 else { return hit }
        let chips = [autoPill, syncPill, speedButton, outputPill, sleepButton].filter {
            !$0.isHidden && $0.isEnabled && $0.window != nil
        }
        let near = chips.compactMap { chip -> (UIButton, CGFloat)? in
            let frame = chip.convert(chip.bounds, to: self)
            let area = frame.insetBy(dx: min((frame.width - 44) / 2, 0), dy: min((frame.height - 44) / 2, 0))
            guard area.contains(point) else { return nil }
            return (chip, hypot(point.x - frame.midX, point.y - frame.midY))
        }
        return near.min { $0.1 < $1.1 }?.0 ?? hit
    }

    private lazy var passageLead = passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.trailingAnchor)
    private lazy var contextLead = context.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.trailingAnchor)
    /// While the card's ✕ shows, at the row's leading edge, the title starts after it, not under it.
    private lazy var passageAfterClose = passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: cardCloseButton.trailingAnchor, constant: 4)
    /// 🌙 the sleep timer: a native menu of the lengths, a pill among the others (owner: it stood apart, top right).
    private lazy var sleepButton: UIButton = {
        let sleep = pill("moon", nil, "Temporizador") {}
        sleep.showsMenuAsPrimaryAction = true
        sleep.configuration?.titleTextAttributesTransformer = Self.sleepText
        return sleep
    }()
    /// [Auto ⏭]: play on into the next passage (a plan day has none); on shows as the pill's filled state.
    private lazy var autoPill: UIButton = {
        let pill = pill("forward.end.fill", "Auto", "Reprodução contínua") { [weak self] in
            self?.send?("podcast-continuous", [:])
        }
        pill.configuration?.imagePlacement = .trailing
        return pill
    }()
    /// [📖 Sincronizar]: the audio follows the reading, as a lock.
    private lazy var syncPill = pill("book", "Sincronizar", "O áudio segue a leitura") { [weak self] in
        self?.send?("podcast-sticky", [:])
    }
    /// "1×", "1,2×": a tap opens the speed slider (SpeedPicker).
    private lazy var speedButton: UIButton = {
        let speed = pill(nil, "1×", "Velocidade") { [weak self] in self?.showSpeed() }
        speed.accessibilityHint = "Abre a escolha da velocidade"
        speed.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
            return attributes
        }
        // As wide as the widest speed («0,55×»), so a new speed doesn't resize it and shift the row (owner).
        speed.widthAnchor.constraint(greaterThanOrEqualToConstant: Self.speedWidth).isActive = true
        return speed
    }()

    /// The speed pill's width for its longest title, digits all one width, with the pills' 10 pt insets.
    static let speedWidth: CGFloat = {
        let font = UIFont.monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        return ceil(("0,55×" as NSString).size(withAttributes: [.font: font]).width) + 20
    }()

    /// A labelled capsule, a system gray (tinted while on) with its own press.
    /// The pills' title, one transformer for them all: read back from a configuration, UIKit hands a new
    /// wrapper around the one it was given, so copying it on every state (once a second while playing)
    /// nested them until the main thread's stack ran out, ~40 minutes in (iPhone Air crash reports).
    static let pillText = UIConfigurationTextAttributesTransformer { attributes in
        var attributes = attributes
        attributes.font = .systemFont(ofSize: 13, weight: .medium)
        return attributes
    }

    /// The sleep pill's, its countdown's digits all one width; shared for the same reason.
    static let sleepText = UIConfigurationTextAttributesTransformer { attributes in
        var attributes = attributes
        attributes.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        return attributes
    }

    private func pill(_ symbol: String?, _ title: String?, _ label: String, _ action: @escaping () -> Void) -> UIButton {
        var config = UIButton.Configuration.gray()
        config.cornerStyle = .capsule
        config.image = symbol.flatMap(Self.icon)
        config.imagePadding = 4
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 13, weight: .medium)
        config.title = title
        config.titleLineBreakMode = .byTruncatingTail
        config.baseForegroundColor = .label
        // Snug enough for Auto, Sincronizar, the speed and the output on one row of a 375 pt phone.
        config.contentInsets = NSDirectionalEdgeInsets(top: 7, leading: 10, bottom: 7, trailing: 10)
        config.titleTextAttributesTransformer = Self.pillText
        let pill = PillButton(configuration: config, primaryAction: UIAction { _ in
            tapFeels()
            action()
        })
        pill.accessibilityLabel = label
        pill.largeContentTitle = title
        pill.showsLargeContentViewer = true
        return pill
    }

    /// [((▲))]: where the sound goes, the glyph alone (the subtitle names it). The system's route picker sits
    /// over the pill, transparent, so a touch lands on the native control;
    /// VoiceOver's activation presses it through the pill.
    private lazy var outputPill: UIButton = {
        let output = pill(AudioRoute.symbol, nil, "Reproduzir em") { [weak self] in
            self?.routePicker.subviews.compactMap { $0 as? UIButton }.first?.sendActions(for: .touchUpInside)
        }
        output.accessibilityValue = AudioRoute.name
        output.accessibilityHint = "Abre a escolha da saída de áudio"
        routePicker.translatesAutoresizingMaskIntoConstraints = false
        output.addSubview(routePicker)
        NSLayoutConstraint.activate([
            routePicker.leadingAnchor.constraint(equalTo: output.leadingAnchor),
            routePicker.trailingAnchor.constraint(equalTo: output.trailingAnchor),
            routePicker.topAnchor.constraint(equalTo: output.topAnchor),
            routePicker.bottomAnchor.constraint(equalTo: output.bottomAnchor),
        ])
        return output
    }()
    private let routePicker: AVRoutePickerView = {
        let picker = AVRoutePickerView()
        picker.prioritizesVideoDevices = false
        picker.tintColor = .clear
        picker.activeTintColor = .clear
        picker.isAccessibilityElement = false
        return picker
    }()
    private var routeObserver: NSObjectProtocol?

    /// The output's glyph, and its name in the subtitle (after a plan day's line while it plays).
    private func showOutput() {
        // The transformer set afresh with every write: see pillText.
        var output = outputPill.configuration
        output?.image = Self.icon(AudioRoute.symbol)
        output?.titleTextAttributesTransformer = Self.pillText
        outputPill.configuration = output
        // Mid-drag the line names the verse under the thumb (showVerse): the state's update leaves it.
        if dragging {
            outputPill.accessibilityValue = AudioRoute.name
            return
        }
        outputPill.accessibilityValue = AudioRoute.name
        outputPill.largeContentTitle = AudioRoute.name
        let subtitle = state.map { Self.subtitle($0, device: AudioRoute.name, page: !picker) } ?? AudioRoute.name
        context.text = subtitle
        context.accessibilityLabel = subtitle
    }

    /// Under the title: the device playing («AirPods», «iPhone»); a plan day keeps its own line,
    /// with the device after it while it plays (owner): «+365 · Dia 2 · iPhone».
    /// On the page the title is the heading, so the line is the kicker («+365 · Dia 2») the same way;
    /// without one (an older web, outside a plan day) just the device.
    static func subtitle(_ state: PodcastState, device: String, page: Bool = false) -> String {
        guard state.inPlan, let line = page ? state.kicker : state.context else { return device }
        return state.playing ? "\(line) · \(device)" : line
    }

    /// On: filled in the selection's colours (the press's fill is that too), dark on light; off: gray.
    /// Tinted, its light text sat on the press's light fill, unreadable (owner).
    private func show(_ pill: UIButton, on: Bool, title: String) {
        // Unchanged, as nearly every second's state: nothing to redo.
        if pill.isSelected == on, pill.configuration?.title == title { return }
        var config = on ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
        let old = pill.configuration
        config.cornerStyle = .capsule
        config.image = old?.image
        config.imagePadding = old?.imagePadding ?? 0
        config.imagePlacement = old?.imagePlacement ?? .leading
        config.preferredSymbolConfigurationForImage = old?.preferredSymbolConfigurationForImage
        config.title = title
        config.titleLineBreakMode = .byTruncatingTail
        config.baseForegroundColor = on ? ChromeViewController.onSelection : .label
        if on { config.baseBackgroundColor = ChromeViewController.selectionFill }
        config.contentInsets = old?.contentInsets ?? .zero
        config.titleTextAttributesTransformer = Self.pillText
        pill.configuration = config
        pill.isSelected = on
        pill.largeContentTitle = title
        var traits: UIAccessibilityTraits = on ? [.button, .selected] : .button
        if #available(iOS 17.0, *) { traits.insert(.toggleButton) }
        pill.accessibilityTraits = traits
    }

    private var state: PodcastState?
    /// The speed the web last said, for the slider to open at.
    private var speedRate = 1.0

    /// The speed's sheet, from its button (SpeedPicker.present).
    private func showSpeed() {
        guard var host = window?.rootViewController else { return }
        while let next = host.presentedViewController { host = next }
        SpeedPicker.present(rate: speedRate, from: speedButton, popover: true, on: host, skipBy: state?.skipBy,
                            chooseSkip: { [weak self] by in self?.send?("podcast-skip-by", ["by": by]) }) { [weak self] rate in
            self?.speedRate = rate
            self?.send?("podcast-rate", ["rate": rate])
        }
    }
    /// The position shown, as of `since`; while playing it runs on from there
    /// by the rate, as the web sends whole seconds at most once a second.
    private var position: Double = 0
    private var since: CFTimeInterval?
    private var ticker: Timer?
    /// The seek last sent, until the next state: a drag's end comes as both a
    /// touch-up and a last value change.
    private var sought: Float?
    /// The rows, and their bottom margin: looser in the player's sheet.
    private var column: UIStackView?
    /// Row 1: ⌄ or ✕, the passage and its line, 🌙. Not the column's first row once the cover leads the side card.
    private let headerRow = UIView()
    private var columnBottom: NSLayoutConstraint?
    private var columnTop: NSLayoutConstraint?
    private var columnTrailing: NSLayoutConstraint?
    /// On the right edge of a phone the safe area's width is padding inside the glass, which reaches the screen's edge.
    func setSideInset(_ inset: CGFloat) { columnTrailing?.constant = -(12 + inset) }

    /// Kept from the toolbar's glass below.
    static let gap: CGFloat = 12
    private static let cornerRadius: CGFloat = 26
    private static let playSize: CGFloat = 52
    /// Where the screen is this short (the folded Duo, half open, a phone on its side) the card gives
    /// the page more: rows closer, ▶ at the 44 pt a target needs (owner: it covered most of the page).
    static let compactHeight: CGFloat = 700
    static func isCompact(height: CGFloat) -> Bool { height < compactHeight }
    private var playRow: NSLayoutConstraint!
    private lazy var playWidth = playButton.widthAnchor.constraint(equalToConstant: Self.playSize)
    private lazy var playHeight = playButton.heightAnchor.constraint(equalToConstant: Self.playSize)
    private var compact = false
    private var sheetSpacing: CGFloat = 6

    func setCompact(_ compact: Bool) {
        guard compact != self.compact else { return }
        self.compact = compact
        let play: CGFloat = compact ? 44 : Self.playSize
        playRow.constant = play
        playWidth.constant = play
        playHeight.constant = play
        column?.spacing = compact ? 2 : 6
        if let column, column.arrangedSubviews.count > 2, sheetSpacing > 6 {
            column.setCustomSpacing(compact ? 8 : sheetSpacing, after: column.arrangedSubviews[column.arrangedSubviews.count - 2])
        }
    }

    init() {
        // Not interactive glass, as auto-scroll's is: interactive glass leans
        // toward a finger sliding on it, as one does on the scrubber. Regular
        // glass: clear glass, even tinted, let the text run through the
        // controls (tried Nov 2026).
        if #available(iOS 26.0, *) {
            background = UIVisualEffectView(effect: UIGlassEffect())
        } else {
            background = UIVisualEffectView(effect: UIBlurEffect(style: .systemThickMaterial))
        }
        super.init(frame: .zero)

        background.clipsToBounds = true
        background.layer.cornerRadius = Self.cornerRadius
        background.translatesAutoresizingMaskIntoConstraints = false
        addSubview(background)
        // The glyphs stop growing with the text, as a toolbar's do; a long
        // press shows them large.
        background.addInteraction(UILargeContentViewerInteraction())
        routeObserver = AudioRoute.observe { [weak self] in self?.showOutput() }

        context.font = limitedFont(.systemFont(ofSize: 13, weight: .medium), .footnote, limit: 23 / 17)
        context.numberOfLines = 1
        context.textColor = .secondaryLabel
        context.lineBreakMode = .byTruncatingTail
        // The passage keeps its name whole; what plays beside it gives way.
        context.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        // Row 1: ⌄ leading, the passage centred with its subtitle under it, 🌙 trailing.
        for view in [collapseButton, cardCloseButton, passageButton, context] as [UIView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            headerRow.addSubview(view)
        }

        // Digits of one width, or the scrubber's ends shift each second.
        for label in [elapsedLabel, remainingLabel] {
            label.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
            label.textColor = .secondaryLabel
            label.isAccessibilityElement = false
            label.setContentHuggingPriority(.required, for: .horizontal)
            label.setContentCompressionResistancePriority(.required, for: .horizontal)
        }
        slider.minimumTrackTintColor = .label
        slider.accessibilityLabel = "Posição na leitura"
        ticksView.slider = slider
        ticksView.frame = slider.bounds
        ticksView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        slider.insertSubview(ticksView, at: 0)
        slider.addAction(UIAction { [weak self] _ in self?.scrubbed() }, for: .valueChanged)
        slider.addAction(UIAction { [weak self] _ in self?.released() },
                         for: [.touchUpInside, .touchUpOutside, .touchCancel])
        // A tap on the track seeks there, as in podcast apps: not only a drag
        // of the thumb, which UISlider alone asks for.
        slider.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tappedTrack)))
        slider.addAction(UIAction { [weak self] _ in self?.dragging = true }, for: .touchDown)
        let scrubber = UIStackView(arrangedSubviews: [elapsedLabel, slider, remainingLabel])
        scrubber.spacing = 8
        scrubber.alignment = .center

        // Row 4: only ⏮ ⏭ ±15 s and play, play centred on the card (the stack is symmetric).
        let transport = UIStackView(arrangedSubviews: [previousButton, back15Button, playButton,
                                                       forward15Button, nextButton])
        transport.alignment = .center
        transport.translatesAutoresizingMaskIntoConstraints = false
        let buttons = UIView()
        buttons.addSubview(transport)

        // Row 5: the pills, centred together; a hidden one takes no room.
        let pills = ReachingStack(arrangedSubviews: [autoPill, syncPill, speedButton, outputPill, sleepButton])
        pills.spacing = 8
        pills.alignment = .center
        pills.translatesAutoresizingMaskIntoConstraints = false
        let pillsRow = ReachingView()
        pillsRow.addSubview(pills)

        let column = ReachingStack(arrangedSubviews: [headerRow, scrubber, buttons, pillsRow])
        column.axis = .vertical
        column.spacing = 6
        // The passage's 44 pt target takes the card's top margin and the gap
        // below it, so the card hardly grows.
        column.setCustomSpacing(0, after: headerRow)
        column.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(column)
        self.column = column
        let centre = passageButton.centerXAnchor.constraint(equalTo: headerRow.centerXAnchor)
        centre.priority = .defaultHigh - 2
        // Centred while it fits; a long title, or one beside the timer's time, takes the room on its
        // left rather than shrink on both sides (owner: the timer left a gap there and cut the title).
        passageButton.setContentCompressionResistancePriority(.defaultHigh - 1, for: .horizontal)
        // Auto, Sincronizar, the speed and the output's glyph stay whole.
        for pill in [autoPill, syncPill, speedButton, outputPill, sleepButton] {
            pill.setContentCompressionResistancePriority(.required, for: .horizontal)
        }
        playRow = buttons.heightAnchor.constraint(equalToConstant: Self.playSize)
        NSLayoutConstraint.activate([
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            column.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 12),
            {
                let trailing = column.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -12)
                columnTrailing = trailing
                return trailing
            }(),
            {
                let top = column.topAnchor.constraint(equalTo: background.contentView.topAnchor)
                columnTop = top
                return top
            }(),
            {
                let bottom = column.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -10)
                columnBottom = bottom
                return bottom
            }(),
            centre,
            collapseButton.leadingAnchor.constraint(equalTo: headerRow.leadingAnchor),
            collapseButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            cardCloseButton.leadingAnchor.constraint(equalTo: headerRow.leadingAnchor),
            cardCloseButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            passageLead,
            passageButton.trailingAnchor.constraint(lessThanOrEqualTo: headerRow.trailingAnchor),
            passageButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            passageButton.topAnchor.constraint(equalTo: headerRow.topAnchor),
            // Into the passage's 44 pt target, which pads its text.
            // On the row's centre, not the title's: a long title moves left, its line stays put.
            {
                let mid = context.centerXAnchor.constraint(equalTo: headerRow.centerXAnchor)
                mid.priority = .defaultHigh - 2
                return mid
            }(),
            contextLead,
            context.trailingAnchor.constraint(lessThanOrEqualTo: headerRow.trailingAnchor),
            scrubber.leadingAnchor.constraint(equalTo: column.leadingAnchor, constant: 4),
            scrubber.trailingAnchor.constraint(equalTo: column.trailingAnchor, constant: -4),
            playRow,
            transport.centerXAnchor.constraint(equalTo: buttons.centerXAnchor),
            transport.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            transport.leadingAnchor.constraint(greaterThanOrEqualTo: buttons.leadingAnchor),
            transport.trailingAnchor.constraint(lessThanOrEqualTo: buttons.trailingAnchor),
            playWidth,
            playHeight,
            pills.centerXAnchor.constraint(equalTo: pillsRow.centerXAnchor),
            {
                // As narrow as the pills are, not stretched across the row.
                let narrow = pills.widthAnchor.constraint(equalToConstant: 0)
                narrow.priority = .defaultLow
                return narrow
            }(),
            pills.topAnchor.constraint(equalTo: pillsRow.topAnchor),
            pills.bottomAnchor.constraint(equalTo: pillsRow.bottomAnchor),
            // Into the card's margin if need be, still clear of its rounded edge.
            pills.leadingAnchor.constraint(greaterThanOrEqualTo: pillsRow.leadingAnchor, constant: -6),
            pills.trailingAnchor.constraint(lessThanOrEqualTo: pillsRow.trailingAnchor, constant: 6),
            speedButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 34),
        ])
        // The line under the title, or (title hidden: the side card with the passage in the top bar) alone in a
        // 44 pt row with ✕ and 🌙, which keep their places.
        underTitle = [context.topAnchor.constraint(equalTo: passageButton.bottomAnchor, constant: -8),
                      context.bottomAnchor.constraint(equalTo: headerRow.bottomAnchor)]
        alone = [context.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
                 passageButton.bottomAnchor.constraint(equalTo: headerRow.bottomAnchor)]
        NSLayoutConstraint.activate(underTitle)
        for button in [collapseButton, cardCloseButton, previousButton, back15Button, forward15Button, nextButton] {
            // Just under required: hidden, the stack holds ⏮ ⏭ at zero width.
            let width = button.widthAnchor.constraint(equalToConstant: 42)
            width.priority = .required - 1
            width.isActive = true
            button.heightAnchor.constraint(equalToConstant: 44).isActive = true
        }
    }

    deinit { routeObserver.map(NotificationCenter.default.removeObserver) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// In the player's sheet, which has its own background. Its bottom is the
    /// home indicator's band (owner: the pills were cramped above, roomy
    /// below): the room moves above the pills.
    func dropsGlass() {
        background.effect = nil
        dropsChevron()
        columnBottom?.constant = 0
        sheetSpacing = 16
        if let column, column.arrangedSubviews.count > 2 {
            column.setCustomSpacing(compact ? 8 : 16, after: column.arrangedSubviews[column.arrangedSubviews.count - 2])
        }
    }

    /// The sheet's grabber (and its VoiceOver actions) tucks it: no ⌄ of our own, and its room goes to
    /// the title (owner: a gap was left on the title's left).
    private func dropsChevron() {
        collapseButton.isHidden = true
        NSLayoutConstraint.deactivate([passageLead, contextLead])
        passageLead = passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.leadingAnchor)
        contextLead = context.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.leadingAnchor)
        NSLayoutConstraint.activate([passageLead, contextLead])
    }

    /// The card floating in the chrome's view (the vertical bar layouts) looks and acts as the sheet's: no ⌄,
    /// a grabber on top that tucks it by a tap or by dragging down, and the VoiceOver action to minimise.
    func floatsLikeTheSheet() {
        dropsChevron()
        columnTop?.constant = PlayerSheetController.grabberRoom
        let grabber = Grabber.make { [weak self] in self?.send?("podcast-collapse", [:]) }
        let side = Grabber.make(vertical: true) { [weak self] in self?.send?("podcast-collapse", [:]) }
        side.isHidden = true
        grabbers = [grabber, side]
        background.contentView.addSubview(grabber)
        background.contentView.addSubview(side)
        NSLayoutConstraint.activate([
            grabber.topAnchor.constraint(equalTo: background.contentView.topAnchor),
            grabber.centerXAnchor.constraint(equalTo: background.contentView.centerXAnchor),
            side.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor),
            side.centerYAnchor.constraint(equalTo: background.contentView.centerYAnchor),
        ])
        accessibilityCustomActions = [UIAccessibilityCustomAction(name: "Minimizar o leitor") { [weak self] _ in
            self?.send?("podcast-collapse", [:])
            return true
        }]
        Grabber.addDrag(to: self, down: true, horizontal: { [weak self] in self?.sideways ?? false }) { [weak self] in
            self?.send?("podcast-collapse", [:])
        }
    }

    private var grabbers: [UIButton] = []
    private(set) var sideways = false
    private let coverView = UIImageView()
    private let coverHolder = UIView()
    private var coverFull: [NSLayoutConstraint] = []
    private var coverSmall: [NSLayoutConstraint] = []
    /// Flush to the screen's edge on the right, so only the corners facing the text are round (Android's).
    static func corners(sideways: Bool, flush: Bool = true) -> CACornerMask {
        sideways && flush ? [.layerMinXMinYCorner, .layerMinXMaxYCorner]
            : [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMinXMaxYCorner, .layerMaxXMaxYCorner]
    }
    private var underTitle: [NSLayoutConstraint] = []
    private var alone: [NSLayoutConstraint] = []

    /// Sideways, a chapter's own audio has the passage in the top bar: the card doesn't say it twice. A plan day
    /// and the +365 page keep their title, which is what is heard.
    private func showsTitle() -> Bool { !(sideways && picker) }

    private func placeTitle() {
        let on = showsTitle()
        guard passageButton.isHidden == on else { return }
        passageButton.isHidden = !on
        NSLayoutConstraint.deactivate(on ? alone : underTitle)
        NSLayoutConstraint.activate(on ? underTitle : alone)
    }

    /// On the right of a screen wider than tall: the grabber is a vertical bar on the left edge and the drag
    /// goes right to tuck; the chapter's cover leads the card where the screen is tall enough for it.
    /// Beside the Dynamic Island the glass stops short of the edge, so it is round on that side too.
    private var flush = true
    func setFlush(_ value: Bool) {
        guard value != flush else { return }
        flush = value
        setSideways(sideways)
    }

    func setSideways(_ on: Bool) {
        sideways = on
        grabbers.first?.isHidden = on
        grabbers.last?.isHidden = !on
        background.layer.maskedCorners = Self.corners(sideways: on, flush: flush)
        // Liquid Glass draws its own shape: it follows the configuration, not the layer's mask.
        if #available(iOS 26.0, *) {
            background.cornerConfiguration = on && flush ? .uniformEdges(leftRadius: .fixed(Self.cornerRadius), rightRadius: .fixed(0))
                : .uniformCorners(radius: .fixed(Self.cornerRadius))
        }
        placeTitle()
    }

    /// The cover on top of the side card (Android's art: dropped where the controls need the room). The art
    /// is drawn once and kept (CoverArtRenderer), so the card's height doesn't change when it arrives.
    func setCover(_ art: CoverArt?, show: Bool, compact: Bool = false) {
        guard let column else { return }
        let on = show && art != nil
        if coverView.superview == nil {
            coverView.contentMode = .scaleAspectFill
            coverView.clipsToBounds = true
            coverView.layer.cornerRadius = 16
            coverView.isAccessibilityElement = false
            coverView.translatesAutoresizingMaskIntoConstraints = false
            coverHolder.addSubview(coverView)
            coverFull = [coverView.leadingAnchor.constraint(equalTo: coverHolder.leadingAnchor),
                         coverView.trailingAnchor.constraint(equalTo: coverHolder.trailingAnchor)]
            // Compact: a small square in the middle, for a short screen (an iPhone turned).
            coverSmall = [coverView.widthAnchor.constraint(equalToConstant: 88)]
            NSLayoutConstraint.activate([
                coverView.heightAnchor.constraint(equalTo: coverView.widthAnchor),
                coverView.topAnchor.constraint(equalTo: coverHolder.topAnchor),
                coverView.bottomAnchor.constraint(equalTo: coverHolder.bottomAnchor),
                coverView.centerXAnchor.constraint(equalTo: coverHolder.centerXAnchor),
            ])
            column.insertArrangedSubview(coverHolder, at: 0)
            column.setCustomSpacing(8, after: coverHolder)
        }
        NSLayoutConstraint.deactivate(compact ? coverFull : coverSmall)
        NSLayoutConstraint.activate(compact ? coverSmall : coverFull)
        coverHolder.isHidden = !on
        coverView.isHidden = !on
        if on, let art { coverView.image = CoverArtRenderer.image(art) }
    }

    /// `passage` and its spoken form are the reader's (ChromeState), shown
    /// here as the toolbar shows them while the card has the passage.
    func configure(_ state: PodcastState, passage: String, passageAccessibility: String, enabled: Bool,
                   picker: Bool = true) {
        let previous = self.state
        self.state = state
        self.picker = picker
        placeTitle()
        passageButton.isUserInteractionEnabled = picker
        passageButton.accessibilityHint = picker ? "Escolher livro e capítulo" : nil
        passageButton.accessibilityTraits = picker ? .button : .staticText
        // Blind playtest (3/3): the picker wasn't found with the player up; an action says it by name.
        passageButton.accessibilityCustomActions = picker ? [UIAccessibilityCustomAction(name: "Escolher livro e capítulo") { [weak self] _ in
            self?.onPassage?()
            return true
        }] : nil
        sought = nil
        if passageButton.configuration?.title != passage { passageButton.configuration?.title = passage }
        passageButton.accessibilityLabel = passageAccessibility
        passageButton.largeContentTitle = passage
        marquee.text = passage
        passageButton.isEnabled = enabled
        showOutput()

        playButton.isEnabled = enabled && (state.playing || state.canPlay)
        playButton.configuration?.image = UIImage(systemName: state.playing ? "pause.fill" : "play.fill")
        showsLoading(playButton, state.buffering)
        playButton.accessibilityLabel = state.toggleLabel
        playButton.largeContentTitle = playButton.accessibilityLabel
        back15Button.isEnabled = enabled && state.loaded
        forward15Button.isEnabled = enabled && state.loaded
        for (button, forward) in [(back15Button, false), (forward15Button, true)] {
            let skip = Self.skip(state, forward: forward)
            button.configuration?.image = Self.icon(skip.symbol)
            button.accessibilityLabel = skip.label
            button.largeContentTitle = skip.label
        }
        for tag in verseTags { tag.isHidden = !state.skipsByVerse }
        speedRate = state.rate
        let speed = Self.speedTitle(state.rate)
        if speedButton.configuration?.title != speed { speedButton.configuration?.title = speed }
        speedButton.isEnabled = enabled
        // "Velocidade, 1,25 vezes".
        speedButton.accessibilityValue = state.rateAccessibilityLabel
        speedButton.largeContentTitle = speed
        collapseButton.isEnabled = enabled
        cardCloseButton.isHidden = !PodcastPill.showsClose(state, picker: picker)
        passageAfterClose.isActive = !cardCloseButton.isHidden
        cardCloseButton.isEnabled = enabled
        cardCloseButton.accessibilityLabel = state.inPlan ? "Terminar" : "Fechar o leitor"
        cardCloseButton.largeContentTitle = cardCloseButton.accessibilityLabel
        showSleep(state.sleep, enabled: enabled, inPlan: state.inPlan)
        autoPill.isHidden = state.continuous == nil
        autoPill.isEnabled = enabled
        show(autoPill, on: state.continuous == true, title: "Auto")
        autoPill.accessibilityValue = state.continuous == true ? "ativada" : "desativada"
        syncPill.isHidden = state.sticky == nil
        syncPill.isEnabled = enabled
        show(syncPill, on: state.sticky == true, title: "Sincronizar")
        // Always a pair, so play stays in the middle: the episode's readings,
        // in a plan day or not. One with nowhere to go is disabled, not gone.
        previousButton.isEnabled = enabled && state.previousLabel != nil
        nextButton.isEnabled = enabled && state.nextLabel != nil
        for (button, label) in [(previousButton, state.previousLabel), (nextButton, state.nextLabel)] {
            button.accessibilityLabel = label ?? (button === previousButton ? "Anterior" : "Seguinte")
            button.largeContentTitle = button.accessibilityLabel
        }

        slider.isEnabled = enabled && state.loaded && state.length > 0
        slider.maximumValue = Float(max(state.length, 0))
        ticksView.set(state.ticks, length: state.length)
        // Room for the tick numbers under the header row (they touched «iPhone»); none without ticks.
        // Held while the next chapter loads, its ticks not known yet: the card mustn't shrink and grow back (owner).
        if let column {
            let kept = Self.keepsTickRoom(column.customSpacing(after: headerRow) > 0, loaded: state.loaded,
                                          ticks: !state.ticks.isEmpty, length: state.length)
            let tickRoom: CGFloat = kept ? 18 : 0
            if column.customSpacing(after: headerRow) != tickRoom { column.setCustomSpacing(tickRoom, after: headerRow) }
        }
        if !slider.isTracking {
            let now = CACurrentMediaTime()
            let part = previous.map { $0.caption == state.caption && $0.length == state.length } ?? false
            position = Self.resting(shown: part ? shownPosition(at: now) : nil, elapsed: state.elapsed,
                                    length: state.length)
            since = state.running ? now : nil
            showPosition(position)
        }
        tick(state.running)
    }

    /// Whether the scrubber keeps room for its ticks: as last loaded, while the next chapter loads.
    static func keepsTickRoom(_ kept: Bool, loaded: Bool, ticks: Bool, length: Double) -> Bool {
        loaded ? ticks && length > 0 : kept
    }

    /// Where to show the scrubber when a state arrives: the one shown, while
    /// it agrees with the whole seconds sent (running on between them, it is
    /// ahead by under a second), else what was sent.
    static func resting(shown: Double?, elapsed: Double, length: Double) -> Double {
        let value = shown.flatMap { $0 >= elapsed && $0 < elapsed + 1 ? $0 : nil } ?? elapsed
        return min(max(value, 0), max(length, 0))
    }

    /// The position `seconds` after `position` at `rate`, never past the end.
    static func advanced(_ position: Double, by seconds: Double, rate: Double, length: Double) -> Double {
        min(position + max(seconds, 0) * rate, max(length, position))
    }

    /// "3:07".
    static func clock(_ seconds: Double) -> String {
        let whole = Int(max(seconds, 0))
        return "\(whole / 60):" + String(format: "%02d", whole % 60)
    }

    private func shownPosition(at now: CFTimeInterval) -> Double {
        guard let since, let state else { return position }
        return Self.advanced(position, by: now - since, rate: state.rate, length: state.length)
    }

    private func showPosition(_ seconds: Double) {
        let length = state?.length ?? 0
        if !slider.isTracking { slider.value = Float(seconds) }
        elapsedLabel.text = Self.clock(seconds)
        // Rounded up, so the two add up to the length.
        remainingLabel.text = "−" + Self.clock((length - seconds).rounded(.up))
        slider.accessibilityValue = "\(Self.clock(seconds)) de \(Self.clock(length))"
    }

    /// The podcast gone: the scrubber stops running on.
    func stop() {
        tick(false)
    }

    /// While playing the scrubber runs on by itself between updates.
    private func tick(_ playing: Bool) {
        guard playing != (ticker != nil) else { return }
        ticker?.invalidate()
        ticker = nil
        guard playing else { return }
        let timer = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self, !self.slider.isTracking else { return }
            self.showPosition(self.shownPosition(at: CACurrentMediaTime()))
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil { tick(false) } else { tick(state?.running == true) }
    }

    /// Dragged, the times follow the thumb; set without a drag (VoiceOver's
    /// swipe up or down), it seeks at once, as no touch ends it.
    /// How long after a release the slider's own echoes still arrive (measured: about 0.2 s).
    static let releaseEcho = 0.5
    private var releasedAt = -releaseEcho

    private func scrubbed() {
        // Lifted, iOS goes on sending the finger's raw position: not asked for (owner: dragged to the end, it
        // sought to unknown places, into the next chapter's end). The thumb stays where it was let go.
        if !slider.isTracking, !dragging, CACurrentMediaTime() - releasedAt < Self.releaseEcho {
            slider.value = sought ?? Float(position)
            return
        }
        showPosition(Double(slider.value))
        if slider.isTracking || dragging {
            showVerse(Double(slider.value))
        } else {
            seek()
        }
    }

    /// The verse under the thumb, in the line under the title while the drag lasts; none with no timings.
    /// (A label floating over the scrubber came out a blank bar on iOS 26's glass: owner.)
    private func showVerse(_ seconds: Double) {
        guard let verse = Self.verse(at: seconds, in: state?.verses ?? []) else { return }
        context.text = "Versículo \(verse.verse)"
    }

    /// Let go on the start of the verse under the thumb, as the exact second means nothing in a chapter's text.
    private func released() {
        dragging = false
        releasedAt = CACurrentMediaTime()
        showOutput()
        if let verse = Self.verse(at: Double(slider.value), in: state?.verses ?? []) {
            slider.value = Float(verse.at)
            showPosition(verse.at)
        }
        seek()
    }

    @objc private func tappedTrack(_ tap: UITapGestureRecognizer) {
        guard slider.isEnabled, slider.maximumValue > slider.minimumValue else { return }
        let share = Self.trackShare(at: tap.location(in: slider).x,
                                    of: slider.trackRect(forBounds: slider.bounds))
        slider.value = slider.minimumValue + share * (slider.maximumValue - slider.minimumValue)
        seek()
    }

    /// How far along the track a tap at `x` is, from 0 to 1.
    static func trackShare(at x: CGFloat, of track: CGRect) -> Float {
        guard track.width > 0 else { return 0 }
        return Float(min(1, max(0, (x - track.minX) / track.width)))
    }

    /// Runs on from where it was let go, rather than springing back to the
    /// last state until the web's answer arrives.
    private func seek() {
        guard slider.value != sought else { return }
        sought = slider.value
        let seconds = Double(slider.value)
        position = seconds
        since = state?.playing == true ? CACurrentMediaTime() : nil
        showPosition(seconds)
        send?("podcast-seek", ["seconds": seconds])
    }

    /// "1×", "1,2×", "0,5×": the decimal comma, as the slider's steps are
    /// (owner) and the web's button says them.
    static func speedTitle(_ rate: Double) -> String {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "pt_PT")
        formatter.minimumFractionDigits = 0
        formatter.maximumFractionDigits = 2
        return (formatter.string(from: NSNumber(value: rate)) ?? "\(rate)") + "×"
    }

    /// What 🌙 says beside it: «12 min», «Fim» for an end; nothing when off. Short: «Parar em 15 min»
    /// squeezed the title to «Introdu…» (iPhone); the spoken label and the menu say what it does.
    static func sleepTitle(_ left: String?) -> String? {
        guard let left else { return nil }
        return left.hasPrefix("Fim") ? "Fim" : left
    }

    /// «Temporizador: parar em 12 min», «Temporizador: parar no fim do dia», or «Temporizador» when off.
    static func sleepAccessibilityLabel(_ left: String?) -> String {
        guard let left else { return "Temporizador" }
        return "Temporizador: " + (left.hasPrefix("Fim") ? "parar no \(left.lowercased())" : "parar em \(left)")
    }

    /// The menu's title while one is set: which end, or how long is left.
    static func sleepLeftTitle(_ left: String) -> String {
        left.hasPrefix("Fim") ? "Até ao \(left.lowercased())" : "Restam \(left)"
    }

    /// A plan day ends where its episode does («Fim do dia»), not at a chapter (the web's menu too).
    static func sleepLengths(inPlan: Bool) -> [(String, Int)] {
        let minutes = [("15 minutos", 15), ("30 minutos", 30), ("45 minutos", 45), ("60 minutos", 60)]
        return minutes + [inPlan ? ("Fim do dia", -2) : ("Fim do capítulo", -1)]
    }

    /// 🌙 as a native menu: the lengths, and while one is set what is left and «Desligar».
    private func showSleep(_ left: String?, enabled: Bool, inPlan: Bool) {
        var config = sleepButton.configuration
        config?.image = Self.icon(left == nil ? "moon" : "moon.fill")
        config?.title = Self.sleepTitle(left)
        config?.titleTextAttributesTransformer = Self.sleepText
        sleepButton.configuration = config
        sleepButton.isEnabled = enabled
        sleepButton.accessibilityLabel = Self.sleepAccessibilityLabel(left)
        sleepButton.largeContentTitle = sleepButton.accessibilityLabel
        var children: [UIMenuElement] = Self.sleepLengths(inPlan: inPlan).map { title, minutes in
            UIAction(title: title) { [weak self] _ in
                tapFeels()
                self?.send?("podcast-sleep", ["minutes": minutes])
            }
        }
        var title = ""
        if let left {
            title = Self.sleepLeftTitle(left)
            children.append(UIMenu(options: .displayInline, children: [
                UIAction(title: "Desligar") { [weak self] _ in
                    tapFeels()
                    self?.send?("podcast-sleep", ["minutes": 0])
                },
            ]))
        }
        sleepButton.menu = UIMenu(title: title, children: children)
    }

    /// ⟲ ⟳: what they say and send comes from the state at the tap (see `skip`).
    private func skipButton(forward: Bool) -> UIButton {
        let first = Self.skip(nil, forward: forward)
        let skip = button(first.symbol, first.label, first.action, first.extra) { [weak self] in
            let now = Self.skip(self?.state, forward: forward)
            return (now.action, now.extra)
        }
        let tag = verseTags[forward ? 1 : 0]
        tag.translatesAutoresizingMaskIntoConstraints = false
        skip.addSubview(tag)
        NSLayoutConstraint.activate([
            tag.centerXAnchor.constraint(equalTo: skip.centerXAnchor),
            // The digits sit a little under the arrow's centre.
            tag.centerYAnchor.constraint(equalTo: skip.centerYAnchor, constant: 0.5),
        ])
        return skip
    }

    private func button(_ symbol: String, _ label: String, _ action: String,
                        _ extra: [String: Any] = [:], target: (() -> (String, [String: Any]))? = nil) -> UIButton {
        var config = UIButton.Configuration.plain()
        config.image = Self.icon(symbol)
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)
        config.baseForegroundColor = .label
        config.contentInsets = .zero
        let button = UIButton(configuration: config)
        button.accessibilityLabel = label
        button.largeContentTitle = label
        button.showsLargeContentViewer = true
        showsPress(button)
        button.addAction(UIAction { [weak self] _ in
            tapFeels()
            let (id, payload) = target?() ?? (action, extra)
            self?.send?(id, payload)
        }, for: .primaryActionTriggered)
        return button
    }

    /// Filled in the text colour, inverted, as the app's main buttons are;
    /// plain fill rather than glass, already on the card's glass.
    private func playToggle() -> UIButton {
        var config = UIButton.Configuration.filled()
        config.image = UIImage(systemName: "play.fill")
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 22, weight: .semibold)
        config.baseBackgroundColor = ChromeViewController.selectionFill
        config.baseForegroundColor = ChromeViewController.onSelection
        config.cornerStyle = .capsule
        config.contentInsets = .zero
        let button = UIButton(configuration: config)
        button.accessibilityLabel = "Ouvir o +365"
        button.largeContentTitle = button.accessibilityLabel
        button.showsLargeContentViewer = true
        button.addAction(UIAction { [weak self] _ in
            tapFeels()
            self?.send?("podcast-toggle", [:])
        }, for: .primaryActionTriggered)
        return button
    }
}

/// Where the audio is going: the current route's name and glyph, for the
/// card's output pill and the tucked pill's tail.
/// Containers that pass touches to chips whose 44 pt area reaches past them.
final class ReachingStack: UIStackView {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        bounds.insetBy(dx: -6, dy: -8).contains(point)
    }
}
final class ReachingView: UIView {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        bounds.insetBy(dx: -6, dy: -8).contains(point)
    }
}

/// A small chip with a 44 pt touch area (HIG): the look stays, the hit rect grows.
final class PillButton: UIButton {
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        let dx = max(44 - bounds.width, 0) / 2, dy = max(44 - bounds.height, 0) / 2
        return bounds.insetBy(dx: -dx, dy: -dy).contains(point)
    }
}

enum AudioRoute {
    private static var output: AVAudioSessionPortDescription? {
        AVAudioSession.sharedInstance().currentRoute.outputs.first
    }

    /// «iPhone» for its own speaker or receiver, else the port's name (AirPods, HomePod, CarPlay…).
    static var name: String { external ?? UIDevice.current.model }

    /// The port's name, nil for the iPhone's own speaker or receiver.
    static var external: String? {
        guard let port = output, ![.builtInSpeaker, .builtInReceiver].contains(port.portType),
              !port.portName.isEmpty else { return nil }
        return port.portName
    }

    static var symbol: String {
        guard let port = output else { return "airplayaudio" }
        switch port.portType {
        case .carAudio: return "carplay"
        case .headphones: return "headphones"
        case .bluetoothA2DP, .bluetoothLE, .bluetoothHFP:
            return port.portName.localizedCaseInsensitiveContains("airpods") ? "airpods" : "headphones"
        default: return "airplayaudio"
        }
    }

    /// `handler` runs on the main queue at each route change; keep the token, drop it in deinit.
    static func observe(_ handler: @escaping () -> Void) -> NSObjectProtocol {
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil,
                                               queue: .main) { _ in handler() }
    }
}

/// The +365 card tucked by ⌄, in the toolbar's place: [passage]
/// (one tap zone that brings the card back), ▶/⏸, ✕, and a thin bar of how
/// far along it is.
final class PodcastPill: UIView {
    var send: ((String, [String: Any]) -> Void)?

    private let background: UIVisualEffectView
    private let title = UILabel()
    private let progress = UIProgressView(progressViewStyle: .bar)
    private var state: PodcastState?
    private var passageAccessibility = ""
    /// False on the +365 page: its line is plain text, no passage to pick.
    private(set) var picker = true
    private var inSheet = false
    private var routeObserver: NSObjectProtocol?
    /// The whole leading part: passage and device.
    lazy var tapZone: UIButton = {
        let zone = button(nil, "Mostrar o leitor", "podcast-expand")
        zone.contentHorizontalAlignment = .leading
        // Title 3's size (owner: 15 and then 17 pt were too small).
        title.font = limitedFont(.systemFont(ofSize: 20, weight: .medium), .title3, limit: 26 / 20)
        title.lineBreakMode = .byTruncatingTail
        // The whole title wins over a truncated one: it shrinks a little before it is cut (the folded Duo's mini).
        title.adjustsFontSizeToFitWidth = true
        title.minimumScaleFactor = 0.75
        title.translatesAutoresizingMaskIntoConstraints = false
        title.isUserInteractionEnabled = false
        zone.addSubview(title)
        NSLayoutConstraint.activate([
            title.leadingAnchor.constraint(equalTo: zone.leadingAnchor, constant: 14),
            title.trailingAnchor.constraint(equalTo: zone.trailingAnchor, constant: -4),
            title.centerYAnchor.constraint(equalTo: zone.centerYAnchor),
        ])
        return zone
    }()
    private lazy var playButton = button("play.fill", "Ouvir o +365", "podcast-toggle")
    /// ✕ ends the player, here now that the card has none: «Terminar» in a plan day.
    private lazy var closeButton = button("xmark", "Fechar o leitor", "podcast-close")
    /// The card's ⏮ ⏭, in the row while it is the sheet's mini.
    lazy var previousButton = button("backward.end.fill", "Anterior", "podcast-previous")
    lazy var nextButton = button("forward.end.fill", "Seguinte", "podcast-next")
    var progressView: UIProgressView { progress }
    /// Each button's width, roomy and compact: the floating mini on a short screen leaves the title the room.
    private var buttonWidths: [(button: UIButton, constraint: NSLayoutConstraint, roomy: CGFloat, compact: CGFloat)] = []

    func setCompact(_ compact: Bool) {
        for width in buttonWidths { width.constraint.constant = compact ? width.compact : width.roomy }
    }

    private var row = UIStackView()
    private var wholeHeight: [NSLayoutConstraint] = []
    private var stripFit: [NSLayoutConstraint] = []
    private var stripHeights: [NSLayoutConstraint] = []
    private var strip = false
    private var grabbers: [UIButton] = []

    /// Beside the Dynamic Island the glass stops short of the edge, so it is round on that side too.
    private var flush = true
    func setFlush(_ value: Bool) {
        guard value != flush else { return }
        flush = value
        background.layer.maskedCorners = PodcastControl.corners(sideways: strip, flush: flush)
        setNeedsLayout()
    }

    /// On the right of a screen wider than tall the mini is Android's strip: ⏮ ▶/⏸ ⏭ top to bottom, icons only
    /// (the title's zone is gone; the grabber on top, a tap or a drag up, shows the card).
    func setStrip(_ on: Bool) {
        guard on != strip else { return }
        strip = on
        row.axis = on ? .vertical : .horizontal
        row.spacing = on ? 2 : 4
        tapZone.isHidden = on
        // The strip has no progress line (owner): the card has the scrubber.
        progress.isHidden = on
        grabbers.first?.isHidden = on
        grabbers.last?.isHidden = !on
        background.layer.maskedCorners = PodcastControl.corners(sideways: on, flush: flush)
        if #available(iOS 26.0, *), !on { background.cornerConfiguration = .capsule() }
        stripFit.first?.constant = on ? 12 : 26
        NSLayoutConstraint.deactivate(on ? wholeHeight : stripFit + stripHeights)
        NSLayoutConstraint.activate(on ? stripFit + stripHeights : wholeHeight)
        setNeedsLayout()
    }

    private var rowTrailing: NSLayoutConstraint!
    /// As the card's: the safe area's width on a phone's right edge, padded inside the strip.
    func setSideInset(_ inset: CGFloat) { rowTrailing?.constant = -(4 + inset) }

    init() {
        if #available(iOS 26.0, *) {
            background = UIVisualEffectView(effect: UIGlassEffect())
        } else {
            background = UIVisualEffectView(effect: UIBlurEffect(style: .systemThickMaterial))
        }
        super.init(frame: .zero)
        background.clipsToBounds = true
        background.translatesAutoresizingMaskIntoConstraints = false
        addSubview(background)
        background.addInteraction(UILargeContentViewerInteraction())

        // No dividers (Liquid Glass groups by space): wide targets keep the
        // zone, ▶ and ✕ apart (owner: mistaps).
        // The row's order, the owner's to set: [passage] ⏮ ⏯ ⏭ ✕.
        row = UIStackView(arrangedSubviews: [tapZone, previousButton, playButton, nextButton, closeButton])
        rowTrailing = row.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -4)
        row.alignment = .center
        row.spacing = 4
        row.translatesAutoresizingMaskIntoConstraints = false
        progress.translatesAutoresizingMaskIntoConstraints = false
        progress.progressTintColor = .label
        // Its track shown (a filled stretch alone read as the passage underlined).
        progress.trackTintColor = .quaternaryLabel
        progress.isAccessibilityElement = false
        background.contentView.addSubview(row)
        background.contentView.addSubview(progress)
        NSLayoutConstraint.activate([
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            row.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 4),
            rowTrailing,
            row.centerYAnchor.constraint(equalTo: background.contentView.centerYAnchor),
            // Inside the capsule's curve: at its very bottom edge it poked out under the glass.
            progress.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 20),
            progress.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -20),
            progress.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -4),
            progress.heightAnchor.constraint(equalToConstant: 2),
        ])
        for button in [playButton, closeButton] {
            let width = button.widthAnchor.constraint(equalToConstant: 52)
            width.isActive = true
            buttonWidths.append((button, width, 52, 44))
        }
        for button in [previousButton, nextButton] {
            let width = button.widthAnchor.constraint(equalToConstant: 44)
            width.isActive = true
            buttonWidths.append((button, width, 44, 36))
            button.isHidden = true
        }
        for button in [tapZone, playButton, closeButton, previousButton, nextButton] {
            // The pill's whole height, not a 44 pt square in it.
            let height = button.heightAnchor.constraint(equalTo: background.contentView.heightAnchor)
            height.isActive = true
            wholeHeight.append(height)
        }
        // Sideways (the strip): the buttons set the height, under the grabber and above the progress line.
        stripFit = [row.topAnchor.constraint(equalTo: background.contentView.topAnchor, constant: 26),
                    row.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -12)]
        stripHeights = [previousButton, nextButton].map { $0.heightAnchor.constraint(equalToConstant: 44) }
            + [playButton.heightAnchor.constraint(equalToConstant: 52)]

        routeObserver = AudioRoute.observe { [weak self] in self?.showDevice() }
    }

    deinit { routeObserver.map(NotificationCenter.default.removeObserver) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let radius = min(bounds.width, bounds.height) / 2
        background.layer.cornerRadius = radius
        if #available(iOS 26.0, *), strip {
            background.cornerConfiguration = flush ? .uniformEdges(leftRadius: .fixed(radius), rightRadius: .fixed(0))
                : .uniformCorners(radius: .fixed(radius))
        }
    }

    /// In the player's sheet, which has its own background.
    /// In the player's sheet, which has its own background and is opened by
    /// its grabber: the passage picks the book and chapter, as the toolbar's
    /// does (owner). Floating (iOS 15), it still opens the card.
    func dropsGlass() {
        background.effect = nil
        tapZone.enumerateEventHandlers { action, _, event, _ in
            if let action { self.tapZone.removeAction(action, for: event) }
        }
        tapZone.addAction(UIAction { [weak self] _ in
            guard self?.picker == true else { return }
            self?.send?("passage", [:])
        }, for: .primaryActionTriggered)
        inSheet = true
        tapZone.accessibilityLabel = "Escolher livro e capítulo"
    }

    /// The mini floating in the chrome's view: its grabber on top, and a drag up shows the card, as the sheet's.
    func floatsLikeTheSheet() {
        let grabber = Grabber.make { [weak self] in self?.send?("podcast-expand", [:]) }
        grabber.accessibilityLabel = "Mostrar o leitor"
        let side = Grabber.make(vertical: true) { [weak self] in self?.send?("podcast-expand", [:]) }
        side.accessibilityLabel = "Mostrar o leitor"
        side.isHidden = true
        grabbers = [grabber, side]
        background.contentView.addSubview(grabber)
        background.contentView.addSubview(side)
        NSLayoutConstraint.activate([
            grabber.topAnchor.constraint(equalTo: background.contentView.topAnchor, constant: 2),
            grabber.centerXAnchor.constraint(equalTo: background.contentView.centerXAnchor),
            side.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor),
            side.centerYAnchor.constraint(equalTo: background.contentView.centerYAnchor),
        ])
        // Sideways the strip opens by a drag to the left.
        Grabber.addDrag(to: self, down: false, horizontal: { [weak self] in self?.strip ?? false }) { [weak self] in
            self?.send?("podcast-expand", [:])
        }
    }

    /// The passage alone shows (owner); VoiceOver still hears where the sound goes.
    private func showDevice() {
        let value = picker || !inSheet ? "\(passageAccessibility), \(AudioRoute.name)" : AudioRoute.name
        tapZone.accessibilityValue = state?.sleep.map { "\(value). \(PodcastControl.sleepAccessibilityLabel($0))" } ?? value
    }

    /// The mini's line: the book and chapter open, a +365 day's too, not «+365 · Dia 2 · …» (owner, Dec 8).
    /// On the page `passage` is already the page's title, what is being heard.
    static func miniLine(_ state: PodcastState, passage: String, page: Bool = false) -> String {
        passage
    }

    /// ✕ (in the card) only where no 🎧 closes the player: the +365 page (`picker` false) and a plan day, where
    /// it ends the day. A chapter's own player is closed by its 🎧 in the bar (owner).
    static func showsClose(_ state: PodcastState, picker: Bool) -> Bool {
        state.canClose && (!picker || state.inPlan)
    }

    /// `skips`: ⏮ ⏭ in the row (the sheet's mini); the floating pill on iOS 15 leaves them to the card.
    func configure(_ state: PodcastState, passage text: String, passageAccessibility: String, enabled: Bool,
                   skips: Bool = false, picker: Bool = true) {
        self.state = state
        self.picker = picker
        // Floating, the title expands the card on the +365 page too; only in the sheet (its grabber opens the
        // card) is the page's title plain text.
        let tappable = picker || !inSheet
        tapZone.isUserInteractionEnabled = tappable
        tapZone.accessibilityTraits = tappable ? .button : .staticText
        // The mini's title expands the card: the picker has an action of its own, as on the card's title.
        tapZone.accessibilityCustomActions = picker ? [UIAccessibilityCustomAction(name: "Escolher livro e capítulo") { [weak self] _ in
            self?.send?("passage", [:])
            return true
        }] : nil
        // As the card's transport: a pair, one with nowhere to go disabled, not gone.
        for (button, label, fallback) in [(previousButton, state.previousLabel, "Anterior"),
                                          (nextButton, state.nextLabel, "Seguinte")] {
            button.isHidden = !skips
            button.isEnabled = enabled && label != nil
            button.accessibilityLabel = label ?? fallback
            button.largeContentTitle = button.accessibilityLabel
        }
        let line = Self.miniLine(state, passage: text, page: !picker)
        title.text = line
        self.passageAccessibility = passageAccessibility
        showDevice()
        tapZone.largeContentTitle = line
        tapZone.accessibilityLabel = tappable ? (inSheet ? "Escolher livro e capítulo" : "Mostrar o leitor") : line
        tapZone.isEnabled = enabled
        playButton.isEnabled = enabled && (state.playing || state.canPlay)
        playButton.configuration?.image = UIImage(systemName: state.playing ? "pause.fill" : "play.fill")
        showsLoading(playButton, state.buffering)
        playButton.accessibilityLabel = state.toggleLabel
        playButton.largeContentTitle = playButton.accessibilityLabel
        // No ✕ in the mini (owner): the 🎧 closes a chapter's player; elsewhere the card has it.
        closeButton.isHidden = true
        closeButton.isEnabled = enabled
        closeButton.accessibilityLabel = state.inPlan ? "Terminar" : "Fechar o leitor"
        closeButton.largeContentTitle = closeButton.accessibilityLabel
        progress.progress = state.length > 0 ? Float(min(1, max(0, state.elapsed / state.length))) : 0
    }

    private func button(_ symbol: String?, _ label: String, _ action: String) -> UIButton {
        var config = UIButton.Configuration.plain()
        config.image = symbol.flatMap { UIImage(systemName: $0) }
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
        config.baseForegroundColor = .label
        config.contentInsets = .zero
        // Pressed, the system's own dim (owner: the card's grey box looked wrong here),
        // and a light tap under the finger for ⏮ ⏯ ⏭ ✕ (owner: no haptics).
        let button = UIButton(configuration: config)
        button.accessibilityLabel = label
        button.largeContentTitle = label
        button.showsLargeContentViewer = true
        button.addAction(UIAction { [weak self] _ in
            if symbol != nil { tapFeels() }
            self?.send?(action, [:])
        }, for: .primaryActionTriggered)
        return button
    }
}

/// The +365 speed: the usual ones a tap each, and a slider from ½× to 2× 0,05
/// at a time for the rest (owner: one button that cycled the speeds
/// was hard to land on).
final class SpeedPicker: UIViewController, UIPopoverPresentationControllerDelegate {
    static let range: ClosedRange<Double> = 0.5...2
    /// The speeds offered a tap each, as the web's (SPEED_PRESETS).
    static let presets: [Double] = [0.8, 1, 1.2, 1.5, 2]
    private let choose: (Double) -> Void
    /// «Saltar»: how ⟲ ⟳ skip, "time" or "verse"; nil leaves the row out (the +365 page has no verses).
    private let skipBy: String?
    private let chooseSkip: ((String) -> Void)?
    private var rate: Double
    private let slider = UISlider()
    private let column = UIStackView()

    /// As tall as what it holds: it had a band of nothing below (owner).
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let height = (column.frame.maxY + 14).rounded()
        if column.frame.height > 0, abs(preferredContentSize.height - height) > 1 {
            preferredContentSize = CGSize(width: preferredContentSize.width, height: height)
        }
    }
    private let value = UILabel()
    private lazy var presetButtons: [UIButton] = Self.presets.map { preset in
        var config = UIButton.Configuration.gray()
        config.cornerStyle = .capsule
        config.title = PodcastControl.speedTitle(preset)
        config.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4)
        let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
            self?.set(preset, send: true)
        })
        button.accessibilityLabel = PodcastControl.speedTitle(preset)
        return button
    }

    init(rate: Double, skipBy: String? = nil, chooseSkip: ((String) -> Void)? = nil,
         choose: @escaping (Double) -> Void) {
        self.rate = rate
        self.skipBy = skipBy
        self.chooseSkip = chooseSkip
        self.choose = choose
        super.init(nibName: nil, bundle: nil)
        preferredContentSize = CGSize(width: 320, height: 140)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// Anchored to `source`, a popover on the iPhone too (owner: as the output's picker, the
    /// system's popover on its button); with no button to point at (the +365 page's, drawn by
    /// the web), a sheet grown out of `rect` on the iPhone and a popover on the iPad.
    static func make(rate: Double, from source: UIView, rect: CGRect? = nil, popover: Bool,
                     skipBy: String? = nil, chooseSkip: ((String) -> Void)? = nil,
                     choose: @escaping (Double) -> Void) -> SpeedPicker {
        let picker = SpeedPicker(rate: rate, skipBy: skipBy, chooseSkip: chooseSkip, choose: choose)
        picker.staysPopover = popover
        picker.modalPresentationStyle = .popover
        guard let controller = picker.popoverPresentationController else { return picker }
        controller.sourceView = source
        controller.sourceRect = rect ?? source.bounds
        if popover {
            controller.delegate = picker
            controller.permittedArrowDirections = [.down, .up]
        } else {
            let sheet = controller.adaptiveSheetPresentationController
            if #available(iOS 16.0, *) {
                sheet.detents = [.custom { [weak picker] _ in picker?.sheetHeight ?? 220 }]
            } else {
                sheet.detents = [.medium()]
            }
            sheet.prefersGrabberVisible = true
        }
        return picker
    }

    static func present(rate: Double, from source: UIView, rect: CGRect? = nil, popover: Bool,
                        on host: UIViewController, skipBy: String? = nil, chooseSkip: ((String) -> Void)? = nil,
                        choose: @escaping (Double) -> Void) {
        host.present(make(rate: rate, from: source, rect: rect, popover: popover, skipBy: skipBy,
                          chooseSkip: chooseSkip, choose: choose), animated: true)
    }

    /// A popover even in a compact width.
    private var staysPopover = false

    func adaptivePresentationStyle(for controller: UIPresentationController,
                                   traitCollection: UITraitCollection) -> UIModalPresentationStyle {
        staysPopover ? .none : controller.presentationStyle
    }

    /// What the sheet needs: its content and the space below it.
    var sheetHeight: CGFloat {
        view.layoutIfNeeded()
        return column.frame.maxY + 24
    }

    /// The «Saltar» segments, and what each sends as podcast-skip-by.
    static let skipTitles = ["15 s", "Versículo"]
    static let skipChoices = ["time", "verse"]

    /// On the slider's 0,05 steps (owner), within its ends.
    static func snap(_ rate: Double) -> Double {
        min(range.upperBound, max(range.lowerBound, (rate * 20).rounded() / 20))
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let title = UILabel()
        title.text = "Velocidade"
        title.font = .preferredFont(forTextStyle: .subheadline)
        value.font = .monospacedDigitSystemFont(ofSize: 20, weight: .semibold)
        value.textAlignment = .right
        let head = UIStackView(arrangedSubviews: [title, value])
        slider.minimumValue = Float(Self.range.lowerBound)
        slider.maximumValue = Float(Self.range.upperBound)
        slider.accessibilityLabel = "Velocidade"
        slider.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            // Not dragged (VoiceOver's swipe up or down): sent at once.
            self.set(Self.snap(Double(self.slider.value)), send: !self.slider.isTracking)
        }, for: .valueChanged)
        // Sent once let go: not a speed change per step dragged past.
        for event: UIControl.Event in [.touchUpInside, .touchUpOutside, .touchCancel] {
            slider.addAction(UIAction { [weak self] _ in self.map { $0.choose($0.rate) } }, for: event)
        }
        let low = UILabel(), high = UILabel()
        low.text = PodcastControl.speedTitle(Self.range.lowerBound)
        high.text = PodcastControl.speedTitle(Self.range.upperBound)
        for label in [low, high] {
            label.font = .preferredFont(forTextStyle: .caption2)
            label.textColor = .secondaryLabel
            label.isAccessibilityElement = false
        }
        high.textAlignment = .right
        let ends = UIStackView(arrangedSubviews: [low, high])
        ends.distribution = .fillEqually
        let presets = UIStackView(arrangedSubviews: presetButtons)
        presets.distribution = .fillEqually
        presets.spacing = 6
        [head, presets, slider, ends].forEach(column.addArrangedSubview)
        column.axis = .vertical
        column.spacing = 6
        column.setCustomSpacing(0, after: slider)
        if let skipBy {
            let title = UILabel()
            title.text = "Saltar"
            title.font = .preferredFont(forTextStyle: .subheadline)
            let segments = UISegmentedControl(items: Self.skipTitles)
            segments.selectedSegmentIndex = Self.skipChoices.firstIndex(of: skipBy) ?? 0
            segments.accessibilityLabel = "Saltar"
            segments.addAction(UIAction { [weak self, weak segments] _ in
                guard let self, let segments else { return }
                self.chooseSkip?(Self.skipChoices[segments.selectedSegmentIndex])
            }, for: .valueChanged)
            let row = UIStackView(arrangedSubviews: [title, segments])
            row.spacing = 12
            row.alignment = .center
            column.addArrangedSubview(row)
            column.setCustomSpacing(14, after: ends)
        }
        column.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(column)
        NSLayoutConstraint.activate([
            column.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            column.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            // Under a sheet's grabber; a popover has none.
            column.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: staysPopover ? 16 : 28),
        ])
        set(rate, send: false)
    }

    private func set(_ next: Double, send: Bool) {
        rate = Self.snap(next)
        slider.value = Float(rate)
        value.text = PodcastControl.speedTitle(rate)
        slider.accessibilityValue = value.text
        // The preset playing, filled: the others grey.
        for (preset, button) in zip(Self.presets, presetButtons) {
            let on = abs(preset - rate) < 0.001
            button.configuration?.baseBackgroundColor = on ? .label : .tertiarySystemFill
            // The number in full contrast: the gray style dimmed it on the fill (owner).
            // The label's inverse: .systemBackground came out mid grey in the popover.
            let inverse = UIColor { $0.userInterfaceStyle == .dark ? .black : .white }
            let color: UIColor = on ? inverse : .label
            button.configuration?.baseForegroundColor = color
            button.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
                var attributes = attributes
                attributes.foregroundColor = color
                attributes.font = UIFont.monospacedDigitSystemFont(ofSize: 17, weight: on ? .semibold : .regular)
                return attributes
            }
            button.accessibilityTraits = on ? [.button, .selected] : .button
        }
        if send { choose(rate) }
    }
}

/// The +365 player as a system sheet (iOS 16+): the pill's row at the "mini"
/// detent, the card at "card", the system grabber between them. Not modal:
/// the text under it stays live at both. A drag down at mini doesn't close it,
/// only ✕ does. The card and pill are the chrome's own, moved in here.
final class PlayerSheetController: UIViewController, UISheetPresentationControllerDelegate {
    static let miniHeight: CGFloat = 60
    /// Room for the system grabber above the content.
    static let grabberRoom: CGFloat = 10
    let card: PodcastControl
    let pill: PodcastPill
    /// A drag settled on the other detent: podcast-collapse or podcast-expand.
    var send: ((String, [String: Any]) -> Void)?
    /// The settled height changed: the reader's bottom inset follows.
    var onSettled: (() -> Void)?
    private(set) var measuredCard: CGFloat = 0

    init(card: PodcastControl, pill: PodcastPill) {
        self.card = card
        self.pill = pill
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .pageSheet
        isModalInPresentation = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    @available(iOS 16.0, *)
    static let mini = UISheetPresentationController.Detent.Identifier("mini")
    @available(iOS 16.0, *)
    static let cardDetent = UISheetPresentationController.Detent.Identifier("card")

    override func viewDidLoad() {
        super.viewDidLoad()
        for content in [card, pill] as [UIView] {
            content.removeFromSuperview()
            content.translatesAutoresizingMaskIntoConstraints = false
            content.isHidden = false
            content.alpha = 1
            view.addSubview(content)
        }
        card.dropsGlass()
        pill.dropsGlass()
        let guide = view.safeAreaLayoutGuide
        sides = [
            (card.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 4),
             card.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -4), 4),
            (pill.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 8),
             pill.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -8), 8),
        ]
        NSLayoutConstraint.activate(sides.flatMap { [$0.leading, $0.trailing] } + [
            card.topAnchor.constraint(equalTo: view.topAnchor, constant: Self.grabberRoom),
            pill.topAnchor.constraint(equalTo: view.topAnchor, constant: Self.grabberRoom),
            pill.heightAnchor.constraint(equalToConstant: Self.miniHeight - Self.grabberRoom),
        ])
    }

    /// The chrome's room, for the card's rows: shorter screens get the tighter card.
    func fit(to container: CGSize) {
        card.setCompact(PodcastControl.isCompact(height: container.height))
    }

    /// UIKit makes a new sheet controller for each presentation: set up before every present.
    func prepare(collapsed: Bool) {
        guard #available(iOS 16.0, *), let sheet = sheetPresentationController else { return }
        sheet.delegate = self
        sheet.detents = [
            .custom(identifier: Self.mini) { _ in Self.miniHeight },
            .custom(identifier: Self.cardDetent) { [weak self] _ in self?.cardHeight ?? 300 },
        ]
        sheet.largestUndimmedDetentIdentifier = Self.cardDetent
        sheet.prefersGrabberVisible = true
        sheet.prefersEdgeAttachedInCompactHeight = true
        sheet.selectedDetentIdentifier = collapsed ? Self.mini : Self.cardDetent
    }

    /// The card's own height and the grabber's room.
    var cardHeight: CGFloat {
        let width = max(view.bounds.width - view.safeAreaInsets.left - view.safeAreaInsets.right - 8, 300)
        let size = card.systemLayoutSizeFitting(CGSize(width: width, height: UIView.layoutFittingCompressedSize.height),
                                                withHorizontalFittingPriority: .required,
                                                verticalFittingPriority: .fittingSizeLevel)
        return (size.height + Self.grabberRoom).rounded(.up)
    }

    /// The web's `collapsed`, shown: animated once on screen.
    func show(collapsed: Bool, animated: Bool) {
        guard #available(iOS 16.0, *), let sheet = sheetPresentationController else { return }
        let id = collapsed ? Self.mini : Self.cardDetent
        // Not under the reader's finger: the drag's end reports where it settled.
        guard sheet.selectedDetentIdentifier != id, !isDragged else { return }
        if animated { sheet.animateChanges { sheet.selectedDetentIdentifier = id } } else { sheet.selectedDetentIdentifier = id }
        crossfade()
        onSettled?()
    }

    /// The card's height may change with what it holds (a plan day's two lines, the text size).
    func remeasure() {
        guard #available(iOS 16.0, *), isViewLoaded else { return }
        let height = cardHeight
        guard abs(height - measuredCard) > 0.5 else { return }
        measuredCard = height
        sheetPresentationController?.animateChanges { sheetPresentationController?.invalidateDetents() }
        onSettled?()
    }

    /// The card's and the pill's side constraints and their margins.
    private var sides: [(leading: NSLayoutConstraint, trailing: NSLayoutConstraint, margin: CGFloat)] = []

    /// The extra margins that centre the content on the screen, not on the safe area: the open Duo's status
    /// column on one side leaves the safe area off the text's centre, which the page keeps to the screen's.
    static func centring(left: CGFloat, right: CGFloat) -> (leading: CGFloat, trailing: CGFloat) {
        (max(0, right - left), max(0, left - right))
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let extra = Self.centring(left: view.safeAreaInsets.left, right: view.safeAreaInsets.right)
        for side in sides {
            side.leading.constant = side.margin + extra.leading
            side.trailing.constant = -(side.margin + extra.trailing)
        }
        crossfade()
    }

    /// The reader is dragging the sheet (its own pan, on the view UIKit wraps it in).
    var isDragged: Bool {
        presentationController?.presentedView?.gestureRecognizers?
            .contains { $0.state == .began || $0.state == .changed } ?? false
    }

    /// Between the detents, as the sheet is dragged: the pill fades into the card.
    private func crossfade() {
        let card = max(measuredCard, cardHeight)
        let height = view.bounds.height - view.safeAreaInsets.bottom
        let share = min(1, max(0, (height - Self.miniHeight) / max(card - Self.miniHeight, 1)))
        // One at a time, not both half there: the pill out in the first half, the card in the second.
        self.card.alpha = max(0, share * 2 - 1)
        pill.alpha = max(0, 1 - share * 2)
        self.card.isUserInteractionEnabled = share > 0.5
        pill.isUserInteractionEnabled = share <= 0.5
        self.card.accessibilityElementsHidden = share <= 0.5
        pill.accessibilityElementsHidden = share > 0.5
    }

    func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
        guard #available(iOS 16.0, *) else { return }
        send?(sheet.selectedDetentIdentifier == Self.mini ? "podcast-collapse" : "podcast-expand", [:])
        crossfade()
        onSettled?()
    }

    /// Only ✕ closes it.
    func presentationControllerShouldDismiss(_ presentationController: UIPresentationController) -> Bool { false }
}

/// The chapter's section ticks above a scrubber's track, each with its verse number:
/// a view inside the slider, below its thumb, decorative and out of the touches' way.
final class ScrubberTicks: UIView {
    weak var slider: UISlider?
    private let marks = CAShapeLayer()
    private var ticks: [PodcastVerse] = []
    private var length = 0.0
    private var labels: [UILabel] = []
    static let tickSize = CGSize(width: 1, height: 6)
    static let gap: CGFloat = 4

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        accessibilityElementsHidden = true
        accessibilityIdentifier = "scrubber-ticks"
        marks.fillColor = UIColor.tertiaryLabel.cgColor
        layer.addSublayer(marks)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func set(_ ticks: [PodcastVerse], length: Double) {
        guard ticks != self.ticks || length != self.length else { return }
        self.ticks = ticks
        self.length = length
        labels.forEach { $0.removeFromSuperview() }
        labels = ticks.map { tick in
            let label = UILabel()
            label.text = "\(tick.verse)"
            label.font = .monospacedDigitSystemFont(ofSize: 10, weight: .regular)
            label.textColor = .tertiaryLabel
            label.isAccessibilityElement = false
            label.sizeToFit()
            addSubview(label)
            return label
        }
        setNeedsLayout()
    }

    /// Each tick's x along `minX...maxX` (where the thumb's centre runs) at `at / length`,
    /// and whether its number shows: not when it would be closer than its width + `gap`
    /// to the last number shown. Ticks past the length are dropped.
    static func layout(_ ticks: [PodcastVerse], length: Double, minX: CGFloat, maxX: CGFloat,
                       width: (PodcastVerse) -> CGFloat) -> [(tick: PodcastVerse, x: CGFloat, number: Bool)] {
        guard length > 0 else { return [] }
        var shownRight = -CGFloat.infinity
        return ticks.filter { $0.at >= 0 && $0.at <= length }.map { tick in
            let x = minX + CGFloat(tick.at / length) * (maxX - minX)
            let w = width(tick)
            let number = x - w / 2 >= shownRight + gap
            if number { shownRight = x + w / 2 }
            return (tick, x, number)
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard let slider else { return }
        let track = slider.trackRect(forBounds: slider.bounds)
        let thumb = { (value: Float) in
            let rect = slider.thumbRect(forBounds: slider.bounds, trackRect: track, value: value)
            return rect.midX
        }
        let placed = Self.layout(ticks, length: length, minX: thumb(slider.minimumValue),
                                 maxX: thumb(slider.maximumValue)) { tick in
            self.labels[self.ticks.firstIndex(of: tick) ?? 0].bounds.width
        }
        let path = UIBezierPath()
        let top = track.midY - 3 - Self.tickSize.height
        labels.forEach { $0.isHidden = true }
        for (tick, x, number) in placed {
            path.append(UIBezierPath(rect: CGRect(x: x - Self.tickSize.width / 2, y: top,
                                                  width: Self.tickSize.width, height: Self.tickSize.height)))
            guard number, let index = ticks.firstIndex(of: tick) else { continue }
            let label = labels[index]
            label.center = CGPoint(x: x, y: top - label.bounds.height / 2)
            label.isHidden = false
        }
        marks.path = path.cgPath
    }
}


/// The big player's title as a line that scrolls when it doesn't fit (Apple Music's): rests ~2 s, runs to
/// its end, pauses, runs back, repeats. Fits, or Reduce Motion: hidden, the button's own title shows
/// (truncated with «…» in the second case). Touches pass through to the button below.
final class MarqueeTitle: UIView {
    private let label = UILabel()
    private var scrolling: CGFloat?
    /// Told when the overlay takes over from the button's title, or gives it back.
    var onActive: ((Bool) -> Void)?
    var text = "" {
        didSet {
            guard text != oldValue else { return }
            label.text = text
            scrolling = nil
            setNeedsLayout()
        }
    }

    /// Scroll only a title wider than its room, and never with Reduce Motion on.
    static func shouldScroll(textWidth: CGFloat, width: CGFloat, reduceMotion: Bool) -> Bool {
        !reduceMotion && width > 0 && textWidth > width + 0.5
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        clipsToBounds = true
        setFont()
        label.textColor = .label
        label.numberOfLines = 1
        addSubview(label)
        NotificationCenter.default.addObserver(self, selector: #selector(refresh),
                                               name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
        // The font is scaled once: a text size changed meanwhile left it too big for the button's room.
        NotificationCenter.default.addObserver(self, selector: #selector(sizeChanged),
                                               name: UIContentSizeCategory.didChangeNotification, object: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    private func setFont() {
        label.font = limitedFont(.systemFont(ofSize: 17, weight: .medium), .body, limit: 23 / 17)
    }

    @objc private func sizeChanged() {
        setFont()
        refresh()
    }

    @objc private func refresh() {
        scrolling = nil
        setNeedsLayout()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        // Core Animation drops running animations when the window goes.
        refresh()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let size = label.sizeThatFits(CGSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude))
        label.frame = CGRect(x: 0, y: (bounds.height - size.height) / 2, width: size.width, height: size.height)
        let overflow = size.width - bounds.width
        let on = Self.shouldScroll(textWidth: size.width, width: bounds.width,
                                   reduceMotion: UIAccessibility.isReduceMotionEnabled)
        isHidden = !on
        onActive?(on)
        // Faded at both ends while it scrolls, as Apple Music's: cut square, the letters looked chopped.
        if on {
            let fade = CAGradientLayer()
            fade.frame = bounds
            fade.startPoint = CGPoint(x: 0, y: 0.5)
            fade.endPoint = CGPoint(x: 1, y: 0.5)
            let edge = NSNumber(value: Double(min(12 / max(bounds.width, 1), 0.2)))
            fade.colors = [UIColor.clear, .black, .black, .clear].map(\.cgColor)
            fade.locations = [0, edge, NSNumber(value: 1 - edge.doubleValue), 1]
            layer.mask = fade
        } else {
            layer.mask = nil
        }
        guard on else {
            label.layer.removeAnimation(forKey: "marquee")
            scrolling = nil
            return
        }
        guard scrolling != overflow else { return }
        scrolling = overflow
        let run = max(1, Double(overflow) / 30)
        let rest = 2.0, pause = 1.5
        let total = rest + run + pause + run
        let slide = CAKeyframeAnimation(keyPath: "transform.translation.x")
        slide.values = [0, 0, -overflow, -overflow, 0]
        slide.keyTimes = [0, rest / total, (rest + run) / total, (rest + run + pause) / total, 1].map { NSNumber(value: $0) }
        slide.timingFunctions = [.init(name: .linear), .init(name: .easeInEaseOut), .init(name: .linear),
                                 .init(name: .easeInEaseOut)]
        slide.duration = total
        slide.repeatCount = .infinity
        label.layer.add(slide, forKey: "marquee")
    }

    override var intrinsicContentSize: CGSize {
        CGSize(width: UIView.noIntrinsicMetric, height: label.intrinsicContentSize.height)
    }
}

/// The sheet's grabber, for the player floating in the chrome's view: its size and colour, a tap on it,
/// and a vertical drag anywhere on the card or mini (not on the scrubber).
enum Grabber {
    static let size = CGSize(width: 36, height: 5)

    /// A 44 pt-tall target around the capsule, which sits 5 pt from the top.
    /// `vertical`: on the left edge of a player on the right (a screen wider than tall), 14 wide, 88 tall.
    static func make(vertical: Bool = false, _ action: @escaping () -> Void) -> UIButton {
        let button = UIButton(type: .custom)
        button.translatesAutoresizingMaskIntoConstraints = false
        let capsule = vertical
            ? UIView(frame: CGRect(x: 3, y: (88 - size.width) / 2, width: size.height, height: size.width))
            : UIView(frame: CGRect(x: (88 - size.width) / 2, y: 5, width: size.width, height: size.height))
        capsule.backgroundColor = .tertiaryLabel
        capsule.layer.cornerRadius = size.height / 2
        capsule.isUserInteractionEnabled = false
        button.addSubview(capsule)
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(equalToConstant: vertical ? 14 : 88),
            button.heightAnchor.constraint(equalToConstant: vertical ? 88 : 24),
        ])
        button.accessibilityLabel = "Minimizar o leitor"
        button.addAction(UIAction { _ in action() }, for: .primaryActionTriggered)
        return button
    }

    /// Whether a drag that has moved by `translation`, at `velocity`, goes the way and far enough.
    static func settles(translation: CGFloat, velocity: CGFloat, down: Bool) -> Bool {
        let signed = down ? translation : -translation
        let speed = down ? velocity : -velocity
        return signed > 40 || speed > 500
    }

    /// `horizontal` is asked as a drag begins: sideways the axis is x, and `down` means towards the right.
    static func addDrag(to view: UIView, down: Bool, horizontal: @escaping () -> Bool = { false },
                        _ action: @escaping () -> Void) {
        let drag = DragRecognizer(down: down, horizontal: horizontal, action: action)
        view.addGestureRecognizer(drag)
    }
}

/// A vertical pan one way, which fires once past a third of a card's travel or flicked.
private final class DragRecognizer: UIPanGestureRecognizer, UIGestureRecognizerDelegate {
    private let down: Bool
    private let horizontal: () -> Bool
    private let action: () -> Void

    init(down: Bool, horizontal: @escaping () -> Bool, action: @escaping () -> Void) {
        self.down = down
        self.horizontal = horizontal
        self.action = action
        super.init(target: nil, action: nil)
        addTarget(self, action: #selector(changed))
        delegate = self
    }

    @objc private func changed() {
        guard state == .ended, let view else { return }
        let sideways = horizontal()
        let move = sideways ? translation(in: view).x : translation(in: view).y
        let speed = sideways ? velocity(in: view).x : velocity(in: view).y
        if Grabber.settles(translation: move, velocity: speed, down: down) { action() }
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let view else { return false }
        let speed = velocity(in: view)
        if horizontal() { return abs(speed.x) > abs(speed.y) && (speed.x > 0) == down }
        return abs(speed.y) > abs(speed.x) && (speed.y > 0) == down
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        !(touch.view is UISlider)
    }
}
