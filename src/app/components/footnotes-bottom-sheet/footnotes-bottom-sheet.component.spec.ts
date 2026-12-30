import { ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { By } from "@angular/platform-browser"
import { ActivatedRoute, Router, RouterLink } from "@angular/router"
import { Subject } from "rxjs"
import { UnifiedGesturesDirective } from "../../directives/unified-gesture.directive"
import { AnalyticsService } from "../../services/analytics.service"
import { BibleReferenceService } from "../../services/bible-reference.service"
import { BookService } from "../../services/book.service"
import { PodcastPlayerService } from "../../services/podcast-player.service"
import { PreferencesService } from "../../services/preferences.service"
import { ToastService } from "../../services/toast.service"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { FootnotesBottomSheetComponent } from "./footnotes-bottom-sheet.component"
import { FootnotesListComponent } from "./footnotes-list.component"

describe("FootnotesBottomSheetComponent", () => {
  let component: FootnotesBottomSheetComponent
  let fixture: ComponentFixture<FootnotesBottomSheetComponent>
  /** The list the sheet is made of, for what it parses. */
  let list: FootnotesListComponent
  let bottomSheetRefSpy: SpyObj<
    MatBottomSheetRef<FootnotesBottomSheetComponent>
  >
  let bibleRefSpy: SpyObj<BibleReferenceService>
  let bookServiceSpy: SpyObj<BookService>
  let analyticsServiceSpy: SpyObj<AnalyticsService>
  let toastSpy: SpyObj<ToastService>
  let dismissed: Subject<unknown>
  let release: ReturnType<typeof vi.fn>

  const mockData = {
    footnotes: [
      { reference: "1a", text: "See Gen 1:1." },
      { reference: "1b", text: "Just normal text." },
    ],
    verse: {
      bookId: "JHN",
      chapterNumber: 3,
      number: 16,
    },
  }

  beforeEach(async () => {
    bottomSheetRefSpy = createSpyObj("MatBottomSheetRef", [
      "dismiss",
      "afterDismissed",
    ])
    dismissed = new Subject()
    bottomSheetRefSpy.afterDismissed.mockReturnValue(dismissed)
    // As BackButtonService.closeOnBack wraps it: no result passed along.
    bottomSheetRefSpy.dismiss.mockImplementation(() =>
      dismissed.next(undefined),
    )
    release = vi.fn()
    bibleRefSpy = createSpyObj("BibleReferenceService", ["extract"])
    bookServiceSpy = createSpyObj("BookService", ["findBook", "getUrlAbrv"])
    analyticsServiceSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsServiceSpy.track.mockResolvedValue(undefined)
    toastSpy = createSpyObj("ToastService", ["showReturn", "bringToFront"])

    await TestBed.configureTestingModule({
      imports: [FootnotesBottomSheetComponent],
      providers: [
        { provide: MatBottomSheetRef, useValue: bottomSheetRefSpy },
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: mockData },
        { provide: BibleReferenceService, useValue: bibleRefSpy },
        { provide: BookService, useValue: bookServiceSpy },
        { provide: AnalyticsService, useValue: analyticsServiceSpy },
        { provide: ToastService, useValue: toastSpy },
        { provide: PodcastPlayerService, useValue: { hold: () => release } },
        { provide: ActivatedRoute, useValue: {} }, // For RouterModule
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(FootnotesBottomSheetComponent)
    component = fixture.componentInstance
  })

  it("holds +365 while open and lets it go on once closed", () => {
    expect(release).not.toHaveBeenCalled()
    component.close()
    expect(release).toHaveBeenCalledWith(true)
  })

  /** A second fixture takes the first off the page: made where it is needed. */
  const makeList = () => {
    const listFixture = TestBed.createComponent(FootnotesListComponent)
    listFixture.componentRef.setInput("footnotes", mockData.footnotes)
    listFixture.componentRef.setInput("verse", mockData.verse as Verse)
    list = listFixture.componentInstance
  }

  it("adds no space around a reference, between it and the punctuation", () => {
    bibleRefSpy.extract.mockImplementation((text: string) =>
      text.startsWith("See")
        ? [{ match: "Gen 1:1", index: 4, book: "Gen", chapter: 1 }]
        : [],
    )
    bookServiceSpy.findBook.mockReturnValue({ id: "gen" } as Book)
    bookServiceSpy.getUrlAbrv.mockReturnValue("gn")
    fixture.componentRef.changeDetectorRef.markForCheck()
    fixture.detectChanges()

    const item = fixture.nativeElement.querySelector(".footnote-item")
    expect(item.querySelector("a").textContent).toBe("Gen 1:1")
    expect(item.textContent.replace(/\s+/g, " ").trim()).toBe("1a See Gen 1:1.")
  })

  // As in the reader: a justified line stretched the space inside a
  // citation, «Mc        4,10-12», in the web notes sheet too.
  it("keeps a citation's own space unstretched in justified notes", () => {
    const text = mockData.footnotes[0].text
    mockData.footnotes[0].text =
      "See Gen 1:1 and the long passage of the creation of the world that follows it, day after day."
    try {
      bibleRefSpy.extract.mockImplementation((note: string) =>
        note.startsWith("See")
          ? [{ match: "Gen 1:1", index: 4, book: "Gen", chapter: 1 }]
          : [],
      )
      bookServiceSpy.findBook.mockReturnValue({ id: "gen" } as Book)
      bookServiceSpy.getUrlAbrv.mockReturnValue("gn")
      fixture.detectChanges()

      const container = fixture.nativeElement.querySelector(
        ".footnotes-container",
      ) as HTMLElement
      const link = container.querySelector("a") as HTMLElement
      expect(link.querySelector(".ref-space")?.textContent).toBe(" ")
      container.style.cssText = "white-space: nowrap; width: max-content"
      const natural = link.getBoundingClientRect().width
      for (let width = 160; width <= 400; width += 6) {
        container.style.cssText = `width: ${width}px; text-align: justify`
        expect(link.getBoundingClientRect().width, `at ${width}px`).toBeCloseTo(
          natural,
          0,
        )
      }
    } finally {
      mockData.footnotes[0].text = text
    }
  })

  // They stayed justified on a tablet, under text set ragged.
  it("aligns the notes as the reader's text", () => {
    bibleRefSpy.extract.mockReturnValue([])
    fixture.detectChanges()
    const container = fixture.nativeElement.querySelector(
      ".footnotes-container",
    ) as HTMLElement
    for (const align of ["start", "justify"]) {
      fixture.nativeElement.style.setProperty("--reading-align", align)
      expect(getComputedStyle(container).textAlign).toBe(align)
    }
  })

  it("spaces the notes' lines as the reader chose", () => {
    const root = document.documentElement
    const notes = fixture.nativeElement.querySelector(
      ".footnotes-container",
    ) as HTMLElement
    notes.style.fontSize = "20px"
    try {
      expect(getComputedStyle(notes).lineHeight).toBe("30px")
      root.style.setProperty("--reading-leading", "1.3")
      expect(getComputedStyle(notes).lineHeight).toBe("39px")
    } finally {
      root.style.removeProperty("--reading-leading")
    }
  })

  it("puts a toast's way back above itself on opening", async () => {
    bibleRefSpy.extract.mockReturnValue([])
    await fixture.whenStable()
    expect(toastSpy.bringToFront).toHaveBeenCalled()
  })

  it("should create", () => {
    // We mock extract to return empty array for init
    bibleRefSpy.extract.mockReturnValue([])
    fixture.detectChanges()
    expect(component).toBeTruthy()
  })

  // A reader who chose ragged-right text still got justified notes.
  it("sets the notes ragged-right when the reader chose it", () => {
    bibleRefSpy.extract.mockReturnValue([])
    // A wide window's default; this one is narrow.
    fixture.nativeElement.style.setProperty("--reading-align", "justify")
    fixture.detectChanges()
    const container = (fixture.nativeElement as HTMLElement).querySelector(
      ".footnotes-container",
    ) as HTMLElement
    expect(getComputedStyle(container).textAlign).toBe("justify")

    document.documentElement.classList.add("ragged-text")
    try {
      expect(getComputedStyle(container).textAlign).toBe("start")
    } finally {
      document.documentElement.classList.remove("ragged-text")
    }
  })

  // On a 393 px phone justified notes opened rivers while the reader was ragged.
  it("sets the notes ragged-right on a phone until justified is chosen", () => {
    // The runner's frame width is the viewport the media queries see.
    const frame = window.frameElement as HTMLElement | null
    expect(frame, "the specs run in a frame").toBeTruthy()
    const width = frame?.style.width ?? ""
    bibleRefSpy.extract.mockReturnValue([])
    fixture.detectChanges()
    const container = (fixture.nativeElement as HTMLElement).querySelector(
      ".footnotes-container",
    ) as HTMLElement
    try {
      if (frame) frame.style.width = "390px"
      expect(getComputedStyle(container).textAlign).toBe("start")

      document.documentElement.classList.add("justified-text")
      expect(getComputedStyle(container).textAlign).toBe("justify")
    } finally {
      document.documentElement.classList.remove("justified-text")
      if (frame) frame.style.width = width
    }
  })

  it("should bind the footnotes font-size context to the gestures directive", () => {
    bibleRefSpy.extract.mockReturnValue([])
    fixture.detectChanges()

    const gestures = fixture.debugElement.query(
      By.directive(UnifiedGesturesDirective),
    )
    expect(gestures).toBeTruthy()
    expect(
      gestures.injector.get(UnifiedGesturesDirective).fontSizeContext(),
    ).toBe("footnotes")
  })

  // They stayed small under a text at 235%.
  it("opens at the size of the reader's text until it has its own", () => {
    bibleRefSpy.extract.mockReturnValue([])
    const sizes: Record<string, number> = { reader: 200 }
    vi.spyOn(
      TestBed.inject(PreferencesService),
      "getFontSize",
    ).mockImplementation((context = "default") => sizes[context] ?? null)
    const size = () => {
      const sheet = TestBed.createComponent(FootnotesListComponent)
      sheet.componentRef.setInput("footnotes", mockData.footnotes)
      sheet.componentRef.setInput("verse", mockData.verse)
      sheet.detectChanges()
      return (
        sheet.nativeElement.querySelector(".footnotes-container") as HTMLElement
      ).style.fontSize
    }
    expect(size()).toBe("200%")
    sizes["footnotes"] = 120
    expect(size()).toBe("120%")
  })

  it("should track footnotes_opened when component is initialized", () => {
    bibleRefSpy.extract.mockReturnValue([])
    fixture.detectChanges()

    // Component is already created in beforeEach
    expect(analyticsServiceSpy.track).toHaveBeenCalledWith("footnotes_opened", {
      book: "JHN",
      chapter: 3,
      verse: 16,
    })
  })

  describe("parseReferences", () => {
    beforeEach(makeList)

    it("should return the entire string when no references are extracted", () => {
      bibleRefSpy.extract.mockReturnValue([])
      const result = list.parseReferences("Just normal text.")
      expect(result.parts).toEqual(["Just normal text."])
      expect(bibleRefSpy.extract).toHaveBeenCalledWith(
        "Just normal text.",
        "JHN",
        3,
        { chapterRuns: true },
      )
    })

    it("should split string around extracted references", () => {
      bibleRefSpy.extract.mockReturnValue([
        {
          index: 4,
          match: "Gen 1:1",
          book: "GEN",
          chapter: 1,
          verses: [{ type: "single", verse: 1 }],
        },
      ])

      const result = list.parseReferences("See Gen 1:1.")
      expect(result.parts.length).toBe(3)
      expect(result.parts[0]).toBe("See ")
      expect(result.parts[1]).toEqual(
        expect.objectContaining({ book: "GEN", match: "Gen 1:1" }),
      )
      expect(result.parts[2]).toBe(".")
    })
  })

  // "Jb 38,1-39,30" spans chapters and has no `verses`: the link opened at
  // the top of chapter 38 here, though at verse 1 in the iOS sheet.
  it("opens a cross-chapter reference at its first verse", () => {
    bookServiceSpy.findBook.mockReturnValue({ id: "job" } as Book)
    bookServiceSpy.getUrlAbrv.mockReturnValue("jb")
    bibleRefSpy.extract.mockImplementation((text: string) =>
      text.startsWith("See")
        ? [
            {
              index: 4,
              match: "Jb 38,5-39,30",
              book: "job",
              chapter: 38,
              crossChapter: {
                type: "crossChapterRange",
                startChapter: 38,
                startVerse: 5,
                endChapter: 39,
                endVerse: 30,
              },
            },
          ]
        : [],
    )
    fixture.detectChanges()

    const link = fixture.debugElement
      .query(By.directive(RouterLink))
      .injector.get(RouterLink)
    expect(link.queryParams).toEqual({
      verseStart: 5,
      verses: "5-39,30",
    })
  })

  describe("getVerseQueryParams", () => {
    beforeEach(makeList)

    it("should return null for undefined or empty verses array", () => {
      expect(list.getVerseQueryParams(undefined)).toBeNull()
      expect(list.getVerseQueryParams([])).toBeNull()
    })

    it("should format single verse correctly", () => {
      const qp = list.getVerseQueryParams([{ type: "single", verse: 5 }])
      expect(qp).toEqual({ verseStart: 5 })
    })

    it("should format range verse correctly", () => {
      const qp = list.getVerseQueryParams([{ type: "range", start: 3, end: 5 }])
      expect(qp).toEqual({ verseStart: 3, verseEnd: 5 })
    })

    it("should fallback to null for unknown types", () => {
      // @ts-expect-error Testing invalid runtime pass
      const qp = list.getVerseQueryParams([{ type: "unknown" }])
      expect(qp).toBeNull()
    })
  })

  describe("getAbrv", () => {
    beforeEach(makeList)

    it("should fetch book abbreviation correctly", () => {
      const mockBook = { abrv: "Gn" } as unknown as ReturnType<
        BookService["findBook"]
      >
      bookServiceSpy.findBook.mockReturnValue(mockBook)
      bookServiceSpy.getUrlAbrv.mockReturnValue("gn")

      const abrv = list.getAbrv("GEN")

      expect(abrv).toBe("gn")
      expect(bookServiceSpy.findBook).toHaveBeenCalledWith("GEN")
      expect(bookServiceSpy.getUrlAbrv).toHaveBeenCalledWith(mockBook)
    })
  })

  describe("close", () => {
    it("should dismiss the bottom sheet", () => {
      component.close()
      expect(bottomSheetRefSpy.dismiss).toHaveBeenCalled()
    })
  })

  // Following a reference in a note left no way back to the verse.
  describe("following a reference", () => {
    it("closes the sheet and offers the way back to the verse", () => {
      bibleRefSpy.extract.mockImplementation((text: string) =>
        text.startsWith("See")
          ? [
              {
                index: 4,
                match: "Gen 1:1",
                book: "GEN",
                chapter: 1,
                verses: [{ type: "single", verse: 1 }],
              },
            ]
          : [],
      )
      bookServiceSpy.getUrlAbrv.mockReturnValue("gn")
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigateByUrl")
        .mockResolvedValue(true)
      fixture.detectChanges()

      const link: HTMLAnchorElement =
        fixture.nativeElement.querySelector(".footnote-item a")
      expect(link.textContent).toBe("Gen 1:1")
      link.click()

      expect(navigate).toHaveBeenCalled()
      expect(bottomSheetRefSpy.dismiss).toHaveBeenCalled()
      expect(toastSpy.showReturn).toHaveBeenCalledTimes(1)
      expect(toastSpy.showReturn).toHaveBeenCalledWith(mockData.verse)
      // Gone to the reference: +365 stays paused.
      expect(release).toHaveBeenCalledWith(false)
    })
  })

  it("closes the gaps around brackets and before punctuation", () => {
    makeList()
    bibleRefSpy.extract.mockReturnValue([])
    expect(list.parseReferences("Cf. ( 7,50-52 ; 19,39 ).").parts).toEqual([
      "Cf. (7,50-52; 19,39).",
    ])
  })
})
