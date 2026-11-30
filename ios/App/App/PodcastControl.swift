import UIKit

/// The +365 player, a glass card floating over the text just above the
/// toolbar, in auto-scroll's place while the reader listens. It takes the
/// toolbar's passage into its top row, one glass with the player: the
/// passage (still opening the picker) with what plays beside it ("+365 ·
/// Dia 6"), a scrubber, then ⇅ or ✕ … ⏮ ↺15 ▶ ↻15 ⏭ … 1×, where ⏮ ⏭ step
/// through the episode's readings, not the book's chapters. It sits in the
/// toolbar's place while the reader listens, the toolbar gone: the room it
/// frees is the point of joining them. The web app plays the
/// audio; this shows what it sends (PodcastState) and sends the taps back.
/// It doesn't move: the read-along keeps the line being read above it, by
/// the bottom inset the shell reports.
final class PodcastControl: UIView {
    /// The tapped control's action, and the scrubber's seconds for podcast-seek.
    var send: ((String, [String: Any]) -> Void)?
    /// The passage button's tap: the passage picker, as from the toolbar.
    var onPassage: (() -> Void)?

    private let background: UIVisualEffectView
    /// The toolbar's passage, while the card shows it: "Génesis 12".
    private lazy var passageButton: UIButton = {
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
            self?.onPassage?()
        })
        button.accessibilityHint = "Escolher livro e capítulo"
        button.showsLargeContentViewer = true
        return button
    }()
    /// What plays besides the passage: "+365 · Dia 6", or the reflection.
    private let context = UILabel()
    private let elapsedLabel = UILabel()
    private let remainingLabel = UILabel()
    private let slider = UISlider()
    private lazy var scrollButton = button("arrow.up.arrow.down", "Deslocar o texto em vez de ouvir", "podcast-scroll")
    /// In ⇅'s slot when there is no ⇅: a plan day ends here.
    private lazy var closeButton = button("xmark", "Terminar", "podcast-close")
    private lazy var previousButton = button("backward.end.fill", "", "podcast-previous")
    private lazy var back15Button = button("gobackward.15", "Recuar 15 segundos", "podcast-skip", ["seconds": -15])
    private lazy var playButton = playToggle()
    private lazy var forward15Button = button("goforward.15", "Avançar 15 segundos", "podcast-skip", ["seconds": 15])
    private lazy var nextButton = button("forward.end.fill", "", "podcast-next")
    /// 🔒 The audio locked to the reading, top left across from the passage;
    /// filled like play while on.
    private lazy var stickyButton = button("lock.open", "O áudio segue a leitura", "podcast-sticky")
    /// ⌄ tucks the card into a pill (PodcastPill), top right across from 🔒.
    private lazy var collapseButton = button("chevron.down", "Esconder o leitor do +365", "podcast-collapse")
    /// "1×", "1,2×": a tap opens the speed slider (SpeedPicker).
    private lazy var speedButton: UIButton = {
        var config = UIButton.Configuration.plain()
        config.baseForegroundColor = .label
        config.contentInsets = .zero
        config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = .monospacedDigitSystemFont(ofSize: 15, weight: .semibold)
            return attributes
        }
        let button = UIButton(configuration: config)
        button.accessibilityLabel = "Velocidade do +365"
        button.accessibilityHint = "Abre a escolha da velocidade"
        button.showsLargeContentViewer = true
        button.addAction(UIAction { [weak self] _ in self?.showSpeed() }, for: .primaryActionTriggered)
        return button
    }()

    private var state: PodcastState?
    /// The speed the web last said, for the slider to open at.
    private var speedRate = 1.0

    /// The speed's sheet, from its button (SpeedPicker.present).
    private func showSpeed() {
        guard var host = window?.rootViewController else { return }
        while let next = host.presentedViewController { host = next }
        SpeedPicker.present(rate: speedRate, from: speedButton, on: host) { [weak self] rate in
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

        context.font = limitedFont(.systemFont(ofSize: 13, weight: .medium), .footnote, limit: 23 / 17)
        context.textColor = .secondaryLabel
        context.lineBreakMode = .byTruncatingTail
        // The passage keeps its name whole; what plays beside it gives way.
        context.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        // The passage centred on the card; what plays hangs off its right.
        let headerRow = UIView()
        for view in [stickyButton, passageButton, context, collapseButton] as [UIView] {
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
        slider.accessibilityLabel = "Posição no +365"
        slider.addAction(UIAction { [weak self] _ in self?.scrubbed() }, for: .valueChanged)
        slider.addAction(UIAction { [weak self] _ in self?.released() },
                         for: [.touchUpInside, .touchUpOutside, .touchCancel])
        // A tap on the track seeks there, as in podcast apps: not only a drag
        // of the thumb, which UISlider alone asks for.
        slider.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tappedTrack)))
        let scrubber = UIStackView(arrangedSubviews: [elapsedLabel, slider, remainingLabel])
        scrubber.spacing = 8
        scrubber.alignment = .center

        // Play centres on the card, between ±15 s and ⏮ ⏭; ⇅ (or ✕) and the speed
        // keep to the ends, and a card too narrow pushes the middle aside
        // rather than over them.
        let transport = UIStackView(arrangedSubviews: [previousButton, back15Button, playButton,
                                                       forward15Button, nextButton])
        transport.alignment = .center
        let speed = speedButton
        let buttons = UIView()
        for view in [scrollButton, closeButton, transport, speed] as [UIView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            buttons.addSubview(view)
        }
        let centred = transport.centerXAnchor.constraint(equalTo: buttons.centerXAnchor)
        centred.priority = .defaultHigh

        let column = UIStackView(arrangedSubviews: [headerRow, scrubber, buttons])
        column.axis = .vertical
        column.spacing = 6
        // The passage's 44 pt target takes the card's top margin and the gap
        // below it, so the card hardly grows.
        column.setCustomSpacing(0, after: headerRow)
        column.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(column)

        NSLayoutConstraint.activate([
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            column.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 12),
            column.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -12),
            column.topAnchor.constraint(equalTo: background.contentView.topAnchor),
            column.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor, constant: -8),
            {
                // Centred while it fits; a long name gives way to the left.
                let centre = passageButton.centerXAnchor.constraint(equalTo: headerRow.centerXAnchor)
                centre.priority = .defaultHigh
                return centre
            }(),
            passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: headerRow.leadingAnchor),
            // A long name gives way to the lock too, not under it.
            passageButton.leadingAnchor.constraint(greaterThanOrEqualTo: stickyButton.trailingAnchor),
            stickyButton.leadingAnchor.constraint(equalTo: headerRow.leadingAnchor),
            stickyButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            passageButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            passageButton.topAnchor.constraint(equalTo: headerRow.topAnchor),
            passageButton.bottomAnchor.constraint(equalTo: headerRow.bottomAnchor),
            context.leadingAnchor.constraint(equalTo: passageButton.trailingAnchor, constant: 2),
            context.trailingAnchor.constraint(lessThanOrEqualTo: collapseButton.leadingAnchor),
            passageButton.trailingAnchor.constraint(lessThanOrEqualTo: collapseButton.leadingAnchor),
            collapseButton.trailingAnchor.constraint(equalTo: headerRow.trailingAnchor),
            collapseButton.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            context.centerYAnchor.constraint(equalTo: passageButton.centerYAnchor),
            scrubber.leadingAnchor.constraint(equalTo: column.leadingAnchor, constant: 4),
            scrubber.trailingAnchor.constraint(equalTo: column.trailingAnchor, constant: -4),
            buttons.heightAnchor.constraint(equalToConstant: Self.playSize),
            scrollButton.leadingAnchor.constraint(equalTo: buttons.leadingAnchor),
            scrollButton.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            closeButton.leadingAnchor.constraint(equalTo: buttons.leadingAnchor),
            closeButton.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            speed.trailingAnchor.constraint(equalTo: buttons.trailingAnchor),
            speed.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            transport.centerYAnchor.constraint(equalTo: buttons.centerYAnchor),
            centred,
            transport.leadingAnchor.constraint(greaterThanOrEqualTo: buttons.leadingAnchor, constant: 44),
            transport.trailingAnchor.constraint(lessThanOrEqualTo: speed.leadingAnchor),
            playButton.widthAnchor.constraint(equalToConstant: Self.playSize),
            playButton.heightAnchor.constraint(equalToConstant: Self.playSize),
        ])
        speedButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        speedButton.heightAnchor.constraint(equalToConstant: 44).isActive = true
        for button in [scrollButton, closeButton, stickyButton, collapseButton, previousButton, back15Button, forward15Button, nextButton] {
            // Just under required: hidden, the stack holds ⏮ ⏭ at zero width.
            let width = button.widthAnchor.constraint(equalToConstant: 42)
            width.priority = .required - 1
            width.isActive = true
            button.heightAnchor.constraint(equalToConstant: 44).isActive = true
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// `passage` and its spoken form are the reader's (ChromeState), shown
    /// here as the toolbar shows them while the card has the passage.
    func configure(_ state: PodcastState, passage: String, passageAccessibility: String, enabled: Bool) {
        let previous = self.state
        self.state = state
        sought = nil
        if passageButton.configuration?.title != passage { passageButton.configuration?.title = passage }
        passageButton.accessibilityLabel = passageAccessibility
        passageButton.largeContentTitle = passage
        passageButton.isEnabled = enabled
        context.text = state.context.map { "· \($0)" }
        context.isHidden = state.context == nil
        context.accessibilityLabel = state.context

        playButton.isEnabled = enabled && (state.playing || state.canPlay)
        playButton.configuration?.image = UIImage(systemName: state.playing ? "pause.fill" : "play.fill")
        playButton.accessibilityLabel = state.toggleLabel
        playButton.largeContentTitle = playButton.accessibilityLabel
        back15Button.isEnabled = enabled && state.loaded
        forward15Button.isEnabled = enabled && state.loaded
        speedRate = state.rate
        let speed = Self.speedTitle(state.rate)
        if speedButton.configuration?.title != speed { speedButton.configuration?.title = speed }
        speedButton.isEnabled = enabled
        // "Velocidade do +365, 1,25 vezes".
        speedButton.accessibilityValue = state.rateAccessibilityLabel
        speedButton.largeContentTitle = speed
        stickyButton.isHidden = state.sticky == nil
        stickyButton.isEnabled = enabled
        collapseButton.isEnabled = enabled
        showSticky(state.sticky == true)
        scrollButton.isHidden = !state.canScroll
        scrollButton.isEnabled = enabled
        closeButton.isHidden = state.canScroll || !state.canClose
        // A day ends unread; a chapter's player just closes.
        closeButton.accessibilityLabel = state.inPlan ? "Terminar" : "Fechar o leitor"
        closeButton.largeContentTitle = closeButton.accessibilityLabel
        closeButton.isEnabled = enabled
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
        if !slider.isTracking { seek() }
    }

    private func released() {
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

    /// "1×", "1,2×", "0,5×": the decimal comma, as the slider's tenths are
    /// (owner) and the web's button says them.
    static func speedTitle(_ rate: Double) -> String {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "pt_PT")
        formatter.minimumFractionDigits = 0
        formatter.maximumFractionDigits = 2
        return (formatter.string(from: NSNumber(value: rate)) ?? "\(rate)") + "×"
    }

    /// On: filled as play is, so it reads at a glance; off: the plain glyph.
    private func showSticky(_ on: Bool) {
        guard var config = stickyButton.configuration else { return }
        config.image = UIImage(systemName: on ? "lock.fill" : "lock.open")
        config.baseForegroundColor = on ? ChromeViewController.onSelection : .label
        config.baseBackgroundColor = ChromeViewController.selectionFill
        config.background.backgroundColor = on ? ChromeViewController.selectionFill : .clear
        config.background.cornerRadius = 16
        config.contentInsets = NSDirectionalEdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0)
        stickyButton.configuration = config
        stickyButton.isSelected = on
        stickyButton.accessibilityTraits = on ? [.button, .selected] : .button
    }

    private func button(_ symbol: String, _ label: String, _ action: String,
                        _ extra: [String: Any] = [:]) -> UIButton {
        var config = UIButton.Configuration.plain()
        config.image = UIImage(systemName: symbol)
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)
        config.baseForegroundColor = .label
        config.contentInsets = .zero
        let button = UIButton(configuration: config)
        button.accessibilityLabel = label
        button.largeContentTitle = label
        button.showsLargeContentViewer = true
        button.addAction(UIAction { [weak self] _ in self?.send?(action, extra) }, for: .primaryActionTriggered)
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
        button.addAction(UIAction { [weak self] _ in self?.send?("podcast-toggle", [:]) }, for: .primaryActionTriggered)
        return button
    }
}

