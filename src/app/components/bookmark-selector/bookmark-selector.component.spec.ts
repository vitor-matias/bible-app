import { CommonModule } from "@angular/common"
import { ComponentFixture, TestBed } from "@angular/core/testing"
import {
  MAT_BOTTOM_SHEET_DATA,
  MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatButtonModule } from "@angular/material/button"
import { MatIconModule } from "@angular/material/icon"
import { MatMenuModule } from "@angular/material/menu"
import { Router } from "@angular/router"
import { BehaviorSubject, filter } from "rxjs"
import { page } from "vitest/browser"
import { AnalyticsService } from "../../services/analytics.service"
import { BookService } from "../../services/book.service"
import { BookmarkService } from "../../services/bookmark.service"
import {
  BookmarkRibbonsService,
  RIBBON_COLORS,
  type RibbonState,
  ribbonColor,
} from "../../services/bookmark-ribbons.service"
import { HapticsService } from "../../services/haptics.service"
import { contrastRatio } from "../../testing/contrast"
import {
  forceColors,
  moreContrast,
  systemColor,
} from "../../testing/forced-colors"
import {
  accent,
  cssColor,
  expectSelected,
  inLook,
} from "../../testing/selected-state"
import { createSpyObj, type SpyObj } from "../../testing/spy-obj"
import { BookmarkSelectorComponent } from "./bookmark-selector.component"

