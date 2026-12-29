import CoreText
import UIKit

/// The reader's two menus: the text button's and ⋯. Between them, what the
/// web header's Material menu holds, but Marcadores, which has its own button.
enum ReaderMenu {
    /// The top bar's optional buttons, most important first: when the bar has no room for one it
    /// goes into ⋯ (as Android's `BarAction`), the last to be added the first to go.
    enum BarButton: CaseIterable { case search, bookmarks, listen, podcast, appearance, autoScroll, share }

    /// Which of `available` the bar has room for: ⋯ and the passage's `reserve` first, then 44 pt slots.
    /// `sideways`: the passage is the bar's centred title, so the buttons are shared by the two sides
    /// (see `split`), each taking at most what leaves `reserve` for the passage between them.
    static func barButtons(width: CGFloat, reserve: CGFloat, available: Set<BarButton>,
                           sideways: Bool = false) -> Set<BarButton> {
        let ordered = BarButton.allCases.filter(available.contains)
        let pitch: CGFloat = 44 + 12
        let slots = sideways
            ? max(2 * Int(((width - reserve) / 2 - 16) / pitch) - 1, 0)
            : max(Int((width - 2 * 16 - 44 - reserve) / pitch), 0)
        return Set(ordered.prefix(slots))
    }

    /// Where the shown buttons sit. Upright: Aa, Auto-scroll and +365 beside ⋯ on the left, the rest on the right. Sideways:
    /// the same number each side, ⋯ counting on the left, so the passage between them stays centred.
    /// `right` is rightmost first (search in the corner), `left` leftmost first (after ⋯).
    static func split(_ shown: Set<BarButton>, balanced: Bool) -> (left: [BarButton], right: [BarButton]) {
        let priority = BarButton.allCases.filter(shown.contains)
        let leftPreference: [BarButton] = [.appearance, .autoScroll, .podcast, .share, .listen, .bookmarks, .search]
        // Upright: Aa, Auto-scroll and +365 beside ⋯ (how to read, and the plan), the chapter's actions right.
        let leftOptional = balanced ? (priority.count + 2) / 2 - 1 : 3
        // Upright, only these three go left: Listen and the rest stay with the chapter's actions.
        let leftCandidates = balanced ? leftPreference : [.appearance, .autoScroll, .podcast]
        let left = Array(leftCandidates.filter(shown.contains).prefix(leftOptional))
        // Rightmost first: search in the corner, Share beside Bookmarks, Listen the innermost.
        let rightOrder: [BarButton] = [.search, .bookmarks, .share, .listen, .podcast, .autoScroll, .appearance]
        return (left, rightOrder.filter { shown.contains($0) && !left.contains($0) })
    }

    private static let star = UIImage(named: "Mais365Star")?.withRenderingMode(.alwaysTemplate)
    private static let litStar = UIImage(named: "Mais365StarLit")?.withRenderingMode(.alwaysOriginal)

    /// The +365 star, in its glow while the plan is up to date.
    static func podcastStar(_ state: ChromeState) -> UIImage? { state.podcastUpToDate ? litStar : star }

