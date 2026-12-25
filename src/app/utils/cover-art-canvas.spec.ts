import {
  chapterTitle,
  fit,
  numeralSize,
  planLayout,
  renderCoverArt,
  speakerLabel,
  speakersLayout,
  units,
} from "./cover-art-canvas"

/** A font-free measure: every character half the size wide. */
const half = (text: string, size: number) => text.length * size * 0.5

describe("cover art on the web", () => {
  it("glues numbers and brackets to their words", () => {
    expect(units("Salmo 119 (118)")).toEqual(["Salmo 119 (118)"])
    expect(units("1 Coríntios 13")).toEqual(["1 Coríntios 13"])
    expect(units("Evangelho de São João")).toEqual([
      "Evangelho",
      "de",
      "São",
      "João",
    ])
  })

  it("fits a title on one line, then two balanced lines, then scales it", () => {
    // Seven characters at 120: 420 of the 635.
    expect(chapterTitle("Génesis", half)).toEqual({
      size: 120,
      lines: ["Génesis"],
    })
    // Too wide for one line at 84: two, no larger, to clear the speakers.
    expect(chapterTitle("Evangelho segundo São Marcos", half)).toEqual({
      size: 68,
      lines: ["Evangelho segundo", "São Marcos"],
    })
    const long = fit(
      "Palavraimensasemespaçosnenhuns",
      300,
      { one: [60], two: [60], single: [40], scaleFrom: 40 },
      half,
    )
    expect(long.lines).toHaveLength(1)
    expect(half(long.lines[0], long.size)).toBeCloseTo(300)
  })

  it("sizes the numeral, three figures as wide as the +365 logo", () => {
    expect(numeralSize(9)).toBe(460)
    expect(numeralSize(119)).toBe(385)
  })

  it("keeps a plan card to three lines, the tagline broken after its comma", () => {
    const intro = planLayout(
      "Introdução",
      "A Bíblia inteira, um dia de cada vez.",
      true,
      half,
      half,
    )
    expect(intro.subtitle).toEqual(["A Bíblia inteira,", "um dia de cada vez."])
    expect(intro.subtitleSize).toBe(40)
    expect(intro.title.size).toBe(50)
    const long = planLayout(
      "Cântico dos Cânticos 2",
      "palavra comprida ".repeat(12),
      false,
      half,
      half,
    )
    expect(long.title.lines.length + long.subtitle.length).toBeLessThanOrEqual(
      3,
    )
    expect(long.subtitle.at(-1)?.endsWith("…")).toBe(true)
    // Owner: «…um dia de cada…» lacked only «vez.»: a little smaller, whole
    // on its one line, before it's cut.
    const dayZero = planLayout(
      "Introdução à Criação do Mundo",
      "A Bíblia inteira, um dia de cada vez.",
      true,
      half,
      (text, size) => text.length * size * 0.45,
    )
    expect(dayZero.title.lines.length).toBe(2)
    expect(dayZero.subtitle).toEqual(["A Bíblia inteira, um dia de cada vez."])
    expect(dayZero.subtitleSize).toBe(36)
  })

  const pixel = async (blob: Blob, x: number, y: number) => {
    const bitmap = await createImageBitmap(blob)
    expect([bitmap.width, bitmap.height]).toEqual([512, 512])
    const canvas = new OffscreenCanvas(512, 512)
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D
    ctx.drawImage(bitmap, 0, 0)
    return Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
  }
  /** The cream's contrast on a pixel. */
  const contrast = (rgb: number[]) => {
    const luminance = (colour: number[]) => {
      const [lr, lg, lb] = colour.map((v) =>
        v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      )
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
    }
    return (luminance([255, 244, 212]) + 0.05) / (luminance(rgb) + 0.05)
  }

  // Owner: chapters consistent with the podcast's covers.
  it("draws a chapter flat in its part's colour, lit at the foot, its text readable", async () => {
    const flats = new Set<string>()
    for (const colourway of [
      "pentateuch",
      "historical",
      "wisdom",
      "prophets",
      "gospels",
      "letters",
      "apocalypse",
    ] as const) {
      const card = (await renderCoverArt({
        kind: "chapter",
        colourway,
        book: "Salmo",
        chapter: 1,
        liturgical: "1",
      })) as Blob
      expect(card.type).toBe("image/png")
      const flat = await pixel(card, 4, 4)
      flats.add(flat.join())
      expect(await pixel(card, 500, 40)).toEqual(flat)
      const foot = await pixel(card, 505, 505)
      expect(foot[0] + foot[1] + foot[2]).toBeGreaterThan(
        flat[0] + flat[1] + flat[2] + 80,
      )
      // The far ends of «Bíblia Sagrada», of the longest liturgical number
      // and of three figures.
      for (const [x, y] of [
        [335, 467],
        [325, 412],
        [475, 355],
      ])
        expect(contrast(await pixel(card, x, y)), colourway).toBeGreaterThan(
          4.5,
        )
      // The book where the star is, its cross cut out.
      expect(await pixel(card, 50, 300)).toEqual([255, 244, 212])
      expect(contrast(await pixel(card, 72, 300))).toBeGreaterThan(2)
    }
    expect(flats.size).toBe(7)
  })

  it("draws a +365 card in the website's blue", async () => {
    const plan = await renderCoverArt({
      kind: "plan",
      day: 3,
      stage: "reading",
      title: "Génesis 3",
    })
    // The podcast website's look (owner): flat royal blue, a light glow at
    // the foot's right.
    const [tr, tg, tb] = await pixel(plan as Blob, 4, 4)
    expect(tb).toBeGreaterThan(tr + 150)
    expect(tg).toBeLessThan(90)
    const [, fg] = await pixel(plan as Blob, 505, 505)
    expect(fg).toBeGreaterThan(tg + 80)
    // It stays under the text: 4.5:1 for the cream at the last line's far end.
    const under = await pixel(plan as Blob, 465, 467)
    expect(contrast(under)).toBeGreaterThan(4.5)
    // The glow round the logo's star: lighter than the flat blue.
    const [, hg] = await pixel(plan as Blob, 72, 225)
    expect(hg).toBeGreaterThan(tg + 15)
  })

  it("sets the plan card in Satoshi, its italic in PT Serif", async () => {
    const fonts: string[] = []
    const words: string[] = []
    const fill = CanvasRenderingContext2D.prototype.fillText
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, ...args) {
        fonts.push(this.font)
        words.push(args[0])
        fill.apply(this, args)
      },
    )
    await renderCoverArt({
      kind: "plan",
      day: 3,
      stage: "reading",
      title: "Génesis 3",
      subtitle: "2.ª de 3 leituras",
    })
    expect(fonts.filter((font) => font.includes("Satoshi"))).toHaveLength(1)
    expect(fonts.filter((font) => font.startsWith("italic"))).toEqual([
      expect.stringContaining("PT Serif"),
      expect.stringContaining("PT Serif"),
    ])
    // The day in the italic, as the website heads it.
    expect(words[fonts.findIndex((font) => font.includes("120px"))]).toBe(
      "Dia 3",
    )
  })

  // Battery: a card is drawn per part; its two images load once, not per card.
  it("loads the plan card's images at most once for any number of cards", async () => {
    const srcs: string[] = []
    const set = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      "src",
    )?.set
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
      function (this: HTMLImageElement, value: string) {
        srcs.push(value)
        set?.call(this, value)
      },
    )
    for (const day of [1, 2, 3])
      await renderCoverArt({ kind: "plan", day, stage: "reading", title: "x" })
    expect(srcs.filter((src) => src.includes("bg48.png")).length).toBeLessThan(
      2,
    )
    expect(srcs.filter((src) => src.includes("logo.png")).length).toBeLessThan(
      2,
    )
  })

  it("labels the speakers: Pe., handle, the credit on the first only", () => {
    expect(
      speakerLabel({ name: "Padre João", instagram: "joao" }, "Reflexão de"),
    ).toBe("Reflexão de Pe. João @joao")
    expect(speakerLabel({ name: "Ana" })).toBe("Ana")
    expect(
      speakersLayout([{ name: "A" }, { name: "B" }], "Por", 9999, half)?.lines,
    ).toEqual(["Por A · B"])
  })

  it("lays the names on one line, then two, then cuts them", () => {
    const two = [{ name: "Aaaa Aaaa" }, { name: "Bbbb Bbbb" }]
    // "Aaaa Aaaa · Bbbb Bbbb" is 21 characters: 38 * 10.5 = 399 wide.
    expect(speakersLayout(two, undefined, 400, half)).toEqual({
      size: 38,
      lines: ["Aaaa Aaaa · Bbbb Bbbb"],
    })
    expect(speakersLayout(two, undefined, 200, half)).toEqual({
      size: 38,
      lines: ["Aaaa Aaaa", "Bbbb Bbbb"],
    })
    // Two lines of 9 characters only fit from size 28 down: 126 wide.
    expect(speakersLayout(two, undefined, 130, half)?.size).toBe(28)
    const cut = speakersLayout(two, undefined, 100, half)
    expect(cut?.size).toBe(28)
    expect(cut?.lines.every((l) => l.endsWith("…") && half(l, 28) <= 100)).toBe(
      true,
    )
    const lone = speakersLayout(
      [{ name: "Aaaa Aaaa Aaaa" }],
      undefined,
      100,
      half,
    )
    expect(lone?.lines).toHaveLength(1)
    expect(lone?.lines[0].endsWith("…")).toBe(true)
    expect(speakersLayout([], undefined, 100, half)).toBeNull()
  })

  it("says a chapter's book, number, liturgical number and reader", async () => {
    const fillText = vi.spyOn(CanvasRenderingContext2D.prototype, "fillText")
    const words = () => fillText.mock.calls.map(([word]) => word)
    const psalm = {
      kind: "chapter",
      colourway: "wisdom",
      book: "Salmo",
      chapter: 116,
    } as const
    await renderCoverArt(psalm)
    expect(words()).toEqual(["Salmo", "116", "Bíblia Sagrada"])
    fillText.mockClear()
    await renderCoverArt({
      ...psalm,
      liturgical: "114-115",
      speakers: [{ name: "Ana" }],
      credit: "Leitura por",
    })
    expect(words()).toEqual([
      "Salmo",
      "116",
      "(114-115)",
      "Bíblia Sagrada",
      "Leitura por Ana",
    ])
  })
})
