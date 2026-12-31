import AVFoundation
import CoreText
import MediaPlayer
import UIKit

/// What the lock screen's artwork shows (CoverArt in src/app/utils/cover-art.ts): a card drawn by
/// `CoverArtRenderer` following cover-art/SPEC.md.
/// Who speaks in an episode; `instagram` is the handle without the "@".
struct CoverSpeaker: Equatable {
    var name: String
    var instagram: String? = nil
    /// What they do, before the first name: «Leitura por», «Reflexão de» (owner).
    var credit: String? = nil

    /// «Reflexão de Pe. João Moita @handle»: «Padre» short, the handle only when there is one.
    var label: String {
        let short = name.hasPrefix("Padre ") ? "Pe. " + name.dropFirst("Padre ".count) : name
        let named = instagram.map { "\(short) @\($0)" } ?? short
        return credit.map { "\($0) \(named)" } ?? named
    }
}

enum CoverArt: Equatable {
    case chapter(colourway: String, book: String, chapter: Int, liturgical: String?, speakers: [CoverSpeaker] = [])
    case plan(day: Int?, stage: String, title: String, subtitle: String?, speakers: [CoverSpeaker] = [])

    /// The bridge's speakers: entries without a name are dropped.
    static func speakers(_ value: Any?, credit: Any? = nil) -> [CoverSpeaker] {
        var list = (value as? [[String: Any]] ?? []).compactMap { entry -> CoverSpeaker? in
            guard let name = entry["name"] as? String, !name.isEmpty else { return nil }
            return CoverSpeaker(name: name, instagram: (entry["instagram"] as? String).flatMap { $0.isEmpty ? nil : $0 })
        }
        if !list.isEmpty, let credit = credit as? String, !credit.isEmpty { list[0].credit = credit }
        return list
    }

    init?(_ object: [String: Any]?) {
        guard let object, let kind = object["kind"] as? String else { return nil }
        switch kind {
        case "chapter":
            guard let colourway = object["colourway"] as? String, let book = object["book"] as? String,
                let chapter = (object["chapter"] as? NSNumber)?.intValue
            else { return nil }
            self = .chapter(colourway: colourway, book: book, chapter: chapter, liturgical: object["liturgical"] as? String,
                speakers: Self.speakers(object["speakers"], credit: object["credit"]))
        case "plan":
            guard let title = object["title"] as? String else { return nil }
            self = .plan(
                day: (object["day"] as? NSNumber)?.intValue, stage: object["stage"] as? String ?? "reading", title: title,
                subtitle: object["subtitle"] as? String, speakers: Self.speakers(object["speakers"], credit: object["credit"]))
        default:
            return nil
        }
    }

    /// Stands for the art in the caches: every field is in it.
    var key: String { "\(self)" }

    /// Every art has the lock screen's tall, looping 3:4 artwork, its card.
    var loops: Bool { true }
}

/// A title's size and lines.
struct TitleFit: Equatable {
    var size: CGFloat
    var lines: [String]
}

/// The loop's movements, each periodic in phase (0 to 1) and at rest at phase 0, so the still is the first frame.
enum Motion {
    /// The glow's centre: once round a small circle.
    static func glowCentre(_ phase: CGFloat, around centre: CGPoint = CGPoint(x: 900, y: 1000)) -> CGPoint {
        let angle = 2 * .pi * phase
        return CGPoint(x: centre.x + 70 * sin(angle), y: centre.y + 45 * (1 - cos(angle)))
    }

    /// 0 at phase 0 and 1, 1 half-way.
    static func swell(_ phase: CGFloat) -> CGFloat { (1 - cos(2 * .pi * phase)) / 2 }

    /// A sparkle's opacity (times its own) and how far it has risen: each twinkles twice a loop, out of step.
    static func sparkle(_ index: Int, _ phase: CGFloat, fadeIn: Bool = false) -> (opacity: CGFloat, rise: CGFloat) {
        let offset = CGFloat(index) * 0.137
        let wave = (1 - cos(2 * .pi * (2 * phase + offset))) / 2 - (1 - cos(2 * .pi * offset)) / 2
        let rise = 14 * sin(2 * .pi * phase + CGFloat(index))  - 14 * sin(CGFloat(index))
        if fadeIn { return (swell(phase) * (0.5 + 0.5 * (1 - cos(2 * .pi * (2 * phase + offset))) / 2), rise) }
        return (min(1, max(0.25, 1 - 0.75 * abs(wave))), rise)
    }

    /// Where the glint is across the logo (0 to 1) while it passes, late in the loop; nil otherwise.
    static func glint(_ phase: CGFloat) -> CGFloat? {
        let from: CGFloat = 0.6, to: CGFloat = 0.85
        guard phase > from, phase < to else { return nil }
        let t = (phase - from) / (to - from)
        return t * t * (3 - 2 * t)
    }
}

enum CoverArtRenderer {
    static let side: CGFloat = 1000
    static let cap: CGFloat = 0.701
    static let cream = "#FFF4D4"

    // MARK: Colourways (SPEC §2)

    struct Colourway {
        var stops: [String]
        var mid: CGFloat
        /// The light at the card's foot.
        var foot: String
        var text: String
        /// The dots, their glow and the icon's outline.
        var dots: String
        var light: Bool
    }

    static let colourways: [String: Colourway] = [
        "pentateuch": Colourway(stops: ["#9E5435", "#763A25", "#431E10"], mid: 0.42, foot: "#FFB777", text: cream, dots: cream, light: false),
        "historical": Colourway(stops: ["#4A7346", "#2E5132", "#152C1D"], mid: 0.42, foot: "#CFE08F", text: cream, dots: cream, light: false),
        "wisdom": Colourway(stops: ["#F8DC83", "#EBBB48", "#C98F23"], mid: 0.45, foot: "#FFF4D4", text: "#2A1A0A", dots: "#FFFFFF", light: true),
        "prophets": Colourway(stops: ["#9A3B48", "#6C2231", "#380E19"], mid: 0.42, foot: "#FFA08E", text: cream, dots: cream, light: false),
        "gospels": Colourway(stops: ["#EAF3F9", "#B4D0E3", "#7FAACB"], mid: 0.45, foot: "#FFF9E6", text: "#15212C", dots: "#FFFFFF", light: true),
        "letters": Colourway(stops: ["#2F7A7C", "#1C575C", "#0B3238"], mid: 0.42, foot: "#9BE3C8", text: cream, dots: cream, light: false),
        "apocalypse": Colourway(stops: ["#7B4B88", "#532D61", "#2A1336"], mid: 0.42, foot: "#F2AEDB", text: cream, dots: cream, light: false),
    ]

