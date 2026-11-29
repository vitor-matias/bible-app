import CoreText
import MediaPlayer
import UIKit

/// What the lock screen's artwork shows (CoverArt in src/app/utils/cover-art.ts); drawn by
/// `CoverArtRenderer` following cover-art/SPEC.md.
enum CoverArt: Equatable {
    case chapter(colourway: String, book: String, chapter: Int, liturgical: String?)
    case plan(day: Int?, stage: String, title: String, subtitle: String?)

    init?(_ object: [String: Any]?) {
        guard let object, let kind = object["kind"] as? String else { return nil }
        switch kind {
        case "chapter":
            guard let colourway = object["colourway"] as? String, let book = object["book"] as? String,
                let chapter = (object["chapter"] as? NSNumber)?.intValue
            else { return nil }
            self = .chapter(colourway: colourway, book: book, chapter: chapter, liturgical: object["liturgical"] as? String)
        case "plan":
            guard let title = object["title"] as? String else { return nil }
            self = .plan(
                day: (object["day"] as? NSNumber)?.intValue, stage: object["stage"] as? String ?? "reading", title: title,
                subtitle: object["subtitle"] as? String)
        default:
            return nil
        }
    }

    /// Stands for the art in the caches: every field is in it.
    var key: String { "\(self)" }
}

/// A title's size and lines.
struct TitleFit: Equatable {
    var size: CGFloat
    var lines: [String]
}

enum CoverArtRenderer {
    static let side: CGFloat = 1000
    static let cap: CGFloat = 0.701
    static let cream = "#FDF4D5"

    // MARK: Colourways (SPEC §2)

    struct Colourway {
        var stops: [String]
        var mid: CGFloat
        var text: String
        var dots: String
        var light: Bool
    }

    static let colourways: [String: Colourway] = [
        "pentateuch": Colourway(stops: ["#9E5435", "#763A25", "#431E10"], mid: 0.42, text: "#FFF6EA", dots: "#FFE9D2", light: false),
        "historical": Colourway(stops: ["#4A7346", "#2E5132", "#152C1D"], mid: 0.42, text: "#FFF6EA", dots: "#FFE9D2", light: false),
        "wisdom": Colourway(stops: ["#F8DC83", "#EBBB48", "#C98F23"], mid: 0.45, text: "#2A1A0A", dots: "#FFFFFF", light: true),
        "prophets": Colourway(stops: ["#9A3B48", "#6C2231", "#380E19"], mid: 0.42, text: "#FFF6EA", dots: "#FFE9D2", light: false),
        "gospels": Colourway(stops: ["#EAF3F9", "#B4D0E3", "#7FAACB"], mid: 0.45, text: "#15212C", dots: "#FFFFFF", light: true),
        "letters": Colourway(stops: ["#2F7A7C", "#1C575C", "#0B3238"], mid: 0.42, text: "#FFF6EA", dots: "#FFE9D2", light: false),
        "apocalypse": Colourway(stops: ["#7B4B88", "#532D61", "#2A1336"], mid: 0.42, text: "#FFF6EA", dots: "#FFE9D2", light: false),
    ]

    /// x, y, r, opacity
    static let dots: [(CGFloat, CGFloat, CGFloat, CGFloat)] = [
        (118, 470, 9, 0.55), (300, 232, 6, 0.45), (585, 150, 12, 0.35), (905, 392, 8, 0.60), (820, 575, 16, 0.28),
        (668, 742, 7, 0.50), (930, 820, 11, 0.40), (505, 935, 6, 0.45), (742, 905, 5, 0.50), (395, 610, 5, 0.35),
    ]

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

