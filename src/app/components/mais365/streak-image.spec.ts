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

  it("draws the podcast's signature, the days in a row, the verse and the site", async () => {
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 30 })
    // The +365 logo, after «PODCAST» as on its posts.
    expect(picture).toHaveBeenCalledTimes(1)
    expect(texts.slice(0, 4)).toEqual([
      "PODCAST",
      "30",
      "dias seguidos",
      "a ler a Bíblia com o +365",
    ])
    // The verse whole, however it wrapped, between its marks.
    expect(texts.slice(4, -3).join(" ")).toBe(
      "«Nem só de pão vive o homem, mas de toda a palavra que sai da boca de Deus.»",
    )
    expect(texts.slice(-3)).toEqual(["Mt 4,4", "ejns.pt/mais365", host])
  })

  it("draws a finished section's name and verse", async () => {
    const texts = await drawn({ section: "tempo do Exílio" })
    expect(texts[1]).toBe("PERÍODO CONCLUÍDO")
    expect(texts.join(" ")).toContain("Tempo do Exílio «Eu conheço bem")
    expect(texts.slice(-3)).toEqual(["Jr 29,11", "ejns.pt/mais365", host])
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
    { section: "tempo do Exílio" },
  ])("keeps %o inside the picture", async (due) => {
    const spots: [number, number, number][] = []
    const site: number[] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, text, x, y) {
        if (text === host || text === "ejns.pt/mais365") site.push(y)
        else spots.push([x, x + this.measureText(text).width, y])
      },
    )
    await milestoneImage(due, milestoneWords(due), host)
    expect(site.length).toBe(2)
    // Set from the left: each line's start and end, within the margins.
    for (const [left, right, y] of spots) {
      expect(left).toBeGreaterThanOrEqual(60)
      expect(right).toBeLessThanOrEqual(STREAK_IMAGE_SIZE - 60)
      expect(y).toBeGreaterThan(60)
      expect(y).toBeLessThan(site[0] - 50)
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

  it("sets the days in the podcast's type", async () => {
    const fonts: string[] = []
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D) {
        fonts.push(this.font)
      },
    )
    await milestoneImage({ days: 7 }, milestoneWords({ days: 7 }), host)
    expect(fonts[1]).toContain("PT Serif")
  })

  it("is drawn without the logo's picture, its name in type", async () => {
    vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(
      new Error("no picture"),
    )
    const picture = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage")
    const texts = await drawn({ days: 7 })
    expect(picture).not.toHaveBeenCalled()
    expect(texts.slice(0, 3)).toEqual(["PODCAST", "+365", "7"])
  })

  it("sets the hero as large as the picture has room for", async () => {
    const sizes: Record<string, number> = {}
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(
      function (this: CanvasRenderingContext2D, text) {
        sizes[text] = Number(/(\d+)px/.exec(this.font)?.[1])
      },
    )
    await milestoneImage({ days: 7 }, milestoneWords({ days: 7 }), host)
    await milestoneImage({ days: 250 }, milestoneWords({ days: 250 }), host)
    // Far over its label, and smaller only where a longer verse needs the room.
    expect(sizes["250"]).toBeGreaterThan(3 * sizes["dias seguidos"])
    expect(sizes["7"]).toBeGreaterThan(sizes["250"])
  })
})
