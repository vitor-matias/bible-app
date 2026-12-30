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
import { MarksService } from "./marks.service"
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

/** The window has these pointers and no others. */
function pointersAre(...found: ("fine" | "coarse")[]): void {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: found.some((kind) => query === `(any-pointer: ${kind})`),
      }) as MediaQueryList,
  )
}

describe("VerseSelectionService", () => {
  /** `text`, then a line with the link to Salmo 23's `query`. */
  const linked = (text: string, query: string) =>
    expect.stringMatching(
      new RegExp(
        `^${text.replace(/[().[\]]/g, "\\$&")}\nContinue a ler na Bíblia Sagrada: https?://\\S+/sl/23\\?${query}$`,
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
  let toast: {
    show: ReturnType<typeof vi.fn>
    showUndo: ReturnType<typeof vi.fn>
  }
  let marks: {
    colorOf: ReturnType<typeof vi.fn>
    setColor: ReturnType<typeof vi.fn>
    undo: ReturnType<typeof vi.fn>
  }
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
    toast = { show: vi.fn(), showUndo: vi.fn() }
    marks = {
      colorOf: vi.fn().mockReturnValue(undefined),
      setColor: vi.fn().mockResolvedValue({ keys: [], before: [], after: [] }),
      undo: vi.fn().mockResolvedValue(undefined),
    }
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
        { provide: MarksService, useValue: marks },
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

  it("gives every verse from one to another, chosen or not", () => {
    expect(selection.between(verses[1], verses[3])).toEqual(verses.slice(1))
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

    // The website with a mouse and no touch: nothing to «tocar» with.
    it("says «Clique» on the website to a mouse and no touch", async () => {
      native.enabled = false
      pointersAre("fine")
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).toHaveBeenCalledWith(
        "Clique num versículo para o sublinhar, copiar ou partilhar.",
        { duration: VERSE_HINT_MS },
      )
    })

    it("keeps «Toque» on the website for a touch screen", async () => {
      native.enabled = false
      pointersAre("fine", "coarse")
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).toHaveBeenCalledWith(VERSE_HINT, {
        duration: VERSE_HINT_MS,
      })
    })

    // The apps are touch, whatever a tablet's keyboard brings with it.
    it("keeps «Toque» in the apps, even where a mouse is attached", async () => {
      pointersAre("fine")
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)

      expect(toast.show).toHaveBeenCalledWith(VERSE_HINT, {
        duration: VERSE_HINT_MS,
      })
    })

    it("waits for a toast that is up, such as «Continua em»", async () => {
      Object.assign(toast, { showing: true })
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).not.toHaveBeenCalled()

      Object.assign(toast, { showing: false })
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).toHaveBeenCalledTimes(1)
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

    // It landed on top of the menu or the sheet opened meanwhile.
    it("waits for an open menu or sheet to close", async () => {
      let open = true
      TestBed.inject(BackButtonService).register(
        () => false,
        () => open,
      )
      selection.offerHint()
      await vi.advanceTimersByTimeAsync(2 * VERSE_HINT_DELAY_MS)
      expect(toast.show).not.toHaveBeenCalled()
      expect(preferences.setVerseHintSeen).not.toHaveBeenCalled()

      open = false
      await vi.advanceTimersByTimeAsync(VERSE_HINT_DELAY_MS)
      expect(toast.show).toHaveBeenCalledTimes(1)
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
      linked(
        "v1 v2 […] v4\n— Salmo 23 (22),1-2.4",
        "verseStart=1&verseEnd=4&verses=1-2.4",
      ),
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

  it("counts a copy made, not one that failed", async () => {
    selection.tap(verses[2])
    await selection.copy()
    expect(analytics.track.mock.calls).toEqual([["verse_copy"]])

    // Confirmed by the system, with no toast of ours: a copy all the same.
    analytics.track.mockClear()
    native.copy.mockResolvedValue("confirmed")
    await selection.copy()
    expect(analytics.track.mock.calls).toEqual([["verse_copy"]])

    analytics.track.mockClear()
    native.copy.mockResolvedValue("failed")
    await selection.copy()
    expect(analytics.track).not.toHaveBeenCalled()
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

  describe("highlighting", () => {
    // Never which verses: only that, and in what colour.
    it("counts a highlight given or taken, by its colour alone", async () => {
      selection.tap(verses[1])
      await selection.mark("orange")
      expect(analytics.track.mock.calls).toEqual([
        ["highlight", { color: "orange" }],
      ])

      // Nothing changed, nothing counted.
      analytics.track.mockClear()
      selection.tap(verses[1])
      await selection.mark(null)
      expect(analytics.track).not.toHaveBeenCalled()

      marks.setColor.mockResolvedValue({
        keys: ["psa 23 2"],
        before: [
          { bookId: "psa", chapter: 23, verse: 2, color: "blue", updated: 1 },
        ],
        after: [],
      })
      selection.tap(verses[1])
      await selection.mark(null)
      expect(analytics.track.mock.calls).toEqual([
        ["highlight", { color: "none" }],
      ])
    })

    // The pick goes, so the colour shows. It keeps where it is from, for
    // «As minhas notas».
    it("colours the verses chosen and lets them go", async () => {
      selection.tap(verses[1])
      selection.tap(verses[2])
      await selection.mark("orange")

      expect(marks.setColor).toHaveBeenCalledWith(
        [verses[1], verses[2]],
        "orange",
        { label: "Salmo 23 (22),2-3", link: { verseStart: 2, verseEnd: 3 } },
        expect.any(Function),
      )
      expect(selection.count()).toBe(0)
    })

    // The website keeps the verses chosen, so a note can follow the colour.
    describe("on the website", () => {
      beforeEach(() => {
        native.enabled = false
      })

      it("keeps the verses chosen after a colour is given, or taken", async () => {
        selection.tap(verses[1])
        selection.tap(verses[2])
        await selection.mark("orange")
        expect(selection.verses()).toEqual([verses[1], verses[2]])

        await selection.mark(null)
        expect(selection.verses()).toEqual([verses[1], verses[2]])
      })

      // The save takes a moment: the pick the reader changes is theirs.
      it("leaves a pick changed while the save ran", async () => {
        let finish = () => {}
        marks.setColor.mockReturnValue(
          new Promise((resolve) => {
            finish = () => resolve({ keys: [], before: [], after: [] })
          }),
        )
        selection.tap(verses[1])
        const saving = selection.mark("orange")
        selection.tap(verses[3])
        const changed = selection.verses()
        expect(changed).not.toEqual([verses[1]])
        finish()
        await saving

        expect(selection.verses()).toEqual(changed)
      })

      /** A save whose verses had these colours before. */
      const had = (...colors: [number, string, string?][]) => ({
        keys: [],
        before: colors.map(([number, color, label]) => ({
          bookId: "psa",
          chapter: 23,
          verse: number,
          color,
          updated: 1,
          ...(label && { colorCite: { label, link: {} } }),
        })),
        after: [],
      })

      // One tap on the bar puts these back: a toast only piled up over the
      // text. A screen reader still hears the result.
      for (const [was, change, color] of [
        ["no colour", had(), "orange"],
        ["the same colour", had([2, "blue"], [3, "blue"]), "orange"],
        ["the same colour, now taken", had([2, "blue"], [3, "blue"]), null],
        [
          "one highlight",
          had([2, "blue", "2-3"], [3, "blue", "2-3"]),
          "orange",
        ],
      ] as const) {
        it(`says it without a toast where the verses had ${was}`, async () => {
          const announce = vi
            .spyOn(TestBed.inject(LiveAnnouncer), "announce")
            .mockResolvedValue(undefined)
          marks.setColor.mockResolvedValue(change)
          selection.tap(verses[1])
          selection.tap(verses[2])
          await selection.mark(color)

          expect(toast.showUndo).not.toHaveBeenCalled()
          expect(announce.mock.lastCall?.[0]).toMatch(/sublinhado/i)
        })
      }

      // Colours apart can't be rebuilt by one tap, nor a highlight cut or
      // joined to another: «As minhas notas» kept two rows for one, or one
      // for two. The Desfazer goes with the next change, which it could no
      // longer take back.
      for (const [was, change] of [
        ["two colours", had([2, "blue"], [3, "purple"])],
        ["a colour and none", had([2, "blue"])],
        ["two highlights", had([2, "blue", "1-2"], [3, "blue", "3"])],
        [
          "part of a highlight",
          had([2, "blue", "2-4"], [3, "blue", "2-4"], [4, "blue", "2-4"]),
        ],
      ] as const) {
        it(`offers Desfazer where the verses had ${was}`, async () => {
          const hide = vi.fn()
          toast.showUndo.mockReturnValue(hide)
          marks.setColor.mockResolvedValue(change)
          selection.tap(verses[1])
          selection.tap(verses[2])
          await selection.mark("orange")

          const [message, label, undo] = toast.showUndo.mock.lastCall ?? []
          expect(message).toBe("Salmo 23 (22),2-3 sublinhado a laranja")
          expect(label).toBe(
            "Salmo 23 (22),2-3 sublinhado a laranja. Toque para desfazer.",
          )
          undo()
          expect(marks.undo).toHaveBeenCalledWith(change)
          // The bar's tick follows the colours: the verses stay chosen.
          expect(selection.verses()).toEqual([verses[1], verses[2]])

          expect(hide).not.toHaveBeenCalled()
          marks.setColor.mockResolvedValue(had([2, "orange"], [3, "orange"]))
          await selection.mark("blue")
          expect(hide).toHaveBeenCalled()
        })
      }

      it("leaves the new chapter's pick alone when the chapter changed meanwhile", async () => {
        let finish = () => {}
        marks.setColor.mockReturnValue(
          new Promise((resolve) => {
            finish = () => resolve({ keys: [], before: [], after: [] })
          }),
        )
        selection.tap(verses[1])
        const saving = selection.mark("orange")
        selection.setChapter(book, 24, [verse(1)])
        finish()
        await saving

        expect(selection.count()).toBe(0)
      })
    })

    it("lets the verses go in the apps, as it did", async () => {
      native.enabled = true
      selection.tap(verses[1])
      await selection.mark("orange")

      expect(selection.count()).toBe(0)
    })

    // Verses apart (2 and 4): the link ran over 3 as well, and opening it from
    // «As minhas notas» lit up a verse that was not chosen.
    it("links verses apart to their first run, not over the gap", async () => {
      selection.tap(verses[1])
      selection.tap(verses[3])
      selection.tap(verses[2])
      await selection.mark("orange")

      expect(marks.setColor).toHaveBeenCalledWith(
        [verses[1], verses[3]],
        "orange",
        { label: "Salmo 23 (22),2.4", link: { verseStart: 2 } },
        expect.any(Function),
      )
    })

    // 3 taken out of a run 2-4: what is left is cited for what it is, in the
    // chapter of the pick even if another is open by then.
    it("cites again the verses a cut run leaves", async () => {
      selection.tap(verses[2])
      await selection.mark(null)
      const citeRest = marks.setColor.mock.lastCall?.[3]

      expect(citeRest?.([2, 4])).toEqual({
        label: "Salmo 23 (22),2.4",
        link: { verseStart: 2 },
      })
      expect(citeRest?.([4])).toEqual({
        label: "Salmo 23 (22),4",
        link: { verseStart: 4 },
      })
    })

    // In the apps, a colour that came or went is said with Desfazer: the
    // verses are let go, and the bar with them.
    it("confirms a colour given, with Desfazer", async () => {
      native.enabled = true
      const change = {
        keys: ["psa 23 2"],
        before: [
          { bookId: "psa", chapter: 23, verse: 2, color: "blue", updated: 1 },
        ],
        after: [
          { bookId: "psa", chapter: 23, verse: 2, color: "orange", updated: 2 },
        ],
      }
      marks.setColor.mockResolvedValue(change)
      selection.tap(verses[1])
      await selection.mark("orange")

      const [message, label, undo] = toast.showUndo.mock.lastCall ?? []
      expect(message).toBe("Salmo 23 (22),2 sublinhado a laranja")
      expect(label).toBe(
        "Salmo 23 (22),2 sublinhado a laranja. Toque para desfazer.",
      )
      undo()
      expect(marks.undo).toHaveBeenCalledWith(change)
    })

    it("says nothing when the colour was already the verses'", async () => {
      marks.setColor.mockResolvedValue({
        keys: ["psa 23 2"],
        before: [
          { bookId: "psa", chapter: 23, verse: 2, color: "orange", updated: 1 },
        ],
        after: [],
      })
      selection.tap(verses[1])
      await selection.mark("orange")

      expect(toast.showUndo).not.toHaveBeenCalled()
    })

    // A screen reader hears the colour given or taken once: the toast with
    // Desfazer speaks it, and the announcer only where no toast shows. Both
    // spoke it, so it was heard twice or cut off.
    it("says the colour given or taken once", async () => {
      native.enabled = true
      const announce = vi
        .spyOn(TestBed.inject(LiveAnnouncer), "announce")
        .mockResolvedValue(undefined)
      selection.tap(verses[1])
      announce.mockClear()
      await selection.mark("orange")
      expect(toast.showUndo.mock.lastCall?.[0]).toBe(
        "Salmo 23 (22),2 sublinhado a laranja",
      )
      expect(announce).not.toHaveBeenCalled()

      // «Sem cor» on a verse with none: no toast, so the announcer says it.
      toast.showUndo.mockClear()
      selection.tap(verses[1])
      await selection.mark(null)
      expect(toast.showUndo).not.toHaveBeenCalled()
      expect(announce).toHaveBeenLastCalledWith(
        "Sublinhado tirado de Salmo 23 (22),2",
      )
    })

    // «Sem cor» in one tap: Desfazer puts the colours back.
    it("offers to undo taking a highlight away", async () => {
      native.enabled = true
      const change = {
        keys: ["psa 23 2"],
        before: [
          { bookId: "psa", chapter: 23, verse: 2, color: "blue", updated: 1 },
        ],
        after: [],
      }
      marks.setColor.mockResolvedValue(change)
      selection.tap(verses[1])
      await selection.mark(null)

      const [message, label, undo] = toast.showUndo.mock.lastCall ?? []
      expect(message).toBe("Sublinhado tirado de Salmo 23 (22),2")
      expect(label).toBe(
        "Sublinhado tirado de Salmo 23 (22),2. Toque para desfazer.",
      )
      undo()
      expect(marks.undo).toHaveBeenCalledWith(change)
    })

    // Desfazer's own save failed with nothing said, the promise unhandled.
    it("says so when the undo can't be saved", async () => {
      native.enabled = true
      vi.spyOn(console, "error").mockReturnValue(undefined)
      marks.setColor.mockResolvedValue({
        keys: ["psa 23 2"],
        before: [
          { bookId: "psa", chapter: 23, verse: 2, color: "blue", updated: 1 },
        ],
        after: [],
      })
      marks.undo.mockRejectedValue(new Error("QuotaExceededError"))
      selection.tap(verses[1])
      await selection.mark(null)
      const [, , undo] = toast.showUndo.mock.lastCall ?? []
      undo()
      await vi.waitFor(() =>
        expect(toast.show).toHaveBeenCalledWith(
          "Não foi possível guardar o sublinhado",
        ),
      )
    })

    it("offers no undo where there was no colour to take", async () => {
      selection.tap(verses[1])
      await selection.mark(null)

      expect(toast.showUndo).not.toHaveBeenCalled()
    })

    it("says so when the colour can't be saved", async () => {
      vi.spyOn(console, "error").mockReturnValue(undefined)
      marks.setColor.mockRejectedValue(new Error("QuotaExceededError"))
      selection.tap(verses[1])
      await selection.mark("yellow")

      expect(toast.show).toHaveBeenCalledWith(
        "Não foi possível guardar o sublinhado",
      )
    })

    // The menus tick the colour the verses chosen share.
    it("gives the colour every verse chosen shares, or none", () => {
      marks.colorOf.mockImplementation((v: Verse) =>
        v.number === 4 ? "purple" : "blue",
      )
      selection.tap(verses[0])
      selection.tap(verses[2])
      expect(selection.color()).toBe("blue")

      selection.tap(verses[3])
      expect(selection.color()).toBeNull()
    })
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

    // The ends by printed number were both the chapter's own verses.
    it("opens at the addition when it sits between the pick's ends", async () => {
      const esther = { id: "est", shortName: "Ester", abrv: "Est" } as Book
      const addition = { ...verse(2), bookId: "est", supplement: true }
      const one = { ...verse(3), bookId: "est", numberLabel: "1" }
      const three = { ...verse(4), bookId: "est", numberLabel: "3" }
      selection.setChapter(esther, 1, [addition, one, three])
      selection.tap(addition)
      selection.tap(three)
      await selection.share()

      expect(link().search).toBe("?verseStart=A2")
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
