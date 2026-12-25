import AVFoundation
import CoreText
import MediaPlayer
import UIKit

/// What the lock screen's artwork shows (CoverArt in src/app/utils/cover-art.ts): a card drawn by
/// `CoverArtRenderer`, as cover-art-canvas.ts draws it on the web.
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
    static func glowCentre(_ phase: CGFloat, around centre: CGPoint = CGPoint(x: 700, y: 260)) -> CGPoint {
        let angle = 2 * .pi * phase
        return CGPoint(x: centre.x + 70 * sin(angle), y: centre.y + 45 * (1 - cos(angle)))
    }

    /// 0 at phase 0 and 1, 1 half-way.
    static func swell(_ phase: CGFloat) -> CGFloat { (1 - cos(2 * .pi * phase)) / 2 }

    /// A sparkle's opacity (times its own) and how far it has risen: each fades in from none, twinkling
    /// twice a loop, out of step.
    static func sparkle(_ index: Int, _ phase: CGFloat) -> (opacity: CGFloat, rise: CGFloat) {
        let offset = CGFloat(index) * 0.137
        let rise = 14 * sin(2 * .pi * phase + CGFloat(index)) - 14 * sin(CGFloat(index))
        return (swell(phase) * (0.5 + 0.5 * (1 - cos(2 * .pi * (2 * phase + offset))) / 2), rise)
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
    static let cap: CGFloat = 0.7
    static let cream = "#FFF4D4"

    // MARK: Colourways

    /// A part's flat colour and the light at its foot: none the podcast's royal blue.
    static let colourways: [String: (base: String, light: String)] = [
        "pentateuch": ("#A03A17", "#FFB36B"),
        "historical": ("#456117", "#D6E08A"),
        "wisdom": ("#7F5400", "#FFD766"),
        "prophets": ("#9B1B3C", "#FF9C8A"),
        "gospels": ("#085D85", "#BFE9EE"),
        "letters": ("#0B6B5E", "#9BE3C0"),
        "apocalypse": ("#5E2C91", "#F0A3D6"),
    ]

    /// Where the +365 logo's star is, and a chapter's book.
    static let mark = CGPoint(x: 140.5, y: 556.6)

    /// x, y, r, opacity
    static let dots: [(CGFloat, CGFloat, CGFloat, CGFloat)] = [
        (118, 470, 9, 0.55), (300, 232, 6, 0.45), (585, 150, 12, 0.35), (905, 392, 8, 0.60), (820, 575, 16, 0.28),
        (668, 742, 7, 0.50), (930, 820, 11, 0.40), (505, 935, 6, 0.45), (742, 905, 5, 0.50), (395, 610, 5, 0.35),
    ]

    // MARK: Fonts and text

    /// Satoshi, as the podcast's website (owner), from the web bundle by its file: its internal names are blank.
    private static let satoshi: [Bool: CTFontDescriptor] = Dictionary(uniqueKeysWithValues: [false, true].compactMap { bold in
        guard let url = Bundle.main.url(
                forResource: bold ? "Satoshi-Bold" : "Satoshi-Regular", withExtension: "ttf", subdirectory: "public/fonts/satoshi"),
              let descriptor = (CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor])?.first
        else { return nil }
        return (bold, descriptor)
    })

    /// The covers' faces, as the podcast's website: Satoshi, with PT Serif for the italic, and where Satoshi wasn't fetched.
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

    /// A chapter's book: one line as «Dia 15» is set, or two that clear the speakers.
    static func chapterTitle(
        _ book: String, measure: (String, CGFloat) -> CGFloat = { podcastWidth($0, $1, italic: true) }
    ) -> TitleFit {
        fit(
            book, maxWidth: 635, one: [120, 108, 96, 84], two: [84, 76, 68, 60], single: [76, 68, 60], scaleFrom: 60,
            measure: measure)
    }

    /// As tall as the +365 logo's figures; three only as wide as the logo.
    static func numeralSize(_ chapter: Int) -> CGFloat { String(chapter).count >= 3 ? 385 : 460 }

    static func wrap(_ text: String, maxWidth: CGFloat, size: CGFloat, measure: (String, CGFloat) -> CGFloat)
        -> [String]
    {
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
            return parts.flatMap { wrap($0, maxWidth: 625, size: size, measure: italicMeasure) }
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

    /// The art at `phase` (0 to 1) of its loop, in a UIKit-oriented 1000-wide context: 1000 high, or 1333 when tall,
    /// the background filling it and the square's content in the middle. Phase 0 is the still.
    static func draw(_ art: CoverArt, phase: CGFloat, tall: Bool = false, in ctx: CGContext) {
        if tall {
            if case .plan = art {
                ctx.interpolationQuality = .low
                UIImage(named: "CoverBackground")?.draw(
                    in: CGRect(x: (side - tallHeight) / 2, y: 0, width: tallHeight, height: tallHeight))
            }
            ctx.translateBy(x: 0, y: (tallHeight - side) / 2)
        }
        switch art {
        case .chapter(let colourway, let book, let chapter, let liturgical, let speakers):
            drawChapter(
                ctx, colourway: colourway, book: book, chapter: chapter, liturgical: liturgical, phase: phase, tall: tall)
            // Over the book, whose two lines start at 170.
            drawSpeakers(ctx, speakers, x: 285, centre: 110, width: 635)
        case .plan(let day, let stage, let title, let subtitle, let speakers):
            // Tall, its background was drawn whole already.
            if !tall {
                ctx.interpolationQuality = .low
                UIImage(named: "CoverBackground")?.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
            }
            drawPlan(ctx, day: day, intro: stage == "intro", title: title, subtitle: subtitle, phase: phase)
            // Over «Dia», whose capital starts at 234.
            drawSpeakers(ctx, speakers, x: 285, centre: 150, width: 635)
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

    /// From `x`, the lines' block centred on y `centre`; static, drawn in every frame.
    private static func drawSpeakers(_ ctx: CGContext, _ speakers: [CoverSpeaker], x: CGFloat, centre: CGFloat, width: CGFloat) {
        guard let fit = speakersLayout(speakers, width: width) else { return }
        let step = 1.3 * fit.size
        let top = centre - CGFloat(fit.lines.count - 1) * step / 2 + cap * fit.size / 2
        for (i, lineText) in fit.lines.enumerated() {
            draw(lineText, podcastFont(fit.size), color(cream), x: x, baseline: top + CGFloat(i) * step, in: ctx)
        }
    }

    /// The app icon's book where the +365 has its star: two pages, the cross between them, a ribbon.
    /// Each page is cut by its half of the cross.
    static let book: [CGRect] = [
        CGRect(x: 70, y: 493, width: 64, height: 26), CGRect(x: 70, y: 519, width: 44, height: 16),
        CGRect(x: 70, y: 535, width: 64, height: 85), CGRect(x: 147, y: 493, width: 64, height: 26),
        CGRect(x: 167, y: 519, width: 44, height: 16), CGRect(x: 147, y: 535, width: 64, height: 85),
        CGRect(x: 110, y: 620, width: 9, height: 20),
    ]

    /// The +365's card, with the app's book where the star is and the chapter where the 365 is, in its part's colour.
    private static func drawChapter(
        _ ctx: CGContext, colourway name: String, book title: String, chapter: Int, liturgical: String?, phase: CGFloat, tall: Bool
    ) {
        let way = colourways[name] ?? colourways["pentateuch"]!
        // Past the square: the tall card's whole height, its light at its own foot.
        let whole = tall ? tallHeight : side
        let origin = CGPoint(x: (side - whole) / 2, y: (side - whole) / 2)
        ctx.setFillColor(color(way.base))
        ctx.fill(CGRect(origin: origin, size: CGSize(width: whole, height: whole)))
        let light = CGGradient(
            colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
            colors: [color(way.light, 0.9), color(way.light, 0.25), color(way.light, 0)] as CFArray, locations: [0, 0.5, 1])!
        let foot = CGPoint(x: origin.x + whole, y: origin.y + 1.13 * whole)
        ctx.drawRadialGradient(light, startCenter: foot, startRadius: 0, endCenter: foot, endRadius: 0.56 * whole, options: [])
        // Weaker than the +365's: these colours are lighter than its blue, and the text stays readable.
        drawMotion(ctx, phase: phase, strength: 0.12)
        drawHalo(ctx)
        let cream = color(Self.cream)
        ctx.setFillColor(cream)
        ctx.fill(book)

        // The book over its number, as «Dia 15» is over the +365.
        let fit = chapterTitle(title)
        for (i, lineText) in fit.lines.enumerated() {
            let back = CGFloat(fit.lines.count - 1 - i) * 1.05 * fit.size
            draw(lineText, podcastFont(fit.size, italic: true), cream, x: 285, baseline: 318 - back, in: ctx)
        }
        let size = numeralSize(chapter)
        let figures = CTFontCreateWithName("PTSerif-Regular" as CFString, size, nil)
        draw(String(chapter), figures, cream, x: 270, baseline: mark.y + cap * size / 2, in: ctx)
        if let liturgical { draw("(\(liturgical))", podcastFont(72, italic: true), cream, x: 285, baseline: 806, in: ctx) }
        draw("Bíblia Sagrada", podcastFont(52, bold: true), cream, x: 285, baseline: 914, kern: -1, in: ctx)
    }

    /// The website's glow round the mark, in every frame.
    private static func drawHalo(_ ctx: CGContext) {
        let halo = CGGradient(
            colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
            colors: [color(cream, 0.45), color(cream, 0.16), color(cream, 0)] as CFArray, locations: [0, 0.45, 1])!
        ctx.drawRadialGradient(halo, startCenter: mark, startRadius: 0, endCenter: mark, endRadius: 190, options: [])
    }

    /// A soft light drifting over the background, and sparkles: none in the still.
    private static func drawMotion(_ ctx: CGContext, phase: CGFloat, strength: CGFloat) {
        guard phase > 0 else { return }
        let light = Motion.glowCentre(phase)
        let warm = CGGradient(
            colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
            colors: [color(cream, Motion.swell(phase) * strength), color(cream, 0)] as CFArray, locations: [0, 1])!
        ctx.drawRadialGradient(warm, startCenter: light, startRadius: 0, endCenter: light, endRadius: 620, options: [])
        drawDots(ctx, phase: phase)
    }

    private static func drawDots(_ ctx: CGContext, phase: CGFloat) {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let gradient = CGGradient(
            colorsSpace: space, colors: [color(cream, 1), color(cream, 0.6), color(cream, 0)] as CFArray, locations: [0, 0.35, 1])!
        for (i, (x, y, r, base)) in dots.enumerated() {
            let (opacity, rise) = Motion.sparkle(i, phase)
            ctx.saveGState()
            ctx.setAlpha(base * opacity)
            let centre = CGPoint(x: x, y: y - rise)
            ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0, endCenter: centre, endRadius: r, options: [])
            ctx.restoreGState()
        }
    }

    /// The +365 card the lock screen shows tall (its background drawn whole already): logo, day and reading,
    /// with a drifting light, sparkles and a glint on the logo as it loops.
    private static func drawPlan(
        _ ctx: CGContext, day: Int?, intro: Bool, title: String, subtitle: String?, phase: CGFloat
    ) {
        let cream = color(Self.cream)
        ctx.interpolationQuality = .low
        drawMotion(ctx, phase: phase, strength: 0.22)
        drawHalo(ctx)
        let logoRect = CGRect(x: 71.7, y: 371.7, width: 857.3, height: 354)
        let logo = UIImage(named: "CoverLogo")
        logo?.draw(in: logoRect)
        if let glint = Motion.glint(phase), let logo {
            drawGlint(ctx, at: glint, in: logoRect, strength: 0.6) { _ in
                logo.draw(in: logoRect, blendMode: .destinationIn, alpha: 1)
            }
        }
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
    /// 12, not 24: each frame is a whole 900 × 1200 drawing, and the drift is slow (battery: the
    /// iPhone Air reported 90 s bursts at full CPU writing loops).
    static let fps = 12
    /// 3:4, the only shape the iPhone's lock screen animates.
    // About the phone's width (owner: the +365 covers looked low-res at 600 × 800).
    static let width = 900
    static let height = 1200

    /// Bumped with the loop's look; the file name and the lock screen's artworkID share it (review: one was still v2).
    static let version = "v11"
    // v4: the tall card names the speakers. v7: inside the square, clear of the lock screen's player and clock. v8: the icon still. v9: the book's watermark. v10: a tagline a little smaller before cut. v11: chapters in the +365 look.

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

    /// Frame `index` of `count` drawn into a pixel buffer.
    static func frame(_ art: CoverArt, index: Int, count: Int, into buffer: CVPixelBuffer) {
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        guard
            let ctx = CGContext(
                data: CVPixelBufferGetBaseAddress(buffer), width: width, height: height, bitsPerComponent: 8,
                bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return }
        // UIKit's orientation and the art's 1000-point square.
        ctx.translateBy(x: 0, y: CGFloat(height))
        ctx.scaleBy(x: CGFloat(width) / CoverArtRenderer.side, y: -CGFloat(height) / CoverArtRenderer.tallHeight)
        UIGraphicsPushContext(ctx)
        CoverArtRenderer.draw(art, phase: CGFloat(index) / CGFloat(count), tall: true, in: ctx)
        UIGraphicsPopContext()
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
            frame(art, index: index, count: count, into: buffer)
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
