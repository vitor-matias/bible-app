import MediaPlayer
import AVFoundation
import XCTest

@testable import App

final class CoverArtTests: XCTestCase {
    private let samples: [(String, CoverArt)] = [
        ("chapter-pentateuch", .chapter(colourway: "pentateuch", book: "Génesis", chapter: 15, liturgical: nil)),
        ("chapter-historical", .chapter(colourway: "historical", book: "2 Reis", chapter: 17, liturgical: nil)),
        ("chapter-wisdom", .chapter(colourway: "wisdom", book: "Salmo", chapter: 19, liturgical: "18")),
        ("chapter-prophets", .chapter(colourway: "prophets", book: "Isaías", chapter: 53, liturgical: nil)),
        ("chapter-gospels", .chapter(colourway: "gospels", book: "Mateus", chapter: 5, liturgical: nil)),
        ("chapter-letters", .chapter(colourway: "letters", book: "Romanos", chapter: 8, liturgical: nil)),
        ("chapter-apocalypse", .chapter(colourway: "apocalypse", book: "Apocalipse", chapter: 21, liturgical: nil)),
        ("chapter-wisdom-long", .chapter(colourway: "wisdom", book: "Cântico dos Cânticos", chapter: 2, liturgical: nil)),
        ("chapter-psalm116", .chapter(colourway: "wisdom", book: "Salmo", chapter: 116, liturgical: "114-115")),
        ("plan-reading", .plan(day: 15, stage: "reading", title: "Génesis 30", subtitle: "2.ª de 3 leituras")),
        ("plan-reflection", .plan(day: 15, stage: "reflection", title: "Reflexão", subtitle: "Vem, segue-me")),
        (
            "plan-intro",
            .plan(day: 15, stage: "intro", title: "Introdução", subtitle: "A Bíblia inteira, um dia de cada vez.")
        ),
    ]

    func testEverySampleRendersAt1000Square() throws {
        let out = URL(fileURLWithPath: "/private/tmp/claude-501/-Users-vitor-code-bible-app/4d447527-a61e-4573-9b0d-598266ceff50/scratchpad/ios-covers")
        for (name, art) in samples {
            let image = CoverArtRenderer.render(art)
            XCTAssertEqual(image.size, CGSize(width: 1000, height: 1000), name)
            XCTAssertEqual(image.scale, 1, name)
            if let png = image.pngData() { try? png.write(to: out.appendingPathComponent("\(name).png")) }
        }
    }

    func testFontsAreBundled() {
        XCTAssertNotNil(UIFont(name: "Literata-Regular", size: 10))
        XCTAssertNotNil(UIFont(name: "Literata-Italic", size: 10))
    }

    func testChapterTitleSizes() {
        XCTAssertEqual(CoverArtRenderer.chapterTitle("Génesis").size, 100)
        XCTAssertEqual(CoverArtRenderer.chapterTitle("Deuteronómio").size, 100)
        XCTAssertEqual(CoverArtRenderer.chapterTitle("2 Tessalonicenses").size, 84)
        XCTAssertEqual(CoverArtRenderer.chapterTitle("Atos dos Apóstolos").size, 84)
        XCTAssertEqual(CoverArtRenderer.chapterTitle("Cântico dos Cânticos").size, 76)
    }

    func testLiturgicalNumberShrinksToEndByX910() {
        func size(_ chapter: Int, _ liturgical: String) -> CGFloat {
            let x = 80 + CoverArtRenderer.serifWidth(String(chapter), CoverArtRenderer.numeralSize(chapter), weight: 700) + 26
            return CoverArtRenderer.liturgicalSize("(\(liturgical))", startX: x)
        }
        XCTAssertEqual(size(19, "18"), 112)
        XCTAssertEqual(size(119, "118"), 112)
        XCTAssertEqual(size(116, "114-115"), 92)
        XCTAssertEqual(size(147, "146-147"), 80)
    }

    func testNumeralSize() {
        XCTAssertEqual(CoverArtRenderer.numeralSize(99), 400)
        XCTAssertEqual(CoverArtRenderer.numeralSize(119), 330)
    }

    func testFitFallsBackToTwoLinesAndGluesNumbers() {
        let wide: (String, CGFloat) -> CGFloat = { text, size in CGFloat(text.count) * size * 0.5 }
        let fit = CoverArtRenderer.fit(
            "Livro dos Reis 12", maxWidth: 820, one: [100], two: [92], single: [], scaleFrom: 60, measure: wide)
        XCTAssertEqual(fit.lines, ["Livro dos", "Reis 12"])
        XCTAssertEqual(CoverArtRenderer.units("1 Crónicas"), ["1 Crónicas"])
        XCTAssertEqual(CoverArtRenderer.units("Salmo 116 (114-115)"), ["Salmo 116 (114-115)"])
        let one = CoverArtRenderer.fit("Aaaaaaaaaaaa", maxWidth: 100, one: [], two: [92], single: [], scaleFrom: 60, measure: wide)
        XCTAssertEqual(one.lines.count, 1)
        XCTAssertLessThanOrEqual(wide("Aaaaaaaaaaaa", one.size), 100.001)
    }