    /// x, y, r, opacity
    static let dots: [(CGFloat, CGFloat, CGFloat, CGFloat)] = [
        (118, 470, 9, 0.55), (300, 232, 6, 0.45), (585, 150, 12, 0.35), (905, 392, 8, 0.60), (820, 575, 16, 0.28),
        (668, 742, 7, 0.50), (930, 820, 11, 0.40), (505, 935, 6, 0.45), (742, 905, 5, 0.50), (395, 610, 5, 0.35),
    ]
    /// The dot that glows softly, as the +365 logo's star.
    static let star = 3
    /// The title's and the numeral's letter-spacing, of the em.
    static let tracking: CGFloat = -0.015

    // MARK: Fonts and text

    /// Literata (bundled variable font), weight on its wght axis, lining figures; the system serif if it's missing.
    static func serif(_ size: CGFloat, weight: CGFloat = 400, italic: Bool = false) -> CTFont {
        let name = italic ? "Literata-Italic" : "Literata-Regular"
        var descriptor = CTFontDescriptorCreateWithNameAndSize(name as CFString, size)
        descriptor = CTFontDescriptorCreateCopyWithVariation(descriptor, 0x7767_6874 as CFNumber, weight)  // 'wght'
        descriptor = CTFontDescriptorCreateCopyWithFeature(
            descriptor, kNumberCaseType as CFNumber, kUpperCaseNumbersSelector as CFNumber)
        return CTFontCreateWithFontDescriptor(descriptor, size, nil)
    }

