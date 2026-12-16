import { LiveAnnouncer } from "@angular/cdk/a11y"
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
} from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { provideRouter } from "@angular/router"
import { AnalyticsService } from "./analytics.service"
import { BackButtonService } from "./back-button.service"
import { BookService } from "./book.service"
import { NativeChromeService } from "./native-chrome.service"
import { PassagePickerHintService } from "./passage-picker-hint.service"
import { PreferencesService } from "./preferences.service"
import { ToastService } from "./toast.service"
import {
  VERSE_HINT,
  VERSE_HINT_DELAY_MS,
  VERSE_HINT_MS,
  VerseSelectionService,
} from "./verse-selection.service"

describe("VerseSelectionService", () => {
  /** `text`, then a line with the link to Salmo 23's `query`. */
  const linked = (text: string, query: string) =>
    expect.stringMatching(
      new RegExp(
        `^${text.replace(/[().]/g, "\\$&")}\nContinue a ler na Bíblia Sagrada: https?://\\S+/sl/23\\?${query}$`,
      ),
    )
  const book = { id: "psa", shortName: "Salmos", abrv: "Sl" } as Book
  const verse = (number: number) =>
    ({
      bookId: "psa",
      chapterNumber: 23,
      number,
      verseLabel: String(number),
      text: [{ type: "text", text: `v${number}` }],
    }) as Verse
  const verses = [1, 2, 3, 4].map(verse)
  let native: {
    enabled: boolean
    copy: ReturnType<typeof vi.fn>
    share: ReturnType<typeof vi.fn>
  }
  let toast: { show: ReturnType<typeof vi.fn> }
  let analytics: { track: ReturnType<typeof vi.fn> }
  let preferences: {
    getVerseHintSeen: ReturnType<typeof vi.fn>
    setVerseHintSeen: ReturnType<typeof vi.fn>
  }
  let pickerHint: { claim: ReturnType<typeof vi.fn> }
  let selection: VerseSelectionService

  beforeEach(() => {
    native = {
      enabled: true,
      copy: vi.fn().mockResolvedValue("copied"),
      share: vi.fn().mockResolvedValue(true),
    }
    toast = { show: vi.fn() }
    analytics = { track: vi.fn().mockResolvedValue(undefined) }
    preferences = {
      getVerseHintSeen: vi.fn().mockReturnValue(false),
      setVerseHintSeen: vi.fn(),
    }
    pickerHint = { claim: vi.fn().mockReturnValue("done") }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NativeChromeService, useValue: native },
        { provide: ToastService, useValue: toast },
        { provide: AnalyticsService, useValue: analytics },
        { provide: PreferencesService, useValue: preferences },
        { provide: PassagePickerHintService, useValue: pickerHint },
        {
          provide: BookService,
          useValue: { getUrlAbrv: (b: Book) => b.abrv.toLowerCase() },
        },
      ],
    })
    selection = TestBed.inject(VerseSelectionService)
    selection.setChapter(book, 23, verses)
  })

  // Poetry pasted into WhatsApp kept none of its lines.
  it("keeps poetry's lines in the text", () => {
    const poem = (number: number) =>
      ({
        ...verse(number),
        text: [
          { type: "quote", text: `linha ${number}a`, identLevel: 1 },
          { type: "quote", text: `linha ${number}b`, identLevel: 2 },
        ],
      }) as Verse
    const psalm = [poem(1), poem(2)]
    selection.setChapter(book, 23, psalm)
    selection.tap(psalm[0])
    selection.tap(psalm[1])

    expect(selection.text()).toEqual(
      linked(
        "linha 1a\nlinha 1b\nlinha 2a\nlinha 2b\n— Salmo 23 (22),1-2",
        "verseStart=1&verseEnd=2",
      ),
    )
  })

  // For words highlighted and copied, which give their verses by number.
  it("links the chapter's verses by number, and nothing where none match", () => {
    expect(selection.linkTo([3, 2])).toMatch(
      /\/sl\/23\?verseStart=2&verseEnd=3$/,
    )
    expect(selection.linkTo([4])).toMatch(/\/sl\/23\?verseStart=4$/)
    expect(selection.linkTo([9])).toBeUndefined()
  })

  it("links nothing before a chapter is shown", () => {
    const fresh = createEnvironmentInjector(
      [VerseSelectionService],
      TestBed.inject(EnvironmentInjector),
    )
    expect(fresh.get(VerseSelectionService).linkTo([1])).toBeUndefined()
    fresh.destroy()
  })

  describe("the once-only hint", () => {
    beforeEach(() => vi.useFakeTimers())

    // A first-time reader tried a drag and a long press before a tap.
    it("says, a few seconds into a chapter, that a verse is chosen by a tap", async () => {
      selection.offerHint()
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).toHaveBeenCalledTimes(1)
      expect(toast.show).toHaveBeenCalledWith(VERSE_HINT, {
        duration: VERSE_HINT_MS,
      })
      expect(preferences.setVerseHintSeen).toHaveBeenCalled()
    })

    it("stays quiet once seen, or under the picker's own hint", async () => {
      preferences.getVerseHintSeen.mockReturnValue(true)
      selection.offerHint()
      preferences.getVerseHintSeen.mockReturnValue(false)
      pickerHint.claim.mockReturnValue("play")
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).not.toHaveBeenCalled()
    })

    // A page being prerendered has no reader to show it to.
    it("is not offered while prerendering", async () => {
      const onServer = createEnvironmentInjector(
        [VerseSelectionService, { provide: PLATFORM_ID, useValue: "server" }],
        TestBed.inject(EnvironmentInjector),
      )
      onServer.get(VerseSelectionService).offerHint()

      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).not.toHaveBeenCalled()
      onServer.destroy()
    })

    it("stays quiet for a reader who has chosen a verse meanwhile", async () => {
      selection.offerHint()
      selection.tap(verses[0])
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).not.toHaveBeenCalled()
      expect(preferences.setVerseHintSeen).toHaveBeenCalled()
    })

    // Leaving the reader within the delay: the hint showed over the next
    // page and was spent there.
    it("is withdrawn with the reader, for the next one to offer", async () => {
      selection.offerHint()
      selection.withdrawHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).not.toHaveBeenCalled()
      expect(preferences.setVerseHintSeen).not.toHaveBeenCalled()

      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).toHaveBeenCalledTimes(1)
    })
  })

  // Tab from a verse chosen with Enter went to the bar every time, so
  // Tab never reached the next verse to add it.
  it("sends one Tab to the actions, right after a verse is chosen from the keyboard", () => {
    selection.tap(verses[0])
    expect(selection.takeTabToActions(verses[0])).toBe(false)

    selection.tap(verses[1], true)
    expect(selection.takeTabToActions(verses[0])).toBe(false)
    expect(selection.takeTabToActions(verses[1])).toBe(true)
    expect(selection.takeTabToActions(verses[1])).toBe(false)

    selection.tap(verses[2], true)
    selection.tap(verses[2], true)
    expect(selection.takeTabToActions(verses[2])).toBe(false)
  })

  it("says the choice was let go, and how to reach the actions from the keyboard", () => {
    native.enabled = false
    const announce = vi
      .spyOn(TestBed.inject(LiveAnnouncer), "announce")
      .mockResolvedValue(undefined)
    selection.tap(verses[0], true)
    expect(announce).toHaveBeenLastCalledWith(
      "Versículo 1 selecionado. 1 versículo. Tab para as ações.",
    )

    selection.cancel()
    expect(announce).toHaveBeenLastCalledWith("Seleção cancelada")
    expect(selection.count()).toBe(0)
    selection.cancel()
    expect(announce).toHaveBeenCalledTimes(2)
  })

  // A psalm is cited with its liturgical number, a gap with a full stop.
  it("cites the verses as the text does", () => {
    selection.tap(verses[0])
    selection.tap(verses[1])
    selection.tap(verses[3])

    expect(selection.text()).toEqual(
      linked("v1 v2 v4\n— Salmo 23 (22),1-2.4", "verseStart=1&verseEnd=4"),
    )
  })

  // In the apps the bar's Copiar is a native tap, which the page may not
  // copy from: the shell does.
  it("copies through the shell in the apps", async () => {
    selection.tap(verses[2])
    await selection.copy()

    expect(native.copy).toHaveBeenCalledWith(
      linked("v3\n— Salmo 23 (22),3", "verseStart=3"),
    )
    expect(toast.show).toHaveBeenCalledWith("Copiado")
  })

  it("leaves the confirmation to the system where it shows one", async () => {
    native.copy.mockResolvedValue("confirmed")
    selection.tap(verses[2])
    await selection.copy()

    expect(toast.show).not.toHaveBeenCalled()
  })

  describe("copying on the website", () => {
    beforeEach(() => {
      native.enabled = false
      selection.tap(verses[2])
    })

    it("writes the clipboard", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
      await selection.copy()

      expect(writeText).toHaveBeenCalledWith(
        linked("v3\n— Salmo 23 (22),3", "verseStart=3"),
      )
      expect(toast.show).toHaveBeenCalledWith("Copiado")
    })

    it("says so when the browser refuses", async () => {
      vi.stubGlobal("navigator", {
        ...navigator,
        clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) },
      })
      await selection.copy()

      expect(toast.show).toHaveBeenCalledWith("Não foi possível copiar")
    })

    // Over plain http there is no navigator.clipboard: it threw, and
    // nothing was said.
    it("says so where there is no clipboard", async () => {
      vi.stubGlobal("navigator", { ...navigator, clipboard: undefined })
      await selection.copy()

      expect(toast.show).toHaveBeenCalledWith("Não foi possível copiar")
    })
  })

  // A screen reader hears each verse chosen or let go, and how many.
  it("announces each verse chosen or let go", () => {
    const announce = vi
      .spyOn(TestBed.inject(LiveAnnouncer), "announce")
      .mockResolvedValue(undefined)
    selection.tap(verses[0])
    selection.tap(verses[2])
    expect(announce).toHaveBeenLastCalledWith(
      "Versículo 3 selecionado. 3 versículos.",
    )
    selection.tap(verses[1])
    expect(announce).toHaveBeenLastCalledWith(
      "Versículo 2 removido. 2 versículos.",
    )
    selection.clear()
    selection.tap(verses[0])
    selection.tap(verses[0])
    expect(announce).toHaveBeenLastCalledWith(
      "Versículo 1 removido. Nenhum versículo selecionado.",
    )
  })

  it("says when the copy failed", async () => {
    native.copy.mockResolvedValue("failed")
    selection.tap(verses[2])
    await selection.copy()

    expect(toast.show).toHaveBeenCalledWith("Não foi possível copiar")
  })

  // A double click's first tap had filled a range (3, then 1 to 3): taken
  // back, the pick is 3 again, not 1 to 2.
  it("undoes the last tap, range and all, only on its own verse", () => {
    selection.tap(verses[2])
    selection.tap(verses[0])
    expect(selection.count()).toBe(3)

    expect(selection.undoTap(verses[1])).toBe(false)
    expect(selection.undoTap(verses[0])).toBe(true)
    expect(selection.verses()).toEqual([verses[2]])
    // Once: a triple click's third doesn't take back what came before.
    expect(selection.undoTap(verses[0])).toBe(false)
  })

  // Back lets the pick go before it leaves the chapter (Android's button,
  // the browser's on the website).
  it("lets the pick go on Back, and leaves Back alone without one", () => {
    const back = TestBed.inject(BackButtonService)
    expect(back.closeTopmost()).toBe(false)

    selection.tap(verses[0])
    expect(back.closeTopmost()).toBe(true)
    expect(selection.count()).toBe(0)
    expect(back.closeTopmost()).toBe(false)
  })

  it("lets the pick go with a new chapter", () => {
    selection.tap(verses[2])
    selection.setChapter(book, 24, verses)

    expect(selection.count()).toBe(0)
  })

  describe("sharing", () => {
    const link = () =>
      new URL(native.share.mock.lastCall?.[0].text.split(" ").at(-1))

    it("sends the text and a link to the range through the shell", async () => {
      selection.tap(verses[1])
      selection.tap(verses[3])
      await selection.share()

      expect(native.share).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Bíblia Sagrada",
          text: linked(
            "v2 v3 v4\n— Salmo 23 (22),2-4",
            "verseStart=2&verseEnd=4",
          ),
          linkTitle: "Salmo 23 (22),2-4: v2 v3 v4",
        }),
      )
      expect(link().pathname).toBe("/sl/23")
      expect(link().search).toBe("?verseStart=2&verseEnd=4")
      expect(analytics.track).toHaveBeenCalledWith("share", {
        book: "psa",
        chapter: 23,
        verses: "2-4",
      })
    })

    it("counts no share when the sheet closes without one", async () => {
      native.share.mockResolvedValue(false)
      selection.tap(verses[0])
      await selection.share()

      expect(analytics.track).not.toHaveBeenCalled()
    })

    it("uses the browser's share sheet on the website", async () => {
      native.enabled = false
      const share = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { ...navigator, share })
      selection.tap(verses[0])
      await selection.share()

      expect(native.share).not.toHaveBeenCalled()
      expect(share).toHaveBeenCalledWith(
        expect.objectContaining({
          text: linked("v1\n— Salmo 23 (22),1", "verseStart=1"),
        }),
      )
    })

    it("tells nothing when the share is cancelled", async () => {
      native.enabled = false
      vi.stubGlobal("navigator", {
        ...navigator,
        share: vi.fn().mockRejectedValue(new DOMException("", "AbortError")),
      })
      selection.tap(verses[0])
      await selection.share()

      expect(toast.show).not.toHaveBeenCalled()
      expect(analytics.track).not.toHaveBeenCalled()
    })

    // Zc 3 stores 9a, 8, 9b, 10: the first and last chosen in that order
    // made a link that ran backwards (9 to 8) or left 8 out.
    it("links from the lowest printed verse to the highest", async () => {
      const zc = { id: "zec", shortName: "Zacarias", abrv: "Zc" } as Book
      const printed = (key: number, label: string) => ({
        ...verse(key),
        bookId: "zec",
        chapterNumber: 3,
        numberLabel: label,
      })
      const z = [
        printed(8, "9a"),
        printed(9, "8"),
        printed(10, "9b"),
        printed(11, "10"),
      ]
      selection.setChapter(zc, 3, z)
      selection.tap(z[0])
      selection.tap(z[1])
      await selection.share()
      expect(link().search).toBe("?verseStart=8&verseEnd=9")

      selection.clear()
      selection.tap(z[0])
      selection.tap(z[3])
      await selection.share()
      expect(link().search).toBe("?verseStart=8&verseEnd=10")
    })

    // Ester 1 opens with an addition ("A1"...) before its own verses: the
    // reader reads the end in the start's numbering, and stopped inside it.
    it("opens at the first verse when the pick runs out of an addition", async () => {
      const esther = { id: "est", shortName: "Ester", abrv: "Est" } as Book
      const addition = { ...verse(1), bookId: "est", supplement: true }
      const own = { ...verse(2), bookId: "est", numberLabel: "1" }
      selection.setChapter(esther, 1, [addition, own])
      selection.tap(addition)
      selection.tap(own)
      await selection.share()

      expect(link().search).toBe("?verseStart=A1")
    })

    // A17 prints a higher number than the chapter's own 1, which the link
    // opened at, past the addition.
    it("opens at the addition read first, whatever its printed number", async () => {
      const esther = { id: "est", shortName: "Ester", abrv: "Est" } as Book
      const addition = { ...verse(17), bookId: "est", supplement: true }
      const own = { ...verse(18), bookId: "est", numberLabel: "1" }
      selection.setChapter(esther, 1, [addition, own])
      selection.tap(addition)
      selection.tap(own)
      await selection.share()

      expect(link().search).toBe("?verseStart=A17")
    })
  })
})
