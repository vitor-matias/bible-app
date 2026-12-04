import {
  chapterTitle,
  fit,
  liturgicalSize,
  numeralSize,
  planLayout,
  renderCoverArt,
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
    expect(numeralSize(9)).toBe(400)
    expect(numeralSize(119)).toBe(330)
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
    // The sky: light and blue, top right (its glow), bottom right (its edge).
    const [r, g, b] = await pixel(gospels as Blob, 480, 60)
    expect(b).toBeGreaterThan(r)
    expect(g + b).toBeGreaterThan(400)
    const plan = await renderCoverArt({
      kind: "plan",
      day: 3,
      stage: "reading",
      title: "Génesis 3",
    })
    // The podcast's own cover (owner): its blue deep in one corner, its pale
    // glow in the other, where the drawn card was blue all over.
    const [pr, , pb] = await pixel(plan as Blob, 505, 505)
    expect(pb).toBeGreaterThan(pr + 60)
    const [cr] = await pixel(plan as Blob, 4, 4)
    expect(cr).toBeGreaterThan(150)
  })
})
