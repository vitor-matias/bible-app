import { sidePlan, sideWidth, textBox, textMargins } from "./side-layout"

describe("the player on the side", () => {
  it("is 80px as a strip, 300px as a card, at most 40% of a narrow screen", () => {
    expect(sideWidth(true, 1100)).toBe(80)
    expect(sideWidth(false, 1100)).toBe(300)
    expect(sideWidth(false, 667)).toBeCloseTo(266.8)
  })

  it("asks the text for nothing where its own margin holds the player and a gap", () => {
    expect(sidePlan(80, { left: 88, right: 88 })).toEqual({ room: 0, shift: 0 })
    // The open card keeps 32px of air (owner: "a bit more room"), the strip 8.
    expect(sidePlan(300, { left: 332, right: 332 })).toEqual({
      room: 0,
      shift: 0,
    })
    // No text on the page to protect.
    expect(sidePlan(300, null)).toEqual({ room: 0, shift: 0 })
  })

  it("moves the text left, unchanged, by what the player needs while its left margin allows", () => {
    expect(sidePlan(300, { left: 290, right: 290 })).toEqual({
      room: 0,
      shift: 42,
    })
    // Owner: more air, but never a reflow for it: the strip's 8px where 32 can't shift.
    expect(sidePlan(300, { left: 60, right: 290 })).toEqual({
      room: 0,
      shift: 18,
    })
    // The whole left margin but its 24px floor.
    expect(sidePlan(80, { left: 72, right: 40 })).toEqual({
      room: 0,
      shift: 48,
    })
  })

  it("reflows only where even the whole left margin can't clear the player", () => {
    expect(sidePlan(300, { left: 104, right: 104 })).toEqual({
      room: 300,
      shift: 0,
    })
    expect(sidePlan(80, { left: 71, right: 40 })).toEqual({
      room: 80,
      shift: 0,
    })
  })

  it("leaves the shift out of what it measures", () => {
    const scroller = document.createElement("div")
    scroller.style.cssText =
      "position: fixed; left: 0; top: 0; width: 1000px; height: 100px"
    const box = document.createElement("div")
    box.setAttribute("role", "main")
    box.style.cssText =
      "width: 800px; margin-left: 50px; height: 50px; translate: -30px"
    scroller.append(box)
    document.body.append(scroller)
    try {
      expect(textMargins(scroller, box)).toEqual({ left: 50, right: 150 })
    } finally {
      scroller.remove()
    }
  })

  it("measures the same mid-transition, and leaves no style of its own behind", async () => {
    const scroller = document.createElement("div")
    scroller.style.cssText =
      "position: fixed; left: 0; top: 0; width: 1000px; height: 100px"
    const box = document.createElement("div")
    box.setAttribute("role", "main")
    box.style.cssText =
      "width: 800px; margin-left: 50px; height: 50px; transition: translate 400ms linear"
    scroller.append(box)
    document.body.append(scroller)
    try {
      box.style.translate = "-100px"
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect(textMargins(scroller, box)).toEqual({ left: 50, right: 150 })
      expect(box.style.translate).toBe("-100px")
      expect(box.style.transition).toBe("translate 400ms linear")
    } finally {
      scroller.remove()
    }
  })

  it("measures the margins to the scroller's edge, a column's own padding included", () => {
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
      expect(textMargins(scroller, box)).toEqual({ left: 50, right: 150 + 20 })
    } finally {
      scroller.remove()
    }
  })

  it("measures the +365 page's own padding as its margin", () => {
    const scroller = document.createElement("div")
    scroller.style.cssText =
      "position: fixed; left: 0; top: 0; width: 1000px; height: 100px"
    const box = document.createElement("div")
    box.className = "mais365"
    box.style.cssText =
      "box-sizing: border-box; width: 800px; margin-left: 50px; padding: 0 32px; height: 50px"
    scroller.append(box)
    document.body.append(scroller)
    try {
      expect(textBox(scroller)).toBe(box)
      expect(textMargins(scroller, box)).toEqual({ left: 82, right: 182 })
    } finally {
      scroller.remove()
    }
  })
})
