import { TestBed } from "@angular/core/testing"
import { page } from "vitest/browser"
import { TextAlignService } from "./text-align.service"

describe("TextAlignService", () => {
  const classes = document.documentElement.classList
  const onPhone = (phone: boolean) =>
    phone ? page.viewport(390, 844) : page.viewport(1280, 720)
  const clear = () => {
    localStorage.removeItem("raggedText")
    classes.remove("ragged-text", "justified-text")
  }

  beforeEach(() => {
    clear()
    TestBed.resetTestingModule()
  })

  afterEach(async () => {
    clear()
    document.body.classList.remove("native-chrome", "platform-android")
    await page.viewport(800, 600)
  })

  // As styles.css: ragged-right, chosen or default, hyphenates as the justified.
  it("hyphenates, ragged-right chosen or not", async () => {
    await onPhone(true)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(true)
    expect(service.hyphenated).toBe(true)

    service.toggle()
    expect(service.hyphenated).toBe(true)
    service.toggle()
    expect(service.ragged).toBe(true)
    expect(service.hyphenated).toBe(true)
  })

  it("is justified by default on a wider screen", async () => {
    await onPhone(false)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(false)
    expect(classes.contains("ragged-text")).toBe(false)
  })

  // The menus said Justificado over a phone's ragged-right text, and choosing
  // it changed nothing.
  it("is ragged-right by default on a phone, and justifies it on a toggle", async () => {
    await onPhone(true)
    const service = TestBed.inject(TextAlignService)
    expect(service.ragged).toBe(true)

    service.toggle()
    expect(service.ragged).toBe(false)
    expect(classes.contains("justified-text")).toBe(true)
    expect(localStorage.getItem("raggedText")).toBe("false")
  })

  // At about 235 % the text was ragged-right (large-text) but the menus said
  // Justificado, and the first click stored "ragged": nothing changed.
  it("is ragged-right by default at the largest text sizes, and justifies it on a toggle", async () => {
    await onPhone(false)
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

  // Justified lines gape in a narrow column, not only on a phone.
  for (const [screen, width, height, ragged] of [
    ["a tablet", 1024, 768, true],
    ["a phone on its side", 1100, 500, true],
    ["a wide window", 1025, 720, false],
  ] as const) {
    it(`is ${ragged ? "ragged-right" : "justified"} by default on ${screen}`, async () => {
      await page.viewport(width, height)
      expect(TestBed.inject(TextAlignService).ragged).toBe(ragged)
    })
  }

  it("is ragged-right by default in two columns of pages, however wide", async () => {
    await page.viewport(1600, 900)
    const pages = document.createElement("div")
    pages.className = "bookBlock paged-view"
    document.body.append(pages)
    try {
      expect(TestBed.inject(TextAlignService).ragged).toBe(true)
      expect(getComputedStyle(pages).textAlign).toBe("start")

      classes.add("justified-text")
      expect(getComputedStyle(pages).textAlign).toBe("justify")
    } finally {
      pages.remove()
    }
  })

  // Review: set ragged by rule alone, the menu showed «Justificado» and
  // choosing it sent nothing.
  for (const app of ["native-chrome", "platform-android"]) {
    it(`is ragged-right on a phone on its side under ${app}`, async () => {
      await page.viewport(800, 400)
      document.body.classList.add(app)
      expect(TestBed.inject(TextAlignService).ragged).toBe(true)
    })

    it(`is ragged-right in two narrow columns of pages under ${app}`, async () => {
      await page.viewport(1100, 800)
      document.body.classList.add(app)
      const pages = document.createElement("div")
      pages.className = "bookBlock paged-view"
      document.body.append(pages)
      try {
        expect(TestBed.inject(TextAlignService).ragged).toBe(true)
      } finally {
        pages.remove()
      }
    })
  }

  // The apps keep the phone's rule alone.
  for (const app of ["native-chrome", "platform-android"]) {
    it(`keeps a tablet justified under ${app}`, async () => {
      await page.viewport(800, 600)
      document.body.classList.add(app)
      expect(TestBed.inject(TextAlignService).ragged).toBe(false)
    })
  }

  // CSS alone, so it is right on the prerendered page's first paint, and
  // follows a rotation.
  it("sets the text by the window as it is, a choice over it", async () => {
    const text = document.createElement("p")
    text.className = "bookBlock"
    document.body.append(text)
    try {
      await page.viewport(800, 1000)
      expect(getComputedStyle(text).textAlign).toBe("start")
      await page.viewport(1280, 800)
      expect(getComputedStyle(text).textAlign).toBe("justify")
      classes.add("ragged-text")
      expect(getComputedStyle(text).textAlign).toBe("start")
      await page.viewport(800, 1000)
      classes.replace("ragged-text", "justified-text")
      expect(getComputedStyle(text).textAlign).toBe("justify")
    } finally {
      text.remove()
    }
  })

  it("sets the text ragged-right and remembers it", async () => {
    await onPhone(false)
    TestBed.inject(TextAlignService).toggle()
    expect(classes.contains("ragged-text")).toBe(true)
    expect(localStorage.getItem("raggedText")).toBe("true")

    // Next launch.
    classes.remove("ragged-text")
    TestBed.resetTestingModule()
    expect(TestBed.inject(TextAlignService).ragged).toBe(true)
    expect(classes.contains("ragged-text")).toBe(true)
  })

  it("keeps a choice whatever the screen's default", async () => {
    await onPhone(true)
    localStorage.setItem("raggedText", "false")
    expect(TestBed.inject(TextAlignService).ragged).toBe(false)
    expect(classes.contains("justified-text")).toBe(true)
  })

  it("justifies again on a second toggle", async () => {
    await onPhone(false)
    const service = TestBed.inject(TextAlignService)
    service.toggle()
    service.toggle()
    expect(service.ragged).toBe(false)
    expect(classes.contains("ragged-text")).toBe(false)
    expect(localStorage.getItem("raggedText")).toBe("false")
  })
})
