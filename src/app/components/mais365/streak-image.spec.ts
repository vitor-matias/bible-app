import {
  milestoneImage,
  STREAK_IMAGE_HEIGHTS,
  STREAK_IMAGE_SIZE,
  type StreakImageFormat,
} from "./streak-image"
import { milestoneWords } from "./streak-milestone.component"

describe("milestoneImage", () => {
  const host = "biblia.capuchinhos.org"
  // The header's references: the podcast's, then this app's.
  const header = ["ejns.pt/mais365", "@mais365_pt", "Bíblia Sagrada", host]
  const drawn = async (due: { days: number } | { section: string }) => {
    const fillText = vi.spyOn(CanvasRenderingContext2D.prototype, "fillText")
    const url = await milestoneImage(due, milestoneWords(due), host)
    expect(url).toMatch(/^data:image\/png;base64,/)
    return fillText.mock.calls.map(([text]) => text)
  }
  /** Each text as drawn: its font, where it starts and ends, its baseline. */
  const set = async (
    due: { days: number } | { section: string },
    said = milestoneWords(due),
    format?: StreakImageFormat,
  ) => {
    const out: {
      text: string
      font: string
      size: number
      left: number
      right: number
      y: number
    }[] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, text, x, y) {
        out.push({
          text,
          font: this.font,
          size: Number(/(\d+)px/.exec(this.font)?.[1]),
          left: x,
          right: x + this.measureText(text).width,
          y,
        })
      },
    )
    await milestoneImage(due, said, host, format)
    return out
  }

  it("draws the podcast's signature, the days in a row, the verse and the sites", async () => {
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 30 })
    // The +365 logo after «PODCAST», as on its posts: tinted, then drawn.
    expect(picture).toHaveBeenCalledTimes(3)
    // The podcast and the app, each with where to find it, at the top.
    expect(texts.slice(0, 5)).toEqual(["PODCAST", ...header])
    // The headline, word by word, then the verse whole between its marks.
    const verse =
      "«Nem só de pão vive o homem, mas de toda a palavra que sai da boca de Deus.»"
    expect(texts.slice(5, -1).join(" ")).toBe(
      `30 dias seguidos a ler a Bíblia com o +365 ${verse}`,
    )
    expect(texts.at(-1)).toBe("Mt 4,4")
  })

  it("draws a finished section's name and verse", async () => {
    const texts = await drawn({ section: "tempo do Exílio" })
    expect(texts.join(" ")).toContain(
      "Período concluído Tempo do Exílio «Eu conheço bem os desígnios",
    )
    expect(texts.at(-1)).toBe("Jr 29,11")
  })

  it("draws a fact where one stands in the verse's place, unquoted", async () => {
    const texts = await drawn({ days: 100 })
    expect(texts.join(" ")).toContain(
      "Abraão tinha cem anos quando Isaac nasceu. Gn 21,5",
    )
    expect(texts.join(" ")).not.toContain("«")
  })

  it("mixes the posts' two faces in the headline: the days bold, the rest italic", async () => {
    const texts = await set({ days: 7 })
    const face = (word: string) =>
      texts.find((t) => t.text === word)?.font ?? ""
    expect(face("7")).toMatch(/^(bold|700) .*sans-serif$/)
    expect(face("dias")).toMatch(/sans-serif$/)
    expect(face("seguidos")).toMatch(/^italic .*"PT Serif"/)
    expect(face("+365")).toMatch(/^italic .*"PT Serif"/)
    // The verse in the serif's italic, where it is from bold, as the posts end.
    expect(texts.at(-2)?.font).toMatch(/^italic .*"PT Serif"/)
    expect(face("Sl 119 (118),164")).toMatch(/^(bold|700) .*sans-serif$/)
  })

  it("sets a period's name bold under «Período concluído» in italic", async () => {
    const texts = await set({ section: "Deserto" })
    const face = (word: string) =>
      texts.find((t) => t.text === word)?.font ?? ""
    expect(face("Período")).toMatch(/^italic .*"PT Serif"/)
    expect(face("Deserto")).toMatch(/^(bold|700) .*sans-serif$/)
  })

  it("hangs the verse's opening mark in the margin", async () => {
    const texts = await set({ days: 7 })
    const first = texts.find((t) => t.text.startsWith("«"))
    const source = texts.find((t) => t.text === "Sl 119 (118),164")
    expect(first?.left).toBeLessThan(source?.left ?? 0)
  })

  /** The longest verse there is, twice: five lines of the small block. */
  const long = {
    text: `«${"Eu conheço bem os desígnios que tenho acerca de vós, desígnios de prosperidade e não de calamidade ".repeat(2).trim()}»`,
    source: "Jr 29,11",
    fact: false,
  }

  const formats: StreakImageFormat[] = ["story", "post", "square"]
  /** The headline's lines: its words at each baseline of the largest type. */
  const headLines = (texts: Awaited<ReturnType<typeof set>>) => {
    const size = Math.max(...texts.map((t) => t.size))
    const head = texts.filter((t) => t.size === size)
    return [...new Set(head.map((t) => t.y))].map((y) =>
      head.filter((t) => t.y === y).map((t) => t.text),
    )
  }

  // The longest of each: nothing past the picture's sides or over the sites' line.
  describe.each(formats)("as a %s", (format) => {
    it.each([
      [{ days: 250 }, undefined],
      [{ days: 365 }, long],
      [{ section: "Revolução dos Macabeus" }, undefined],
      [{ section: "Revolução dos Macabeus" }, long],
      [{ section: "Evangelho de São Marcos" }, long],
      [{ section: "tempo do Exílio" }, undefined],
    ])(
      "keeps %o inside the picture, no line over another",
      async (due, said) => {
        const texts = await set(due, said, format)
        const height = STREAK_IMAGE_HEIGHTS[format]
        const heading = texts.filter((t) => header.includes(t.text))
        expect(heading.length).toBe(4)
        const rest = texts.filter(
          (t) => !header.includes(t.text) && t.text !== "PODCAST",
        )
        // The verse in five lines at the most, at a smaller size if it must.
        const verse = rest.filter((t) => /^italic/.test(t.font) && t.size <= 80)
        expect(verse.length).toBeGreaterThan(0)
        expect(verse.length).toBeLessThanOrEqual(5)
        for (const t of rest) {
          // Set from the left: a hung mark apart, within the margins.
          expect(t.left).toBeGreaterThanOrEqual(60)
          expect(t.right).toBeLessThanOrEqual(STREAK_IMAGE_SIZE - 60)
          // Under the header.
          expect(t.y - t.size * 0.75).toBeGreaterThan(
            Math.max(...heading.map((h) => h.y)),
          )
        }
        // A story's type clear of what the apps lay over it: 250 px at the
        // top, 300 at the bottom; the others within their margins.
        const [top, bottom] = format === "story" ? [250, 300] : [60, 30]
        for (const t of texts) {
          expect(t.y - t.size * 0.75).toBeGreaterThanOrEqual(top)
          expect(t.y + t.size * 0.3).toBeLessThanOrEqual(height - bottom)
        }
        // Each line under the one before: its type's top below that baseline's x-height.
        const baselines = [...new Set(rest.map((t) => t.y))]
        expect(baselines).toEqual([...baselines].sort((a, b) => a - b))
        for (const [i, t] of rest.entries()) {
          const before = rest[i - 1]
          if (before && before.y !== t.y)
            expect(t.y - t.size * 0.75).toBeGreaterThan(
              before.y - before.size * 0.5,
            )
        }
      },
    )

    // «+365» stood alone under 50 and 250 days, «dos» under «Revolução».
    it.each([
      ...[3, 7, 14, 30, 50, 100, 150, 200, 250, 300, 365].map((days) => ({
        days,
      })),
      { section: "Revolução dos Macabeus" },
      { section: "Evangelho de São João" },
      { section: "tempo do Exílio" },
      { section: "Egipto e Êxodo" },
    ])("leaves no line of %o's headline to a lone short word", async (due) => {
      const lines = headLines(await set(due, undefined, format))
      expect(lines.length).toBeGreaterThan(1)
      for (const line of lines)
        if (line.length === 1) expect(line[0].length).toBeGreaterThanOrEqual(5)
      // A period's name starts its own line, under what is said of it.
      if ("section" in due)
        expect(lines.find((line) => line.includes("concluído"))?.at(-1)).toBe(
          "concluído",
        )
    })

    it("is 1080 pixels wide and as tall as its format", async () => {
      const image = new Image()
      image.src = await milestoneImage(
        { days: 7 },
        milestoneWords({ days: 7 }),
        host,
        format,
      )
      await image.decode()
      expect([image.naturalWidth, image.naturalHeight]).toEqual([
        STREAK_IMAGE_SIZE,
        STREAK_IMAGE_HEIGHTS[format],
      ])
    })

    it("keeps the headline the hero, over the verse's type", async () => {
      const texts = await set({ days: 250 }, undefined, format)
      const verse = texts.find((t) => t.text.startsWith("«"))?.size ?? 0
      // The verse big enough to read (owner), the achievement bigger still.
      expect(Math.max(...texts.map((t) => t.size))).toBeGreaterThan(1.3 * verse)
    })
  })

  it("is a story unless asked otherwise: 9:16, a post 4:5, a chat's square", async () => {
    const image = new Image()
    image.src = await milestoneImage(
      { days: 7 },
      milestoneWords({ days: 7 }),
      host,
    )
    await image.decode()
    expect([image.naturalWidth, image.naturalHeight]).toEqual([1080, 1920])
    expect(STREAK_IMAGE_HEIGHTS).toEqual({
      story: 1920,
      post: 1350,
      square: 1080,
    })
  })

  it("sets a story's small type larger than a post's, to be read on a phone", async () => {
    const size = async (format: StreakImageFormat, text: string) =>
      (await set({ days: 7 }, undefined, format)).find((t) =>
        t.text.startsWith(text),
      )?.size ?? 0
    for (const text of ["«", "Sl 119", host, "@mais365_pt"])
      expect(await size("story", text)).toBeGreaterThanOrEqual(
        1.2 * (await size("post", text)),
      )
  })

  it("is drawn without the logo's picture, its name in type", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(
      new Error("no picture"),
    )
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 7 })
    expect(picture).not.toHaveBeenCalled()
    expect(texts.slice(0, 8)).toEqual([
      "PODCAST",
      "+365",
      ...header,
      "7",
      "dias",
    ])
  })

  it("sets the headline as large as the picture has room for", async () => {
    const short = await set({ days: 7 })
    const tight = await set({ days: 7 }, long)
    const size = (texts: typeof short) =>
      texts.find((t) => t.text === "7")?.size ?? 0
    // Over the verse's type either way: the room is shared with it, a long one set smaller.
    expect(size(tight)).toBeGreaterThan(76)
    expect(size(short)).toBeGreaterThan(76)
  })

  it("gives a milestone the same look each time, not every milestone the same", async () => {
    // The ground alone: no type, no logo.
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      () => undefined,
    )
    vi.spyOn(
      CanvasRenderingContext2D.prototype,
      "drawImage",
    ).mockImplementation(() => undefined)
    const ground = (days: number) =>
      milestoneImage({ days }, milestoneWords({ days }), host)
    expect(await ground(7)).toBe(await ground(7))
    expect(await ground(7)).not.toBe(await ground(30))
  })
})
