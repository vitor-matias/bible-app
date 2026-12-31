import { TestBed } from "@angular/core/testing"
import { BehaviorSubject, filter, Subject } from "rxjs"
import type { Mock } from "vitest"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { BookService } from "./book.service"
import { BookmarkService } from "./bookmark.service"
import {
  BookmarkRibbonsService,
  RIBBON_COLORS,
  RibbonMove,
  type RibbonState,
} from "./bookmark-ribbons.service"
import { NativeBookmarksService } from "./native-bookmarks.service"
import { NativeChromeService } from "./native-chrome.service"
import type {
  BookmarksSheetState,
  NativeChromeAction,
} from "./native-chrome.types"

describe("NativeBookmarksService", () => {
  let bookmarks: BehaviorSubject<Bookmark[]>
  let books: BehaviorSubject<Book[]>
  let actions: Subject<NativeChromeAction>
  let nativeChrome: {
    actions$: Subject<NativeChromeAction>
    showBookmarks: Mock
    updateBookmarks: Mock
  }
  let ribbons: SpyObj<BookmarkRibbonsService>
  let service: NativeBookmarksService

  const markedRed: Bookmark = {
    bookId: "mat",
    chapter: 5,
    color: "red",
    timestamp: 1,
  }

  beforeEach(() => {
    bookmarks = new BehaviorSubject<Bookmark[]>([markedRed])
    books = new BehaviorSubject<Book[]>([])
    actions = new Subject()
    nativeChrome = {
      actions$: actions,
      showBookmarks: vi.fn().mockName("showBookmarks").mockResolvedValue(true),
      updateBookmarks: vi.fn().mockName("updateBookmarks"),
    }
    ribbons = createSpyObj("BookmarkRibbonsService", [
      "ribbons",
      "open",
      "assign",
      "remove",
      "move",
      "restore",
      "moveTo",
    ])
    // The real move offer, over the spied move and restore.
    ribbons.moveTo.mockImplementation(
      (bookId: string, chapter: number) =>
        new RibbonMove(ribbons, bookId, chapter),
    )
    // The real colours; a bookmark labels its ribbon "Mt <chapter>".
    ribbons.ribbons.mockImplementation((list: Bookmark[]) =>
      RIBBON_COLORS.map(({ name, value, spoken }): RibbonState => {
        const bookmark = list.find((b) => b.color === value)
        return {
          name,
          value,
          spoken,
          bookmark,
          currentRef: bookmark ? `Mt ${bookmark.chapter}` : undefined,
        }
      }),
    )
    TestBed.configureTestingModule({
      providers: [
        { provide: NativeChromeService, useValue: nativeChrome },
        { provide: BookmarkRibbonsService, useValue: ribbons },
        {
          provide: BookmarkService,
          useValue: { bookmarks$: bookmarks.asObservable() },
        },
        {
          provide: BookService,
          useValue: {
            findBookById: () => ({ shortName: "Mateus" }),
            // As BookService: books$ waits for a non-empty list.
            getBooks: () => books.value,
            books$: books.pipe(filter((list) => list.length > 0)),
          },
        },
      ],
    })
    service = TestBed.inject(NativeBookmarksService)
  })

  const shown = (): BookmarksSheetState =>
    lastCall(vi.mocked(nativeChrome.showBookmarks))[0]
  const updated = (): BookmarksSheetState =>
    lastCall(vi.mocked(nativeChrome.updateBookmarks))[0]

  // «Marcadores» tapped right after turning the page: the next chapter was
  // still loading, and the sheet stayed on the one left.
  it("follows the page when it turns under the open sheet", async () => {
    service.open("mat", 5)
    await Promise.resolve()

    service.turnTo("mat", 6)
    expect(updated().currentLabel).toBe("Mateus 6")

    actions.next({ id: "bookmark-set", color: "blue" })
    expect(ribbons.assign).toHaveBeenCalledWith("blue", "mat", 6)
  })

  it("shows the new chapter when the page turns before the sheet is up", async () => {
    let present: (up: boolean) => void = () => {}
    nativeChrome.showBookmarks.mockReturnValue(
      new Promise<boolean>((resolve) => {
        present = resolve
      }),
    )
    service.open("mat", 5)
    service.turnTo("mat", 6)
    nativeChrome.updateBookmarks.mockClear()

    present(true)
    await Promise.resolve()

    expect(updated().currentLabel).toBe("Mateus 6")
  })

  it("shows every ribbon, in Portuguese, with the passage it marks", () => {
    service.open("mat", 11)

    const state = shown()
    expect(state.currentLabel).toBe("Mateus 11")
    expect(state.ribbons.length).toBe(8)
    expect(state.ribbons[0]).toEqual({
      color: "red",
      name: "Vermelho",
      label: "Mt 5",
      current: false,
    })
    expect(state.ribbons[1]).toEqual({
      color: "orange",
      name: "Laranja",
      label: null,
      current: false,
    })
  })

  // A first launch offline, or /indice with the API down: no books at all.
  it("shows the sheet at once while the books are missing", () => {
    service.open("mat", 11)
    expect(nativeChrome.showBookmarks).toHaveBeenCalledOnce()
    expect(shown().ribbons[0].label).toBe("Mt 5")
  })

  // Opened before the books loaded, the sheet kept their provisional rows.
  it("redraws the ribbons once the books load", () => {
    service.open("mat", 11)
    expect(ribbons.ribbons).toHaveBeenCalledTimes(1)

    books.next([{ id: "mat" } as Book])
    expect(ribbons.ribbons).toHaveBeenCalledTimes(2)
    expect(nativeChrome.updateBookmarks).toHaveBeenCalledOnce()
  })

  it("draws the ribbons once when the books are already loaded", () => {
    books.next([{ id: "mat" } as Book])
    service.open("mat", 11)
    expect(ribbons.ribbons).toHaveBeenCalledOnce()
    expect(nativeChrome.updateBookmarks).not.toHaveBeenCalled()
  })

  it("names a psalm as the passage button does", () => {
    TestBed.inject(BookService).findBookById = () =>
      ({ id: "psa", shortName: "Salmos" }) as Book
    service.open("psa", 96)
    expect(shown().currentLabel).toBe("Salmo 96 (95)")
  })

  it("names the introduction as the chapter", () => {
    service.open("mat", 0)
    expect(shown().currentLabel).toBe("Mateus Introdução")
  })

  // Nor the +365 plan's page: a ribbon there led nowhere.
  it("marks nothing on the +365 page", () => {
    TestBed.inject(BookService).findBookById = () =>
      ({ id: "mais365", shortName: "+365" }) as Book
    service.open("mais365", 1)
    expect(shown().canMark).toBe(false)
    actions.next({ id: "bookmark-set", color: "orange" })
    expect(ribbons.assign).not.toHaveBeenCalled()
  })

  // The sheet offered to mark "Sobre a Bíblia 1": a page with no chapters,
  // where a ribbon leads nowhere to read. Its ribbons still open.
  it("marks nothing on the About page, named as a page", () => {
    TestBed.inject(BookService).findBookById = () =>
      ({ id: "about", shortName: "Sobre a Bíblia" }) as Book
    service.open("about", 1)

    expect(shown().currentLabel).toBe("Sobre a Bíblia")
    expect(shown().canMark).toBe(false)
    expect(shown().move).toBeNull()

    actions.next({ id: "bookmark-set", color: "orange" })
    expect(ribbons.assign).not.toHaveBeenCalled()
    // Android offered "Mover para Sobre a Bíblia", which lost the place read.
    actions.next({ id: "bookmark-move", color: "red" })
    expect(ribbons.move).not.toHaveBeenCalled()
    actions.next({ id: "bookmark-open", color: "red" })
    expect(ribbons.open).toHaveBeenCalled()
  })

  it("marks the ribbon on the chapter being read", () => {
    service.open("mat", 5)
    expect(shown().ribbons[0].current).toBe(true)
  })

  it("refreshes the open sheet when the bookmarks change", () => {
    service.open("mat", 11)
    bookmarks.next([
      markedRed,
      { bookId: "mat", chapter: 11, color: "blue", timestamp: 2 },
    ])

    expect(nativeChrome.showBookmarks).toHaveBeenCalledTimes(1)
    const blue = updated().ribbons.find((r) => r.color === "blue")
    expect(blue).toEqual({
      color: "blue",
      name: "Azul",
      label: "Mt 11",
      current: true,
    })
  })

  it("opens, marks and removes through the shared ribbon rules", () => {
    service.open("mat", 11)
    actions.next({ id: "bookmark-open", color: "red" })
    actions.next({ id: "bookmark-set", color: "blue" })
    actions.next({ id: "bookmark-remove", color: "red" })

    expect(ribbons.open).toHaveBeenCalledWith(
      expect.objectContaining({ value: "red" }),
    )
    expect(ribbons.assign).toHaveBeenCalledWith("blue", "mat", 11)
    expect(ribbons.remove).toHaveBeenCalledWith(
      expect.objectContaining({ value: "red" }),
    )
  })

  it("offers to move the ribbon read on from to this chapter", () => {
    service.open("mat", 7)
    expect(shown().move).toEqual({
      color: "red",
      name: "vermelho",
      from: "Mateus 5",
      done: false,
    })
  })

  it("offers no move when the chapter carries the ribbon", () => {
    service.open("mat", 5)
    expect(shown().move).toBeNull()
  })

  it("moves the ribbon, then offers to undo the move", () => {
    ribbons.move.mockReturnValue(markedRed)
    service.open("mat", 7)
    actions.next({ id: "bookmark-move", color: "red" })
    bookmarks.next([{ ...markedRed, chapter: 7, timestamp: 2 }])

    expect(ribbons.move).toHaveBeenCalledTimes(1)

    expect(ribbons.move).toHaveBeenCalledWith(
      expect.objectContaining({ value: "red" }),
      "mat",
      7,
      expect.any(Function),
    )
    expect(updated().move).toEqual({
      color: "red",
      name: "vermelho",
      from: "Mateus 5",
      done: true,
    })

    actions.next({ id: "bookmark-undo", color: "red" })
    bookmarks.next([markedRed])

    expect(ribbons.restore).toHaveBeenCalledTimes(1)

    expect(ribbons.restore).toHaveBeenCalledWith(markedRed)
    expect(updated().move?.done).toBe(false)
  })

  it("keeps the undo when a later move does nothing", () => {
    ribbons.move.mockReturnValueOnce(markedRed).mockReturnValueOnce(undefined)
    service.open("mat", 7)
    actions.next({ id: "bookmark-move", color: "red" })
    actions.next({ id: "bookmark-move", color: "blue" })
    actions.next({ id: "bookmark-undo", color: "red" })

    expect(ribbons.restore).toHaveBeenCalledTimes(1)

    expect(ribbons.restore).toHaveBeenCalledWith(markedRed)
  })

  it("undoes the latest of two moves", () => {
    const markedBlue: Bookmark = { ...markedRed, chapter: 2, color: "blue" }
    bookmarks.next([markedRed, markedBlue])
    ribbons.move.mockReturnValueOnce(markedRed).mockReturnValueOnce(markedBlue)
    service.open("mat", 7)
    actions.next({ id: "bookmark-move", color: "red" })
    actions.next({ id: "bookmark-move", color: "blue" })
    actions.next({ id: "bookmark-undo", color: "blue" })

    expect(ribbons.restore).toHaveBeenCalledTimes(1)

    expect(ribbons.restore).toHaveBeenCalledWith(markedBlue)
  })

  it("undoes only a move made in this sheet", () => {
    service.open("mat", 7)
    actions.next({ id: "bookmark-undo", color: "red" })
    expect(ribbons.restore).not.toHaveBeenCalled()
  })

  it("stops once the sheet is closed", async () => {
    service.open("mat", 11)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "bookmarks-closed" })
    bookmarks.next([])
    actions.next({ id: "bookmark-set", color: "blue" })

    expect(nativeChrome.updateBookmarks).not.toHaveBeenCalled()
    expect(ribbons.assign).not.toHaveBeenCalled()
  })

  // Opened while the last sheet was closing: the shell presents this one
  // once that one has gone, and the last one's close came in between.
  it("keeps going through the closing sheet's bookmarks-closed", async () => {
    let answer: (presented: boolean) => void = () => {}
    nativeChrome.showBookmarks.mockReturnValue(
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    )
    service.open("mat", 11)
    actions.next({ id: "bookmarks-closed" })
    answer(true)
    await new Promise((resolve) => setTimeout(resolve))
    actions.next({ id: "bookmark-set", color: "blue" })

    expect(ribbons.assign).toHaveBeenCalledTimes(1)

    expect(ribbons.assign).toHaveBeenCalledWith("blue", "mat", 11)
  })

  // Over another sheet none comes up, and no bookmarks-closed would follow.
  it("stops when no sheet came up", async () => {
    nativeChrome.showBookmarks.mockResolvedValue(false)
    service.open("mat", 11)
    await new Promise((resolve) => setTimeout(resolve))
    bookmarks.next([])
    actions.next({ id: "bookmark-set", color: "blue" })

    expect(nativeChrome.updateBookmarks).not.toHaveBeenCalled()
    expect(ribbons.assign).not.toHaveBeenCalled()
  })

  it("follows only the latest sheet", () => {
    service.open("mat", 11)
    service.open("mat", 12)
    actions.next({ id: "bookmark-set", color: "blue" })

    expect(ribbons.assign).toHaveBeenCalledTimes(1)

    expect(ribbons.assign).toHaveBeenCalledWith("blue", "mat", 12)
  })

  const settle = () => new Promise((resolve) => setTimeout(resolve))

  // On iPad the popover stays up under a second tap on Marcadores: the shell
  // refuses the new sheet, and the one on screen lost its listener.
  it("keeps the sheet on screen when a new one is refused", async () => {
    service.open("mat", 11)
    await settle()
    nativeChrome.showBookmarks.mockResolvedValue(false)
    service.open("mat", 12)
    service.open("mat", 13)
    await settle()

    actions.next({ id: "bookmark-set", color: "blue" })
    expect(ribbons.assign).toHaveBeenCalledTimes(1)
    expect(ribbons.assign).toHaveBeenCalledWith("blue", "mat", 11)
    bookmarks.next([])
    expect(nativeChrome.updateBookmarks).toHaveBeenCalledTimes(1)
    expect(updated().currentLabel).toBe("Mateus 11")

    actions.next({ id: "bookmarks-closed" })
    bookmarks.next([markedRed])
    actions.next({ id: "bookmark-set", color: "green" })
    expect(nativeChrome.updateBookmarks).toHaveBeenCalledTimes(1)
    expect(ribbons.assign).toHaveBeenCalledTimes(1)
  })

  it("drops the last sheet once the new one is up", async () => {
    service.open("mat", 11)
    await settle()
    service.open("mat", 12)
    await settle()
    bookmarks.next([])

    expect(nativeChrome.updateBookmarks).toHaveBeenCalledTimes(1)
    expect(updated().currentLabel).toBe("Mateus 12")
  })

  // The payload the iOS and Android sheets get, pinned whole: the apps must
  // not change when the sheet's state is built elsewhere.
  describe("the payload sent to the native sheets", () => {
    const pinned = {
      names: [
        ["red", "Vermelho"],
        ["orange", "Laranja"],
        ["teal", "Petróleo"],
        ["green", "Verde"],
        ["blue", "Azul"],
        ["indigo", "Índigo"],
        ["violet", "Violeta"],
        ["grey", "Cinzento"],
      ],
    }

    it("sends every ribbon colour with its name, its passage and its place", () => {
      const marks = RIBBON_COLORS.map(
        ({ value }, i): Bookmark => ({
          bookId: "mat",
          chapter: i + 1,
          color: value,
          timestamp: i,
        }),
      )
      bookmarks.next(marks)
      service.open("mat", 3)

      expect(shown()).toEqual({
        currentLabel: "Mateus 3",
        canMark: true,
        ribbons: pinned.names.map(([color, name], i) => ({
          color,
          name,
          label: `Mt ${i + 1}`,
          current: i === 2,
        })),
        move: null,
      })
    })

    it("sends all ribbons free for an empty list", () => {
      bookmarks.next([])
      service.open("mat", 11)

      expect(shown()).toEqual({
        currentLabel: "Mateus 11",
        canMark: true,
        ribbons: pinned.names.map(([color, name]) => ({
          color,
          name,
          label: null,
          current: false,
        })),
        move: null,
      })
    })

    it("sends the book introduction under its own name", () => {
      bookmarks.next([{ ...markedRed, chapter: 0 }])
      service.open("mat", 0)

      expect(shown()).toEqual({
        currentLabel: "Mateus Introdução",
        canMark: true,
        ribbons: [
          { color: "red", name: "Vermelho", label: "Mt 0", current: true },
          ...pinned.names.slice(1).map(([color, name]) => ({
            color,
            name,
            label: null,
            current: false,
          })),
        ],
        move: null,
      })
    })

    it("sends the pastoral index and a theme under the theme's title", () => {
      TestBed.inject(BookService).findBookById = () => undefined
      bookmarks.next([{ ...markedRed, bookId: "indice", chapter: 1 }])
      service.open("indice", 1)
      expect(shown().currentLabel).toBe("Índice")
      expect(shown().canMark).toBe(true)
      expect(shown().move).toBeNull()

      service.open("indice/no-such-theme", 1)
      expect(shown().currentLabel).toBe("Índice")
    })

    it("sends the move to a chapter, then its undo, with the passages named", () => {
      ribbons.move.mockReturnValue(markedRed)
      service.open("mat", 7)
      expect(shown().move).toEqual({
        color: "red",
        name: "vermelho",
        from: "Mateus 5",
        done: false,
      })

      actions.next({ id: "bookmark-move", color: "red" })
      bookmarks.next([{ ...markedRed, chapter: 7, timestamp: 2 }])
      expect(updated()).toEqual({
        currentLabel: "Mateus 7",
        canMark: true,
        ribbons: [
          { color: "red", name: "Vermelho", label: "Mt 7", current: true },
          ...pinned.names.slice(1).map(([color, name]) => ({
            color,
            name,
            label: null,
            current: false,
          })),
        ],
        move: { color: "red", name: "vermelho", from: "Mateus 5", done: true },
      })

      actions.next({ id: "bookmark-undo", color: "red" })
      bookmarks.next([markedRed])
      expect(updated().move).toEqual({
        color: "red",
        name: "vermelho",
        from: "Mateus 5",
        done: false,
      })
    })

    it("sends the About page as a page that cannot be marked", () => {
      TestBed.inject(BookService).findBookById = () =>
        ({ id: "about", shortName: "Sobre a Bíblia" }) as Book
      service.open("about", 1)
      expect(shown()).toMatchObject({
        currentLabel: "Sobre a Bíblia",
        canMark: false,
        move: null,
      })
    })
  })
})