    /// Satoshi, as the podcast's website (owner), from the web bundle by its file: its internal names are blank.
    private static let satoshi: [Bool: CTFontDescriptor] = Dictionary(uniqueKeysWithValues: [false, true].compactMap { bold in
        guard let url = Bundle.main.url(
                forResource: bold ? "Satoshi-Bold" : "Satoshi-Regular", withExtension: "ttf", subdirectory: "public/fonts/satoshi"),
              let descriptor = (CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor])?.first
        else { return nil }
        return (bold, descriptor)
    })

    /// The +365 day covers' faces: Satoshi, with PT Serif for the italic, and where Satoshi wasn't fetched.
    /// A chapter's card takes it for «BÍBLIA SAGRADA» and the speakers.
    static func podcastFont(_ size: CGFloat, bold: Bool = false, italic: Bool = false) -> CTFont {
        if !italic, let descriptor = satoshi[bold] { return CTFontCreateWithFontDescriptor(descriptor, size, nil) }
        return CTFontCreateWithName((italic ? "PTSerif-Italic" : bold ? "PTSerif-Bold" : "PTSerif-Regular") as CFString, size, nil)
    }

    static func podcastWidth(_ text: String, _ size: CGFloat, bold: Bool = false, italic: Bool = false) -> CGFloat {
        width(line(text, podcastFont(size, bold: bold, italic: italic), color("#000000")))
    }

    static func color(_ hex: String, _ alpha: CGFloat = 1) -> CGColor {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
        return CGColor(
            srgbRed: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255,
            blue: CGFloat(value & 255) / 255, alpha: alpha)
    }

    static func line(_ text: String, _ font: CTFont, _ color: CGColor, kern: CGFloat = 0) -> CTLine {
        var attributes: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): color,
        ]
        if kern != 0 { attributes[NSAttributedString.Key(kCTKernAttributeName as String)] = kern }
        return CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
    }

    static func width(_ line: CTLine) -> CGFloat { CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil)) }

    static func serifWidth(_ text: String, _ size: CGFloat, weight: CGFloat = 400, italic: Bool = false, kern: CGFloat = 0) -> CGFloat {
        width(line(text, serif(size, weight: weight, italic: italic), color("#000000"), kern: kern))
    }

    /// The text's baseline left-aligned at x, y down.
    static func draw(
        _ text: String, _ font: CTFont, _ color: CGColor, x: CGFloat, baseline: CGFloat, kern: CGFloat = 0, in context: CGContext
    ) {
        context.saveGState()
        context.translateBy(x: x, y: baseline)
        context.scaleBy(x: 1, y: -1)
        context.textMatrix = .identity
        context.textPosition = .zero
        CTLineDraw(line(text, font, color, kern: kern), context)
        context.restoreGState()
    }

    // MARK: Fit rules (SPEC §2.1, §3.1)

    /// Words, with a number or a "(" glued to the word before it and a leading number to the word after.
    static func units(_ text: String) -> [String] {
        var units: [String] = []
        for word in text.split(separator: " ").map(String.init) {
            if !units.isEmpty, let first = word.first, first.isNumber || first == "(" {
                units[units.count - 1] += " " + word
            } else {
                units.append(word)
            }
        }
        if units.count > 1, units[0].first?.isNumber == true {
            units[0] += " " + units[1]
            units.remove(at: 1)
        }
        return units
    }

    /// One line at the first size of `one` that fits; else two lines at the first size of `two` where
    /// a break fits, the narrowest widest line; else one line at `single`, then scaled down from `scaleFrom`.
    static func fit(
        _ text: String, maxWidth: CGFloat, one: [CGFloat], two: [CGFloat], single: [CGFloat], scaleFrom: CGFloat,
        measure: (String, CGFloat) -> CGFloat
    ) -> TitleFit {
        for size in one where measure(text, size) <= maxWidth { return TitleFit(size: size, lines: [text]) }
        let words = units(text)
        if words.count > 1 {
            for size in two {
                var best: (lines: [String], width: CGFloat)?
                for i in 1..<words.count {
                    let a = words[..<i].joined(separator: " "), b = words[i...].joined(separator: " ")
                    let w = max(measure(a, size), measure(b, size))
                    if w <= maxWidth, w < (best?.width ?? .infinity) { best = ([a, b], w) }
                }
                if let best { return TitleFit(size: size, lines: best.lines) }
            }
        }
        for size in single where measure(text, size) <= maxWidth { return TitleFit(size: size, lines: [text]) }
        return TitleFit(size: scaleFrom * maxWidth / measure(text, scaleFrom), lines: [text])
    }

    static func bold(_ text: String, _ size: CGFloat) -> CGFloat { serifWidth(text, size, weight: 700) }

    /// The chapter card's title (SPEC §2.1).
    static func chapterTitle(_ book: String, measure: (String, CGFloat) -> CGFloat = bold) -> TitleFit {
        fit(
            book, maxWidth: 820, one: [100, 92, 84, 76], two: [92, 84, 76, 68, 60], single: [68, 60], scaleFrom: 60,
            measure: measure)
    }

    static func numeralSize(_ chapter: Int) -> CGFloat { String(chapter).count >= 3 ? 345 : 430 }

    /// The psalm's "(18)": 112, down in steps of 4 to 56 until it ends by x = 910.
    static func liturgicalSize(_ text: String, startX: CGFloat, measure: (String, CGFloat) -> CGFloat = { serifWidth($0, $1) })
        -> CGFloat
    {
        var size: CGFloat = 112
        while size > 56, startX + measure(text, size) > 910 { size -= 4 }
        return size
    }

    static func wrap(_ text: String, maxWidth: CGFloat, size: CGFloat, italic: Bool, measure: ((String, CGFloat) -> CGFloat)? = nil)
        -> [String]
    {
        let measure = measure ?? { serifWidth($0, $1, italic: italic) }
        var lines: [String] = []
        var current = ""
        for word in text.split(separator: " ").map(String.init) {
            let next = current.isEmpty ? word : current + " " + word
            if current.isEmpty || measure(next, size) <= maxWidth {
                current = next
            } else {
                lines.append(current)
                current = word
            }
        }
        if !current.isEmpty { lines.append(current) }
        return lines
    }

    struct PlanLayout: Equatable {
        var title: TitleFit
        var subtitleSize: CGFloat
        var subtitle: [String]
    }

    /// The reading block (SPEC §3.1): at most three lines; with three, subtitle 40 and title at most 50.
    static func planLayout(
        title: String, subtitle: String?, intro: Bool,
        boldMeasure: (String, CGFloat) -> CGFloat = { podcastWidth($0, $1, bold: true) },
        italicMeasure: @escaping (String, CGFloat) -> CGFloat = { podcastWidth($0, $1, italic: true) }
    ) -> PlanLayout {
        func subtitleLines(_ size: CGFloat) -> [String] {
            guard let subtitle, !subtitle.isEmpty else { return [] }
            // The tagline breaks after its comma, as on the cover.
            var parts = [subtitle]
            if intro, let comma = subtitle.firstIndex(of: ",") {
                parts = [String(subtitle[...comma]), String(subtitle[subtitle.index(after: comma)...]).trimmingCharacters(in: .whitespaces)]
                    .filter { !$0.isEmpty }
            }
            return parts.flatMap { wrap($0, maxWidth: 625, size: size, italic: true, measure: italicMeasure) }
        }
        func titleFit(_ cap: CGFloat) -> TitleFit {
            fit(
                title, maxWidth: 625, one: [64, 58, 52].map { min($0, cap) }, two: [min(52, cap)], single: [], scaleFrom: min(52, cap),
                measure: boldMeasure)
        }
        var layout = PlanLayout(title: titleFit(64), subtitleSize: 46, subtitle: subtitleLines(46))
        guard layout.title.lines.count + layout.subtitle.count >= 3, !layout.subtitle.isEmpty else { return layout }
        layout = PlanLayout(title: titleFit(50), subtitleSize: 40, subtitle: subtitleLines(40))
        let allowed = max(1, 3 - layout.title.lines.count)
        // A little smaller before cut: «…um dia de cada…» lacked only «vez.» (owner).
        // One line left, the tagline whole on it, not broken at its comma.
        for size: CGFloat in [40, 38, 36, 34] where layout.subtitle.count > allowed {
            var lines = subtitleLines(size)
            if lines.count > allowed, allowed == 1, let subtitle, italicMeasure(subtitle, size) <= 625 { lines = [subtitle] }
            if lines.count <= allowed { layout.subtitle = lines; layout.subtitleSize = size }
        }
        if layout.subtitle.count > allowed {
            var words = layout.subtitle[(allowed - 1)...].joined(separator: " ").split(separator: " ").map(String.init)
            while words.count > 1, italicMeasure(words.joined(separator: " ") + "…", 40) > 625 { words.removeLast() }
            layout.subtitle = Array(layout.subtitle[..<(allowed - 1)]) + [words.joined(separator: " ") + "…"]
        }
        return layout
    }

    // MARK: Drawing

    static func render(_ art: CoverArt) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
        return renderer.image { context in draw(art, phase: 0, in: context.cgContext) }
    }

    /// The tall (3:4) art's height: the square's 1000 wide, its content in the middle.
    static let tallHeight: CGFloat = side * 4 / 3

    /// The 3:4 still, as the lock screen's full-screen artwork shows it.
    static func renderTall(_ art: CoverArt) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        // 1080 × 1440: exactly 3:4, which 1000 × 1333.3 can't be in whole pixels.
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1080, height: 1440), format: format)
        return renderer.image { context in
            context.cgContext.scaleBy(x: 1.08, y: 1.08)
            draw(art, phase: 0, tall: true, in: context.cgContext)
        }
    }

    /// A card's layers, bottom to top: the loop draws the still ones once (`CoverMotion.Stills`).
    enum Layer: CaseIterable {
        /// The +365 card's background.
        case ground
        /// The light: it moves as a whole, and the +365 card's comes and goes (`lightMove`, `lightAlpha`).
        case light
        /// The dots: they move.
        case dots
        /// A chapter's watermark and words; the +365 card's logo and its glow.
        case mark
        /// The light passing over the +365 logo: it moves.
        case glint
        /// The +365 card's words, and the speakers.
        case words
    }

    /// The art at `phase` (0 to 1) of its loop, in a UIKit-oriented 1000-wide context: 1000 high, or 1333 when tall,
    /// the background filling it and the square's content in the middle. Phase 0 is the still.
    static func draw(_ art: CoverArt, phase: CGFloat, tall: Bool = false, in ctx: CGContext) {
        for layer in Layer.allCases {
            ctx.saveGState()
            if layer == .light {
                let move = lightMove(phase)
                ctx.setAlpha(lightAlpha(art, phase))
                ctx.translateBy(x: move.x, y: move.y)
            }
            draw(layer, of: art, phase: phase, tall: tall, in: ctx)
            ctx.restoreGState()
        }
    }

    /// How far the light is from where it is at rest, and how strong.
    static func lightMove(_ phase: CGFloat) -> CGPoint { Motion.glowCentre(phase, around: .zero) }
    static func lightAlpha(_ art: CoverArt, _ phase: CGFloat) -> CGFloat {
        if case .plan = art { return Motion.swell(phase) * 0.22 }
        return 1
    }

    /// One layer; the light at rest and at its full strength, whatever the phase.
    static func draw(_ layer: Layer, of art: CoverArt, phase: CGFloat, tall: Bool, in ctx: CGContext) {
        if tall {
            if case .plan = art, layer == .ground {
                ctx.interpolationQuality = .low
                UIImage(named: "CoverBackground")?.draw(
                    in: CGRect(x: (side - tallHeight) / 2, y: 0, width: tallHeight, height: tallHeight))
            }
            ctx.translateBy(x: 0, y: (tallHeight - side) / 2)
        }
        switch art {
        case .chapter(let colourway, let book, let chapter, let liturgical, let speakers):
            drawChapter(
                layer, ctx, colourway: colourway, book: book, chapter: chapter, liturgical: liturgical, phase: phase)
            guard layer == .words else { return }
            // Under the book's name, over the numeral: its two lines end by 445, the numeral starts at 593.
            drawSpeakers(
                ctx, speakers, text: color((colourways[colourway] ?? colourways["pentateuch"]!).text), x: 90, centre: 532,
                width: 820)
        case .plan(let day, let stage, let title, let subtitle, let speakers):
            // Tall, its background was drawn whole already.
            if !tall, layer == .ground {
                ctx.interpolationQuality = .low
                UIImage(named: "CoverBackground")?.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
            }
            drawPlan(layer, ctx, day: day, intro: stage == "intro", title: title, subtitle: subtitle, phase: phase)
            guard layer == .words else { return }
            // Over «Dia», whose capital starts at 234.
            drawSpeakers(ctx, speakers, text: color(Self.cream), x: 285, centre: 150, width: 635)
        }
    }

    // MARK: Speakers (inside the square, on every card: the lock screen may crop, cover or blur the rest of the
    // tall one; the island's square shows them too (owner))

    static let speakerSizes: [CGFloat] = [38, 36, 34, 32, 30, 28]
    static let speakerWidth: CGFloat = 900

    /// The speakers' line(s): "Name @handle · Name" on one line at the largest size that fits `width`; else
    /// two lines (the speakers split where the widest line is narrowest) at the largest size they fit; else the
    /// smallest size, each line cut with "…". A lone speaker is one line, cut.
    static func speakersLayout(
        _ speakers: [CoverSpeaker], width speakerWidth: CGFloat = speakerWidth,
        measure: (String, CGFloat) -> CGFloat = { podcastWidth($0, $1) }
    )
        -> TitleFit?
    {
        let labels = speakers.map(\.label)
        guard !labels.isEmpty else { return nil }
        let one = labels.joined(separator: " · ")
        for size in speakerSizes where measure(one, size) <= speakerWidth { return TitleFit(size: size, lines: [one]) }
        let small = speakerSizes.last!
        func cut(_ text: String) -> String {
            guard measure(text, small) > speakerWidth else { return text }
            var chars = Array(text)
            while chars.count > 1, measure(String(chars) + "…", small) > speakerWidth { chars.removeLast() }
            return String(chars).trimmingCharacters(in: .whitespaces) + "…"
        }
        guard labels.count > 1 else { return TitleFit(size: small, lines: [cut(one)]) }
        func split(_ size: CGFloat) -> (lines: [String], width: CGFloat) {
            var best: (lines: [String], width: CGFloat)?
            for i in 1..<labels.count {
                let a = labels[..<i].joined(separator: " · "), b = labels[i...].joined(separator: " · ")
                let w = max(measure(a, size), measure(b, size))
                if w < (best?.width ?? .infinity) { best = ([a, b], w) }
            }
            return best!
        }
        for size in speakerSizes where split(size).width <= speakerWidth { return TitleFit(size: size, lines: split(size).lines) }
        return TitleFit(size: small, lines: split(small).lines.map(cut))
    }

    /// From `x` (centred when nil), the lines' block centred on y `centre`; static, drawn in every frame.
    private static func drawSpeakers(
        _ ctx: CGContext, _ speakers: [CoverSpeaker], text: CGColor, x: CGFloat?, centre: CGFloat, width: CGFloat
    ) {
        guard let fit = speakersLayout(speakers, width: width) else { return }
        let font = podcastFont(fit.size)
        let step = 1.3 * fit.size
        let top = centre - CGFloat(fit.lines.count - 1) * step / 2 + cap * fit.size / 2
        for (i, lineText) in fit.lines.enumerated() {
            let left = x ?? (side - Self.width(line(lineText, font, text))) / 2
            draw(lineText, font, text, x: left, baseline: top + CGFloat(i) * step, in: ctx)
        }
    }

    /// The icon's book, its pages with the cross cut out, large and faint, tilted off the bottom-right corner
    /// under the text, as the owner's promo cards have it. In a unit square, from the app's icon.
    static func watermarkPath() -> (pages: CGPath, cross: CGPath) {
        let pages = CGMutablePath()
        pages.addRect(CGRect(x: 0.149, y: 0.195, width: 0.320, height: 0.617))
        pages.addRect(CGRect(x: 0.492, y: 0.195, width: 0.344, height: 0.617))
        pages.addRect(CGRect(x: 0.368, y: 0.812, width: 0.038, height: 0.090))
        let cross = CGMutablePath()
        cross.addRect(CGRect(x: 0.492, y: 0.195, width: 0.072, height: 0.617))
        cross.addRect(CGRect(x: 0.368, y: 0.313, width: 0.320, height: 0.074))
        return (pages, cross)
    }

    /// Static, the same in every frame: drawn whole on the square card, and past it on the tall one.
    private static func drawWatermark(_ ctx: CGContext, _ fill: CGColor) {
        let shape = watermarkPath()
        ctx.saveGState()
        ctx.translateBy(x: 330, y: 470)
        ctx.rotate(by: -6 * .pi / 180)
        ctx.scaleBy(x: 1000, y: 1000)
        ctx.beginTransparencyLayer(auxiliaryInfo: nil)
        ctx.setFillColor(fill)
        ctx.addPath(shape.pages)
        ctx.fillPath()
        ctx.setBlendMode(.destinationOut)
        ctx.setFillColor(UIColor.black.cgColor)
        ctx.addPath(shape.cross)
        ctx.fillPath()
        ctx.endTransparencyLayer()
        ctx.restoreGState()
    }

    private static func drawChapter(
        _ layer: Layer, _ ctx: CGContext, colourway name: String, book: String, chapter: Int, liturgical: String?,
        phase: CGFloat
    ) {
        let way = colourways[name] ?? colourways["pentateuch"]!
        switch layer {
        case .light: drawChapterLight(ctx, way)
        case .dots: drawChapterDots(ctx, way, phase: phase)
        case .mark: drawChapterMark(ctx, way, book: book, chapter: chapter, liturgical: liturgical)
        case .ground, .glint, .words: break
        }
    }

    private static func drawChapterLight(_ ctx: CGContext, _ way: Colourway) {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let stops = way.stops.map { color($0) }
        let glow = CGGradient(colorsSpace: space, colors: stops as CFArray, locations: [0, way.mid, 1])!
        let light = Motion.glowCentre(0)
        ctx.drawRadialGradient(
            glow, startCenter: light, startRadius: 0, endCenter: light, endRadius: 1250, options: [.drawsAfterEndLocation])
        // At the foot, shining through the watermark; on the dark cards smaller, as the cream numeral needs
        // 4.5:1 beside it, wherever the loop has the light.
        drawLight(
            ctx, at: CGPoint(x: light.x + 100, y: light.y + 80), r: way.light ? 700 : 540, way.foot, alpha: way.light ? 0.95 : 0.7,
            mid: 0.45, midAlpha: 0.35)
    }

    private static func drawChapterMark(
        _ ctx: CGContext, _ way: Colourway, book: String, chapter: Int, liturgical: String?
    ) {
        drawWatermark(ctx, way.light ? color(way.dots, 0.3) : color(way.text, 0.1))
        drawTopRow(ctx, way)
        // The icon still: a glint on it stepped at the loop's 12 fps (owner).
        let text = color(way.text)

        // Set a little tight; measured without, so it always fits.
        let title = chapterTitle(book)
        for (i, lineText) in title.lines.enumerated() {
            draw(
                lineText, serif(title.size, weight: 700), text, x: 90,
                baseline: 282 + cap * title.size + CGFloat(i) * 1.08 * title.size, kern: tracking * title.size, in: ctx)
        }
        let size = numeralSize(chapter)
        let numeral = String(chapter)
        draw(numeral, serif(size, weight: 700), text, x: 80, baseline: 900, kern: tracking * size, in: ctx)
        if let liturgical {
            let label = "(\(liturgical))"
            let x = 80 + serifWidth(numeral, size, weight: 700, kern: tracking * size) + 26
            let small = liturgicalSize(label, startX: x)
            draw(label, serif(small), color(way.text, 0.7), x: x, baseline: 900, in: ctx)
        }
    }

    /// A soft round light: `alpha` at its centre, `midAlpha` of it at `mid`, none at `r`.
    private static func drawLight(
        _ ctx: CGContext, at centre: CGPoint, r: CGFloat, _ hex: String, alpha: CGFloat, mid: CGFloat, midAlpha: CGFloat
    ) {
        let gradient = CGGradient(
            colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
            colors: [color(hex, alpha), color(hex, alpha * midAlpha), color(hex, 0)] as CFArray, locations: [0, mid, 1])!
        ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0, endCenter: centre, endRadius: r, options: [])
    }

    /// A chapter's dots, one of them glowing as the +365 logo's star.
    private static func drawChapterDots(_ ctx: CGContext, _ way: Colourway, phase: CGFloat) {
        for (i, (x, y, r, base)) in dots.enumerated() {
            let (opacity, rise) = Motion.sparkle(i, phase)
            let centre = CGPoint(x: x, y: y - rise)
            if i == star {
                drawLight(ctx, at: centre, r: r * 17, way.dots, alpha: (way.light ? 0.634 : 0.396) * opacity, mid: 0.45, midAlpha: 0.36)
            }
            drawLight(ctx, at: centre, r: r, way.dots, alpha: base * 1.4 * opacity, mid: 0.4, midAlpha: 0.8)
        }
    }

    private static func drawDots(_ ctx: CGContext, _ hex: String, phase: CGFloat, fadeIn: Bool = false) {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let gradient = CGGradient(
            colorsSpace: space, colors: [color(hex, 1), color(hex, 0.6), color(hex, 0)] as CFArray, locations: [0, 0.35, 1])!
        for (i, (x, y, r, base)) in dots.enumerated() {
            let (opacity, rise) = Motion.sparkle(i, phase, fadeIn: fadeIn)
            ctx.saveGState()
            ctx.setAlpha(base * opacity)
            let centre = CGPoint(x: x, y: y - rise)
            ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0, endCenter: centre, endRadius: r, options: [])
            ctx.restoreGState()
        }
    }

    private static func drawTopRow(_ ctx: CGContext, _ way: Colourway) {
        let rect = CGRect(x: 90, y: 84, width: 112, height: 112)
        let path = UIBezierPath(roundedRect: rect, cornerRadius: 25)
        if let icon = appIcon {
            ctx.saveGState()
            path.addClip()
            icon.draw(in: rect)
            ctx.restoreGState()
        }
        UIColor(cgColor: color(way.dots, way.light ? 0.85 : 0.4)).setStroke()
        path.lineWidth = 2
        path.stroke()
        draw("BÍBLIA SAGRADA", podcastFont(31, bold: true), color(way.text), x: 232, baseline: 151, kern: 4.2, in: ctx)
    }

    static let appIcon: UIImage? = Bundle.main.path(forResource: "maskable_icon_x512", ofType: "png", inDirectory: "public/icons")
        .flatMap { UIImage(contentsOfFile: $0) }

    private static let logoRect = CGRect(x: 71.7, y: 371.7, width: 857.3, height: 354)

    /// The logo as the glint's band is cut by it: scaled down once, not in each frame it passes.
    private static let glintMask: CGImage? = UIImage(named: "CoverLogo").flatMap { logo in
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        return UIGraphicsImageRenderer(bounds: logoRect, format: format).image { _ in logo.draw(in: logoRect) }.cgImage
    }

    /// The +365 card the lock screen shows tall (its background drawn whole already): logo, day and reading,
    /// with a drifting light, sparkles and a glint on the logo as it loops.
    private static func drawPlan(
        _ layer: Layer, _ ctx: CGContext, day: Int?, intro: Bool, title: String, subtitle: String?, phase: CGFloat
    ) {
        ctx.interpolationQuality = .low
        switch layer {
        case .ground: break
        case .light:
            // A soft light drifting over the background: none in the still.
            let light = Motion.glowCentre(0, around: CGPoint(x: 700, y: 260))
            let warm = CGGradient(
                colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                colors: [color(Self.cream), color(Self.cream, 0)] as CFArray, locations: [0, 1])!
            ctx.drawRadialGradient(warm, startCenter: light, startRadius: 0, endCenter: light, endRadius: 620, options: [])
        case .dots:
            // None in the still either.
            if phase > 0 { drawDots(ctx, Self.cream, phase: phase, fadeIn: true) }
        case .mark:
            // The website's glow round the logo's star, in every frame.
            let star = CGPoint(x: 140.5, y: 556.6)
            let halo = CGGradient(
                colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                colors: [color(Self.cream, 0.45), color(Self.cream, 0.16), color(Self.cream, 0)] as CFArray,
                locations: [0, 0.45, 1])!
            ctx.drawRadialGradient(halo, startCenter: star, startRadius: 0, endCenter: star, endRadius: 190, options: [])
            UIImage(named: "CoverLogo")?.draw(in: logoRect)
        case .glint:
            guard let glint = Motion.glint(phase), let logo = glintMask else { return }
            drawGlint(ctx, at: glint, in: logoRect, strength: 0.6) { band in
                // Pixel on pixel: drawn at the logo's fractional place, it was resampled, its edges off.
                band.concatenate(band.ctm.inverted())
                band.draw(logo, in: CGRect(x: 0, y: 0, width: logo.width, height: logo.height))
            }
        case .words: drawPlanWords(ctx, day: day, intro: intro, title: title, subtitle: subtitle)
        }
    }

    private static func drawPlanWords(_ ctx: CGContext, day: Int?, intro: Bool, title: String, subtitle: String?) {
        let cream = color(Self.cream)
        // «Dia 365» in the italic, as the website heads each day.
        if let day { draw("Dia \(day)", podcastFont(120, italic: true), cream, x: 285, baseline: 318, in: ctx) }

        let layout = planLayout(title: title, subtitle: subtitle, intro: intro)
        let step = 1.2 * layout.subtitleSize
        let first = 914 - CGFloat(max(0, layout.subtitle.count - 1)) * step
        for (i, lineText) in layout.subtitle.enumerated() {
            draw(lineText, podcastFont(layout.subtitleSize, italic: true), cream, x: 285, baseline: first + CGFloat(i) * step, in: ctx)
        }
        let last = layout.subtitle.isEmpty ? 914 : first - (step + 8)
        let lines = layout.title.lines
        for (i, lineText) in lines.enumerated() {
            let back = CGFloat(lines.count - 1 - i) * 1.08 * layout.title.size
            // Set tight, as the website's headings; measured without, so it always fits.
            draw(
                lineText, podcastFont(layout.title.size, bold: true), cream, x: 285, baseline: last - back,
                kern: -0.02 * layout.title.size, in: ctx)
        }
    }

    /// A bright diagonal band at `at` (0 to 1 across) over `rect`, kept to the shape `mask` draws.
    private static func drawGlint(
        _ ctx: CGContext, at: CGFloat, in rect: CGRect, strength: CGFloat, mask: (CGContext) -> Void
    ) {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        let band = UIGraphicsImageRenderer(bounds: rect, format: format).image { context in
            let layer = context.cgContext
            let width = rect.width * 0.35 + rect.height * 0.3
            let x = rect.minX - width + at * (rect.width + 2 * width)
            let space = CGColorSpace(name: CGColorSpace.sRGB)!
            let shine = CGGradient(
                colorsSpace: space,
                colors: [color("#FFFFFF", 0), color("#FFFFFF", strength), color("#FFFFFF", 0)] as CFArray,
                locations: [0, 0.5, 1])!
            // The band leans as the promo's glint does: its start and end points apart in x and y.
            let lean = rect.height * 0.5
            layer.drawLinearGradient(
                shine, start: CGPoint(x: x - width / 2, y: rect.minY + lean),
                end: CGPoint(x: x + width / 2, y: rect.minY - lean + rect.height * 0.2), options: [])
            layer.setBlendMode(.destinationIn)
            layer.setFillColor(UIColor.white.cgColor)
            mask(layer)
        }
        band.draw(in: rect, blendMode: .screen, alpha: 1)
    }

    // MARK: Island mark: what the Dynamic Island shows beside a chapter's loop, too small for the card: the app's icon

    private static let islandArtworks = NSCache<NSString, MPMediaItemArtwork>()

    /// The mark as now-playing artwork. (The system asks for one size, ~768 px, and scales it for the
    /// island itself: the size can't pick the mark.)
    static func islandArtwork(_ art: CoverArt) -> MPMediaItemArtwork {
        let key = art.key as NSString
        if let hit = islandArtworks.object(forKey: key) { return hit }
        let artwork = MPMediaItemArtwork(boundsSize: CGSize(width: side, height: side)) { _ in islandImage(art) }
        islandArtworks.setObject(artwork, forKey: key)
        return artwork
    }

    static func renderIsland(_ art: CoverArt) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
        return renderer.image { context in
            // The card itself: iOS shows this one square artwork in the Dynamic Island, expanded or not, and in
            // the lock screen's compact player alike, and the owner wants the card there (the full +365 logo; a
            // chapter's book and number, not the app's icon alone).
            draw(art, phase: 0, in: context.cgContext)
        }
    }

    // MARK: Caches

    private static let images = NSCache<NSString, UIImage>()
    private static let artworks = NSCache<NSString, MPMediaItemArtwork>()

    private static let tallImages = NSCache<NSString, UIImage>()
    private static let islandImages = NSCache<NSString, UIImage>()

    static func islandImage(_ art: CoverArt) -> UIImage {
        let key = art.key as NSString
        if let hit = islandImages.object(forKey: key) { return hit }
        let image = renderIsland(art)
        islandImages.setObject(image, forKey: key)
        return image
    }

    static func tallImage(_ art: CoverArt) -> UIImage {
        let key = art.key as NSString
        if let hit = tallImages.object(forKey: key) { return hit }
        let image = renderTall(art)
        tallImages.setObject(image, forKey: key)
        return image
    }

    static func image(_ art: CoverArt) -> UIImage {
        let key = art.key as NSString
        if let hit = images.object(forKey: key) { return hit }
        let image = render(art)
        images.setObject(image, forKey: key)
        return image
    }

    /// The system asks for the image when it needs it, off the main thread; nil art leaves the caller's fallback.
    static func artwork(_ art: CoverArt?) -> MPMediaItemArtwork? {
        guard let art else { return nil }
        let key = art.key as NSString
        if let hit = artworks.object(forKey: key) { return hit }
        let artwork = MPMediaItemArtwork(boundsSize: CGSize(width: side, height: side)) { _ in image(art) }
        artworks.setObject(artwork, forKey: key)
        return artwork
    }
}

