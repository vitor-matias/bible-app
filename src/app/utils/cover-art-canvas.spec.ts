import {
  chapterTitle,
  fit,
  liturgicalSize,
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
    expect(chapterTitle("Génesis", half)).toEqual({
      size: 100,
      lines: ["Génesis"],
    })
    // 27 characters: too wide for one line at 76 (1026), two lines at 92.
    expect(chapterTitle("Evangelho de São Mateus 123", half)).toEqual({
      size: 92,
      lines: ["Evangelho de", "São Mateus 123"],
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

  it("sizes the numeral and a psalm's liturgical number", () => {
    expect(numeralSize(9)).toBe(430)
    expect(numeralSize(119)).toBe(345)
    expect(liturgicalSize("(18)", 300, half)).toBe(112)
    // Too wide at 112 from x 500: steps down by 4 until it ends by 910.
    expect(liturgicalSize("(114-115)", 500, half)).toBe(88)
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

  it("draws a chapter's card and a +365 card as square PNGs in their colours", async () => {
    const pixel = async (blob: Blob, x: number, y: number) => {
      const bitmap = await createImageBitmap(blob)
      expect([bitmap.width, bitmap.height]).toEqual([512, 512])
      const canvas = new OffscreenCanvas(512, 512)
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D
      ctx.drawImage(bitmap, 0, 0)
      return Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
    }
    const gospels = await renderCoverArt({
      kind: "chapter",
      colourway: "gospels",
      book: "Evangelho de São Marcos",
      chapter: 6,
    })
    expect(gospels?.type).toBe("image/png")
    // The sky: blue at the top, its light at the foot, one dot glowing.
    const [r, g, b] = await pixel(gospels as Blob, 480, 60)
    expect(b).toBeGreaterThan(r + 40)
    const [fr] = await pixel(gospels as Blob, 500, 500)
    expect(fr).toBeGreaterThan(r + 60)
    const [gr] = await pixel(gospels as Blob, 463, 180)
    expect(gr).toBeGreaterThan(r + 40)
    expect(g).toBeGreaterThan(r)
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
    const luminance = (rgb: number[]) => {
      const [lr, lg, lb] = rgb.map((v) =>
        v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      )
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
    }
    expect(
      (luminance([255, 244, 212]) + 0.05) /
        (luminance([...under].slice(0, 3)) + 0.05),
    ).toBeGreaterThan(4.5)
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

  it("sets a chapter's card in Literata, only its label and speakers in Satoshi", async () => {
    const satoshi: string[] = []
    const serif: string[] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, words) {
        const list = this.font.includes("Satoshi") ? satoshi : serif
        list.push(`${words} ${this.letterSpacing}`)
      },
    )
    await renderCoverArt({
      kind: "chapter",
      colourway: "wisdom",
      book: "Salmo",
      chapter: 19,
      liturgical: "18",
      speakers: [{ name: "Ana" }],
    })
    expect(satoshi).toEqual(["BÍBLIA SAGRADA 4.2px", "Ana 0px"])
    expect(serif).toEqual(["Salmo -1.5px", "19 -6.45px", "(18) 0px"])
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

  it("draws the watermark on chapter cards only, and the names when given", async () => {
    const rotate = vi.spyOn(CanvasRenderingContext2D.prototype, "rotate")
    const fillText = vi.spyOn(CanvasRenderingContext2D.prototype, "fillText")
    const tilted = () =>
      rotate.mock.calls.filter(
        ([a]) => Math.abs(a + (6 * Math.PI) / 180) < 1e-9,
      )
    const chapter = {
      kind: "chapter",
      colourway: "gospels",
      book: "Marcos",
      chapter: 1,
    } as const
    await renderCoverArt(chapter)
    expect(tilted()).toHaveLength(1)
    expect(fillText.mock.calls.some(([t]) => String(t).includes("Ana"))).toBe(
      false,
    )
    await renderCoverArt({
      ...chapter,
      speakers: [{ name: "Ana" }],
      credit: "Leitura por",
    })
    expect(fillText.mock.calls.some(([t]) => t === "Leitura por Ana")).toBe(
      true,
    )
    rotate.mockClear()
    fillText.mockClear()
    await renderCoverArt({
      kind: "plan",
      day: 1,
      stage: "reading",
      title: "x",
      speakers: [{ name: "Padre Ana" }],
    })
    expect(tilted()).toHaveLength(0)
    expect(fillText.mock.calls.some(([t]) => t === "Pe. Ana")).toBe(true)
  })
})
