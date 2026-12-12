import { milestoneImage, STREAK_IMAGE_SIZE } from "./streak-image"
import { milestoneWords } from "./streak-milestone.component"

describe("milestoneImage", () => {
  const host = "biblia.capuchinhos.org"
  const drawn = async (due: { days: number } | { section: string }) => {
    const fillText = vi.spyOn(CanvasRenderingContext2D.prototype, "fillText")
    const url = await milestoneImage(due, milestoneWords(due), host)
    expect(url).toMatch(/^data:image\/png;base64,/)
    return fillText.mock.calls.map(([text]) => text)
  }

  it("draws the flame, the days in a row, the plan, the verse and the site", async () => {
    const fill = vi.spyOn(CanvasRenderingContext2D.prototype, "fill")
    const texts = await drawn({ days: 30 })
    expect(fill).toHaveBeenCalledTimes(1)
    expect(texts.slice(0, 3)).toEqual([
      "30",
      "dias seguidos",
      "a ler a Bíblia com o +365",
    ])
    // The verse whole, however it wrapped, between its marks.
    expect(texts.slice(3, -2).join(" ")).toBe(
      "«Nem só de pão vive o homem, mas de toda a palavra que sai da boca de Deus.»",
    )
    expect(texts.slice(-2)).toEqual(["Mt 4,4", host])
  })

  it("draws a finished section's name and verse, with no flame", async () => {
    const fill = vi.spyOn(CanvasRenderingContext2D.prototype, "fill")
    const texts = await drawn({ section: "tempo do Exílio" })
    expect(fill).not.toHaveBeenCalled()
    expect(texts[0]).toBe("PERÍODO CONCLUÍDO")
    expect(texts.join(" ")).toContain("Tempo do Exílio «Eu conheço bem")
    expect(texts.slice(-2)).toEqual(["Jr 29,11", `+365 · ${host}`])
  })

  it("draws a fact where one stands in the verse's place, unquoted", async () => {
    const texts = await drawn({ days: 100 })
    expect(texts.join(" ")).toContain(
      "Abraão tinha cem anos quando Isaac nasceu. Gn 21,5",
    )
    expect(texts.join(" ")).not.toContain("«")
  })

  // The longest of each: nothing past the picture's sides or over the site's line.
  it.each([
    { days: 250 },
    { section: "Revolução dos Macabeus" },
    { section: "Evangelho de São Marcos" },
  ])("keeps %o inside the picture", async (due) => {
    const spots: [number, number, number][] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, text, _x, y) {
        spots.push([this.measureText(text).width, y, text.length])
      },
    )
    await milestoneImage(due, milestoneWords(due), host)
    const site = spots.pop() as [number, number, number]
    for (const [width, y] of spots) {
      expect(width).toBeLessThanOrEqual(STREAK_IMAGE_SIZE - 120)
      expect(y).toBeGreaterThan(60)
      expect(y).toBeLessThan(site[1] - 50)
    }
  })

  it("is a square of 1080 pixels", async () => {
    const image = new Image()
    image.src = await milestoneImage(
      { days: 7 },
      milestoneWords({ days: 7 }),
      host,
    )
    await image.decode()
    expect([image.naturalWidth, image.naturalHeight]).toEqual([
      STREAK_IMAGE_SIZE,
      STREAK_IMAGE_SIZE,
    ])
  })

  it("sets the days in the reader's type", async () => {
    const fonts: string[] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D) {
        fonts.push(this.font)
      },
    )
    await milestoneImage({ days: 7 }, milestoneWords({ days: 7 }), host)
    expect(fonts[0]).toContain("Literata Variable")
  })
})