describe("BookmarkSelectorComponent", () => {
  let component: BookmarkSelectorComponent
  let hapticsSpy: SpyObj<HapticsService>
  let fixture: ComponentFixture<BookmarkSelectorComponent>
  let bookmarkServiceSpy: SpyObj<BookmarkService>
  let _bookServiceSpy: SpyObj<BookService>
  let bottomSheetRefSpy: SpyObj<MatBottomSheetRef<BookmarkSelectorComponent>>
  let routerSpy: SpyObj<Router>
  let analyticsServiceSpy: SpyObj<AnalyticsService>
  let bookmarksSubject: BehaviorSubject<Bookmark[]>
  let booksSubject: BehaviorSubject<Book[]>

  const mockData = { bookId: "GEN", chapter: 1 }
  const mockBookmarks: Bookmark[] = [
    { bookId: "MRK", chapter: 2, color: "blue", timestamp: 456 },
  ]

  beforeEach(async () => {
    const bookmarkSpy = createSpyObj("BookmarkService", [
      "addBookmark",
      "removeBookmark",
    ])
    const bookSpy = createSpyObj("BookService", [
      "findBookById",
      "getBooks",
      "getUrlAbrv",
      "getChapterUrlSegment",
    ])
    booksSubject = new BehaviorSubject<Book[]>([])
    // As BookService: books$ waits for a non-empty list.
    bookSpy.getBooks.mockImplementation(() => booksSubject.value)
    void Object.defineProperty(bookSpy, "books$", {
      get: () => booksSubject.pipe(filter((list) => list.length > 0)),
    })
    const sheetSpy = createSpyObj("MatBottomSheetRef", ["dismiss"])
    const rSpy = createSpyObj("Router", ["navigate"])
    analyticsServiceSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsServiceSpy.track.mockResolvedValue(undefined)

    bookmarksSubject = new BehaviorSubject<Bookmark[]>(mockBookmarks)
    void Object.defineProperty(bookmarkSpy, "bookmarks$", {
      get: () => bookmarksSubject.asObservable(),
    })

    bookmarkSpy.addBookmark.mockResolvedValue(true)
    hapticsSpy = createSpyObj("HapticsService", ["light", "success"])
    bookmarkSpy.removeBookmark.mockResolvedValue(true)
    bookSpy.findBookById.mockReturnValue({
      abrv: "Mc",
      shortName: "Marcos",
      chapterCount: 16,
    })
    bookSpy.getUrlAbrv.mockReturnValue("mrk")
    bookSpy.getChapterUrlSegment.mockImplementation((chapter: number) =>
      chapter === 0 ? "intro" : chapter.toString(),
    )

    await TestBed.configureTestingModule({
      imports: [
        BookmarkSelectorComponent,
        CommonModule,
        MatButtonModule,
        MatIconModule,
        MatMenuModule,
      ],
      providers: [
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: mockData },
        { provide: BookmarkService, useValue: bookmarkSpy },
        { provide: BookService, useValue: bookSpy },
        { provide: MatBottomSheetRef, useValue: sheetSpy },
        { provide: Router, useValue: rSpy },
        { provide: AnalyticsService, useValue: analyticsServiceSpy },
        { provide: HapticsService, useValue: hapticsSpy },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(BookmarkSelectorComponent)
    component = fixture.componentInstance
    bookmarkServiceSpy = TestBed.inject(
      BookmarkService,
    ) as SpyObj<BookmarkService>
    _bookServiceSpy = TestBed.inject(BookService) as SpyObj<BookService>
    bottomSheetRefSpy = TestBed.inject(MatBottomSheetRef) as SpyObj<
      MatBottomSheetRef<BookmarkSelectorComponent>
    >
    routerSpy = TestBed.inject(Router) as SpyObj<Router>

    fixture.detectChanges()
  })

  // Opened while a page turn was still sliding in, it kept the chapter left.
  it("follows the page when it turns under it", () => {
    component.turnTo("gen", 7)
    fixture.detectChanges()

    expect(component.data).toEqual(
      expect.objectContaining({ bookId: "gen", chapter: 7 }),
    )
    expect(component.state?.currentLabel).toContain("7")
  })

  it("should create", () => {
    expect(component).toBeTruthy()
  })

  // A first launch offline, or /indice with the API down: no books at all.
  it("shows the ribbons at once while the books are missing", () => {
    expect(component.ribbons.length).toBe(8)
    expect(
      component.ribbons.find((r) => r.value === "blue")?.bookmark,
    ).toBeTruthy()
  })

  // Opened before the books loaded, the sheet kept their provisional rows.
  it("redraws the ribbons once the books load", () => {
    const ribbons = vi.spyOn(TestBed.inject(BookmarkRibbonsService), "ribbons")
    booksSubject.next([{ id: "mrk" } as Book])
    expect(ribbons).toHaveBeenCalledOnce()
  })

  // Unknown until the books load, then proven not to exist.
  it("frees a ribbon once its book loads without that chapter", () => {
    _bookServiceSpy.findBookById.mockImplementation(() =>
      booksSubject.value.length
        ? ({ abrv: "Mc", shortName: "Marcos", chapterCount: 16 } as Book)
        : undefined,
    )
    bookmarksSubject.next([
      { bookId: "MRK", chapter: 99, color: "blue", timestamp: 1 },
    ])
    const blue = () => component.ribbons.find((r) => r.value === "blue")
    expect(blue()?.bookmark).toBeTruthy()

    booksSubject.next([{ id: "mrk" } as Book])

    expect(blue()?.bookmark).toBeUndefined()
  })

  it("should initialize ribbons based on current bookmarks", () => {
    expect(component.ribbons.length).toBe(RIBBON_COLORS.length)
    const blueRibbon = component.ribbons.find((r) => r.value === "blue")
    expect(blueRibbon?.currentRef).toBe("Mc 2")
    expect(blueRibbon?.bookmark).toBeTruthy()

    const redRibbon = component.ribbons.find((r) => r.value === "red")
    expect(redRibbon?.currentRef).toBeUndefined()
    expect(redRibbon?.bookmark).toBeUndefined()
  })

  // A phone on its side left the sheet some 310px, and the second row of
  // ribbons hid below the fold with the move offered, with no sign of it.
  it("sets all the ribbons in one row on a short screen", async () => {
    await page.viewport(852, 393)
    try {
      const tiles = fixture.nativeElement.querySelector(".tiles") as HTMLElement
      const columns = getComputedStyle(tiles).gridTemplateColumns.split(" ")
      expect(columns.length).toBe(component.ribbons.length)
    } finally {
      await page.viewport(800, 600)
    }
  })

  it("keeps the rows on a narrow, short portrait screen", async () => {
    await page.viewport(320, 480)
    try {
      const tiles = fixture.nativeElement.querySelector(".tiles") as HTMLElement
      const columns = getComputedStyle(tiles).gridTemplateColumns.split(" ")
      expect(columns.length).toBeLessThan(component.ribbons.length)
    } finally {
      await page.viewport(800, 600)
    }
  })

  // Android's WebView painted the old ribbon-shaped buttons garbled while they
  // were cut to shape with clip-path; the glyphs are drawn, never clipped.
  // The colour is the theme's tone for the ribbon (--ribbon-*).
  it("draws each tile's glyph in its ribbon's tone, unclipped", () => {
    const tiles = Array.from(
      fixture.nativeElement.querySelectorAll(".tile"),
    ) as HTMLElement[]
    expect(tiles.length).toBe(component.ribbons.length)

    tiles.forEach((tile, index) => {
      expect(getComputedStyle(tile).clipPath).toBe("none")
      const glyph = tile.querySelector(".glyph") as SVGElement
      expect(getComputedStyle(glyph).fill).toBe(
        colorOf(ribbonColor(component.ribbons[index].value) ?? ""),
      )
    })
  })

  it("shows a free ribbon by its colour's name and a used one by its passage", () => {
    const label = (index: number): string | undefined =>
      fixture.nativeElement
        .querySelectorAll(".tile")
        [index].querySelector(".tile-label")
        ?.textContent?.trim()

    expect(label(0)).toBe("Vermelho")
    expect(label(4)).toBe("Mc 2")
  })

  // A screen reader said "Red", "Orange"… in an app otherwise in Portuguese.
  it("names each ribbon in Portuguese, with the passage it marks or that it is free", () => {
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll(".tile"),
      (tile: Element) => tile.getAttribute("aria-label"),
    )

    expect(labels).toEqual([
      "Vermelho, livre",
      "Laranja, livre",
      "Azul-petróleo, livre",
      "Verde, livre",
      "Azul, Mc 2",
      "Índigo, livre",
      "Violeta, livre",
      "Cinzento, livre",
    ])
  })

  /** A CSS colour as getComputedStyle reports it ("red" → "rgb(255, 0, 0)"). */
  const colorOf = (color: string): string => {
    const probe = document.createElement("span")
    probe.style.color = color
    document.body.append(probe)
    const computed = getComputedStyle(probe).color
    probe.remove()
    return computed
  }

  describe("removing a ribbon", () => {
    const button = (label: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector(`.tile[aria-label^="${label}"]`)
    const removeItem = (): HTMLElement | null =>
      document.querySelector(".mat-mdc-menu-panel [mat-menu-item]")
    const undoButton = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector(".remove-undo")
    const rightClick = (el: HTMLElement) =>
      el.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: 20,
          clientY: 20,
        }),
      )
    const touch = (el: HTMLElement, type: string, x = 20) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerType: "touch",
          clientX: x,
          clientY: 20,
        }),
      )
    const settle = async () => {
      fixture.detectChanges()
      await fixture.whenStable()
    }

    it("has no delete-mode toggle", () => {
      expect(fixture.nativeElement.querySelector("[aria-pressed]")).toBeNull()
      expect(
        fixture.nativeElement.querySelector(
          '[aria-label="Alternar modo de eliminação"]',
        ),
      ).toBeNull()
    })

    it("opens the passage on a tap and never removes", () => {
      button("Azul,").click()
      expect(routerSpy.navigate).toHaveBeenCalledWith(["mrk", "2"])
      expect(bookmarkServiceSpy.removeBookmark).not.toHaveBeenCalled()
    })

    it("opens the menu on right-click, above the sheet, and removes on choosing", async () => {
      rightClick(button("Azul,"))
      await settle()
      const item = removeItem()
      expect(item?.textContent).toContain("Remover marcador")
      expect(item?.querySelector("mat-icon")?.textContent).toBe("delete")
      // The menu is the topmost thing at its own position.
      const box = (
        document.querySelector(".mat-mdc-menu-panel") as HTMLElement
      ).getBoundingClientRect()
      expect(
        document
          .elementFromPoint(box.left + 5, box.top + 5)
          ?.closest(".mat-mdc-menu-panel"),
      ).not.toBeNull()
      expect(bookmarkServiceSpy.removeBookmark).not.toHaveBeenCalled()

      item?.click()
      expect(bookmarkServiceSpy.removeBookmark).toHaveBeenCalledWith("MRK", 2)
    })

    it("offers free ribbons no menu", async () => {
      rightClick(button("Vermelho"))
      await settle()
      expect(removeItem()).toBeNull()
    })

    it("opens the menu on a long press without navigating", async () => {
      vi.useFakeTimers()
      const blue = button("Azul,")
      touch(blue, "pointerdown")
      await vi.advanceTimersByTimeAsync(499)
      expect(removeItem()).toBeNull()
      await vi.advanceTimersByTimeAsync(2)
      touch(blue, "pointerup")
      await settle()
      // Lifting the finger clicks whatever is under it by now: the menu,
      // which a click closes. Seen in Chrome with real touch input.
      const panel = document.querySelector(".mat-mdc-menu-content")
      panel?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
      )
      await settle()

      expect(removeItem()).not.toBeNull()
      expect(routerSpy.navigate).not.toHaveBeenCalled()
      expect(bottomSheetRefSpy.dismiss).not.toHaveBeenCalled()

      // The next touch is a new gesture: its click removes the ribbon.
      const item = removeItem() as HTMLElement
      touch(item, "pointerdown")
      item.click()
      await settle()
      expect(bookmarkServiceSpy.removeBookmark).toHaveBeenCalled()
    })

    it("arms no long press for a held mouse button or on a free ribbon", async () => {
      vi.useFakeTimers()
      const opened = vi.fn()
      const swallowed = vi.fn()

      // The mouse has a right-click of its own.
      const blue = button("Azul,")
      blue.addEventListener("contextmenu", opened)
      blue.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "mouse",
        }),
      )
      await vi.advanceTimersByTimeAsync(600)

      // A free ribbon has nothing to remove; its press must not eat a click.
      const red = button("Vermelho")
      red.addEventListener("contextmenu", opened)
      touch(red, "pointerdown")
      await vi.advanceTimersByTimeAsync(600)

      expect(opened).not.toHaveBeenCalled()
      expect(removeItem()).toBeNull()
      document.body.addEventListener("click", swallowed, { once: true })
      document.body.click()
      expect(swallowed).toHaveBeenCalled()
    })

    it("drops a press still held when the sheet is destroyed", async () => {
      vi.useFakeTimers()
      const blue = button("Azul,")
      const opened = vi.fn()
      blue.addEventListener("contextmenu", opened)
      touch(blue, "pointerdown")
      fixture.destroy()
      await vi.advanceTimersByTimeAsync(600)

      expect(opened).not.toHaveBeenCalled()
      // Nor is the page's next click swallowed.
      const clicked = vi.fn()
      document.body.addEventListener("click", clicked, { once: true })
      document.body.click()
      expect(clicked).toHaveBeenCalled()
    })

    it("treats a short or moving touch as a tap, not a long press", async () => {
      vi.useFakeTimers()
      const blue = button("Azul,")
      touch(blue, "pointerdown")
      await vi.advanceTimersByTimeAsync(200)
      touch(blue, "pointerup")
      await vi.advanceTimersByTimeAsync(600)
      expect(removeItem()).toBeNull()

      touch(blue, "pointerdown")
      touch(blue, "pointermove", 60)
      await vi.advanceTimersByTimeAsync(600)
      expect(removeItem()).toBeNull()
    })

    it("tells screen readers the action exists, on marked ribbons only", () => {
      const hintId = button("Azul,").getAttribute("aria-describedby")
      expect(hintId).toBeTruthy()
      expect(
        fixture.nativeElement.querySelector(`#${hintId}`).textContent,
      ).toContain("Shift+F10")
      expect(button("Vermelho").hasAttribute("aria-describedby")).toBe(false)
    })

    it("offers an undo that puts the ribbon back where it was", async () => {
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      fixture.detectChanges()
      expect(undoButton()?.textContent?.trim()).toBe("Desfazer")
      expect(undoButton()?.getAttribute("aria-label")).toBe(
        "Desfazer: o marcador azul volta a Marcos 2",
      )

      bookmarkServiceSpy.addBookmark.mockClear()
      undoButton()?.click()
      expect(bookmarkServiceSpy.addBookmark).toHaveBeenCalledWith(
        "MRK",
        2,
        "blue",
      )
      bookmarksSubject.next(mockBookmarks)
      fixture.detectChanges()
      expect(undoButton()).toBeNull()
    })

    // Neither the removal nor its undo was said, and the undo row left the page
    // with the focus on it, which fell to the body.
    it("says the removal and its undo, and puts focus on the ribbon back", async () => {
      const said = () =>
        fixture.nativeElement.querySelector(".hint").textContent
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      fixture.detectChanges()
      expect(said()).toContain("O marcador azul foi removido de Marcos 2.")

      undoButton()?.focus()
      undoButton()?.click()
      bookmarksSubject.next(mockBookmarks)
      await settle()

      expect(said()).toContain("O marcador azul voltou a Marcos 2.")
      expect(document.activeElement).toBe(button("Azul,"))
    })

    // Said at once, it stayed said when the save then failed.
    it("says nothing of a removal, nor of an undo, that could not be saved", async () => {
      const said = () =>
        fixture.nativeElement.querySelector(".hint").textContent
      bookmarkServiceSpy.removeBookmark.mockRejectedValueOnce(
        new Error("Quota"),
      )
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      await settle()
      expect(said()).not.toContain("foi removido")

      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      await settle()
      bookmarkServiceSpy.addBookmark.mockRejectedValueOnce(new Error("Quota"))
      undoButton()?.focus()
      undoButton()?.click()
      await settle()

      expect(said()).not.toContain("voltou")
      // Still there, with the focus, to try again.
      expect(undoButton()).not.toBeNull()
      expect(document.activeElement).toBe(undoButton())
    })

    const twoMarks: Bookmark[] = [
      { bookId: "MRK", chapter: 2, color: "blue", timestamp: 1 },
      { bookId: "GEN", chapter: 3, color: "red", timestamp: 2 },
    ]

    it("still says a removal when one before it fails after it was asked", async () => {
      bookmarksSubject.next(twoMarks)
      fixture.detectChanges()
      let fail: (error: Error) => void = () => {}
      bookmarkServiceSpy.removeBookmark.mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject
        }),
      )
      component.removeRibbon("blue")
      component.removeRibbon("red")
      fail(new Error("Quota"))
      await settle()
      bookmarksSubject.next(twoMarks.slice(0, 1))
      await settle()

      expect(
        fixture.nativeElement.querySelector(".hint").textContent,
      ).toContain("O marcador vermelho foi removido")
      expect(undoButton()).not.toBeNull()
    })

    // The undo that failed was taken for another tab's, which took the focus.
    it("takes no focus for another tab's ribbon after an undo that failed", async () => {
      component.removeRibbon("blue")
      bookmarksSubject.next([])
      await settle()
      bookmarkServiceSpy.addBookmark.mockRejectedValueOnce(new Error("Quota"))
      undoButton()?.click()
      await settle()
      const red = button("Vermelho")
      red.focus()
      bookmarksSubject.next(mockBookmarks)
      await settle()

      expect(document.activeElement).toBe(red)
    })

    // The mark made before the removal was taken for one made after it.
    it("keeps the undo of a removal made after a mark, whatever else changes", async () => {
      const red = { bookId: "GEN", chapter: 1, color: "red", timestamp: 5 }
      button("Vermelho").click()
      bookmarksSubject.next([...mockBookmarks, red])
      await settle()
      component.removeRibbon("blue")
      bookmarksSubject.next([red])
      await settle()
      expect(undoButton()).not.toBeNull()

      // Another tab marks something.
      bookmarksSubject.next([
        red,
        { bookId: "GEN", chapter: 3, color: "green", timestamp: 6 },
      ])
      await settle()
      expect(undoButton()).not.toBeNull()
    })

    const removeBlue = async () => {
      component.removeRibbon("blue")
      bookmarksSubject.next([])
      await settle()
    }

    // Another tab's mark, on the very chapter, took the offer before ours failed.
    it("keeps the undo when the mark seen is another tab's and ours fails", async () => {
      await removeBlue()
      let fail: (error: Error) => void = () => {}
      bookmarkServiceSpy.addBookmark.mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject
        }),
      )
      button("Vermelho").click()
      bookmarksSubject.next([
        { bookId: "GEN", chapter: 1, color: "red", timestamp: 6 },
      ])
      fail(new Error("Quota"))
      await settle()

      expect(undoButton()).not.toBeNull()
    })

    // Blue's failed undo forgot red's, which then took no focus.
    it("keeps each undo's focus its own", async () => {
      const red = { bookId: "GEN", chapter: 3, color: "red", timestamp: 2 }
      bookmarksSubject.next([...mockBookmarks, red])
      await settle()
      component.removeRibbon("blue")
      bookmarksSubject.next([red])
      await settle()
      let fail: (error: Error) => void = () => {}
      bookmarkServiceSpy.addBookmark.mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject
        }),
      )
      component.removeRibbon("red")
      undoButton()?.click()
      bookmarksSubject.next([])
      await settle()
      undoButton()?.click()
      fail(new Error("Quota"))
      await settle()
      bookmarksSubject.next([red])
      await settle()

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(button("Vermelho")),
      )
    })

    it("asks for one undo at a time", async () => {
      await removeBlue()
      bookmarkServiceSpy.addBookmark.mockClear()
      bookmarkServiceSpy.addBookmark.mockReturnValueOnce(new Promise(() => {}))
      undoButton()?.click()
      undoButton()?.click()

      expect(bookmarkServiceSpy.addBookmark).toHaveBeenCalledTimes(1)
    })

    it("keeps the undo when another tab marks the colour just pressed", async () => {
      await removeBlue()
      bookmarkServiceSpy.addBookmark.mockReturnValueOnce(new Promise(() => {}))
      button("Vermelho").click()
      bookmarksSubject.next([
        { bookId: "GEN", chapter: 9, color: "red", timestamp: 6 },
      ])
      await settle()

      expect(undoButton()).not.toBeNull()
    })

    // The first one's failure forgot the second, which was saved.
    it("follows each of two marks asked for together", async () => {
      await removeBlue()
      let fail: (error: Error) => void = () => {}
      bookmarkServiceSpy.addBookmark.mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = reject
        }),
      )
      button("Vermelho").click()
      button("Verde").click()
      fail(new Error("Quota"))
      await settle()
      bookmarksSubject.next([
        { bookId: "GEN", chapter: 1, color: "green", timestamp: 6 },
      ])
      await settle()

      expect(undoButton()).toBeNull()
    })

    it("keeps the undo when the ribbon marked after it could not be saved", async () => {
      component.removeRibbon("blue")
      bookmarksSubject.next([])
      await settle()
      bookmarkServiceSpy.addBookmark.mockRejectedValueOnce(new Error("Quota"))
      button("Vermelho").click()
      await settle()

      expect(undoButton()).not.toBeNull()
    })

    // «Sobre a Bíblia» disables free tiles: focused before the list had the
    // ribbon back, the tile refused it and the focus fell to the body.
    it("puts focus on the ribbon back where free ribbons are disabled", async () => {
      // The data is one object for every test: the page goes back after this.
      const { data } = fixture.componentInstance
      const { bookId } = data
      onTestFinished(() => {
        data.bookId = bookId
      })
      data.bookId = "about"
      bookmarksSubject.next([...mockBookmarks])
      await settle()
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      await settle()
      expect(button("Azul,").hasAttribute("disabled")).toBe(true)
      // The freed tile can't hold it: it fell to the body.
      await vi.waitFor(() => expect(document.activeElement).toBe(undoButton()))

      undoButton()?.focus()
      undoButton()?.click()
      await settle()
      bookmarksSubject.next(mockBookmarks)
      await settle()

      expect(document.activeElement).toBe(button("Azul,"))
    })

    it("takes no focus for a ribbon marked again in another tab", async () => {
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      await settle()
      // The menu gives the focus back to its ribbon as it goes.
      await vi.waitFor(() => expect(removeItem()).toBeNull())
      const red = button("Vermelho")
      red.focus()
      bookmarksSubject.next(mockBookmarks)
      await settle()

      expect(document.activeElement).toBe(red)
    })

    it("offers no undo for a removal that failed to save", async () => {
      bookmarkServiceSpy.removeBookmark.mockRejectedValue(new Error("Quota"))
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      await settle()
      fixture.detectChanges()

      expect(undoButton()).toBeNull()
    })

    // Past it, the line beside «Desfazer» would speak of the new mark.
    it("drops the undo on going on to mark another ribbon", async () => {
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      fixture.detectChanges()

      button("Vermelho").click()
      bookmarksSubject.next([
        { bookId: "GEN", chapter: 1, color: "red", timestamp: 9 },
      ])
      // Once the mark is saved.
      await vi.waitFor(() => {
        fixture.detectChanges()
        expect(undoButton()).toBeNull()
      })
      expect(
        fixture.nativeElement.querySelector(".hint").textContent,
      ).toContain("está marcado")
    })

    it("drops the undo when the ribbon is marked again some other way", async () => {
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      fixture.detectChanges()
      expect(undoButton()).not.toBeNull()

      bookmarksSubject.next([
        { bookId: "GEN", chapter: 1, color: "blue", timestamp: 9 },
      ])
      fixture.detectChanges()
      expect(undoButton()).toBeNull()
    })

    it("drops the undo when another ribbon takes the removed one's chapter", async () => {
      rightClick(button("Azul,"))
      await settle()
      removeItem()?.click()
      bookmarksSubject.next([])
      fixture.detectChanges()
      expect(undoButton()).not.toBeNull()

      // A chapter holds one ribbon: putting blue back would delete red.
      bookmarksSubject.next([
        { bookId: "MRK", chapter: 2, color: "red", timestamp: 9 },
      ])
      fixture.detectChanges()
      expect(undoButton()).toBeNull()
    })
  })

  describe("the long-press hint", () => {
    const hint = (): HTMLElement | null =>
      fixture.nativeElement.querySelector(".ribbon-hint")

    /** Renders the sheet with these pointers, the first its main one. */
    function withPointers(...pointers: ("fine" | "coarse")[]): void {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query) =>
          ({
            matches:
              query === `(pointer: ${pointers[0]})` ||
              pointers.some((p) => query === `(any-pointer: ${p})`),
          }) as MediaQueryList,
      )
      fixture = TestBed.createComponent(BookmarkSelectorComponent)
      fixture.detectChanges()
    }

    // A mouse has no long press: it removes by right-click.
    it("tells a mouse to right-click while a ribbon marks a passage", () => {
      withPointers("fine")
      expect(hint()?.textContent).toContain(
        "Clique com o botão direito num marcador para o remover.",
      )
    })

    // The hint above said "Toque" where the line below said "right-click".
    it("says click, not tap, where only a mouse is", () => {
      withPointers("fine")
      const said = fixture.nativeElement.querySelector(".hint").textContent
      expect(said).toContain("Clique numa fita")
      expect(said).not.toContain("Toque")

      withPointers("coarse")
      expect(
        fixture.nativeElement.querySelector(".hint").textContent,
      ).toContain("Toque numa fita")
    })

    it("tells a finger to hold", () => {
      withPointers("coarse")
      expect(hint()?.textContent).toContain(
        "Mantenha premido um marcador para o remover.",
      )
    })

    // Phones that take a pen were told to click with the right button.
    it("never speaks of a right button where touch comes first", () => {
      withPointers("coarse", "fine")
      expect(hint()?.textContent).toContain(
        "Mantenha premido um marcador para o remover.",
      )
      expect(fixture.nativeElement.textContent).not.toContain("botão direito")
    })

    it("is absent when no ribbon marks one", () => {
      bookmarksSubject.next([])
      fixture.detectChanges()
      expect(hint()).toBeNull()
    })
  })

  // The first mark added a line, and a removal a row: the ribbons jumped.
  it("keeps its height as a ribbon is marked, removed and put back", () => {
    const sheet = fixture.nativeElement.querySelector(
      ".bookmark-sheet",
    ) as HTMLElement
    document.body.append(fixture.nativeElement)
    fixture.nativeElement.style.cssText = "display: block; width: 374px"
    const height = (marks: Bookmark[]) => {
      bookmarksSubject.next(marks)
      fixture.detectChanges()
      return sheet.offsetHeight
    }
    const here: Bookmark[] = [
      { bookId: "GEN", chapter: 1, color: "blue", timestamp: 9 },
    ]

    const free = height([])
    expect(free).toBeGreaterThan(0)
    expect(height(here)).toBe(free)

    component.removeRibbon("blue")
    expect(height([])).toBe(free)
    expect(sheet.querySelector(".remove-undo")).not.toBeNull()
    expect(height(here)).toBe(free)
  })

  it("shows an introduction's ribbon short, and says it in full", () => {
    bookmarksSubject.next([
      { bookId: "MRK", chapter: 0, color: "blue", timestamp: 1 },
    ])
    fixture.detectChanges()
    const tile = fixture.nativeElement.querySelector(
      ".tile.used",
    ) as HTMLElement

    expect(tile.querySelector(".tile-label")?.textContent?.trim()).toBe(
      "Mc Intro",
    )
    expect(tile.getAttribute("aria-label")).toContain("Introdução")
  })

  it("closes from its own button", () => {
    const close = fixture.nativeElement.querySelector(
      ".close-button",
    ) as HTMLButtonElement

    close.click()

    expect(bottomSheetRefSpy.dismiss).toHaveBeenCalled()
  })

  // It was 40 px, under a thumb's 44, and the light theme's grey on the dark one.
  it("makes its close button a 44 px target in the text colour", () => {
    const close = fixture.nativeElement.querySelector(
      ".close-button",
    ) as HTMLButtonElement
    const { width, height } = close.getBoundingClientRect()

    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    expect(getComputedStyle(close).color).toBe(
      getComputedStyle(fixture.nativeElement.querySelector("h3")).color,
    )
  })

  describe("the chapter being read", () => {
    beforeEach(() => {
      bookmarksSubject.next([
        { bookId: "GEN", chapter: 1, color: "red", timestamp: 123 },
      ])
      fixture.detectChanges()
    })

    it("has its ribbon's tile marked, by name as well as by fill", () => {
      const current = fixture.nativeElement.querySelectorAll(".tile.current")

      expect(current.length).toBe(1)
      expect(current[0].getAttribute("aria-label")).toBe(
        "Vermelho, Mc 1, este capítulo",
      )
    })

    // It was nearly black in the light theme, which has no dark buttons.
    it("is filled as what is chosen elsewhere, its ribbon seen on it", () => {
      document.body.append(fixture.nativeElement)
      const tile = fixture.nativeElement.querySelector(
        ".tile.current",
      ) as HTMLElement
      expectSelected(
        tile,
        "var(--card-background)",
        tile.querySelector(".tile-label") as HTMLElement,
      )
      for (const dark of [false, true]) {
        inLook({ dark }, () => {
          for (const color of ["red", "orange", "teal", "green", "blue"]) {
            expect(
              contrastRatio(
                cssColor(`var(--ribbon-${color})`),
                accent(dark).fill,
              ),
              color,
            ).toBeGreaterThanOrEqual(3)
          }
          const glyph = tile.querySelector(".glyph") as Element
          expect(getComputedStyle(glyph).fill).toBe(
            cssColor("var(--ribbon-red)"),
          )
        })
      }
    })

    // More contrast painted every caption in the page's text colour, which on
    // the current tile (filled with that colour) was invisible.
    for (const dark of [false, true]) {
      it(`keeps its label readable under more contrast${dark ? " in the dark theme" : ""}`, async () => {
        const root = document.documentElement
        const wasDark = root.classList.contains("dark-theme")
        root.classList.toggle("dark-theme", dark)
        try {
          await moreContrast(true)
          const tile = fixture.nativeElement.querySelector(
            ".tile.current",
          ) as HTMLElement
          const label = tile.querySelector(".tile-label") as HTMLElement

          expect(getComputedStyle(label).color).not.toBe(
            getComputedStyle(tile).backgroundColor,
          )
        } finally {
          await moreContrast(false)
          root.classList.toggle("dark-theme", wasDark)
        }
      })
    }

    // Its mark there was an outline, drawn over the focus ring's.
    it("shows both its mark and the keyboard's focus in forced colours", async () => {
      const tile = fixture.nativeElement.querySelector(
        ".tile.current",
      ) as HTMLElement
      document.body.append(fixture.nativeElement)
      await forceColors(true)
      try {
        const style = getComputedStyle(tile)
        expect(style.borderTopWidth).toBe("3px")
        expect(style.borderTopColor).toBe(systemColor("Highlight"))
        expect(style.outlineStyle).toBe("none")

        tile.focus({ focusVisible: true } as FocusOptions)
        expect(style.outlineStyle).toBe("solid")
        expect(style.outlineOffset).toBe("2px")
        expect(style.borderTopWidth).toBe("3px")
      } finally {
        await forceColors(false)
      }
    })

    it("says so under the ribbons", () => {
      expect(
        fixture.nativeElement.querySelector(".hint").textContent,
      ).toContain("Marcos 1 está marcado.")
    })
  })

  // The About page has no chapters; a ribbon there would lead nowhere to read.
  describe("on the About page", () => {
    beforeEach(() => {
      component.data = { bookId: "about", chapter: 1 }
      bookmarksSubject.next(mockBookmarks)
      fixture.detectChanges()
    })

    it("leaves the free ribbons unmarkable, and says why", () => {
      const tiles: HTMLButtonElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(".tile"),
      )
      expect(tiles.filter((tile) => tile.disabled).length).toBe(7)
      expect(
        fixture.nativeElement.querySelector(".hint").textContent,
      ).toContain("Esta página não se pode marcar.")

      component.handleRibbonClick(
        component.ribbons.find((r) => r.value === "red") as RibbonState,
      )
      expect(bookmarkServiceSpy.addBookmark).not.toHaveBeenCalled()
    })

    it("still opens a ribbon's passage", () => {
      const tiles: HTMLButtonElement[] = Array.from(
        fixture.nativeElement.querySelectorAll(".tile"),
      )
      tiles[4].click()

      expect(routerSpy.navigate).toHaveBeenCalledWith(["mrk", "2"])
    })
  })

  it("should navigate when clicking a ribbon assigned elsewhere", () => {
    const blueRibbon = component.ribbons.find((r) => r.value === "blue")
    expect(blueRibbon).toBeTruthy()
    if (blueRibbon) {
      component.handleRibbonClick(blueRibbon)
    }

    expect(routerSpy.navigate).toHaveBeenCalledWith(["mrk", "2"])
    expect(bottomSheetRefSpy.dismiss).toHaveBeenCalled()
  })

  it("should add bookmark when clicking an empty ribbon", async () => {
    const redRibbon = component.ribbons.find((r) => r.value === "red")
    expect(redRibbon).toBeTruthy()
    if (redRibbon) {
      component.handleRibbonClick(redRibbon)
    }

    expect(bookmarkServiceSpy.addBookmark).toHaveBeenCalledWith("GEN", 1, "red")
    expect(bottomSheetRefSpy.dismiss).not.toHaveBeenCalled()
    // The haptic waits for the save to land.
    await new Promise((resolve) => setTimeout(resolve))
    expect(hapticsSpy.success).toHaveBeenCalled()
  })

  it("should NOT remove bookmark when clicking ribbon assigned to current location", () => {
    // Modify mock for this test
    bookmarksSubject.next([
      { bookId: "GEN", chapter: 1, color: "red", timestamp: 123 },
    ])
    fixture.detectChanges()

    const redRibbon = component.ribbons.find((r) => r.value === "red")
    expect(redRibbon).toBeTruthy()
    if (redRibbon) {
      component.handleRibbonClick(redRibbon)
    }

    expect(bookmarkServiceSpy.removeBookmark).not.toHaveBeenCalled()
    expect(bottomSheetRefSpy.dismiss).toHaveBeenCalled()
  })

  describe("moving a ribbon read on from", () => {
    const moveButton = (): HTMLButtonElement | null =>
      fixture.nativeElement.querySelector(".move-row")
    const blueOnIntro: Bookmark = {
      bookId: "GEN",
      chapter: 0,
      color: "blue",
      timestamp: 1,
    }

    it("offers nothing without a ribbon behind this chapter", () => {
      expect(moveButton()).toBeNull()
    })

    it("moves the ribbon here, then undoes the move", () => {
      bookmarksSubject.next([blueOnIntro])
      fixture.detectChanges()
      expect(moveButton()?.textContent).toContain("Mover para Marcos 1")
      expect(moveButton()?.textContent).toContain(
        "O marcador azul está em Marcos Introdução.",
      )

      moveButton()?.click()
      expect(bookmarkServiceSpy.addBookmark).toHaveBeenCalledWith(
        "GEN",
        1,
        "blue",
      )
      bookmarksSubject.next([{ ...blueOnIntro, chapter: 1, timestamp: 2 }])
      fixture.detectChanges()
      expect(moveButton()?.textContent).toContain("Desfazer")
      expect(moveButton()?.textContent).toContain(
        "O marcador azul volta a Marcos Introdução.",
      )

      moveButton()?.click()
      expect(bookmarkServiceSpy.addBookmark).toHaveBeenCalledWith(
        "GEN",
        0,
        "blue",
      )
      bookmarksSubject.next([blueOnIntro])
      fixture.detectChanges()
      expect(moveButton()?.textContent).toContain("Mover para Marcos 1")
    })
  })

  it("should warn and not navigate when bookmark references unknown book", () => {
    const bookServiceSpy = TestBed.inject(BookService) as SpyObj<BookService>
    bookServiceSpy.findBookById.mockReturnValue(undefined)
    bookmarksSubject.next([
      { bookId: "UNKNOWN", chapter: 1, color: "blue", timestamp: 789 },
    ])
    fixture.detectChanges()

    vi.spyOn(console, "warn").mockReturnValue(undefined)
    const blueRibbon = component.ribbons.find((r) => r.value === "blue")
    expect(blueRibbon).toBeTruthy()
    if (blueRibbon) {
      component.handleRibbonClick(blueRibbon)
    }

    expect(routerSpy.navigate).not.toHaveBeenCalled()
    expect(bottomSheetRefSpy.dismiss).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalledWith(
      "Bookmark references unknown book: UNKNOWN",
    )
  })
})
