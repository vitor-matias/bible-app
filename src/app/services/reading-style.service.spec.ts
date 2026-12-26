import { TestBed } from "@angular/core/testing"
import { ReadingStyleService } from "./reading-style.service"

describe("ReadingStyleService", () => {
  const root = document.documentElement
  let text: HTMLElement

  beforeEach(() => {
    text = document.createElement("div")
    text.className = "bookBlock"
    text.style.fontSize = "20px"
    document.body.append(text)
  })

  afterEach(() => {
    text.remove()
    const service = TestBed.inject(ReadingStyleService)
    service.setFont("literata")
    service.setSpacing("normal")
    localStorage.removeItem("readingFont")
    localStorage.removeItem("textSpacing")
  })

  it("leaves the text as it is until something is chosen", () => {
    TestBed.inject(ReadingStyleService)
    const style = getComputedStyle(text)

    expect(style.fontFamily).toContain("Literata")
    expect(style.lineHeight).toBe("32px")
    expect(Number.parseFloat(style.letterSpacing) || 0).toBe(0)
    expect(Number.parseFloat(style.wordSpacing) || 0).toBe(0)
  })

  it("applies a stored choice as the app starts", () => {
    localStorage.setItem("readingFont", "atkinson")
    localStorage.setItem("textSpacing", "wider")
    TestBed.inject(ReadingStyleService)
    const style = getComputedStyle(text)

    expect(style.fontFamily).toContain("Atkinson")
    expect(Number.parseFloat(style.lineHeight)).toBeCloseTo(41.6)
    expect(Number.parseFloat(style.letterSpacing)).toBeCloseTo(1.6)
    expect(Number.parseFloat(style.wordSpacing)).toBeCloseTo(5.6)
  })

  it("changes typeface, keeping one class at a time", () => {
    const service = TestBed.inject(ReadingStyleService)
    service.setFont("atkinson")
    service.setFont("opendyslexic")

    expect(getComputedStyle(text).fontFamily).toContain("OpenDyslexic")
    expect(root.classList).not.toContain("font-atkinson")
    expect(localStorage.getItem("readingFont")).toBe("opendyslexic")

    service.setFont("literata")
    expect(root.classList).not.toContain("font-opendyslexic")
  })

  it("answers the native menus' choices and leaves other actions alone", () => {
    const service = TestBed.inject(ReadingStyleService)

    expect(service.onNativeAction("reading-font-atkinson")).toBe(true)
    expect(service.onNativeAction("text-spacing-wide")).toBe(true)
    expect(service.font()).toBe("atkinson")
    expect(service.spacing()).toBe("wide")
    expect(service.onNativeAction("theme-dark")).toBe(false)
  })
})
