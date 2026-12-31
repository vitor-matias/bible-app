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
            let numeral = CoverArtRenderer.numeralSize(chapter)
            let x = 80 + CoverArtRenderer.serifWidth(
                String(chapter), numeral, weight: 700, kern: CoverArtRenderer.tracking * numeral) + 26
            return CoverArtRenderer.liturgicalSize("(\(liturgical))", startX: x)
        }
        XCTAssertEqual(size(19, "18"), 112)
        XCTAssertEqual(size(119, "118"), 112)
        XCTAssertEqual(size(116, "114-115"), 88)
        XCTAssertEqual(size(147, "146-147"), 76)
    }

    func testNumeralSize() {
        XCTAssertEqual(CoverArtRenderer.numeralSize(99), 430)
        XCTAssertEqual(CoverArtRenderer.numeralSize(119), 345)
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

    /// Owner (iPhone Air lock screen): iOS shows one square artwork in the Dynamic Island and the lock
    /// screen's compact player alike, and it must be the drawn card with the full logo, not the «+» alone;
    /// tall on the lock screen, the same card looping.
    /// And a chapter's: its book and number in the expanded island, not the app's icon (owner, Isaías 8).
    func testEveryArtIsItsDrawnCardEverywhere() throws {
        for art in [
            CoverArt.plan(day: 1, stage: "reading", title: "Génesis 1", subtitle: nil),
            CoverArt.chapter(colourway: "prophets", book: "Livro de Isaías", chapter: 8, liturgical: nil),
        ] {
            let card = CoverArtRenderer.render(art).pngData()
            XCTAssertEqual(CoverArtRenderer.islandImage(art).pngData(), card)
            var info: [String: Any] = [MPMediaItemPropertyArtwork: try XCTUnwrap(CoverArtRenderer.artwork(art))]
            CoverMotion.add(art, to: &info)
            let square = try XCTUnwrap(info[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork)
            XCTAssertEqual(square.image(at: CGSize(width: 768, height: 768))?.pngData(), card)
            if #available(iOS 26.0, *) { XCTAssertNotNil(info[MPNowPlayingInfoProperty3x4AnimatedArtwork]) }
        }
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

    func testParsesSpeakersAndTheyChangeTheKey() throws {
        let people: [[String: Any]] = [["name": "Francisco Mendes", "instagram": "francisco"], ["name": "Padre João Moita"], ["x": 1]]
        let art = try XCTUnwrap(CoverArt(["kind": "plan", "stage": "reading", "title": "T", "speakers": people]))
        let expected = [CoverSpeaker(name: "Francisco Mendes", instagram: "francisco"), CoverSpeaker(name: "Padre João Moita")]
        XCTAssertEqual(art, .plan(day: nil, stage: "reading", title: "T", subtitle: nil, speakers: expected))
        let chapter = try XCTUnwrap(
            CoverArt(["kind": "chapter", "colourway": "wisdom", "book": "Salmo", "chapter": 19, "speakers": people]))
        XCTAssertEqual(chapter, .chapter(colourway: "wisdom", book: "Salmo", chapter: 19, liturgical: nil, speakers: expected))
        let bare = try XCTUnwrap(CoverArt(["kind": "plan", "stage": "reading", "title": "T"]))
        XCTAssertEqual(bare, .plan(day: nil, stage: "reading", title: "T", subtitle: nil, speakers: []))
        XCTAssertNotEqual(art.key, bare.key)
    }

    func testSpeakersLineFitsThenSplitsThenCuts() {
        let wide: (String, CGFloat) -> CGFloat = { text, size in CGFloat(text.count) * size * 0.5 }
        func layout(_ names: [String]) -> TitleFit? {
            CoverArtRenderer.speakersLayout(names.map { CoverSpeaker(name: $0) }, measure: wide)
        }
        XCTAssertNil(layout([]))
        XCTAssertEqual(layout(["Ana", "Rui"]), TitleFit(size: 38, lines: ["Ana · Rui"]))
        XCTAssertEqual(CoverSpeaker(name: "Ana", instagram: "ana_x").label, "Ana @ana_x")
        // 60 characters: 38 pt is 1140 wide, 30 pt is 900: fits at 30.
        let sixty = String(repeating: "a", count: 60)
        XCTAssertEqual(layout([sixty])?.size, 30)
        // Too long even at 28 pt for one line: two speakers go one per line; a lone one is cut.
        let long = String(repeating: "b", count: 62)
        XCTAssertEqual(layout([long, long])?.lines, [long, long])
        XCTAssertEqual(layout([long, long])?.size, 28)
        let longer = String(repeating: "b", count: 70)
        XCTAssertTrue(layout([longer, longer])?.lines.allSatisfy { $0.hasSuffix("…") } == true)
        let cut = layout([String(repeating: "c", count: 200)])
        XCTAssertEqual(cut?.lines.count, 1)
        XCTAssertTrue(cut?.lines[0].hasSuffix("…") == true)
        XCTAssertLessThanOrEqual(wide(cut?.lines[0] ?? "", 28), 900)
    }

    /// Speakers show on every card, the square and the island's too: inside the square (owner).
    func testSpeakersAreDrawnOnEveryCard() throws {
        let people = [CoverSpeaker(name: "Francisco Mendes", instagram: "francisco"), CoverSpeaker(name: "Padre João Moita")]
        for (bare, named) in [
            (
                CoverArt.chapter(colourway: "gospels", book: "Mateus", chapter: 5, liturgical: nil),
                CoverArt.chapter(colourway: "gospels", book: "Mateus", chapter: 5, liturgical: nil, speakers: people)
            ),
            (
                CoverArt.plan(day: 3, stage: "reading", title: "Génesis 3", subtitle: "1.ª de 2 leituras"),
                CoverArt.plan(day: 3, stage: "reading", title: "Génesis 3", subtitle: "1.ª de 2 leituras", speakers: people)
            ),
        ] {
            XCTAssertNotEqual(CoverArtRenderer.render(bare).pngData(), CoverArtRenderer.render(named).pngData())
            XCTAssertNotEqual(CoverArtRenderer.renderIsland(bare).pngData(), CoverArtRenderer.renderIsland(named).pngData())
            XCTAssertNotEqual(CoverArtRenderer.renderTall(bare).pngData(), CoverArtRenderer.renderTall(named).pngData())
        }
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
        XCTAssertEqual(Motion.glowCentre(0), CGPoint(x: 900, y: 1000))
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

    /// The app's icon doesn't move: a glint on it stepped at the loop's frame rate (owner).
    func testTheIconStaysStillThroughTheLoop() throws {
        let art = CoverArt.chapter(colourway: "pentateuch", book: "Génesis", chapter: 1, liturgical: nil)
        func icon(_ phase: CGFloat) throws -> Data {
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let image = UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 1000), format: format).image {
                CoverArtRenderer.draw(art, phase: phase, in: $0.cgContext)
            }
            let crop = try XCTUnwrap(image.cgImage?.cropping(to: CGRect(x: 110, y: 104, width: 72, height: 72)))
            return try XCTUnwrap(UIImage(cgImage: crop).pngData())
        }
        let still = try icon(0)
        for phase in [0.62, 0.7, 0.78] as [CGFloat] { XCTAssertEqual(try icon(phase), still) }
    }

    /// The book's watermark on a chapter's card: its pages lighter than the cross cut out of them (owner).
    func testAChapterCardCarriesTheBooksWatermark() throws {
        let art = CoverArt.chapter(colourway: "prophets", book: "Isaías", chapter: 8, liturgical: nil)
        let image = try XCTUnwrap(CoverArtRenderer.render(art).cgImage)
        let data = try XCTUnwrap(image.dataProvider?.data as Data?)
        // A unit point of the watermark, placed as drawWatermark places it.
        func brightness(_ u: CGFloat, _ v: CGFloat) -> Int {
            let a = -6 * CGFloat.pi / 180
            let x = Int(330 + 1000 * (u * cos(a) - v * sin(a))), y = Int(470 + 1000 * (u * sin(a) + v * cos(a)))
            let p = y * image.bytesPerRow + x * 4
            return Int(data[p]) + Int(data[p + 1]) + Int(data[p + 2])
        }
        // Against both sides at once: the light at the foot rises across them.
        XCTAssertGreaterThan((brightness(0.45, 0.5) + brightness(0.606, 0.5)) / 2, brightness(0.528, 0.5) + 6)
    }

    /// Option B (owner): a chapter's light at the foot, one dot glowing above it.
    func testAChapterCardIsLitFromTheFootAndOneDotGlows() throws {
        for name in CoverArtRenderer.colourways.keys {
            let art = CoverArt.chapter(colourway: name, book: "Ester", chapter: 1, liturgical: nil)
            let image = try XCTUnwrap(CoverArtRenderer.render(art).cgImage)
            let data = try XCTUnwrap(image.dataProvider?.data as Data?)
            func brightness(_ x: Int, _ y: Int) -> Int {
                let p = y * image.bytesPerRow + x * 4
                return Int(data[p]) + Int(data[p + 1]) + Int(data[p + 2])
            }
            XCTAssertGreaterThan(brightness(980, 980), brightness(980, 20) + 100, name)
            XCTAssertGreaterThan(brightness(905, 360), brightness(700, 360) + 40, name)
        }
    }

    /// Owner: «…um dia de cada…» lacked only «vez.»: a little smaller, not cut, when that fits.
    func testATaglineShrinksALittleBeforeItIsCut() {
        // Widths of its own: the face's are not what's tested.
        let layout = CoverArtRenderer.planLayout(
            title: "Introdução à Criação do Mundo", subtitle: "A Bíblia inteira, um dia de cada vez.", intro: true,
            italicMeasure: { CGFloat($0.count) * $1 * 0.45 })
        XCTAssertEqual(layout.title.lines.count, 2)
        XCTAssertEqual(layout.subtitle, ["A Bíblia inteira, um dia de cada vez."])
        XCTAssertLessThan(layout.subtitleSize, 40)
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
            let stills = try XCTUnwrap(CoverMotion.Stills(art, width: still.width, height: still.height))
            CoverMotion.frame(art, stills: stills, index: 0, count: 240, into: frame)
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

    // Satoshi's names are blank: loaded by its file from the web bundle, not by name.
    func testThePlanHeadingsAreSatoshiAndTheItalicPTSerif() throws {
        let bold = Bundle.main.url(forResource: "Satoshi-Bold", withExtension: "ttf", subdirectory: "public/fonts/satoshi")
        try XCTSkipIf(bold == nil, "Satoshi was not fetched")
        let name = { (font: CTFont) in CTFontCopyPostScriptName(font) as String }
        XCTAssertFalse(name(CoverArtRenderer.podcastFont(96, bold: true)).hasPrefix("PTSerif"))
        XCTAssertEqual(name(CoverArtRenderer.podcastFont(96, italic: true)), "PTSerif-Italic")
        let file = CTFontCopyAttribute(CoverArtRenderer.podcastFont(96, bold: true), kCTFontURLAttribute) as? URL
        XCTAssertEqual(file?.lastPathComponent, "Satoshi-Bold.ttf")
    }

    // The website's look (owner): the logo's star glows, lighter than the flat blue around it.
    func testThePlanCardGlowsRoundTheStar() throws {
        let image = try XCTUnwrap(CoverArtRenderer.render(.plan(day: 3, stage: "reading", title: "Génesis 3", subtitle: nil)).cgImage)
        let green = { (x: CGFloat, y: CGFloat) -> UInt8 in
            var pixel = [UInt8](repeating: 0, count: 4)
            let context = CGContext(
                data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            context.draw(image, in: CGRect(x: -x, y: y - 999, width: 1000, height: 1000))
            return pixel[1]
        }
        XCTAssertGreaterThan(Int(green(141, 440)), Int(green(10, 10)) + 15)
    }

    func testPlanReadingSizes() {
        XCTAssertEqual(CoverArtRenderer.planLayout(title: "Génesis 30", subtitle: "2.ª de 3 leituras", intro: false).title.size, 64)
        XCTAssertEqual(
            CoverArtRenderer.planLayout(title: "Cântico dos Cânticos 2", subtitle: "2.ª de 3 leituras", intro: false).title.size, 52)  // Satoshi, wider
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

    /// Each reading has its own card, square and tall (its day and reading drawn on it).
    func testEachReadingHasItsOwnCard() {
        let day1 = CoverArt.plan(day: 1, stage: "reading", title: "Génesis 1", subtitle: "1.ª de 3 leituras")
        let day2 = CoverArt.plan(day: 2, stage: "reading", title: "Génesis 3", subtitle: "1.ª de 2 leituras")
        XCTAssertNotEqual(day1.key, day2.key)
        XCTAssertNotEqual(CoverMotion.file(day1), CoverMotion.file(day2))
        XCTAssertNotEqual(CoverArtRenderer.renderTall(day1).pngData(), CoverArtRenderer.renderTall(day2).pngData())
        XCTAssertNotEqual(CoverArtRenderer.render(day1).pngData(), CoverArtRenderer.render(day2).pngData())
    }

    func testWritesThePlanLoop() async throws {
        let art = CoverArt.plan(day: 12, stage: "reading", title: "Génesis 1–2", subtitle: "1.ª de 3 leituras")
        try? FileManager.default.removeItem(at: CoverMotion.file(art))
        let written = await CoverMotion.video(art)
        _ = try XCTUnwrap(written)
    }

    /// Battery (iPhone Air: 90 s bursts at full CPU): a loop is written only for what plays and what's next.
    func testOnlyTheNextLoopsAreWritten() async throws {
        let arts = (1...3).map { CoverArt.plan(day: 300 + $0, stage: "reading", title: "Teste \($0)", subtitle: nil) }
        for art in arts { try? FileManager.default.removeItem(at: CoverMotion.file(art)) }
        CoverMotion.prepare(arts)
        // Each frame rests as long as it took to draw (the CPU limit): two loops take twice as long to write.
        let deadline = Date().addingTimeInterval(120)
        while Date() < deadline, !arts.prefix(2).allSatisfy({ FileManager.default.fileExists(atPath: CoverMotion.file($0).path) }) {
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        XCTAssertTrue(FileManager.default.fileExists(atPath: CoverMotion.file(arts[0]).path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: CoverMotion.file(arts[1]).path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: CoverMotion.file(arts[2]).path))
        XCTAssertEqual(CoverMotion.fps, 12)
    }

    /// Owner: «Leitura por Francisco Mendes», «Reflexão de Pe. João Moita»: what they do, then who.
    func testTheSpeakersLineSaysWhatTheyDo() throws {
        let reading = try XCTUnwrap(CoverArt(["kind": "plan", "stage": "reading", "title": "Génesis 3", "credit": "Leitura por",
                                              "speakers": [["name": "Francisco Mendes", "instagram": "fm"]]]))
        guard case .plan(_, _, _, _, let readers) = reading else { return XCTFail() }
        XCTAssertEqual(readers.map(\.label), ["Leitura por Francisco Mendes @fm"])
        let reflection = try XCTUnwrap(CoverArt(["kind": "plan", "stage": "reflection", "title": "Reflexão", "credit": "Reflexão de",
                                                 "speakers": [["name": "Padre João Moita"]]]))
        guard case .plan(_, _, _, _, let priests) = reflection else { return XCTFail() }
        XCTAssertEqual(priests.map(\.label), ["Reflexão de Pe. João Moita"])
    }

    /// The loop's frames, their still layers drawn once and reused, look as each drawn whole, for less
    /// (battery: a new part's loop took over 14 s of CPU on the iPhone Air).
    func testTheReusedLayersChangeNoFrame() throws {
        let samples: [CoverArt] = [
            .plan(
                day: 12, stage: "reading", title: "Génesis 1–2", subtitle: "1.ª de 3 leituras",
                speakers: [CoverSpeaker(name: "Padre João Moita", instagram: "jm", credit: "Leitura por")]),
            .chapter(colourway: "gospels", book: "Evangelho segundo São Marcos", chapter: 6, liturgical: nil),
            .chapter(colourway: "prophets", book: "Isaías", chapter: 8, liturgical: nil),
        ]
        let width = CoverMotion.width, height = CoverMotion.height, count = CoverMotion.seconds * CoverMotion.fps
        for art in samples {
            let stills = try XCTUnwrap(CoverMotion.Stills(art, width: width, height: height))
            var buffer: CVPixelBuffer?
            CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, nil, &buffer)
            let frame = try XCTUnwrap(buffer)
            var reused: UInt64 = 0, redrawn: UInt64 = 0
            // The still, the light half-way, and the glint on the logo (0.6 to 0.85 of the loop).
            for index in [0, 7, count / 2, 65, 70, 78, count - 1] {
                var started = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)
                CoverMotion.frame(art, stills: stills, index: index, count: count, into: frame)
                reused += clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - started
                let whole = try XCTUnwrap(
                    CGContext(
                        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue))
                whole.translateBy(x: 0, y: CGFloat(height))
                whole.scaleBy(x: CGFloat(width) / CoverArtRenderer.side, y: -CGFloat(height) / CoverArtRenderer.tallHeight)
                started = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)
                UIGraphicsPushContext(whole)
                CoverArtRenderer.draw(art, phase: CGFloat(index) / CGFloat(count), tall: true, in: whole)
                UIGraphicsPopContext()
                redrawn += clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - started
                CVPixelBufferLockBaseAddress(frame, .readOnly)
                defer { CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
                let a = try XCTUnwrap(CVPixelBufferGetBaseAddress(frame)).assumingMemoryBound(to: UInt8.self)
                let b = try XCTUnwrap(whole.data).assumingMemoryBound(to: UInt8.self)
                let row = CVPixelBufferGetBytesPerRow(frame)
                var worst = 0
                for y in 0..<height {
                    for x in 0..<width * 4 { worst = max(worst, abs(Int(a[y * row + x]) - Int(b[y * width * 4 + x]))) }
                }
                // Of 255: rounding, as the layers are 8-bit and the light goes by whole pixels.
                XCTAssertLessThanOrEqual(worst, 3, "\(art) \(index)")
            }
            XCTAssertLessThan(Double(reused), 0.75 * Double(redrawn), "\(art)")
        }
    }
}