    /// A +365 episode's square art is the podcast's cover as is, the same for every day and part.
    func testAPlanIsThePodcastCover() throws {
        let cover = try XCTUnwrap(UIImage(named: "PodcastCover"))
        let day1 = CoverArt.plan(day: 1, stage: "reading", title: "Génesis 1", subtitle: nil)
        let day2 = CoverArt.plan(day: 2, stage: "reflection", title: "Reflexão", subtitle: "Vem, segue-me")
        let image = CoverArtRenderer.render(day1)
        XCTAssertEqual(image.pngData(), CoverArtRenderer.render(day2).pngData())
        XCTAssertEqual(day1.key, day2.key)
        // The centre pixel is the cover's, not a drawn card's.
        func centre(_ image: UIImage) throws -> Int {
            let cg = try XCTUnwrap(image.cgImage)
            let data = try XCTUnwrap(cg.dataProvider?.data as Data?)
            let p = cg.height / 2 * cg.bytesPerRow + cg.width / 2 * cg.bitsPerPixel / 8
            return Int(data[p]) + Int(data[p + 1]) + Int(data[p + 2])
        }
        XCTAssertEqual(try centre(image), try centre(cover), accuracy: 12)
        var info: [String: Any] = [MPMediaItemPropertyArtwork: try XCTUnwrap(CoverArtRenderer.artwork(day1))]
        CoverMotion.add(day1, to: &info)
        // Owner: tall on the lock screen, the drawn +365 card with the reading, looping.
        if #available(iOS 26.0, *) { XCTAssertNotNil(info[MPNowPlayingInfoProperty3x4AnimatedArtwork]) }
        let still = try XCTUnwrap(info[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork)
        XCTAssertEqual(still.image(at: CGSize(width: 768, height: 768))?.pngData(), image.pngData())
    }

    func testParsesTheWebContractAndKeysDiffer() throws {
        let chapter = try XCTUnwrap(
            CoverArt(["kind": "chapter", "colourway": "wisdom", "book": "Salmo", "chapter": 19, "liturgical": "18"]))
        XCTAssertEqual(chapter, .chapter(colourway: "wisdom", book: "Salmo", chapter: 19, liturgical: "18"))
        let plan = try XCTUnwrap(CoverArt(["kind": "plan", "stage": "intro", "title": "Introdução"]))
        XCTAssertEqual(plan, .plan(day: nil, stage: "intro", title: "Introdução", subtitle: nil))
        XCTAssertNotEqual(chapter.key, plan.key)
        XCTAssertNil(CoverArt(["kind": "x"]))
        XCTAssertNil(CoverArt(nil))
        let segment = try XCTUnwrap(
            AudioSegment(["url": "u", "start": 0, "art": ["kind": "plan", "stage": "reading", "title": "T"]]))
        XCTAssertNotNil(segment.art)
        XCTAssertNil(AudioSegment(["url": "u", "start": 0])?.art)
        XCTAssertNotNil(NowPlaying(["art": ["kind": "plan", "stage": "reading", "title": "T"]])?.art)
    }

    /// With the animated artwork, the still is the island mark; without (older iOS), it stays the cover.
    func testTheStillBecomesTheMarkBesideTheLoop() throws {
        let art = CoverArt.chapter(colourway: "pentateuch", book: "Génesis", chapter: 1, liturgical: nil)
        var info: [String: Any] = [MPMediaItemPropertyArtwork: try XCTUnwrap(CoverArtRenderer.artwork(art))]
        CoverMotion.add(art, to: &info)
        let still = try XCTUnwrap(info[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork)
        let image = try XCTUnwrap(still.image(at: CGSize(width: 768, height: 768)))
        if #available(iOS 26.0, *),
            MPNowPlayingInfoCenter.supportedAnimatedArtworkKeys.contains(MPNowPlayingInfoProperty3x4AnimatedArtwork)
        {
            XCTAssertNotNil(info[MPNowPlayingInfoProperty3x4AnimatedArtwork])
            XCTAssertEqual(image.pngData(), CoverArtRenderer.islandImage(art).pngData())
        } else {
            XCTAssertEqual(image.pngData(), CoverArtRenderer.image(art).pngData())
        }
    }

    // MARK: Motion: the still is the loop's first frame, and the loop closes on it.

    func testEveryMotionRestsAtPhaseZeroAndLoops() {
        XCTAssertEqual(Motion.glowCentre(0), CGPoint(x: 760, y: 200))
        XCTAssertNil(Motion.glint(0))
        XCTAssertNotNil(Motion.glint(0.7))
        for i in 0..<CoverArtRenderer.dots.count {
            XCTAssertEqual(Motion.sparkle(i, 0, fadeIn: false).opacity, 1, accuracy: 1e-9)
            XCTAssertEqual(Motion.sparkle(i, 0, fadeIn: false).rise, 0, accuracy: 1e-9)
            // The +365 card's sparkles fade in from none, so its still has none.
            XCTAssertEqual(Motion.sparkle(i, 0, fadeIn: true).opacity, 0, accuracy: 1e-9)
            for fadeIn in [false, true] {
                let start = Motion.sparkle(i, 0, fadeIn: fadeIn), end = Motion.sparkle(i, 1, fadeIn: fadeIn)
                XCTAssertEqual(start.opacity, end.opacity, accuracy: 1e-6)
                XCTAssertEqual(start.rise, end.rise, accuracy: 1e-6)
            }
        }
        XCTAssertEqual(Motion.swell(0), 0)
        let a = Motion.glowCentre(0), b = Motion.glowCentre(1)
        XCTAssertEqual(a.x, b.x, accuracy: 1e-6)
        XCTAssertEqual(a.y, b.y, accuracy: 1e-6)
    }

    /// The icon's glint stays in its rounded shape: its band's square corners lit up (owner).
    func testTheGlintKeepsToTheIconsRoundedCorners() throws {
        let art = CoverArt.chapter(colourway: "pentateuch", book: "Génesis", chapter: 1, liturgical: nil)
        var worst = 0
        for step in 0...12 {
            let phase = 0.61 + CGFloat(step) * 0.02
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let image = UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 1000), format: format).image {
                CoverArtRenderer.draw(art, phase: phase, in: $0.cgContext)
            }
            let cg = try XCTUnwrap(image.cgImage)
            let data = try XCTUnwrap(cg.dataProvider?.data as Data?)
            let sum = { (x: Int, y: Int) -> Int in
                let p = y * cg.bytesPerRow + x * 4
                return Int(data[p]) + Int(data[p + 1]) + Int(data[p + 2])
            }
            // Just inside each corner of the icon's square, outside its rounded shape, against the background just past it.
            for (inside, outside) in [((92, 86), (87, 81)), ((199, 86), (205, 81)), ((92, 193), (87, 199)), ((199, 193), (205, 199))] {
                worst = max(worst, abs(sum(inside.0, inside.1) - sum(outside.0, outside.1)))
            }
        }
        XCTAssertLessThanOrEqual(worst, 12)
    }

