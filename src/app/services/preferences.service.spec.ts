import { TestBed } from "@angular/core/testing"
import { page } from "vitest/browser"
import { PreferencesService } from "./preferences.service"

describe("PreferencesService", () => {
  let service: PreferencesService

  beforeEach(() => {
    localStorage.clear()
    TestBed.resetTestingModule()
    TestBed.configureTestingModule({ providers: [PreferencesService] })
    service = TestBed.inject(PreferencesService)
  })

  // Nobody gets study mode unasked.
  it("has study mode off until it is asked for, and keeps the choice", () => {
    expect(service.getStudyMode()).toBe(false)

    service.setStudyMode(true)

    expect(service.getStudyMode()).toBe(true)
  })

  it("remembers each side column's fold separately", () => {
    expect([
      service.getStudySidebarCollapsed(),
      service.getStudyPanelCollapsed(),
    ]).toEqual([false, false])

    service.setStudyPanelCollapsed(true)

    expect(service.getStudySidebarCollapsed()).toBe(false)
    expect(service.getStudyPanelCollapsed()).toBe(true)
  })

  it("remembers the dragged column widths, and ignores what is not numbers", () => {
    service.setStudyColumnWidths({ rail: 240, split: 40 })
    expect(service.getStudyColumnWidths()).toEqual({
      rail: 240,
      panel: undefined,
      split: 40,
    })

    localStorage.setItem("studyColumnWidths", '{"rail":"wide","panel":300}')
    expect(service.getStudyColumnWidths().rail).toBeUndefined()
    expect(service.getStudyColumnWidths().panel).toBe(300)

    localStorage.setItem("studyColumnWidths", "not json")
    expect(service.getStudyColumnWidths()).toEqual({})
  })

  it("should store and read the theme", () => {
    service.setTheme("dark")

    expect(service.getTheme()).toBe("dark")
  })

  it("should return null for an invalid theme", () => {
    localStorage.setItem("theme", "purple")

    expect(service.getTheme()).toBeNull()
  })

  it("should store and read font size by context", () => {
    service.setFontSize(120, "reader")

    expect(service.getFontSize("reader")).toBe(120)
    expect(service.getFontSize("other")).toBeNull()
  })

  it("should ignore invalid font size values", () => {
    localStorage.setItem("fontSizedefault", "abc")

    expect(service.getFontSize()).toBeNull()
  })

  it("should only accept positive auto scroll speeds", () => {
    localStorage.setItem("autoScrollLinesPerSecond", "-1")
    expect(service.getAutoScrollSpeed()).toBeNull()

    service.setAutoScrollSpeed(1.5)
    expect(service.getAutoScrollSpeed()).toBe(1.5)
  })

  it("should store auto scroll control visibility", () => {
    service.setAutoScrollControlsVisible(true)

    expect(service.getAutoScrollControlsVisible()).toBe(true)
  })

  it("should have no alignment until one is chosen, then keep it", () => {
    expect(service.getRaggedText()).toBeNull()
    service.setRaggedText(true)
    expect(service.getRaggedText()).toBe(true)
    service.setRaggedText(false)
    expect(service.getRaggedText()).toBe(false)
  })

  it("should keep the typeface and spacing, and ignore a stored value it doesn't know", () => {
    expect(service.getReadingFont()).toBe("literata")
    expect(service.getTextSpacing()).toBe("normal")
    service.setReadingFont("opendyslexic")
    service.setTextSpacing("wider")
    expect(service.getReadingFont()).toBe("opendyslexic")
    expect(service.getTextSpacing()).toBe("wider")

    localStorage.setItem("readingFont", "comic")
    localStorage.setItem("textSpacing", "huge")
    expect(service.getReadingFont()).toBe("literata")
    expect(service.getTextSpacing()).toBe("normal")
  })

  it("should treat the onboarding wizard as unseen by default", () => {
    expect(service.getOnboardingSeen()).toBe(false)
  })

  it("should remember that the onboarding wizard was seen", () => {
    service.setOnboardingSeen(true)
    expect(service.getOnboardingSeen()).toBe(true)

    service.setOnboardingSeen(false)
    expect(service.getOnboardingSeen()).toBe(false)
  })

  // The Android app shows it once more with its native bars.
  it("should remember that the wizard was seen with the native bars", () => {
    expect(service.getNativeBarsOnboardingSeen()).toBe(false)

    service.setNativeBarsOnboardingSeen(true)
    expect(service.getNativeBarsOnboardingSeen()).toBe(true)
    // Its own key: the first-launch flag is untouched.
    expect(service.getOnboardingSeen()).toBe(false)
  })

  it("should report the wizard as seen when storage cannot record it", () => {
    // A throwing setItem fails the safeLocalStorage() probe, as blocked
    // storage does; "unseen" would then reopen the wizard on every launch.
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    expect(service.getOnboardingSeen()).toBe(true)
    expect(service.getNativeBarsOnboardingSeen()).toBe(true)
  })

  // The once-only hint that a verse is chosen by a tap.
  it("should remember that the verse hint was shown", () => {
    expect(service.getVerseHintSeen()).toBe(false)

    service.setVerseHintSeen()
    expect(service.getVerseHintSeen()).toBe(true)
  })

  it("should report the verse hint as shown when storage cannot record it", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    expect(service.getVerseHintSeen()).toBe(true)
  })

  it("should remember that the tour was offered", () => {
    expect(service.getTourOffered()).toBe(false)

    service.setTourOffered()
    expect(service.getTourOffered()).toBe(true)
  })

  // Storage that passed the probe can still fail later: full, or revoked.
  it("should carry on when storage fails after the probe", () => {
    service.setTheme("dark")
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("revoked")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full")
    })
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("revoked")
    })

    expect(() => service.setNativeBarsOnboardingSeen(true)).not.toThrow()
    expect(() => service.clearFontSize("reader")).not.toThrow()
    expect(service.getFontSize("reader")).toBeNull()
    // Seen, as with no storage: the wizard does not reopen on every launch.
    expect(service.getOnboardingSeen()).toBe(true)
    expect(service.getNativeBarsOnboardingSeen()).toBe(true)
  })

  it("should remember that the app prompt was shown", () => {
    expect(service.getAppPromoSeen()).toBe(false)

    service.setAppPromoSeen(true)
    expect(service.getAppPromoSeen()).toBe(true)
  })

  it("should report the app prompt as shown when storage cannot record it", () => {
    // Otherwise it would come back on every visit.
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    expect(service.getAppPromoSeen()).toBe(true)
  })

  it("should keep going when storage fails after passing its probe", () => {
    // The first read resolves (and probes) the storage.
    expect(service.getAppPromoSeen()).toBe(false)
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError")
    })

    expect(() => service.setAppPromoSeen(true)).not.toThrow()
    // Unreadable counts as shown, so the prompt can't nag on every visit.
    expect(service.getAppPromoSeen()).toBe(true)
  })

  it("should store and read the last location", () => {
    service.setLastBookId("gen")
    service.setLastChapterNumber(3)

    expect(service.getLastBookId()).toBe("gen")
    expect(service.getLastChapterNumber()).toBe(3)
  })

  it("keeps the verse being read, verse 0 included, until there is none", () => {
    expect(service.getLastVerse()).toBeNull()
    service.setLastVerse(0)
    expect(service.getLastVerse()).toBe(0)
    service.setLastVerse(null)
    expect(service.getLastVerse()).toBeNull()
  })

  it("should return null for an invalid chapter number", () => {
    localStorage.setItem("chapter", "abc")

    expect(service.getLastChapterNumber()).toBeNull()
  })

  it.each([
    ["a desktop", 1280, 800, "paged"],
    ["a tablet on its side", 1024, 768, "paged"],
    ["a tablet upright", 834, 1194, "scrolling"],
    ["a phone", 390, 844, "scrolling"],
    ["a phone on its side", 932, 430, "scrolling"],
  ])("opens %s in its view until one is chosen", async (_, w, h, mode) => {
    await page.viewport(w, h)
    try {
      await vi.waitFor(() => expect([innerWidth, innerHeight]).toEqual([w, h]))
      // A service made in this window, as the app's is when it starts.
      TestBed.resetTestingModule()
      service = TestBed.inject(PreferencesService)
      expect(service.getViewMode()).toBe(mode)

      // The keyboard, or a turn, later: the answer stays.
      await page.viewport(800, 400)
      expect(service.getViewMode()).toBe(mode)

      service.setViewMode("paged")
      expect(service.getViewMode()).toBe("paged")
      service.setViewMode("scrolling")
      expect(service.getViewMode()).toBe("scrolling")
    } finally {
      await page.viewport(800, 600)
    }
  })

  it("probes localStorage once instead of on every access", () => {
    // safeLocalStorage() probes with a real write; applyChapter and the
    // header read preferences on every chapter change and render pass.
    service.getTheme()
    const setItem = vi.spyOn(Storage.prototype, "setItem")

    service.getTheme()
    service.getViewMode()
    service.setLastChapterNumber(3)

    // Exactly the one real write, with no probe writes around it.
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(setItem).toHaveBeenCalledWith("chapter", "3")
  })
})
