import { markLinked, shownLocation } from "./shown-location"

describe("shownLocation", () => {
  const address = window.location.href
  let verse: HTMLElement

  beforeEach(() => {
    history.replaceState(history.state, "", "?verseStart=3&verseEnd=4&x=1")
    verse = document.createElement("verse")
    verse.id = "3"
    verse.style.cssText = "position:fixed;top:100px;left:10px"
    verse.textContent = "Felizes"
    document.body.append(verse)
    markLinked(3, 4)
  })

  afterEach(() => {
    verse.remove()
    markLinked()
    history.replaceState(history.state, "", address)
  })

  it("keeps the linked verse while it is on screen", () => {
    expect(shownLocation().search).toBe("?verseStart=3&verseEnd=4&x=1")
  })

  // Playtest: «Partilhar» resent the friend's verse after scrolling away.
  it.each(["top:-500px;left:10px", "top:100px;left:-2000px"])(
    "drops it once the reader has moved on (%s)",
    (place) => {
      verse.style.cssText = `position:fixed;${place}`
      expect(shownLocation().search).toBe("?x=1")
      expect(shownLocation().href).not.toContain("verseStart")
    },
  )

  // Review: a typed list's passages sent the friend on to a toast about them.
  it("drops the listed passages with it", () => {
    history.replaceState(history.state, "", "?verseStart=3&verses=3-9,6&x=1")
    verse.style.cssText = "position:fixed;top:-500px;left:10px"
    expect(shownLocation().search).toBe("?x=1")
  })

  // Review: before iOS 17 the query has no size, and the rest of it was lost.
  it("keeps the other parameters where the query has no size", () => {
    vi.spyOn(URLSearchParams.prototype, "size", "get").mockReturnValue(
      undefined as unknown as number,
    )
    verse.style.cssText = "position:fixed;top:-500px;left:10px"
    expect(shownLocation().search).toBe("?x=1")
  })

  // Review: «3-1» matched no verse, so it was resent for good.
  it("drops a reversed range once its first verse is gone", () => {
    markLinked(3, 1)
    verse.style.cssText = "position:fixed;top:-500px;left:10px"
    expect(shownLocation().search).toBe("?x=1")
  })

  // Review: verse 1 gone, the reader still inside "1-20".
  it("keeps the range while any of its verses is on screen", () => {
    verse.style.cssText = "position:fixed;top:-500px;left:10px"
    const last = document.createElement("verse")
    last.id = "4"
    last.style.cssText = "position:fixed;top:100px;left:10px"
    last.textContent = "Bem-aventurados"
    document.body.append(last)
    try {
      expect(shownLocation().search).toBe("?verseStart=3&verseEnd=4&x=1")
    } finally {
      last.remove()
    }
  })

  // Review: «A1» is no element's id; the reader's stored numbers are.
  it("goes by the reader's numbers, not the address's", () => {
    history.replaceState(history.state, "", "?verseStart=A1")
    markLinked(3)
    expect(shownLocation().search).toBe("?verseStart=A1")
    verse.style.cssText = "position:fixed;top:-500px;left:10px"
    expect(shownLocation().search).toBe("")
  })

  // Review: under the header, clipped by the reader yet still in the window.
  it.each(["mat-drawer-content", "div"])(
    "drops a verse the reader's area no longer shows (%s)",
    (tag) => {
      const area = document.createElement(tag)
      if (tag === "div") area.className = "paged-view-container"
      area.style.cssText =
        "display:block;position:fixed;top:200px;left:0;width:300px;height:300px"
      document.body.append(area)
      area.append(verse)
      try {
        expect(shownLocation().search).toBe("?x=1")
        verse.style.cssText = "position:fixed;top:250px;left:10px"
        expect(shownLocation().search).toBe("?verseStart=3&verseEnd=4&x=1")
      } finally {
        area.remove()
      }
    },
  )

  // Review: the apps' bars float over a scroller that fills the screen.
  it.each(["top:220px", "top:470px"])(
    "drops a verse under the native bars (%s)",
    (place) => {
      const area = document.createElement("mat-drawer-content")
      area.style.cssText =
        "display:block;position:fixed;top:200px;left:0;width:300px;height:300px;" +
        "scroll-padding-top:60px;scroll-padding-bottom:60px"
      document.body.append(area)
      area.append(verse)
      try {
        verse.style.cssText = `position:fixed;${place};left:10px;height:20px`
        expect(shownLocation().search).toBe("?x=1")
      } finally {
        area.remove()
      }
    },
  )
})