    /// Apple drops the animation when the preview isn't the video's first frame.
    func testFrameZeroIsTheStill() throws {
        let samples: [CoverArt] = [
            .chapter(colourway: "gospels", book: "Evangelho segundo São Marcos", chapter: 6, liturgical: nil),
            .chapter(colourway: "wisdom", book: "Salmo", chapter: 116, liturgical: "114-115"),
        ]
        for art in samples {
            let still = try XCTUnwrap(CoverArtRenderer.renderTall(art).cgImage)
            XCTAssertEqual(still.width * 4, still.height * 3)
            var buffer: CVPixelBuffer?
            CVPixelBufferCreate(nil, still.width, still.height, kCVPixelFormatType_32BGRA, nil, &buffer)
            let frame = try XCTUnwrap(buffer)
            CoverMotion.frame(art, index: 0, count: 240, into: frame)
            CVPixelBufferLockBaseAddress(frame, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
            let pixels = CVPixelBufferGetBaseAddress(frame)!.assumingMemoryBound(to: UInt8.self)
            let row = CVPixelBufferGetBytesPerRow(frame)
            let data = try XCTUnwrap(still.dataProvider?.data as Data?)
            var worst = 0
            for (x, y) in [(158, 151), (540, 540), (1008, 1008), (108, 1354), (821, 216), (324, 346), (540, 1426)] {
                let p = y * still.bytesPerRow + x * 4
                let q = y * row + x * 4
                // The still is RGBA or BGRA by platform: compare the sum, which doesn't care.
                let s = Int(data[p]) + Int(data[p + 1]) + Int(data[p + 2])
                let f = Int(pixels[q]) + Int(pixels[q + 1]) + Int(pixels[q + 2])
                worst = max(worst, abs(s - f))
            }
            XCTAssertLessThanOrEqual(worst, 9, "\(art)")
        }
    }

    /// Caches keeps the newest loops only; a half-written file left by a killed write goes too.
    func testKeepsTheNewestLoops() async throws {
        let art = CoverArt.chapter(colourway: "letters", book: "Carta aos Romanos", chapter: 8, liturgical: nil)
        let folder = CoverMotion.file(art).deletingLastPathComponent()
        try? FileManager.default.removeItem(at: folder)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for i in 0..<(CoverMotion.kept + 5) {
            let old = folder.appendingPathComponent("old\(i).mp4")
            try Data([0]).write(to: old)
            try FileManager.default.setAttributes(
                [.modificationDate: Date(timeIntervalSinceNow: Double(-1000 - i))], ofItemAtPath: old.path)
        }
        let written = await CoverMotion.video(art)
        let url = try XCTUnwrap(written)
        let left = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        XCTAssertEqual(left.count, CoverMotion.kept)
        XCTAssertTrue(left.contains(url.lastPathComponent))
        XCTAssertFalse(left.contains { $0.hasSuffix("partial.mp4") })
    }

    func testWritesTheLoopOnce() async throws {
        let art = CoverArt.chapter(colourway: "gospels", book: "Evangelho segundo São Marcos", chapter: 6, liturgical: nil)
        try? FileManager.default.removeItem(at: CoverMotion.file(art))
        let started = Date()
        let written = await CoverMotion.video(art)
        let url = try XCTUnwrap(written)
        NSLog("CoverMotion test: wrote %@ in %.1f s", url.path, Date().timeIntervalSince(started))
        let asset = AVURLAsset(url: url)
        let duration = try await asset.load(.duration)
        XCTAssertEqual(duration.seconds, Double(CoverMotion.seconds), accuracy: 0.1)
        let tracks = try await asset.loadTracks(withMediaType: .video)
        let track = try XCTUnwrap(tracks.first)
        let size = try await track.load(.naturalSize)
        XCTAssertEqual(size, CGSize(width: 900, height: 1200))
        let again = await CoverMotion.video(art)
        XCTAssertEqual(again, url)
    }

    // MARK: +365 card (the lock screen's tall artwork; owner: «I never asked» to lose it)

    func testPlanReadingSizes() {
        XCTAssertEqual(CoverArtRenderer.planLayout(title: "Génesis 30", subtitle: "2.ª de 3 leituras", intro: false).title.size, 64)
        XCTAssertEqual(
            CoverArtRenderer.planLayout(title: "Cântico dos Cânticos 2", subtitle: "2.ª de 3 leituras", intro: false).title.size, 52)
    }

    func testIntroBreaksAfterCommaAndDropsTo40() {
        let layout = CoverArtRenderer.planLayout(
            title: "Introdução", subtitle: "A Bíblia inteira, um dia de cada vez.", intro: true)
        XCTAssertEqual(layout.subtitle, ["A Bíblia inteira,", "um dia de cada vez."])
        XCTAssertEqual(layout.subtitleSize, 40)
        XCTAssertEqual(layout.title.size, 50)
    }

    func testPlanLinesNeverPassThree() {
        let long = String(repeating: "palavra comprida ", count: 12)
        let layout = CoverArtRenderer.planLayout(title: "Cântico dos Cânticos 2", subtitle: long, intro: false)
        XCTAssertLessThanOrEqual(layout.title.lines.count + layout.subtitle.count, 3)
        XCTAssertTrue(layout.subtitle.last?.hasSuffix("…") == true)
    }

    /// Each reading has its own tall card (its day and reading drawn on it), while the square stays the one cover.
    func testEachReadingHasItsOwnTallCard() {
        let day1 = CoverArt.plan(day: 1, stage: "reading", title: "Génesis 1", subtitle: "1.ª de 3 leituras")
        let day2 = CoverArt.plan(day: 2, stage: "reading", title: "Génesis 3", subtitle: "1.ª de 2 leituras")
        XCTAssertNotEqual(day1.motionKey, day2.motionKey)
        XCTAssertNotEqual(CoverMotion.file(day1), CoverMotion.file(day2))
        XCTAssertNotEqual(CoverArtRenderer.renderTall(day1).pngData(), CoverArtRenderer.renderTall(day2).pngData())
        XCTAssertEqual(CoverArtRenderer.render(day1).pngData(), CoverArtRenderer.render(day2).pngData())
    }

    func testWritesThePlanLoop() async throws {
        let art = CoverArt.plan(day: 12, stage: "reading", title: "Génesis 1–2", subtitle: "1.ª de 3 leituras")
        try? FileManager.default.removeItem(at: CoverMotion.file(art))
        let written = await CoverMotion.video(art)
        _ = try XCTUnwrap(written)
    }
}