/// The +365 card tucked by its ⌄, in the toolbar's place: ▶ or ⏸, the
/// passage and ⌃ to bring the card back. The text takes the card's room back.
final class PodcastPill: UIView {
    var send: ((String, [String: Any]) -> Void)?

    private let background: UIVisualEffectView
    /// The passage opens the book and chapter picker, as the toolbar's does
    /// (owner, blind playtest: it brought the card back); ⌃ brings the card.
    private lazy var passage = button(nil, "Escolher livro e capítulo", "passage")
    private lazy var playButton = button("play.fill", "Ouvir o +365", "podcast-toggle")
    private lazy var expandButton = button("chevron.up", "Mostrar o leitor do +365", "podcast-expand")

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

        let font = limitedFont(.systemFont(ofSize: 15, weight: .medium), .subheadline, limit: 23 / 17)
        passage.configuration?.titleTextAttributesTransformer = .init { $0.merging(.init([.font: font])) }
        passage.configuration?.titleLineBreakMode = .byTruncatingTail
        passage.contentHorizontalAlignment = .leading
        passage.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        // No dividers (Liquid Glass groups by space): wider targets and gaps
        // keep ▶, the passage and ⌃ apart instead (owner: mistaps).
        let row = UIStackView(arrangedSubviews: [playButton, passage, expandButton])
        row.alignment = .center
        row.spacing = 8
        row.translatesAutoresizingMaskIntoConstraints = false
        background.contentView.addSubview(row)
        NSLayoutConstraint.activate([
            background.leadingAnchor.constraint(equalTo: leadingAnchor),
            background.trailingAnchor.constraint(equalTo: trailingAnchor),
            background.topAnchor.constraint(equalTo: topAnchor),
            background.bottomAnchor.constraint(equalTo: bottomAnchor),
            row.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 4),
            row.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -4),
            row.centerYAnchor.constraint(equalTo: background.contentView.centerYAnchor),
        ])
        for button in [playButton, expandButton] {
            button.widthAnchor.constraint(equalToConstant: 52).isActive = true
            // The pill's whole height, not a 44 pt square in it.
            button.heightAnchor.constraint(equalTo: background.contentView.heightAnchor).isActive = true
        }
        passage.heightAnchor.constraint(equalTo: background.contentView.heightAnchor).isActive = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    override func layoutSubviews() {
        super.layoutSubviews()
        background.layer.cornerRadius = bounds.height / 2
    }

    func configure(_ state: PodcastState, passage text: String, passageAccessibility: String, enabled: Bool) {
        passage.configuration?.title = text
        passage.accessibilityValue = passageAccessibility
        passage.largeContentTitle = text
        passage.isEnabled = enabled
        playButton.isEnabled = enabled && (state.playing || state.canPlay)
        playButton.configuration?.image = UIImage(systemName: state.playing ? "pause.fill" : "play.fill")
        playButton.accessibilityLabel = state.toggleLabel
        playButton.largeContentTitle = playButton.accessibilityLabel
        expandButton.isEnabled = enabled
    }

    private func button(_ symbol: String?, _ label: String, _ action: String) -> UIButton {
        var config = UIButton.Configuration.plain()
        config.image = symbol.flatMap { UIImage(systemName: $0) }
        config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
        config.baseForegroundColor = .label
        config.contentInsets = .zero
        let button = UIButton(configuration: config)
        button.accessibilityLabel = label
        button.largeContentTitle = label
        button.showsLargeContentViewer = true
        button.addAction(UIAction { [weak self] _ in self?.send?(action, [:]) }, for: .primaryActionTriggered)
        return button
    }
}

