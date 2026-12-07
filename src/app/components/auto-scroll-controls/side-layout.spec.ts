import { sideRoom, sideWidth, textMargin } from "./side-layout"

describe("the player on the side", () => {
  it("is 80px as a strip, 300px as a card, at most 40% of a narrow screen", () => {
    expect(sideWidth(true, 1100)).toBe(80)
    expect(sideWidth(false, 1100)).toBe(300)
    expect(sideWidth(false, 667)).toBeCloseTo(266.8)
  })

  it("asks the text for nothing where its own margin holds the player and a gap", () => {
    expect(sideRoom(80, 88)).toBe(0)
    expect(sideRoom(300, 308)).toBe(0)
    // All of it, never a part: the text's boxes are shares of the room.
    expect(sideRoom(80, 87)).toBe(80)
    expect(sideRoom(300, 104)).toBe(300)
    // No text on the page to protect.
    expect(sideRoom(300, null)).toBe(0)
  })

  it("measures the margin to the scroller's edge, a column's own padding included", () => {
    const scroller = document.createElement("div")
    scroller.style.cssText =
      "position: fixed; left: 0; top: 0; width: 1000px; height: 100px"
    const box = document.createElement("div")
    box.style.cssText = "width: 800px; margin-left: 50px; height: 50px"
    const column = document.createElement("div")
    column.className = "chapterBlock"
    column.style.paddingRight = "20px"
    box.append(column)
    scroller.append(box)
    document.body.append(scroller)
    try {
      expect(textMargin(scroller, box)).toBe(150 + 20)
    } finally {
      scroller.remove()
    }
  })
})