    static func numeralSize(_ chapter: Int) -> CGFloat { String(chapter).count >= 3 ? 330 : 400 }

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
        title: String, subtitle: String?, intro: Bool, boldMeasure: (String, CGFloat) -> CGFloat = bold,
        italicMeasure: @escaping (String, CGFloat) -> CGFloat = { serifWidth($0, $1, italic: true) }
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
        return renderer.image { context in
            let ctx = context.cgContext
            switch art {
            case .chapter(let colourway, let book, let chapter, let liturgical):
                drawChapter(ctx, colourway: colourway, book: book, chapter: chapter, liturgical: liturgical)
            case .plan(let day, let stage, let title, let subtitle):
                drawPlan(ctx, day: day, intro: stage == "intro", title: title, subtitle: subtitle)
            }
        }
    }

    private static func drawChapter(_ ctx: CGContext, colourway name: String, book: String, chapter: Int, liturgical: String?) {
        let way = colourways[name] ?? colourways["pentateuch"]!
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let stops = way.stops.map { color($0) }
        let glow = CGGradient(colorsSpace: space, colors: stops as CFArray, locations: [0, way.mid, 1])!
        ctx.drawRadialGradient(
            glow, startCenter: CGPoint(x: 760, y: 200), startRadius: 0, endCenter: CGPoint(x: 760, y: 200), endRadius: 1050,
            options: [.drawsAfterEndLocation])
        drawDots(ctx, way.dots)
        drawTopRow(ctx, light: way.light, text: color(way.text))
        let text = color(way.text)

        let title = chapterTitle(book)
        for (i, lineText) in title.lines.enumerated() {
            draw(
                lineText, serif(title.size, weight: 700), text, x: 90,
                baseline: 282 + cap * title.size + CGFloat(i) * 1.08 * title.size, in: ctx)
        }
        let size = numeralSize(chapter)
        let numeral = String(chapter)
        draw(numeral, serif(size, weight: 700), text, x: 80, baseline: 900, in: ctx)
        if let liturgical {
            let label = "(\(liturgical))"
            let x = 80 + serifWidth(numeral, size, weight: 700) + 26
            let small = liturgicalSize(label, startX: x)
            draw(label, serif(small), color(way.text, 0.6), x: x, baseline: 900, in: ctx)
        }
    }

    private static func drawDots(_ ctx: CGContext, _ hex: String) {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let gradient = CGGradient(
            colorsSpace: space, colors: [color(hex, 1), color(hex, 0.6), color(hex, 0)] as CFArray, locations: [0, 0.35, 1])!
        for (x, y, r, opacity) in dots {
            ctx.saveGState()
            ctx.setAlpha(opacity)
            let centre = CGPoint(x: x, y: y)
            ctx.drawRadialGradient(gradient, startCenter: centre, startRadius: 0, endCenter: centre, endRadius: r, options: [])
            ctx.restoreGState()
        }
    }

    private static func drawTopRow(_ ctx: CGContext, light: Bool, text: CGColor) {
        let rect = CGRect(x: 90, y: 84, width: 112, height: 112)
        let path = UIBezierPath(roundedRect: rect, cornerRadius: 25)
        if let icon = appIcon {
            ctx.saveGState()
            path.addClip()
            icon.draw(in: rect)
            ctx.restoreGState()
        }
        UIColor(cgColor: color("#FFFFFF", light ? 0.85 : 0.35)).setStroke()
        path.lineWidth = 3
        path.stroke()
        let font = CTFontCreateWithFontDescriptor(
            UIFont.systemFont(ofSize: 30, weight: .semibold).fontDescriptor as CTFontDescriptor, 30, nil)
        draw("BÍBLIA SAGRADA", font, text, x: 232, baseline: 151, kern: 4.2, in: ctx)
    }

    static let appIcon: UIImage? = Bundle.main.path(forResource: "maskable_icon_x512", ofType: "png", inDirectory: "public/icons")
        .flatMap { UIImage(contentsOfFile: $0) }

    private static func drawPlan(_ ctx: CGContext, day: Int?, intro: Bool, title: String, subtitle: String?) {
        let cream = color(Self.cream)
        ctx.interpolationQuality = .low  // bilinear, as the SPEC draws the 48 px background
        UIImage(named: "CoverBackground")?.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
        UIImage(named: "CoverLogo")?.draw(in: CGRect(x: 71.7, y: 371.7, width: 857.3, height: 354))
        if let day { draw("DIA \(day)", serif(96, weight: 500), cream, x: 285, baseline: 308, kern: 2, in: ctx) }

        let layout = planLayout(title: title, subtitle: subtitle, intro: intro)
        let step = 1.2 * layout.subtitleSize
        let first = 914 - CGFloat(max(0, layout.subtitle.count - 1)) * step
        for (i, lineText) in layout.subtitle.enumerated() {
            draw(lineText, serif(layout.subtitleSize, italic: true), cream, x: 285, baseline: first + CGFloat(i) * step, in: ctx)
        }
        let last = layout.subtitle.isEmpty ? 914 : first - (step + 8)
        let lines = layout.title.lines
        for (i, lineText) in lines.enumerated() {
            let back = CGFloat(lines.count - 1 - i) * 1.08 * layout.title.size
            draw(lineText, serif(layout.title.size, weight: 700), cream, x: 285, baseline: last - back, in: ctx)
        }
    }

    // MARK: Caches

    private static let images = NSCache<NSString, UIImage>()
    private static let artworks = NSCache<NSString, MPMediaItemArtwork>()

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