// MARK: Animated artwork (iOS 26: the lock screen loops a short local video)


enum CoverMotion {
    static let seconds = 8
    /// 12, not 24: each frame is a 900 × 1200 drawing, and the drift is slow (battery: the
    /// iPhone Air reported 90 s bursts at full CPU writing loops).
    static let fps = 12
    /// 3:4, the only shape the iPhone's lock screen animates.
    // About the phone's width (owner: the +365 covers looked low-res at 600 × 800).
    static let width = 900
    static let height = 1200

    /// Bumped with the loop's look; the file name and the lock screen's artworkID share it (review: one was still v2).
    static let version = "v11"
    // v4: the tall card names the speakers. v7: inside the square, clear of the lock screen's player and clock. v8: the icon still. v9: the book's watermark. v10: a tagline a little smaller before cut. v11: a chapter's light at the foot, one dot glowing.

    private static let folder: URL = {
        let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("cover-motion", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    /// One file per art and version of the loop; the name hashes the art's key.
    /// v3: the chapter glint kept to the icon (v2 loops lit its square corners).
    static func file(_ art: CoverArt) -> URL {
        var hash: UInt64 = 1_469_598_103_934_665_603
        for byte in "\(version)|\(art.key)".utf8 { hash = (hash ^ UInt64(byte)) &* 1_099_511_628_211 }
        return folder.appendingPathComponent(String(hash, radix: 36)).appendingPathExtension("mp4")
    }

    /// One loop written at a time, off the cooperative pool (the writer blocks).
    private static let queue = DispatchQueue(label: "org.capuchinhos.biblia.cover-motion", qos: .utility)
    /// How many loops Caches keeps, the newest.
    static let kept = 40

    /// The loop's video, written once and kept in Caches; nil if it can't be (the app in the background has no
    /// video encoder: the loop must have been written while it was open, as `prepare` does).
    static func video(_ art: CoverArt) async -> URL? {
        let url = file(art)
        if FileManager.default.fileExists(atPath: url.path) { return url }
        return await withCheckedContinuation { done in queue.async { done.resume(returning: make(art)) } }
    }

    /// Writes the loops of what is about to play, while the app is open to encode them.
    /// `arts` in the order they play from now: every still, but a loop only for the first `looping`,
    /// what plays and what's next (battery); the rest are written as they come near.
    static func prepare(_ arts: [CoverArt], looping: Int = 2) {
        var seen = Set<String>()
        let unique = arts.filter { seen.insert($0.key).inserted }
        // The stills first, all of them, quickly: at a part's start its cover
        // is swapped in at once, not drawn then (owner: a smoother change).
        DispatchQueue.global(qos: .userInitiated).async {
            for art in unique {
                _ = CoverArtRenderer.image(art)
                guard art.loops else { continue }
                _ = CoverArtRenderer.tallImage(art)
                _ = CoverArtRenderer.islandImage(art)
            }
        }
        guard #available(iOS 26.0, *) else { return }
        for art in unique.prefix(looping) where art.loops { queue.async { _ = make(art) } }
    }

    private static func make(_ art: CoverArt) -> URL? {
        let url = file(art)
        if FileManager.default.fileExists(atPath: url.path) { return url }
        let partial = url.deletingPathExtension().appendingPathExtension("partial.mp4")
        try? FileManager.default.removeItem(at: partial)
        guard write(art, to: partial) else {
            try? FileManager.default.removeItem(at: partial)
            return nil
        }
        try? FileManager.default.moveItem(at: partial, to: url)
        prune()
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    /// Keeps the newest `kept` loops; half-written ones go too.
    private static func prune() {
        let keys: [URLResourceKey] = [.contentModificationDateKey]
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys)
        else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: Set(keys)).contentModificationDate) ?? .distantPast) }
        for (url, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(kept) { try? FileManager.default.removeItem(at: url) }
    }

    /// A frame's bitmap over `data`, or its own when nil.
    private static func bitmap(_ data: UnsafeMutableRawPointer?, width: Int, height: Int, bytesPerRow: Int) -> CGContext? {
        CGContext(
            data: data, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bytesPerRow,
            space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    }

    /// `margin`: pixels drawn beyond the frame on every side.
    private static func draw(
        _ layer: CoverArtRenderer.Layer, of art: CoverArt, phase: CGFloat, margin: Int = 0, in ctx: CGContext
    ) {
        let width = CGFloat(ctx.width - 2 * margin), height = CGFloat(ctx.height - 2 * margin)
        ctx.saveGState()
        // UIKit's orientation and the art's 1000-point square.
        ctx.translateBy(x: CGFloat(margin), y: CGFloat(margin) + height)
        ctx.scaleBy(x: width / CoverArtRenderer.side, y: -height / CoverArtRenderer.tallHeight)
        UIGraphicsPushContext(ctx)
        CoverArtRenderer.draw(layer, of: art, phase: phase, tall: true, in: ctx)
        UIGraphicsPopContext()
        ctx.restoreGState()
    }

    /// The layers whose drawing doesn't change, drawn once at the frame's size: redrawn for each of the loop's
    /// 96 frames they took over 14 s of CPU on the iPhone Air. The light is among them, only moved about.
    struct Stills {
        /// The +365 card's light is a mask to fill: dimming its image in each frame took longer than drawing it anew.
        fileprivate var images: [CoverArtRenderer.Layer: CGImage] = [:]
        /// The light's room to move, in pixels: it goes 90 of the art's 1000 points at most.
        fileprivate let margin: Int

        /// Nil when there is no memory for them.
        init?(_ art: CoverArt, width: Int, height: Int) {
            margin = width / 10
            for layer in [CoverArtRenderer.Layer.ground, .light, .mark, .words] {
                let beyond = layer == .light ? margin : 0
                let wide = width + 2 * beyond, high = height + 2 * beyond
                if layer == .light, case .plan = art {
                    guard
                        let ctx = CGContext(
                            data: nil, width: wide, height: high, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue)
                    else { return nil }
                    CoverMotion.draw(layer, of: art, phase: 0, margin: beyond, in: ctx)
                    // An image mask paints where it is 0: the other way round.
                    guard let alpha = ctx.makeImage()?.dataProvider,
                        let mask = CGImage(
                            maskWidth: wide, height: high, bitsPerComponent: 8, bitsPerPixel: 8,
                            bytesPerRow: ctx.bytesPerRow, provider: alpha, decode: [1, 0], shouldInterpolate: false)
                    else { return nil }
                    images[layer] = mask
                } else {
                    guard let ctx = CoverMotion.bitmap(nil, width: wide, height: high, bytesPerRow: 0) else { return nil }
                    CoverMotion.draw(layer, of: art, phase: 0, margin: beyond, in: ctx)
                    guard let image = ctx.makeImage() else { return nil }
                    images[layer] = image
                }
            }
        }
    }

    /// Frame `index` of `count` drawn into a pixel buffer, of the size `stills` was drawn for.
    static func frame(_ art: CoverArt, stills: Stills, index: Int, count: Int, into buffer: CVPixelBuffer) {
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard
            let ctx = bitmap(
                CVPixelBufferGetBaseAddress(buffer), width: CVPixelBufferGetWidth(buffer),
                height: CVPixelBufferGetHeight(buffer), bytesPerRow: CVPixelBufferGetBytesPerRow(buffer))
        else { return }
        let phase = CGFloat(index) / CGFloat(count)
        for layer in CoverArtRenderer.Layer.allCases {
            guard let still = stills.images[layer] else {
                draw(layer, of: art, phase: phase, in: ctx)
                continue
            }
            var place = CGRect(x: 0, y: 0, width: ctx.width, height: ctx.height)
            ctx.saveGState()
            if layer == .light {
                // By whole pixels: the light is far too soft to show the rest.
                let move = CoverArtRenderer.lightMove(phase), scale = CGFloat(ctx.width) / CoverArtRenderer.side
                place = place.insetBy(dx: -CGFloat(stills.margin), dy: -CGFloat(stills.margin))
                    .offsetBy(dx: (move.x * scale).rounded(), dy: -(move.y * scale).rounded())
            }
            if still.isMask {
                ctx.clip(to: place, mask: still)
                ctx.setFillColor(CoverArtRenderer.color(CoverArtRenderer.cream, CoverArtRenderer.lightAlpha(art, phase)))
                ctx.fill(place)
            } else {
                ctx.draw(still, in: place)
            }
            ctx.restoreGState()
        }
    }

    private static func write(_ art: CoverArt, to url: URL) -> Bool {
        guard let writer = try? AVAssetWriter(outputURL: url, fileType: .mp4) else { return false }
        let input = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
                AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 4_000_000],
            ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: input,
            sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
            ])
        writer.add(input)
        guard writer.startWriting() else { return false }
        writer.startSession(atSourceTime: .zero)
        let count = seconds * fps
        guard let stills = Stills(art, width: width, height: height) else {
            writer.cancelWriting()
            return false
        }
        for index in 0..<count {
            // In the background the encoder never gets ready: give up rather than wait for ever.
            let deadline = Date().addingTimeInterval(3)
            while !input.isReadyForMoreMediaData {
                if writer.status != .writing || Date() > deadline {
                    writer.cancelWriting()
                    return false
                }
                Thread.sleep(forTimeInterval: 0.002)
            }
            guard let pool = adaptor.pixelBufferPool else { return false }
            var buffer: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
            guard let buffer else { return false }
            let drawing = Date()
            frame(art, stills: stills, index: index, count: count, into: buffer)
            // As long a rest as the frame took: flat out, a loop held a core for most of a minute and iOS
            // killed the app for it (over 80% of a core for a minute, the owner's iPhone Air).
            Thread.sleep(forTimeInterval: Date().timeIntervalSince(drawing))
            if !adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(index), timescale: CMTimeScale(fps))) {
                return false
            }
        }
        input.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        if done.wait(timeout: .now() + 10) == .timedOut {
            writer.cancelWriting()
            return false
        }
        return writer.status == .completed
    }

    private static let artworks = NSCache<NSString, AnyObject>()

    /// The 3:4 animated artwork, where the system shows one; nil art or an older iOS leaves the still.
    static func artwork(_ art: CoverArt?) -> Any? {
        guard #available(iOS 26.0, *), let art, art.loops,
            MPNowPlayingInfoCenter.supportedAnimatedArtworkKeys.contains(MPNowPlayingInfoProperty3x4AnimatedArtwork)
        else { return nil }
        let key = art.key as NSString
        if let hit = artworks.object(forKey: key) { return hit }
        let artwork = MPMediaItemAnimatedArtwork(
            artworkID: "\(CoverMotion.version)|\(art.key)",
            previewImageRequestHandler: { _ in CoverArtRenderer.tallImage(art) },
            videoAssetFileURLRequestHandler: { _ in await video(art) })
        artworks.setObject(artwork, forKey: key)
        return artwork
    }

    /// Adds the animated artwork to now-playing info, where there is one. The lock screen then shows the loop
    /// (or its first frame) and the still artwork is only seen small, in the Dynamic Island: it becomes the mark.
    static func add(_ art: CoverArt?, to info: inout [String: Any]) {
        guard #available(iOS 26.0, *), let artwork = artwork(art), let art else { return }
        info[MPNowPlayingInfoProperty3x4AnimatedArtwork] = artwork
        info[MPMediaItemPropertyArtwork] = CoverArtRenderer.islandArtwork(art)
        // Written ahead, so it's there when the lock screen asks.
        prepare([art])
    }
}
