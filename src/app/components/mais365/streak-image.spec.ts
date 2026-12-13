import {
  milestoneImage,
  STREAK_IMAGE_HEIGHT,
  STREAK_IMAGE_SIZE,
} from "./streak-image"
import { milestoneWords } from "./streak-milestone.component"

describe("milestoneImage", () => {
  const host = "biblia.capuchinhos.org"
  const sites = ["ejns.pt/mais365", host, "@mais365_pt"]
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
    await milestoneImage(due, said, host)
    return out
  }

  it("draws the podcast's signature, the days in a row, the verse and the sites", async () => {
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 30 })
    // The +365 logo after «PODCAST», as on its posts: tinted, then drawn.
    expect(picture).toHaveBeenCalledTimes(2)
    expect(texts[0]).toBe("PODCAST")
    // The headline, word by word, then the verse whole between its marks.
    const verse =
      "«Nem só de pão vive o homem, mas de toda a palavra que sai da boca de Deus.»"
    expect(texts.slice(1, -4).join(" ")).toBe(
      `30 dias seguidos a ler a Bíblia com o +365 ${verse}`,
    )
    expect(texts.slice(-4)).toEqual(["Mt 4,4", ...sites])
  })

  it("draws a finished section's name and verse", async () => {
    const texts = await drawn({ section: "tempo do Exílio" })
    expect(texts.join(" ")).toContain(
      "Período concluído Tempo do Exílio «Eu conheço bem os desígnios",
    )
    expect(texts.slice(-4)).toEqual(["Jr 29,11", ...sites])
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
    expect(texts.at(-5)?.font).toMatch(/^italic .*"PT Serif"/)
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

  // The longest of each: nothing past the picture's sides or over the sites' line.
  it.each([
    [{ days: 250 }, undefined],
    [{ days: 365 }, long],
    [{ section: "Revolução dos Macabeus" }, undefined],
    [{ section: "Revolução dos Macabeus" }, long],
    [{ section: "Evangelho de São Marcos" }, long],
    [{ section: "tempo do Exílio" }, undefined],
  ])("keeps %o inside the picture, no line over another", async (due, said) => {
    const texts = await set(due, said)
    const site = texts.filter((t) => sites.includes(t.text))
    expect(site.length).toBe(3)
    const rest = texts.filter((t) => !sites.includes(t.text))
    if (said) expect(rest.filter((t) => t.size === 46).length).toBe(5)
    for (const t of rest) {
      // Set from the left: a hung mark apart, within the margins.
      expect(t.left).toBeGreaterThanOrEqual(60)
      expect(t.right).toBeLessThanOrEqual(STREAK_IMAGE_SIZE - 60)
      expect(t.y - t.size).toBeGreaterThan(60)
      expect(t.y).toBeLessThan(site[0].y - 50)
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
  })

  // «Revolução / dos / Macabeus» at the size its room alone would take.
  it("leaves no line of the headline to a lone short word", async () => {
    const texts = await set({ section: "Revolução dos Macabeus" })
    const head = texts.filter((t) => t.size >= 60)
    const lone = head.filter(
      (t) => head.filter((other) => other.y === t.y).length === 1,
    )
    expect(lone.map((t) => t.text)).not.toContain("dos")
    expect(head.map((t) => t.text).join(" ")).toBe(
      "Período concluído Revolução dos Macabeus",
    )
  })

  it("is a 4:5 picture, 1080 pixels wide, as the posts are", async () => {
    const image = new Image()
    image.src = await milestoneImage(
      { days: 7 },
      milestoneWords({ days: 7 }),
      host,
    )
    await image.decode()
    expect([image.naturalWidth, image.naturalHeight]).toEqual([
      STREAK_IMAGE_SIZE,
      STREAK_IMAGE_HEIGHT,
    ])
    expect(STREAK_IMAGE_HEIGHT / STREAK_IMAGE_SIZE).toBe(1.25)
  })

  it("is drawn without the logo's picture, its name in type", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(
      new Error("no picture"),
    )
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 7 })
    expect(picture).not.toHaveBeenCalled()
    expect(texts.slice(0, 4)).toEqual(["PODCAST", "+365", "7", "dias"])
  })

  it("sets the headline as large as the picture has room for", async () => {
    const short = await set({ days: 7 })
    const tight = await set({ days: 7 }, long)
    const size = (texts: typeof short) => texts[1].size
    // Far over the bottom block's type, smaller only where a longer verse needs the room.
    expect(size(tight)).toBeGreaterThan(2 * 46)
    expect(size(short)).toBeGreaterThan(size(tight))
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
