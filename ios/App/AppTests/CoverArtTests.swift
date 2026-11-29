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
}
