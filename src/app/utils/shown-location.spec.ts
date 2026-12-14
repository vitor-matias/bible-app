import { shownLocation } from "./shown-location"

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
  })

  afterEach(() => {
    verse.remove()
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
})
