import { HEADER_BUTTONS, shownHeaderButtons } from "./header-buttons"

describe("shownHeaderButtons", () => {
  const shown = (toolbar: number, title: number) => [
    ...shownHeaderButtons(toolbar, title, HEADER_BUTTONS),
  ]

  it("shows all three where the title leaves room", () => {
    expect(shown(1200, 200)).toEqual([...HEADER_BUTTONS])
  })

  it("drops podcast first, then listen, search", () => {
    // Each 104 px of title takes one 52 px button from each side.
    const counts = [872, 976, 1080].map((title) => shown(1200, title).length)
    expect(counts).toEqual([3, 2, 1])
    expect(shown(1200, 976)).toEqual(["search", "listen"])
    expect(shown(1200, 1190)).toEqual([])
  })

  it("lists the rest of the available buttons only, in order", () => {
    const available = ["search", "listen", "podcast"] as const
    expect([...shownHeaderButtons(1200, 976, available)]).toEqual([
      "search",
      "listen",
    ])
  })

  it("keeps a phone's header to search, whatever the title leaves", () => {
    expect(shown(390, 100)).toEqual(["search"])
    expect(shown(599, 100)).toEqual(["search"])
    // A long name fills the room between the paddings at 320 px.
    expect(shown(320, 208)).toEqual(["search"])
    expect(shown(600, 40)).toEqual([...HEADER_BUTTONS])
  })

  it("shows none before it is measured", () => {
    expect(shown(0, 0)).toEqual([])
  })
})
