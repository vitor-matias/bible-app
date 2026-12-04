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
    /// The toolbar's passage, while the card shows it: "Génesis 12".
    lazy var passageButton: UIButton = {
        var config = UIButton.Configuration.plain()
        config.baseForegroundColor = .label
        config.titleLineBreakMode = .byTruncatingTail
        config.contentInsets = NSDirectionalEdgeInsets(top: 2, leading: 6, bottom: 2, trailing: 6)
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
    /// «Versículo 12», over the scrubber while a drag is on it; an overlay, nothing moves.
    private let verseLabel = UILabel()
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
    /// 🌙 the sleep timer: a native menu of the lengths, top right.
    private lazy var sleepButton: UIButton = {
        let sleep = button("moon", "Temporizador", "")
        sleep.showsMenuAsPrimaryAction = true
        sleep.configuration?.imagePadding = 4
        sleep.configuration?.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
            return attributes
        }
        return sleep
    }()
    /// [⟳ Auto: on]: play on into the next passage (a plan day has none).
    private lazy var autoPill = pill("repeat", Self.autoTitle(false), "Reprodução contínua") { [weak self] in
        self?.send?("podcast-continuous", [:])
    }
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
        return speed
    }()

    /// A labelled capsule, a system gray (tinted while on) with its own press.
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
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = .systemFont(ofSize: 13, weight: .medium)
            return attributes
        }
        let pill = UIButton(configuration: config, primaryAction: UIAction { _ in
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
        outputPill.configuration?.image = Self.icon(AudioRoute.symbol)
        outputPill.accessibilityValue = AudioRoute.name
        outputPill.largeContentTitle = AudioRoute.name
        // The page's title already says the day: the subtitle is only the device.
        let subtitle = state.map { picker ? Self.subtitle($0, device: AudioRoute.name) : AudioRoute.name } ?? AudioRoute.name
        context.text = subtitle
        context.accessibilityLabel = subtitle
    }

    /// Under the title: the device playing («AirPods», «iPhone»); a plan day keeps its own line,
    /// with the device after it while it plays (owner): «+365 · Dia 2 · iPhone».
    static func subtitle(_ state: PodcastState, device: String) -> String {
        guard state.inPlan, let context = state.context else { return device }
        return state.playing ? "\(context) · \(device)" : context
    }

    /// On: filled in the selection's colours (the press's fill is that too), dark on light; off: gray.
    /// Tinted, its light text sat on the press's light fill, unreadable (owner).
    private func show(_ pill: UIButton, on: Bool, title: String) {
        var config = on ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
        let old = pill.configuration
        config.cornerStyle = .capsule
        config.image = old?.image
        config.imagePadding = old?.imagePadding ?? 0
        config.preferredSymbolConfigurationForImage = old?.preferredSymbolConfigurationForImage
        config.title = title
        config.titleLineBreakMode = .byTruncatingTail
        config.baseForegroundColor = on ? ChromeViewController.onSelection : .label
        if on { config.baseBackgroundColor = ChromeViewController.selectionFill }
        config.contentInsets = old?.contentInsets ?? .zero
        config.titleTextAttributesTransformer = old?.titleTextAttributesTransformer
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
    private var columnBottom: NSLayoutConstraint?

    /// Kept from the toolbar's glass below.
    static let gap: CGFloat = 12
    private static let cornerRadius: CGFloat = 26
    private static let playSize: CGFloat = 52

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
        let headerRow = UIView()
        for view in [collapseButton, passageButton, context, sleepButton] as [UIView] {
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
        let pills = UIStackView(arrangedSubviews: [autoPill, syncPill, speedButton, outputPill])
        pills.spacing = 8
        pills.alignment = .center
        pills.translatesAutoresizingMaskIntoConstraints = false
        let pillsRow = UIView()
        pillsRow.addSubview(pills)

        let column = UIStackView(arrangedSubviews: [headerRow, scrubber, buttons, pillsRow])
        column.axis = .vertical
        column.spacing = 6
        // The passage's 44 pt target takes the card's top margin and the gap
        // below it, so the card hardly grows.
        column.setCustomSpacing(0, after: headerRow)
        column.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(column)
        self.column = column
        verseLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .semibold)
        verseLabel.textColor = .label
        verseLabel.textAlignment = .center
        verseLabel.backgroundColor = .tertiarySystemFill
        verseLabel.layer.cornerRadius = 9
        verseLabel.clipsToBounds = true
        verseLabel.isAccessibilityElement = false
        verseLabel.isHidden = true
        verseLabel.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(verseLabel)
        NSLayoutConstraint.activate([
            verseLabel.centerXAnchor.constraint(equalTo: slider.centerXAnchor),
            verseLabel.bottomAnchor.constraint(equalTo: slider.topAnchor, constant: 2),
            verseLabel.heightAnchor.constraint(equalToConstant: 18),
            verseLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 90),
        ])

        let centre = passageButton.centerXAnchor.constraint(equalTo: headerRow.centerXAnchor)
        centre.priority = .defaultHigh
        // Centred: a long name, or the timer's text beside 🌙, truncates it rather than shift it.
        passageButton.setContentCompressionResistancePriority(.defaultHigh - 1, for: .horizontal)
        sleepButton.setContentCompressionResistancePriority(.required, for: .horizontal)
        // Auto, Sincronizar, the speed and the output's glyph stay whole.
        for pill in [autoPill, syncPill, speedButton, outputPill] {
            pill.setContentCompressionResistancePriority(.required, for: .horizontal)
        }
        NSLayoutConstraint.activate([
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            column.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 12),
            column.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -12),
            column.topAnchor.constraint(equalTo: background.contentView.topAnchor),
            {
                let bottom = column.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -10)
                columnBottom = bottom
                return bottom
            }(),
            centre,
            collapseButton.leadingAnchor.constraint(equalTo: headerRow.leadingAnchor),
            collapseButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            sleepButton.trailingAnchor.constraint(equalTo: headerRow.trailingAnchor),
            sleepButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.trailingAnchor),
            passageButton.trailingAnchor.constraint(lessThanOrEqualTo: sleepButton.leadingAnchor),
            passageButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            passageButton.topAnchor.constraint(equalTo: headerRow.topAnchor),
            // Into the passage's 44 pt target, which pads its text.
            context.topAnchor.constraint(equalTo: passageButton.bottomAnchor, constant: -8),
            context.bottomAnchor.constraint(equalTo: headerRow.bottomAnchor),
            context.centerXAnchor.constraint(equalTo: passageButton.centerXAnchor),
            context.leadingAnchor.constraint(greaterThanOrEqualTo: collapseButton.trailingAnchor),
            context.trailingAnchor.constraint(lessThanOrEqualTo: sleepButton.leadingAnchor),
            scrubber.leadingAnchor.constraint(equalTo: column.leadingAnchor, constant: 4),
            scrubber.trailingAnchor.constraint(equalTo: column.trailingAnchor, constant: -4),
            buttons.heightAnchor.constraint(equalToConstant: Self.playSize),
            transport.centerXAnchor.constraint(equalTo: buttons.centerXAnchor),
            transport.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            transport.leadingAnchor.constraint(greaterThanOrEqualTo: buttons.leadingAnchor),
            transport.trailingAnchor.constraint(lessThanOrEqualTo: buttons.trailingAnchor),
            playButton.widthAnchor.constraint(equalToConstant: Self.playSize),
            playButton.heightAnchor.constraint(equalToConstant: Self.playSize),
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
            // Wider with the timer's text.
            sleepButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 42),
            sleepButton.heightAnchor.constraint(equalToConstant: 44),
        ])
        for button in [collapseButton, previousButton, back15Button, forward15Button, nextButton] {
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
        // The sheet's grabber (and its VoiceOver actions) tucks it: no ⌄ of our own there.
        collapseButton.isHidden = true
        columnBottom?.constant = 0
        if let column, column.arrangedSubviews.count > 2 {
            column.setCustomSpacing(16, after: column.arrangedSubviews[column.arrangedSubviews.count - 2])
        }
    }

    /// `passage` and its spoken form are the reader's (ChromeState), shown
    /// here as the toolbar shows them while the card has the passage.
    func configure(_ state: PodcastState, passage: String, passageAccessibility: String, enabled: Bool,
                   picker: Bool = true) {
        let previous = self.state
        self.state = state
        self.picker = picker
        passageButton.isUserInteractionEnabled = picker
        passageButton.accessibilityHint = picker ? "Escolher livro e capítulo" : nil
        passageButton.accessibilityTraits = picker ? .button : .staticText
        sought = nil
        if passageButton.configuration?.title != passage { passageButton.configuration?.title = passage }
        passageButton.accessibilityLabel = passageAccessibility
        passageButton.largeContentTitle = passage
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
        showSleep(state.sleep, enabled: enabled, inPlan: state.inPlan)
        autoPill.isHidden = state.continuous == nil
        autoPill.isEnabled = enabled
        show(autoPill, on: state.continuous == true, title: Self.autoTitle(state.continuous == true))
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
        let tickRoom: CGFloat = state.ticks.isEmpty || state.length <= 0 ? 0 : 18
        if let column, let header = column.arrangedSubviews.first, column.customSpacing(after: header) != tickRoom {
            column.setCustomSpacing(tickRoom, after: header)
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
    private func scrubbed() {
        showPosition(Double(slider.value))
        if slider.isTracking || dragging {
            showVerse(Double(slider.value))
        } else {
            seek()
        }
    }

    /// The verse under the thumb in the label above it; none with no timings.
    private func showVerse(_ seconds: Double) {
        guard let verse = Self.verse(at: seconds, in: state?.verses ?? []) else { return }
        verseLabel.text = "Versículo \(verse.verse)"
        verseLabel.isHidden = false
    }

    /// Let go on the start of the verse under the thumb, as the exact second means nothing in a chapter's text.
    private func released() {
        dragging = false
        verseLabel.isHidden = true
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

    /// «Auto: on» / «Auto: off» (owner's words); on also shows filled.
    static func autoTitle(_ on: Bool) -> String { on ? "Auto: on" : "Auto: off" }

    /// What 🌙 says beside it: «12 min» as sent, «Fim» for «Fim do capítulo»; nothing when off.
    static func sleepTitle(_ left: String?) -> String? { left == "Fim do capítulo" ? "Fim" : left }

    /// «Temporizador: 12 min», or «Temporizador» when off.
    static func sleepAccessibilityLabel(_ left: String?) -> String { left.map { "Temporizador: \($0)" } ?? "Temporizador" }

    /// A plan day has no chapter to end at (the web's menu leaves it out too).
    static func sleepLengths(inPlan: Bool) -> [(String, Int)] {
        let minutes = [("15 minutos", 15), ("30 minutos", 30), ("45 minutos", 45), ("60 minutos", 60)]
        return inPlan ? minutes : minutes + [("Fim do capítulo", -1)]
    }

    /// 🌙 as a native menu: the lengths, and while one is set what is left and «Desligar».
    private func showSleep(_ left: String?, enabled: Bool, inPlan: Bool) {
        sleepButton.configuration?.image = Self.icon(left == nil ? "moon" : "moon.fill")
        sleepButton.configuration?.title = Self.sleepTitle(left)
        sleepButton.configuration?.contentInsets = left == nil ? .zero
            : NSDirectionalEdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 8)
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
            title = left == "Fim do capítulo" ? "Até ao fim do capítulo" : "Restam \(left)"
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
enum AudioRoute {
    private static var output: AVAudioSessionPortDescription? {
        AVAudioSession.sharedInstance().currentRoute.outputs.first
    }

    /// «iPhone» for its own speaker or receiver, else the port's name (AirPods, HomePod, CarPlay…).
    static var name: String { external ?? "iPhone" }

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
        let stack = UIStackView(arrangedSubviews: [title])
        stack.spacing = 8
        stack.alignment = .center
        stack.isUserInteractionEnabled = false
        stack.translatesAutoresizingMaskIntoConstraints = false
        zone.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: zone.leadingAnchor, constant: 14),
            stack.trailingAnchor.constraint(equalTo: zone.trailingAnchor, constant: -4),
            stack.centerYAnchor.constraint(equalTo: zone.centerYAnchor),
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
        let row = UIStackView(arrangedSubviews: [tapZone, previousButton, playButton, nextButton, closeButton])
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
            row.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -4),
            row.centerYAnchor.constraint(equalTo: background.contentView.centerYAnchor),
            // Inside the capsule's curve: at its very bottom edge it poked out under the glass.
            progress.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 20),
            progress.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -20),
            progress.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -4),
            progress.heightAnchor.constraint(equalToConstant: 2),
        ])
        for button in [playButton, closeButton] {
            button.widthAnchor.constraint(equalToConstant: 52).isActive = true
        }
        for button in [previousButton, nextButton] {
            button.widthAnchor.constraint(equalToConstant: 44).isActive = true
            button.isHidden = true
        }
        for button in [tapZone, playButton, closeButton, previousButton, nextButton] {
            // The pill's whole height, not a 44 pt square in it.
            button.heightAnchor.constraint(equalTo: background.contentView.heightAnchor).isActive = true
        }

        routeObserver = AudioRoute.observe { [weak self] in self?.showDevice() }
    }

    deinit { routeObserver.map(NotificationCenter.default.removeObserver) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func layoutSubviews() {
        super.layoutSubviews()
        background.layer.cornerRadius = bounds.height / 2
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

    /// The passage alone shows (owner); VoiceOver still hears where the sound goes.
    private func showDevice() {
        tapZone.accessibilityValue = picker ? "\(passageAccessibility), \(AudioRoute.name)" : AudioRoute.name
    }

    /// The mini's line: in a +365 day what's being heard (owner), «+365 · Dia 2 · Introdução»; else the passage.
    static func miniLine(_ state: PodcastState, passage: String) -> String {
        state.inPlan ? state.context ?? passage : passage
    }

    /// `skips`: ⏮ ⏭ in the row (the sheet's mini); the floating pill on iOS 15 leaves them to the card.
    func configure(_ state: PodcastState, passage text: String, passageAccessibility: String, enabled: Bool,
                   skips: Bool = false, picker: Bool = true) {
        self.state = state
        self.picker = picker
        tapZone.isUserInteractionEnabled = picker
        tapZone.accessibilityTraits = picker ? .button : .staticText
        // As the card's transport: a pair, one with nowhere to go disabled, not gone.
        for (button, label, fallback) in [(previousButton, state.previousLabel, "Anterior"),
                                          (nextButton, state.nextLabel, "Seguinte")] {
            button.isHidden = !skips
            button.isEnabled = enabled && label != nil
            button.accessibilityLabel = label ?? fallback
            button.largeContentTitle = button.accessibilityLabel
        }
        let line = Self.miniLine(state, passage: text)
        title.text = line
        self.passageAccessibility = passageAccessibility
        showDevice()
        tapZone.largeContentTitle = line
        tapZone.accessibilityLabel = picker ? (inSheet ? "Escolher livro e capítulo" : "Mostrar o leitor") : line
        tapZone.isEnabled = enabled
        playButton.isEnabled = enabled && (state.playing || state.canPlay)
        playButton.configuration?.image = UIImage(systemName: state.playing ? "pause.fill" : "play.fill")
        showsLoading(playButton, state.buffering)
        playButton.accessibilityLabel = state.toggleLabel
        playButton.largeContentTitle = playButton.accessibilityLabel
        closeButton.isHidden = !state.canClose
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
        NSLayoutConstraint.activate([
            card.topAnchor.constraint(equalTo: view.topAnchor, constant: Self.grabberRoom),
            card.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 4),
            card.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -4),
            pill.topAnchor.constraint(equalTo: view.topAnchor, constant: Self.grabberRoom),
            pill.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 8),
            pill.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -8),
            pill.heightAnchor.constraint(equalToConstant: Self.miniHeight - Self.grabberRoom),
        ])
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

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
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
