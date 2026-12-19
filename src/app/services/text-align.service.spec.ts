import { TestBed } from "@angular/core/testing"
import { TextAlignService } from "./text-align.service"

describe("TextAlignService", () => {
  const classes = document.documentElement.classList
  const onPhone = (phone: boolean) =>
    vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: phone } as MediaQueryList)
  const clear = () => {
    localStorage.removeItem("raggedText")
    classes.remove("ragged-text", "justified-text")
  }

  beforeEach(() => {
    clear()
    TestBed.resetTestingModule()
  })

  afterEach(clear)

  // As styles.css: ragged-right, chosen or default, hyphenates as the justified.
  it("hyphenates, ragged-right chosen or not", () => {
    onPhone(true)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(true)
    expect(service.hyphenated).toBe(true)

    service.toggle()
    expect(service.hyphenated).toBe(true)
    service.toggle()
    expect(service.ragged).toBe(true)
    expect(service.hyphenated).toBe(true)
  })

  it("is justified by default on a wider screen", () => {
    onPhone(false)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(false)
    expect(classes.contains("ragged-text")).toBe(false)
  })

  // The menus said Justificado over a phone's ragged-right text, and choosing
  // it changed nothing.
  it("is ragged-right by default on a phone, and justifies it on a toggle", () => {
    onPhone(true)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(true)

    service.toggle()
    expect(service.ragged).toBe(false)
    expect(classes.contains("justified-text")).toBe(true)
    expect(localStorage.getItem("raggedText")).toBe("false")
  })

  // At about 235 % the text was ragged-right (large-text) but the menus said
  // Justificado, and the first click stored "ragged": nothing changed.
  it("is ragged-right by default at the largest text sizes, and justifies it on a toggle", () => {
    onPhone(false)
    const reader = document.createElement("div")
    reader.className = "text-container large-text"
    document.body.append(reader)
    try {
      const service = TestBed.inject(TextAlignService)
      expect(service.ragged).toBe(true)

      service.toggle()
      expect(service.ragged).toBe(false)
      expect(classes.contains("justified-text")).toBe(true)

      // Back at a normal size, the choice still holds.
      reader.classList.remove("large-text")
      expect(service.ragged).toBe(false)
    } finally {
      reader.remove()
    }
  })

  // Two narrow columns of an iPad's paged view: ragged by default, as styles.css.
  it("is ragged-right by default in the paged view's narrow columns only", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: !query.includes("480px") }) as MediaQueryList,
    )
    expect(TestBed.inject(TextAlignService).ragged).toBe(false)

    const paged = document.createElement("div")
    paged.className = "paged-view"
    document.body.append(paged)
    try {
      TestBed.resetTestingModule()
      const service = TestBed.inject(TextAlignService)
      expect(service.ragged).toBe(true)

      service.toggle()
      expect(service.ragged).toBe(false)
    } finally {
      paged.remove()
    }
  })

  it("sets the text ragged-right and remembers it", () => {
    onPhone(false)
    TestBed.inject(TextAlignService).toggle()
    expect(classes.contains("ragged-text")).toBe(true)
    expect(localStorage.getItem("raggedText")).toBe("true")

    // Next launch.
    classes.remove("ragged-text")
    TestBed.resetTestingModule()
    expect(TestBed.inject(TextAlignService).ragged).toBe(true)
    expect(classes.contains("ragged-text")).toBe(true)
  })

  it("keeps a choice whatever the screen's default", () => {
    onPhone(true)
    localStorage.setItem("raggedText", "false")
    expect(TestBed.inject(TextAlignService).ragged).toBe(false)
    expect(classes.contains("justified-text")).toBe(true)
  })

  it("justifies again on a second toggle", () => {
    onPhone(false)
    const service = TestBed.inject(TextAlignService)
    service.toggle()
    service.toggle()
    expect(service.ragged).toBe(false)
    expect(classes.contains("ragged-text")).toBe(false)
    expect(localStorage.getItem("raggedText")).toBe("false")
  })
})
