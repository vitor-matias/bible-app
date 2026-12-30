import { TestBed } from "@angular/core/testing"
import { Router } from "@angular/router"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import {
  type BibleReference,
  BibleReferenceService,
} from "./bible-reference.service"
import { BookService } from "./book.service"
import { NativeChromeService } from "./native-chrome.service"
import type {
  FootnotesSheetState,
  NativeChromeAction,
} from "./native-chrome.types"
import { NativeFootnotesService } from "./native-footnotes.service"
import { PodcastPlayerService } from "./podcast-player.service"
import { PreferencesService } from "./preferences.service"
import { ReadingStyleService } from "./reading-style.service"
import { SystemTextSizeService } from "./system-text-size.service"
import { TextAlignService } from "./text-align.service"
import { ToastService } from "./toast.service"

describe("NativeFootnotesService", () => {
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    enabled: boolean
    actions$: Subject<NativeChromeAction>
    showFootnotes: Mock
  }
  let bibleRef: SpyObj<BibleReferenceService>
  let router: SpyObj<Router>
  let analytics: SpyObj<AnalyticsService>
  let toast: SpyObj<ToastService>
  /** The sizes stored per context: "reader" is the one AA changes. */
  let fontSizes: Record<string, number>
  let systemPercent: number | null
  let ragged: boolean
  let hyphenated: boolean
  let service: NativeFootnotesService

  const text = "Com este título (3,11; Jo 1,15) João pretende (8-9)."
  const references: BibleReference[] = [
    {
      match: "3,11",
      index: 17,
      book: "mat",
      chapter: 3,
      verses: [{ type: "single", verse: 11 }],
    },
    {
      match: "Jo 1,15",
      index: 23,
      book: "jhn",
      chapter: 1,
      verses: [{ type: "range", start: 15, end: 18 }],
    },
  ]
  const verse = {
    bookId: "mat",
    chapterNumber: 11,
    number: 3,
    text: [],
  } as unknown as Verse

  // The +365 player's hold() and what lets it go, one per sheet.
  let releases: Mock[]
  // Holds and releases in the order they came, as the player counts them.
  let order: string[]
  const player = {
    hold: () => {
      const n = releases.length
      order.push(`hold ${n}`)
      const release = vi.fn(() => order.push(`release ${n}`))
      releases.push(release)
      return release
    },
  }

  beforeEach(() => {
    releases = []
    order = []
    actions = new Subject()
    nativeChrome = {
      enabled: true,
      actions$: actions,
      showFootnotes: vi.fn().mockName("showFootnotes").mockResolvedValue(true),
    }
    bibleRef = createSpyObj("BibleReferenceService", ["extract"])
    bibleRef.extract.mockReturnValue(references)
    router = createSpyObj("Router", ["navigate"])
    analytics = createSpyObj("AnalyticsService", ["track"])
    analytics.track.mockResolvedValue(undefined)
    toast = createSpyObj("ToastService", ["showReturn"])
    fontSizes = {}
    systemPercent = null
    ragged = false
    hyphenated = true
    TestBed.configureTestingModule({
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: PodcastPlayerService, useValue: player },
        { provide: BibleReferenceService, useValue: bibleRef },
        { provide: Router, useValue: router },
        { provide: AnalyticsService, useValue: analytics },
        { provide: ToastService, useValue: toast },
        {
          provide: PreferencesService,
          useValue: {
            getFontSize: (context: string) => fontSizes[context] ?? null,
            getReadingFont: () => "literata",
            setReadingFont: () => {},
            getTextSpacing: () => "normal",
            setTextSpacing: () => {},
          },
        },
        {
          provide: SystemTextSizeService,
          useValue: { percent: () => systemPercent },
        },
        {
          provide: TextAlignService,
          useValue: {
            get ragged() {
              return ragged
            },
            get hyphenated() {
              return hyphenated
            },
          },
        },
        {
          provide: BookService,
          useValue: {
            findBook: (id: string) => ({ id }),
            findBookById: () => ({ shortName: "Mateus" }),
            getUrlAbrv: (book: { id: string }) => `url-${book.id}`,
          },
        },
      ],
    })
    service = TestBed.inject(NativeFootnotesService)
  })

  const footnote = { type: "footnote" as const, text, reference: "3." }
  const shown = (): FootnotesSheetState =>
    lastCall(vi.mocked(nativeChrome.showFootnotes))[0]
  const shown_notes = () => [
    {
      reference: "3.",
      parts: [
        { text: "Com este título (" },
        { text: "3,11", link: 0 },
        { text: "; " },
        { text: "Jo 1,15", link: 1 },
        { text: ") João pretende (8-9)." },
      ],
    },
  ]

  it("shows the notes with their references as links", () => {
    service.open([footnote], verse)

    expect(bibleRef.extract).toHaveBeenCalledWith(text, "mat", 11, {
      chapterRuns: true,
    })
    expect(shown()).toEqual({
      title: "Mateus 11,3",
      fontScale: 1,
      raggedText: false,
      hyphenate: true,
      readingFont: "literata",
      leading: 1,
      tracking: 0,
      notes: [
        {
          reference: "3.",
          parts: [
            { text: "Com este título (" },
            { text: "3,11", link: 0 },
            { text: "; " },
            { text: "Jo 1,15", link: 1 },
            { text: ") João pretende (8-9)." },
          ],
        },
      ],
    })
    expect(analytics.track).toHaveBeenCalledWith("footnotes_opened", {
      book: "mat",
      chapter: 11,
      verse: 3,
    })
  })

  // The note sheet shows them too, when the verse has a note of the reader's.
  it("gives the note sheet the notes and what a tapped reference does", () => {
    const { block, follow } = service.forNoteSheet([footnote], verse)

    expect(block).toEqual({
      fontScale: 1,
      raggedText: false,
      hyphenate: true,
      readingFont: "literata",
      leading: 1,
      tracking: 0,
      notes: shown_notes(),
    })
    expect(nativeChrome.showFootnotes).not.toHaveBeenCalled()
    follow(1)
    expect(router.navigate).toHaveBeenCalledWith(["/", "url-jhn", 1], {
      queryParams: { verseStart: 15, verseEnd: 18 },
    })
    expect(toast.showReturn).toHaveBeenCalledWith(verse)
    follow(9)
    expect(router.navigate).toHaveBeenCalledOnce()
  })

  // The notes kept the standard size after AA made the reader's text larger.
  it("uses the reader's text size, as AA leaves it", () => {
    fontSizes = { reader: 125, footnotes: 90 }
    service.open([footnote], verse)
    expect(shown().fontScale).toBe(1.25)
  })

  // Android's sheet is zoomed by the system's text size, as the page is.
  it("holds the size to 235% with Android's text zoom", () => {
    const root = document.documentElement
    root.style.setProperty("--text-zoom", "2")
    fontSizes = { reader: 220 }
    service.open([footnote], verse)
    root.style.removeProperty("--text-zoom")
    expect(shown().fontScale).toBe(1.17)
  })

  it("sets the notes in the reader's typeface and spacing", () => {
    const style = TestBed.inject(ReadingStyleService)
    try {
      style.setFont("atkinson")
      style.setSpacing("wide")
      service.open([footnote], verse)

      const expected = {
        readingFont: "atkinson",
        leading: 1.12,
        tracking: 0.04,
      }
      expect(shown()).toEqual(expect.objectContaining(expected))
      expect(service.forNoteSheet([footnote], verse).block).toEqual(
        expect.objectContaining(expected),
      )
    } finally {
      style.setFont("literata")
      style.setSpacing("normal")
    }
  })

  // The native sheets stayed justified, with rivers on a phone, beside the
  // reader's ragged-right verses.
  it("sets the notes as the reader's text is set", () => {
    ragged = true
    service.open([footnote], verse)
    expect(shown().raggedText).toBe(true)
    // A phone's ragged default still hyphenates, as the reader does.
    expect(shown().hyphenate).toBe(true)

    hyphenated = false
    service.open([footnote], verse)
    expect(shown().hyphenate).toBe(false)
  })

  it("follows the iPhone's text size while the reader does", () => {
    systemPercent = 148
    service.open([footnote], verse)
    expect(shown().fontScale).toBe(1.5)
  })

  it("titles a psalm's notes with its liturgical number too", () => {
    TestBed.inject(BookService).findBookById = () =>
      ({ id: "psa", shortName: "Salmos" }) as Book
    service.open([footnote], {
      ...verse,
      bookId: "psa",
      chapterNumber: 23,
      number: 1,
    } as Verse)
    expect(shown().title).toBe("Salmo 23 (22),1")
  })

  it("titles a supplement's verse with its printed number", () => {
    service.open([footnote], {
      ...verse,
      number: 18,
      numberLabel: "1",
    } as Verse)
    expect(shown().title).toBe("Mateus 11,1")
  })

  it("titles notes before the first verse with the chapter alone", () => {
    service.open([footnote], { ...verse, number: 0 } as Verse)
    expect(shown().title).toBe("Mateus 11")
  })

  it("opens a tapped reference at its verses", async () => {
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "footnote-link", index: 1 })

    expect(router.navigate).toHaveBeenCalledWith(["/", "url-jhn", 1], {
      queryParams: { verseStart: 15, verseEnd: 18 },
    })
  })

  // Following a reference in a note left no way back to the verse.
  it("offers the way back to the note's verse", async () => {
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    expect(toast.showReturn).not.toHaveBeenCalled()

    actions.next({ id: "footnote-link", index: 0 })

    expect(toast.showReturn).toHaveBeenCalledTimes(1)

    expect(toast.showReturn).toHaveBeenCalledWith(verse)
  })

  it("stops listening once the sheet is closed", async () => {
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "footnotes-closed" })
    actions.next({ id: "footnote-link", index: 0 })

    expect(router.navigate).not.toHaveBeenCalled()
  })

  // A note tapped while the last sheet was closing: the shell presents this
  // one once that one has gone, and the last one's close came in between.
  it("keeps listening through the closing sheet's footnotes-closed", async () => {
    let answer: (presented: boolean) => void = () => {}
    nativeChrome.showFootnotes.mockReturnValue(
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    )
    service.open([footnote], verse)
    actions.next({ id: "footnotes-closed" })
    answer(true)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "footnote-link", index: 0 })

    expect(router.navigate).toHaveBeenCalled()
  })

  it("pauses +365 while the notes are up, and lets it go on once closed", async () => {
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    expect(releases).toHaveLength(1)
    expect(releases[0]).not.toHaveBeenCalled()
    actions.next({ id: "footnotes-closed" })
    expect(releases[0]).toHaveBeenCalledWith()
  })

  // Played on, a +365 day would take the reader off the passage followed.
  it("leaves +365 paused for a reference followed", async () => {
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "footnote-link", index: 0 })
    expect(releases[0]).toHaveBeenCalledWith(false)
  })

  it("lets +365 go when no sheet came up, or another took its place", async () => {
    nativeChrome.showFootnotes.mockResolvedValueOnce(false)
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    expect(releases[0]).toHaveBeenCalledWith()
    service.open([footnote], verse)
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    expect(releases[1]).toHaveBeenCalledWith()
    // The new hold before the last one goes: never none, which resumes.
    expect(order.indexOf("hold 2")).toBeLessThan(order.indexOf("release 1"))
  })

  // A second tap on the marker: the shell refuses a sheet over the first.
  it("keeps the sheet up, and +365 paused, when a second is refused", async () => {
    nativeChrome.showFootnotes.mockResolvedValueOnce(true)
    nativeChrome.showFootnotes.mockResolvedValueOnce(false)
    service.open([footnote], verse)
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    expect(releases[0]).not.toHaveBeenCalled()
    actions.next({ id: "footnote-link", index: 0 })

    expect(router.navigate).toHaveBeenCalledTimes(1)
  })

  // Over another sheet none comes up, and no footnotes-closed would follow.
  it("stops listening when no sheet came up", async () => {
    nativeChrome.showFootnotes.mockResolvedValue(false)
    service.open([footnote], verse)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "footnote-link", index: 0 })

    expect(router.navigate).not.toHaveBeenCalled()
  })
})