/// The +365 speed: the usual ones a tap each, and a slider from ½× to 2× a
/// tenth at a time for the rest (owner: one button that cycled the speeds
/// was hard to land on).
final class SpeedPicker: UIViewController {
    static let range: ClosedRange<Double> = 0.5...2
    /// The speeds offered a tap each, as the web's (SPEED_PRESETS).
    static let presets: [Double] = [0.8, 1, 1.2, 1.5, 2]
    private let choose: (Double) -> Void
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
        config.title = PodcastControl.speedTitle(preset).replacingOccurrences(of: "×", with: "")
        config.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4)
        let button = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in
            self?.set(preset, send: true)
        })
        button.accessibilityLabel = PodcastControl.speedTitle(preset)
        return button
    }

    init(rate: Double, choose: @escaping (Double) -> Void) {
        self.rate = rate
        self.choose = choose
        super.init(nibName: nil, bundle: nil)
        preferredContentSize = CGSize(width: 300, height: 140)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

    /// A sheet grown out of [source] on the iPhone, a popover from it on the iPad: as the Android and web
    /// players' bottom sheets (owner: not a card over the card).
    static func present(rate: Double, from source: UIView, rect: CGRect? = nil, on host: UIViewController,
                        choose: @escaping (Double) -> Void) {
        let picker = SpeedPicker(rate: rate, choose: choose)
        picker.modalPresentationStyle = .popover
        picker.popoverPresentationController?.sourceView = source
        if let rect { picker.popoverPresentationController?.sourceRect = rect }
        if let sheet = picker.popoverPresentationController?.adaptiveSheetPresentationController {
            if #available(iOS 16.0, *) {
                sheet.detents = [.custom { [weak picker] _ in picker?.sheetHeight ?? 220 }]
            } else {
                sheet.detents = [.medium()]
            }
            sheet.prefersGrabberVisible = true
        }
        host.present(picker, animated: true)
    }

    /// What the sheet needs: its content and the space below it.
    var sheetHeight: CGFloat {
        view.layoutIfNeeded()
        return column.frame.maxY + 24
    }

    /// On the slider's tenths, within its ends.
    static func snap(_ rate: Double) -> Double {
        min(range.upperBound, max(range.lowerBound, (rate * 10).rounded() / 10))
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
        slider.accessibilityLabel = "Velocidade do +365"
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
        column.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(column)
        NSLayoutConstraint.activate([
            column.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            column.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            column.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 28),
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