    private static func action(_ title: String, _ symbol: String, _ id: String, keepsOpen: Bool = false,
                               send: @escaping (String) -> Void) -> UIAction {
        let action = UIAction(title: title, image: UIImage(systemName: symbol)) { _ in send(id) }
        if keepsOpen, #available(iOS 16.0, *) {
            action.attributes.insert(.keepsMenuPresented)
        }
        return action
    }

    /// The small print at the end of the menu, on one line: "1.2.3 ·
    /// 20261016-120000Z", the release number CI sets from the release tag
    /// (MARKETING_VERSION), then the web bundle's id, when it was compiled. A
    /// menu's only small text is an item's subtitle, so it is an untitled item
    /// with nothing to do, which it dims. It gets a section of its own: among
    /// items with icons it would be indented to their titles, and wrap.
    private static func versionSection(buildVersion: String?) -> UIMenu? {
        var parts: [String] = []
        let key = "CFBundleShortVersionString"
        if let release = Bundle.main.object(forInfoDictionaryKey: key) as? String, !release.isEmpty {
            parts.append(release)
        }
        if let buildVersion, !buildVersion.isEmpty {
            parts.append(buildVersion)
        }
        guard !parts.isEmpty else { return nil }
        let item = UIAction(title: "", subtitle: parts.joined(separator: " · "), attributes: .disabled) { _ in }
        return UIMenu(options: .displayInline, children: [item])
    }

    /// Choices side by side, rather than a menu within the menu.
    private static func row(_ children: [UIMenuElement]) -> UIMenu {
        let row = UIMenu(title: "", options: .displayInline, children: children)
        if #available(iOS 16.0, *) {
            row.preferredElementSize = .medium
        }
        return row
    }

    /// A row of choices, the current one marked.
    private static func choices(_ actionID: String, chosen: String,
                                _ all: [(id: String, title: String, image: UIImage?)],
                                send: @escaping (String) -> Void) -> UIMenu {
        row(all.map { id, title, image in
            UIAction(title: title, image: image, attributes: .keepsMenuPresented,
                     state: id == chosen ? .on : .off) { _ in send("\(actionID)-\(id)") }
        })
    }

    /// "Aa" in each typeface, by the id the web app gives it. Kept: the menu is
    /// built again at every change of state.
    static let fontPreviews: [String: UIImage] = [
        "literata": "literata-latin-wght-normal",
        "atkinson": "atkinson-hyperlegible-next-latin-wght-normal",
        "opendyslexic": "opendyslexic-latin-400-normal"
    ].compactMapValues(fontPreview)

    /// "Aa" in one of the web app's own font files, whose names end in a hash.
    private static func fontPreview(_ file: String) -> UIImage? {
        let files = Bundle.main.urls(forResourcesWithExtension: "woff2", subdirectory: "public/media") ?? []
        guard let url = files.first(where: { $0.lastPathComponent.hasPrefix("\(file)-") }),
              let data = try? Data(contentsOf: url),
              let descriptor = CTFontManagerCreateFontDescriptorFromData(data as CFData) else { return nil }
        let font = CTFontCreateWithFontDescriptor(descriptor, 19, nil) as UIFont
        let text = NSAttributedString(string: "Aa", attributes: [.font: font])
        // On one baseline: the typefaces' own line heights differ.
        let size = CGSize(width: ceil(text.size().width), height: 20)
        return UIGraphicsImageRenderer(size: size).image { _ in
            text.draw(at: CGPoint(x: 0, y: 17 - font.ascender))
        }.withRenderingMode(.alwaysTemplate)
    }

    /// This many lines in the same height: no symbol shows spacing by degrees.
    private static func spacedLines(_ count: Int) -> UIImage {
        let size = CGSize(width: 20, height: 18)
        return UIGraphicsImageRenderer(size: size).image { _ in
            let path = UIBezierPath()
            path.lineWidth = 1.6
            path.lineCapStyle = .round
            for line in 0..<count {
                let y = 1 + (size.height - 2) * CGFloat(line) / CGFloat(count - 1)
                path.move(to: CGPoint(x: 1, y: y))
                path.addLine(to: CGPoint(x: size.width - 1, y: y))
            }
            path.stroke()
        }.withRenderingMode(.alwaysTemplate)
    }

    /// Text size, theme, pages or scrolling, typeface and spacing. Kept open throughout: the
    /// page changes behind it as people tap.
    /// `compact`: a landscape iPhone, where the title's line is what the last
    /// row would scroll for.
    static func font(_ state: ChromeState, compact: Bool = false, send: @escaping (String) -> Void) -> UIMenu {
        let size = row([
            action("Diminuir texto", "textformat.size.smaller", "font-decrease", keepsOpen: true, send: send),
            action("Aumentar texto", "textformat.size.larger", "font-increase", keepsOpen: true, send: send),
        ])

        var sections = [size]
        if let readingFont = state.readingFont {
            func preview(_ id: String) -> UIImage? { fontPreviews[id] ?? UIImage(systemName: "textformat") }
            sections.append(choices("reading-font", chosen: readingFont, [
                ("literata", "Literata", preview("literata")),
                ("atkinson", "Atkinson", preview("atkinson")),
                // Its name, OpenDyslexic, takes two lines, and the menu then sets the
                // other two off centre.
                ("opendyslexic", "Dislexia", preview("opendyslexic"))
            ], send: send))
        }
        if let textSpacing = state.textSpacing {
            sections.append(choices("text-spacing", chosen: textSpacing, [
                ("normal", "Normal", spacedLines(5)),
                ("wide", "Amplo", spacedLines(4)),
                ("wider", "Muito amplo", spacedLines(3))
            ], send: send))
        }
        // Justified or ragged-right, the current one marked; the web app toggles.
        if let raggedText = state.raggedText {
            let alignments = [(false, "Justificado", "text.justify"),
                              (true, "À esquerda", "text.alignleft")]
            sections.append(row(alignments.map { ragged, title, symbol in
                let choice = UIAction(title: title, image: UIImage(systemName: symbol)) { _ in
                    if ragged != raggedText { send("text-align") }
                }
                if #available(iOS 16.0, *) {
                    choice.attributes.insert(.keepsMenuPresented)
                }
                choice.state = ragged == raggedText ? .on : .off
                return choice
            }))
        }
        // The theme: its three choices, the current one marked.
        let themes = [("system", "Automático", "circle.lefthalf.filled"),
                      ("light", "Claro", "sun.max"),
                      ("dark", "Escuro", "moon")]
        let theme = row(themes.map { mode, title, symbol in
            let choice = action(title, symbol, "theme-\(mode)", keepsOpen: true, send: send)
            choice.state = mode == state.themeMode ? .on : .off
            return choice
        })

        sections.append(theme)
        // Pages or scrolling, the current one marked; the web app toggles.
        if let viewMode = state.viewMode {
            let modes = [("paged", "Página a página", "book"),
                         ("scrolling", "Texto contínuo", "arrow.up.and.down.text.horizontal")]
            sections.append(row(modes.map { mode, title, symbol in
                let choice = UIAction(title: title, image: UIImage(systemName: symbol)) { _ in
                    if mode != viewMode { send("view-mode") }
                }
                if #available(iOS 16.0, *) {
                    choice.attributes.insert(.keepsMenuPresented)
                }
                choice.state = mode == viewMode ? .on : .off
                return choice
            }))
        }
        return UIMenu(title: compact ? "" : "Texto e aparência", children: sections)
    }

    /// Builds the reader's more menu, with reading actions followed by app
    /// actions and the version's small print. State controls action
    /// availability; selecting an enabled action passes its identifier to `send`.
    static func make(_ state: ChromeState, onBar: Set<BarButton> = [], send: @escaping (String) -> Void) -> UIMenu {
        let autoScroll = action("Deslocamento automático", "chevron.down.2", "auto-scroll", send: send)
        autoScroll.state = state.autoScrollVisible ? .on : .off
        if !state.autoScrollAvailable || state.playerOn {
            autoScroll.attributes.insert(.disabled)
        }
        // A page that can't have it at all (the pastoral index) leaves it out;
        // a chapter in pages shows it disabled.
        var reading: [UIMenuElement] = []
        // What the bar had no room for, in its order, then what is only ever here.
        if !onBar.contains(.search), state.search { reading.append(action("Pesquisar", "magnifyingglass", "search", send: send)) }
        if !onBar.contains(.bookmarks) { reading.append(action("Marcadores", "bookmark", "bookmarks", send: send)) }
        if !onBar.contains(.listen), state.listenAvailable {
            reading.append(action(state.listening ? "Fechar o leitor" : "Ouvir este capítulo", "headphones", "listen", send: send))
        }
        if !onBar.contains(.appearance) {
            let appearance = font(state, send: send)
            reading.append(UIMenu(title: "Texto e aparência", image: UIImage(systemName: "textformat.size"), children: appearance.children))
        }
        if !onBar.contains(.autoScroll), state.autoScrollAvailable || state.viewMode != nil { reading.append(autoScroll) }
        // The reading plan's page, read and heard a little each day.
        // The +365 star, the podcast's own mark (owner), as a template like the symbols around it.
        if !onBar.contains(.podcast) {
            let plan = action("+365: ler um pouco por dia", "calendar", "plan", send: send)
            plan.image = podcastStar(state) ?? plan.image
            if #available(iOS 16.0, *) {
                plan.subtitle = state.podcastUpToDate ? "Leituras em dia" : state.podcastBadge ? "Por ler hoje" : nil
            }
            reading.append(plan)
        }
        if state.canShare, !onBar.contains(.share) {
            reading.append(action("Partilhar", "square.and.arrow.up", "share", send: send))
        }
        reading.append(action("As minhas notas", "note.text", "my-notes", send: send))
        var app: [UIMenuElement] = [
            action("Como usar a app", "questionmark.circle", "help", send: send),
            action("Sobre a Bíblia", "info.circle", "about", send: send),
        ]
        if state.canReport {
            app.append(action("Reportar erro", "exclamationmark.bubble", "report", send: send))
        }
        app.append(action("Política de Privacidade", "hand.raised", "privacy", send: send))
        // Two groups with a divider, as the HIG asks of menus: what to do with
        // the reading, then the app's help and legal pages. Inline sections,
        // not submenus. The version's small print ends it.
        var sections = [
            UIMenu(options: .displayInline, children: reading),
            UIMenu(options: .displayInline, children: app),
        ]
        if let version = versionSection(buildVersion: state.buildVersion) {
            sections.append(version)
        }
        return UIMenu(children: sections)
    }
}
