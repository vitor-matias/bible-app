import { Location, LocationStrategy, PlatformLocation } from "@angular/common"
import {
  MockPlatformLocation,
  provideLocationMocks,
} from "@angular/common/testing"
import { ApplicationRef, Component } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { MATERIAL_ANIMATIONS } from "@angular/material/core"
import { MatDialog } from "@angular/material/dialog"
import {
  MatSnackBar,
  type MatSnackBarDismiss,
  type MatSnackBarRef,
} from "@angular/material/snack-bar"
import { NavigationCancel, provideRouter, Router } from "@angular/router"
import { EMPTY, of, Subject, take } from "rxjs"
import type { Mock } from "vitest"
import { TwoActionSnackComponent } from "../components/two-action-snackbar/two-action-snackbar.component"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { BookService } from "./book.service"
import { DepthLocationStrategy } from "./depth-location-strategy"
import { NativeChromeService } from "./native-chrome.service"
import { OfflineDataService } from "./offline-data.service"
import { CHAPTER_STEP, ToastService, UNDO_MS } from "./toast.service"

@Component({ template: "" })
class PassagePage {}

import { SplashService } from "./splash.service"

describe("ToastService", () => {
  let snackBar: SpyObj<MatSnackBar>
  let snackRef: SpyObj<MatSnackBarRef<TwoActionSnackComponent>>
  let snackClosed: Subject<MatSnackBarDismiss>
  let nativeChrome: {
    enabled: boolean
    toast: Mock
    afterNotes: Mock
  }
  /** What takes the glass toast down (NativeChromeService.toast). */
  let hideToast: Mock

  function create(native: boolean, appHistory = false): ToastService {
    snackClosed = new Subject()
    snackRef = createSpyObj("MatSnackBarRef", ["dismiss", "afterDismissed"])
    snackRef.afterDismissed.mockReturnValue(snackClosed)
    snackBar = createSpyObj("MatSnackBar", ["open", "openFromComponent"])
    snackBar.openFromComponent.mockReturnValue(snackRef)
    hideToast = vi.fn().mockName("hideToast")
    nativeChrome = {
      enabled: native,
      toast: vi.fn().mockName("toast").mockReturnValue(hideToast),
      afterNotes: vi.fn(() => of(null)),
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: MatSnackBar, useValue: snackBar },
        { provide: NativeChromeService, useValue: nativeChrome },
        provideRouter([
          { path: ":book/:chapter", component: PassagePage },
          { path: "**", component: PassagePage },
        ]),
        // History to step back through: the app's own, which counts the
        // entries, over a browser's.
        appHistory
          ? [
              { provide: PlatformLocation, useClass: MockPlatformLocation },
              { provide: LocationStrategy, useClass: DepthLocationStrategy },
            ]
          : provideLocationMocks(),
        {
          provide: BookService,
          useValue: {
            findBook: (id: string) =>
              (id === "psa"
                ? { id: "psa", shortName: "Salmos" }
                : ["is", "isaias"].includes(id)
                  ? { id: "isa", shortName: "Isaías" }
                  : { id: "gen", shortName: "Gn" }) as Book,
            findUrlBook: (name: string) =>
              ({
                id: ["is", "isaias"].includes(name) ? "isa" : "gen",
              }) as Book,
            getUrlAbrv: () => "gn",
            parseChapterUrlSegment:
              BookService.prototype.parseChapterUrlSegment,
          },
        },
      ],
    })
    return TestBed.inject(ToastService)
  }

  it("holds a message until the installed website's splash has gone", () => {
    const toast = create(false)
    const splash = TestBed.inject(SplashService)
    let gone = () => {}
    vi.spyOn(splash, "whenGone").mockImplementation((action) => {
      gone = action
    })
    vi.spyOn(splash, "showing", "get").mockReturnValue(true)
    toast.show("Copiado")
    expect(snackBar.open).not.toHaveBeenCalled()
    // For what waits for a free screen.
    expect(toast.showing).toBe(true)

    gone()
    expect(snackBar.open).toHaveBeenCalledOnce()
  })

  describe("a passage's toast put up under the splash", () => {
    const next = {
      label: "1 Jo 2,3",
      book: { id: "gen" },
      chapter: 2,
      commands: ["/", "gen", 2],
      extras: {},
    }
    let toast: ToastService
    let splash: SplashService

    beforeEach(() => {
      toast = create(false)
      snackBar.open.mockReturnValue({
        onAction: () => EMPTY,
        afterDismissed: () => EMPTY,
        dismiss: vi.fn(),
      } as never)
      splash = TestBed.inject(SplashService)
      splash.shown()
    })

    it("waits for it to go", () => {
      toast.showNext({ book: { id: "gen" }, chapter: 1 }, [next])
      expect(snackBar.open).not.toHaveBeenCalled()

      splash.gone()
      expect(snackBar.open).toHaveBeenCalledExactlyOnceWith(
        "A seguir: 1 Jo 2,3",
        "Abrir",
        { duration: UNDO_MS },
      )
    })

    // The arrow keys turn chapters under the splash.
    it("is dropped once the reader has left the chapter", async () => {
      toast.showContinuation(
        { id: "gen", shortName: "Gn", chapterCount: 50 },
        1,
        "1-2,6",
      )
      await TestBed.inject(Router).navigateByUrl("/gen/3")

      splash.gone()
      expect(snackBar.open).not.toHaveBeenCalled()
    })
  })

  it("opens a snackbar on the web, with Fechar for 3 s by default", () => {
    create(false).show("Copiado")
    expect(snackBar.open).toHaveBeenCalledWith("Copiado", "Fechar", {
      duration: 3000,
    })
    expect(nativeChrome.toast).not.toHaveBeenCalled()
  })

  it("keeps the caller's button and duration on the web", () => {
    create(false).show("Erro", { action: "OK", duration: 4000 })
    expect(snackBar.open).toHaveBeenCalledWith("Erro", "OK", {
      duration: 4000,
    })
  })

  // Where a +365 day went on to, for a reader gone elsewhere.
  describe("somewhere to open", () => {
    it("is the snackbar's button on the web", () => {
      const actions = new Subject<void>()
      const service = create(false)
      snackBar.open.mockReturnValue({ onAction: () => actions } as never)
      const open = vi.fn()
      service.showOpen("+365 · Agora: Salmo 19", "Abrir", open)
      expect(snackBar.open).toHaveBeenCalledWith(
        "+365 · Agora: Salmo 19",
        "Abrir",
        { duration: 8000 },
      )
      actions.next()
      expect(open).toHaveBeenCalled()
    })

    it("replaces a button toast, which no longer counts as showing", () => {
      vi.useFakeTimers()
      const service = create(true)
      service.show("Continua em Lucas 16", {
        action: "Abrir",
        onAction: vi.fn(),
      })
      expect(service.showing).toBe(true)
      service.showOpen("+365 · Agora: Salmo 19", "Abrir", vi.fn())
      expect(service.showing).toBe(false)
    })

    it("says and shows in the apps what the caller names", () => {
      const native = { message: "Toque para partilhar.", symbol: "share" }
      const open = vi.fn()
      create(true).showOpen("Não partilhado.", "Partilhar", open, native)
      expect(nativeChrome.toast).toHaveBeenCalledWith(native.message, {
        symbol: "share",
        onTap: open,
      })
    })

    it("is the glass toast's tap in the apps, gone after 8 s", async () => {
      vi.useFakeTimers()
      const open = vi.fn()
      create(true).showOpen("+365 · Agora: Salmo 19", "Abrir", open)
      await vi.advanceTimersByTimeAsync(8000)
      expect(hideToast).toHaveBeenCalled()
      expect(nativeChrome.toast).toHaveBeenCalledWith(
        "+365 · Agora: Salmo 19",
        {
          symbol: "headphones",
          onTap: open,
        },
      )
    })
  })

  it("holds what waits for no way back until the way back is gone", async () => {
    const service = create(false)
    const action = vi.fn()
    service.afterWayBack(action)
    expect(action).toHaveBeenCalledTimes(1)

    service.showReturnToPlan()
    service.afterWayBack(action)
    expect(action).toHaveBeenCalledTimes(1)

    service.dismissReturnToPlan()
    await Promise.resolve()
    expect(action).toHaveBeenCalledTimes(2)
  })

  it("runs the caller's action when its button is pressed", () => {
    const action = new Subject<void>()
    const toast = create(false)
    snackBar.open.mockReturnValue({ onAction: () => action } as never)
    const onAction = vi.fn()
    toast.show("Veja", { action: "Ver", onAction })
    expect(onAction).not.toHaveBeenCalled()
    action.next()
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  // «Continua em Lucas 16,1-2» said it in the apps with no way to open it.
  it("is a button for the caller's action in the apps, for as long", async () => {
    vi.useFakeTimers()
    const hide = vi.fn()
    const onAction = vi.fn()
    const service = create(true)
    nativeChrome.toast.mockReturnValue(hide)
    service.show("Continua", { action: "Abrir", duration: 5000, onAction })

    expect(nativeChrome.toast).toHaveBeenCalledExactlyOnceWith("Continua", {
      symbol: "arrow.forward",
      onClose: expect.any(Function),
      onTap: expect.any(Function),
    })
    await vi.advanceTimersByTimeAsync(4999)
    expect(hide).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  // «/lc/15?verseStart=11&verses=11-15,20» went on «em Lucas 16».
  it("goes on nowhere for a range ending in its own chapter", () => {
    const service = create(false)
    Object.assign(snackRef, { onAction: () => new Subject() })
    snackBar.open.mockReturnValue(snackRef as never)
    const book = { id: "luk", shortName: "Lucas", chapterCount: 24 }

    service.showContinuation(book, 15, "11-15,20")
    service.showContinuation(book, 15, "11-14,20")
    expect(snackBar.open).not.toHaveBeenCalled()

    service.showContinuation(book, 13, "11-14,20")
    expect(snackBar.open).toHaveBeenCalledOnce()
  })

  it.each([false, true])(
    "takes the apps' «Continua em» down with its chapter (another toast since: %s)",
    async (replaced) => {
      const service = create(true)
      const router = TestBed.inject(Router)
      await router.navigateByUrl("/is/8")
      service.showContinuation(
        { id: "isa", shortName: "Isaías", chapterCount: 66 },
        8,
        "23-9,6",
      )
      if (replaced) service.show("Outro", { onAction: vi.fn() })

      await router.navigateByUrl("/joao/3")

      // The toast that took its place stays, and keeps its own time.
      expect(hideToast).toHaveBeenCalledTimes(replaced ? 0 : 1)
      expect(service.showing).toBe(replaced)
    },
  )

  it("counts the apps' button toast as showing, while it is up", async () => {
    vi.useFakeTimers()
    const service = create(true)

    service.show("Continua", { onAction: vi.fn(), duration: 1000 })
    expect(service.showing).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.showing).toBe(false)
  })

  it("no longer counts it once replaced or tapped", () => {
    vi.useFakeTimers()
    const service = create(true)
    const action = vi.fn()

    service.show("Continua", { onAction: action })
    service.show("Copiado")
    expect(service.showing).toBe(false)

    service.show("Continua", { onAction: action })
    lastCall(vi.mocked(nativeChrome.toast))[1].onTap()
    expect(service.showing).toBe(false)
    expect(action).toHaveBeenCalled()
  })

  it("takes «Continua em» down with its chapter, not with its address", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    Object.assign(snackRef, { onAction: () => new Subject() })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/is/8")

    service.showContinuation(
      { id: "isa", shortName: "Isaías", chapterCount: 66 },
      8,
      "23-9,6",
    )
    await router.navigateByUrl("/isaias/8?highlight=false")
    expect(snackRef.dismiss).not.toHaveBeenCalled()

    await router.navigateByUrl("/joao/3")
    expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
  })

  it("ends a range at the chapter's real last verse", async () => {
    const service = create(false)
    Object.assign(snackRef, { onAction: () => new Subject() })
    snackBar.open.mockReturnValue(snackRef as never)
    vi.spyOn(
      TestBed.inject(OfflineDataService),
      "getCachedChapterAsync",
    ).mockResolvedValue({ verses: [{ number: 1 }, { number: 20 }] } as Chapter)

    service.showContinuation(
      { id: "isa", shortName: "Isaías", chapterCount: 66 },
      8,
      "23-9,60",
    )
    await vi.waitFor(() => expect(snackBar.open).toHaveBeenCalledTimes(2))
    expect(snackBar.open.mock.calls[1][0]).toBe("Continua em Isaías 9,1-20")
  })

  it("offers a typed list's passages one after the other", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/is/8")
    const passage = (chapter: number) => ({
      label: `Isaías ${chapter}`,
      book: { id: "isa" as const },
      chapter,
      commands: ["/", "is", chapter],
      extras: {},
    })

    service.showNext(passage(8), [passage(9), passage(10)])
    expect(snackBar.open).toHaveBeenLastCalledWith(
      "A seguir: Isaías 9",
      "Abrir",
      expect.anything(),
    )
    action.next()
    await vi.waitFor(() =>
      expect(snackBar.open.mock.lastCall?.[0]).toBe("A seguir: Isaías 10"),
    )
    expect(router.url).toBe("/is/9")

    // Read elsewhere, the list is no longer what the reader is at.
    snackRef.dismiss.mockClear()
    await router.navigateByUrl("/genesis/1")
    expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
    service.showNext(passage(8), [])
    expect(snackBar.open).toHaveBeenCalledTimes(2)
  })

  it("passes over a listed verse the chapter lacks, saying so", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/is/8")
    const passage = (chapter: number) => ({
      label: `Isaías ${chapter}`,
      book: { id: "isa" as const },
      chapter,
      commands: ["/", "is", chapter],
      extras: {},
    })

    service.showNext(passage(8), [
      { ...passage(9), exists: async () => false },
      passage(10),
    ])
    action.next()

    await vi.waitFor(() =>
      expect(snackBar.open.mock.calls.map(([said]) => said)).toEqual([
        "A seguir: Isaías 9",
        "A seguir: Isaías 10",
        "«Isaías 9» não existe.",
      ]),
    )
    expect(router.url).toBe("/is/8")
  })

  it("stays where the reader went while a listed verse was checked", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/is/8")
    let answer: (exists: boolean) => void = () => {}
    const exists = () =>
      new Promise<boolean>((resolve) => {
        answer = resolve
      })
    service.showNext({ book: { id: "isa" }, chapter: 8 }, [
      {
        label: "Isaías 9",
        book: { id: "isa" },
        chapter: 9,
        commands: ["/", "is", 9],
        extras: {},
        exists,
      },
    ])
    action.next()

    await router.navigateByUrl("/genesis/1")
    answer(true)
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(router.url).toBe("/genesis/1")
  })

  it("does not pull back a reader who opened another verse meanwhile", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/is/8")
    let answer: (exists: boolean) => void = () => {}
    service.showNext({ book: { id: "isa" }, chapter: 8 }, [
      {
        label: "Isaías 9",
        book: { id: "isa" },
        chapter: 9,
        commands: ["/", "is", 9],
        extras: {},
        exists: () =>
          new Promise<boolean>((resolve) => {
            answer = resolve
          }),
      },
    ])
    action.next()

    await router.navigateByUrl("/is/8?verseStart=3")
    answer(true)
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(router.url).toBe("/is/8?verseStart=3")
  })

  it("says where the last listed passage's range goes on", async () => {
    const service = create(false)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    vi.spyOn(
      TestBed.inject(OfflineDataService),
      "getCachedChapterAsync",
    ).mockResolvedValue(undefined)

    service.showNext({ book: { id: "isa" }, chapter: 1 }, [
      {
        label: "Isaías 8,23-9,6",
        book: { id: "isa" },
        chapter: 8,
        commands: ["/", "is", 8],
        extras: {},
        range: {
          book: { id: "isa", shortName: "Isaías", chapterCount: 66 },
          verses: "23-9,6",
        },
      },
    ])
    action.next()

    await vi.waitFor(() =>
      expect(snackBar.open.mock.lastCall?.[0]).toBe("Continua em Isaías 9,1-6"),
    )
  })

  // «Sl 22» is asked about: the liturgy's 22 is 23 here.
  it("goes on with a typed list once either of a psalm's numbers is read", async () => {
    const service = create(false)
    const router = TestBed.inject(Router)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action.pipe(take(1)) })
    snackBar.open.mockReturnValue(snackRef as never)
    await router.navigateByUrl("/jo/3")
    const passage = (chapter: number) => ({
      label: `Isaías ${chapter}`,
      book: { id: "isa" as const },
      chapter,
      commands: ["/", "is", chapter],
      extras: {},
    })
    service.showNext({ book: { id: "jhn" }, chapter: 3 }, [
      { ...passage(8), otherChapter: 9, commands: ["/search"] },
      passage(10),
    ])

    action.next()
    await vi.waitFor(() => expect(router.url).toBe("/search"))
    expect(snackBar.open).toHaveBeenCalledTimes(1)

    await router.navigateByUrl("/is/9")
    expect(snackBar.open.mock.lastCall?.[0]).toBe("A seguir: Isaías 10")
  })

  // Read on a cold start, the chapter arrives after «Abrir».
  it("doesn't say «Continua em» again once it was used", async () => {
    const service = create(false)
    const action = new Subject<void>()
    Object.assign(snackRef, { onAction: () => action })
    snackBar.open.mockReturnValue(snackRef as never)
    let read: (chapter: Chapter) => void = () => {}
    vi.spyOn(
      TestBed.inject(OfflineDataService),
      "getCachedChapterAsync",
    ).mockReturnValue(
      new Promise((resolve) => {
        read = resolve
      }),
    )

    service.showContinuation(
      { id: "isa", shortName: "Isaías", chapterCount: 66 },
      8,
      "23-9,60",
    )
    action.next()
    read({ verses: [{ number: 20 }] } as Chapter)
    await new Promise((resolve) => setTimeout(resolve))

    expect(snackBar.open).toHaveBeenCalledTimes(1)
  })

  // The ✕ of the apps' toast was not heard, and a short toast brought it back.
  for (const [name, put, label] of [
    [
      "the way back",
      (s: ToastService) => s.showReturnToIndex("fe"),
      "Voltar para o Índice",
    ],
    [
      "«Continua em»",
      (s: ToastService) =>
        s.showContinuation(
          { id: "isa", shortName: "Isaías", chapterCount: 66 },
          8,
          "23-9,6",
        ),
      "Continua em Isaías 9,1-6",
    ],
  ] as const) {
    it(`leaves ${name} closed with ✕ in the apps closed`, async () => {
      vi.useFakeTimers()
      const service = create(true)
      put(service)

      lastCall(vi.mocked(nativeChrome.toast))[1].onClose()
      service.show("Copiado")
      await vi.advanceTimersByTimeAsync(UNDO_MS)

      expect(
        nativeChrome.toast.mock.calls.filter(([message]) => message === label),
      ).toHaveLength(1)
    })
  }

  it("brings the way back only once the notes sheet closed", async () => {
    vi.useFakeTimers()
    const service = create(true)
    const closed = new Subject<void>()
    nativeChrome.afterNotes.mockReturnValue(closed)
    service.showReturnToIndex("fe")

    service.show("Copiado")
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    expect(nativeChrome.toast).toHaveBeenCalledTimes(2)
    closed.next()

    expect(nativeChrome.toast).toHaveBeenCalledTimes(3)
  })

  // «Desfazer» closed or used after a second still hid the way back for ten.
  for (const way of ["onTap", "onClose", "hidden"] as const) {
    it(`brings the way back as soon as the apps' Desfazer goes (${way})`, () => {
      const service = create(true)
      service.showReturnToIndex("fe")
      const hide = service.showUndo("Nota apagada", "Desfazer", () => {})
      expect(nativeChrome.toast).toHaveBeenCalledTimes(2)

      if (way === "hidden") hide()
      else lastCall(nativeChrome.toast)[1]?.[way]?.()

      expect(nativeChrome.toast).toHaveBeenCalledTimes(3)
      expect(lastCall(nativeChrome.toast)[0]).toBe("Voltar para o Índice")
    })
  }

  it("corrects «Continua em» under a short toast, without replacing that", async () => {
    const service = create(false)
    const gone = new Subject<void>()
    snackBar.open.mockReturnValue({
      onAction: () => new Subject<void>(),
      afterDismissed: () => gone,
      dismiss: vi.fn(),
    } as unknown as ReturnType<MatSnackBar["open"]>)
    let read: (chapter: Chapter) => void = () => {}
    vi.spyOn(
      TestBed.inject(OfflineDataService),
      "getCachedChapterAsync",
    ).mockReturnValue(
      new Promise((resolve) => {
        read = resolve
      }),
    )
    service.showContinuation(
      { id: "isa", shortName: "Isaías", chapterCount: 66 },
      8,
      "23-9,60",
    )

    service.show("Copiado")
    read({ verses: [{ number: 20 }] } as Chapter)
    await new Promise((resolve) => setTimeout(resolve))
    expect(snackBar.open).toHaveBeenCalledTimes(2)
    gone.next()

    expect(lastCall(snackBar.open)[0]).toBe("Continua em Isaías 9,1-20")
  })

  // «Copiado» took «Voltar para …» away for good.
  describe("a short toast over the way back", () => {
    const setUp = async (native: boolean) => {
      const service = create(native)
      const router = TestBed.inject(Router)
      const gone = new Subject<void>()
      const dismiss = vi.fn()
      snackBar.open.mockReturnValue({
        onAction: () => new Subject<void>(),
        afterDismissed: () => gone,
        dismiss: vi.fn(),
      } as unknown as ReturnType<MatSnackBar["open"]>)
      snackBar.openFromComponent.mockReturnValue({
        afterDismissed: () => new Subject<void>(),
        dismiss,
      } as unknown as ReturnType<MatSnackBar["openFromComponent"]>)
      await router.navigateByUrl("/is/8")
      return { service, router, gone, dismiss }
    }

    it("brings it back once it is gone", async () => {
      const { service, gone } = await setUp(false)
      service.showReturnToIndex("fe")

      service.show("Copiado")
      expect(snackBar.openFromComponent).toHaveBeenCalledTimes(1)
      gone.next()

      expect(snackBar.openFromComponent).toHaveBeenCalledTimes(2)
    })

    it("doesn't, once the reader has moved on meanwhile", async () => {
      const { service, router, gone, dismiss } = await setUp(false)
      service.showReturnToIndex("fe")
      // The reference's own page.
      await router.navigateByUrl("/joao/3")

      service.show("Copiado")
      await router.navigateByUrl("/search")
      gone.next()

      expect(snackBar.openFromComponent).toHaveBeenCalledTimes(1)
      // Covered, there was nothing of it to take down.
      expect(dismiss).not.toHaveBeenCalled()
    })

    it("brings it back in the apps after the short toast's time", async () => {
      vi.useFakeTimers()
      const service = create(true)
      const native = TestBed.inject(NativeChromeService)
      const shown = () =>
        vi
          .mocked(native.toast)
          .mock.calls.filter(([message]) => message === "Voltar para o Índice")
          .length
      service.showReturnToIndex("fe")

      service.show("Copiado")
      // iOS keeps a long one up for 5 s.
      await vi.advanceTimersByTimeAsync(4999)
      expect(shown()).toBe(1)
      await vi.advanceTimersByTimeAsync(1)

      expect(shown()).toBe(2)
    })
  })

  describe("over a sheet opened after it", () => {
    function popover(child: string, inner?: string): HTMLElement {
      const element = document.createElement("div")
      element.popover = "manual"
      element.style.cssText =
        "position: fixed; inset: 0; margin: 0; width: 100vw; height: 100vh"
      const container = document.createElement(child)
      if (inner) container.append(document.createElement(inner))
      element.append(container)
      document.body.append(element)
      element.showPopover()
      return element
    }

    const onTop = () => document.elementFromPoint(100, 100)

    it("goes back on top, for real", () => {
      const service = create(false)
      const toast = popover("mat-snack-bar-container", "app-two-action-snack")
      const sheet = popover("mat-bottom-sheet-container")
      expect(onTop()).toBe(sheet)

      service.bringToFront()

      expect(onTop()).toBe(toast)
      toast.remove()
      sheet.remove()
    })

    it("leaves an undo or a message under the sheet", () => {
      const service = create(false)
      const toast = popover("mat-snack-bar-container")
      const sheet = popover("mat-bottom-sheet-container")

      service.bringToFront()

      expect(onTop()).toBe(sheet)
      toast.remove()
      sheet.remove()
    })

    it("does nothing without a toast showing", () => {
      expect(() => create(false).bringToFront()).not.toThrow()
    })
  })

  describe("the way back to the index", () => {
    it("reopens the theme from a snackbar", () => {
      const service = create(false)
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)

      service.showReturnToIndex("amor")

      const data = snackBar.openFromComponent.mock.lastCall?.[1]?.data as {
        message: string
        returnUrl: () => void
      }
      expect(data.message).toBe("Voltar para o Índice")
      data.returnUrl()
      expect(navigate).toHaveBeenCalledWith(["/indice", "amor"], {
        info: "return-to-index",
      })

      // The website's filter, lost as the entry was replaced.
      service.showReturnToIndex("amor", "paz")
      const again = snackBar.openFromComponent.mock.lastCall?.[1]?.data
      ;(again as typeof data).returnUrl()
      expect(navigate).toHaveBeenLastCalledWith(["/indice", "amor"], {
        info: "return-to-index",
        state: { indexFilter: "paz" },
      })
    })

    it("is a button on the glass toast in the native apps", () => {
      const service = create(true)

      service.showReturnToIndex("amor")

      expect(nativeChrome.toast).toHaveBeenCalledWith(
        "Voltar para o Índice",
        expect.objectContaining({ returnToPage: true }),
      )
    })
  })

  // The iPhone has no Back in the reader: a result was a one-way street.
  it("offers the way back to a search", () => {
    const service = create(true)
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)

    service.showReturnToSearch("bom pastor")

    const [message, options] = nativeChrome.toast.mock.lastCall ?? []
    expect(message).toBe("Voltar à pesquisa")
    options.onTap()
    expect(navigate).toHaveBeenCalledWith(["/search"], {
      queryParams: { q: "bom pastor" },
      info: "return-to-search",
    })
  })

  // «Sem cor» takes a highlight away in one tap: Desfazer brings it back.
  describe("an undo", () => {
    it("is the snackbar's action on the web, for a while", () => {
      const service = create(false)
      const action = new Subject<void>()
      snackBar.open.mockReturnValue({
        onAction: () => action,
      } as unknown as ReturnType<MatSnackBar["open"]>)
      const undo = vi.fn()
      service.showUndo("Sublinhado tirado de Gn 1,3", "Desfazer: …", undo)

      expect(snackBar.open).toHaveBeenCalledWith(
        "Sublinhado tirado de Gn 1,3",
        "Desfazer",
        { duration: UNDO_MS },
      )
      action.next()
      expect(undo).toHaveBeenCalled()
    })

    it("is the glass toast as a button in the apps, taken down in a while", async () => {
      vi.useFakeTimers()
      const service = create(true)
      const undo = vi.fn()
      service.showUndo(
        "Sublinhado tirado",
        "Desfazer: o sublinhado volta a Gn 1,3",
        undo,
      )

      expect(nativeChrome.toast).toHaveBeenCalledWith(
        "Desfazer: o sublinhado volta a Gn 1,3",
        {
          symbol: "arrow.uturn.backward",
          undone: "Sublinhado tirado",
          onTap: expect.any(Function),
          onClose: expect.any(Function),
        },
      )
      lastCall(nativeChrome.toast)[1]?.onTap?.()
      expect(undo).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      expect(hideToast).toHaveBeenCalled()
    })
  })

  it("shows the native glass toast in the iOS app", () => {
    const toast = create(true)
    toast.show("Copiado")
    toast.show("Erro", { action: "OK" })

    expect(nativeChrome.toast).toHaveBeenCalledWith("Copiado")
    // The web's button label doesn't make a native one.
    expect(nativeChrome.toast).toHaveBeenCalledWith("Erro")
    expect(snackBar.open).not.toHaveBeenCalled()
  })

  it("offers the way back to the reading plan", () => {
    const service = create(false)
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    service.showReturnToPlan()
    const data = snackBar.openFromComponent.mock.lastCall?.[1]?.data as {
      message: string
      returnUrl: () => void
    }
    expect(data.message).toBe("Voltar ao plano de leitura")
    data.returnUrl()
    expect(navigate).toHaveBeenCalledWith(["/mais365"], {})
  })

  // The day picked lives in the address alone: a bare one showed today's.
  it("goes back to the plan on the day the reading was picked from", () => {
    const service = create(false)
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigate")
      .mockResolvedValue(true)
    service.showReturnToPlan(0)
    const data = snackBar.openFromComponent.mock.lastCall?.[1]?.data as {
      returnUrl: () => void
    }
    data.returnUrl()
    expect(navigate).toHaveBeenCalledWith(["/mais365"], {
      queryParams: { dia: 0 },
    })
  })

  // Its day ended or let go: the way back to the plan leads nowhere.
  it("takes down the way back to the plan, and only that one", () => {
    const service = create(false)
    const dismiss = vi.fn()
    snackBar.openFromComponent.mockReturnValue({
      dismiss,
      afterDismissed: () => new Subject<void>(),
    } as never)
    service.showReturnToPlan()
    expect(service.wayBackShowing).toBe(true)
    service.dismissReturnToPlan()
    expect(dismiss).toHaveBeenCalledTimes(1)
    // Review: gone, it no longer holds back the +365 offer.
    expect(service.wayBackShowing).toBe(false)
    // Another way back since: left alone.
    service.showReturnToPlan()
    service.showReturnToIndex("amor")
    service.dismissReturnToPlan()
    expect(dismiss).toHaveBeenCalledTimes(1)
  })

  // Owner: it stayed for good, over the text or the copyright.
  it("takes down the way back to the plan after 15 s", async () => {
    vi.useFakeTimers()
    const service = create(false)
    const dismiss = vi.fn()
    snackBar.openFromComponent.mockReturnValue({
      dismiss,
      afterDismissed: () => new Subject<void>(),
    } as never)
    service.showReturnToPlan()
    await vi.advanceTimersByTimeAsync(14_000)
    expect(dismiss).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(dismiss).toHaveBeenCalledTimes(1)
  })

  describe("showReturn", () => {
    const returnSnack = () =>
      lastCall(vi.mocked(snackBar.openFromComponent))[1]?.data as {
        message: string
        returnUrl: () => void
      }

    it("offers the way back to the verse in a snackbar", () => {
      const toast = create(false)
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)

      toast.showReturn({ bookId: "gen", chapterNumber: 3, number: 5 })

      expect(snackBar.openFromComponent).toHaveBeenCalledTimes(1)

      expect(snackBar.openFromComponent).toHaveBeenCalledWith(
        TwoActionSnackComponent,
        expect.anything(),
      )
      expect(returnSnack().message).toBe("Voltar para Gn 3,5")
      returnSnack().returnUrl()
      expect(navigate).toHaveBeenCalledWith(["gn", 3], {
        queryParams: { verseStart: 5, highlight: false },
      })
    })

    it("goes back by the verse's printed number, not the one it is stored under", () => {
      const toast = create(false)
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)
      // The chapter's first verse, stored after seventeen of an addition's.
      toast.showReturn({
        bookId: "gen",
        chapterNumber: 1,
        number: 18,
        numberLabel: "1",
      })
      expect(returnSnack().message).toBe("Voltar para Gn 1,1")
      returnSnack().returnUrl()
      expect(navigate).toHaveBeenCalledWith(["gn", 1], {
        queryParams: { verseStart: 1, highlight: false },
      })
    })

    it("names an addition's verse by its letter in the link", () => {
      const toast = create(false)
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)
      toast.showReturn({
        bookId: "gen",
        chapterNumber: 1,
        number: 3,
        numberLabel: "3",
        supplement: true,
      })
      // As printed: no letter.
      expect(returnSnack().message).toBe("Voltar para Gn 1,3")
      returnSnack().returnUrl()
      expect(navigate).toHaveBeenCalledWith(["gn", 1], {
        queryParams: { verseStart: "A3", highlight: false },
      })
    })

    it("names a psalm as the title does, with its liturgical number", () => {
      create(false).showReturn({ bookId: "psa", chapterNumber: 23, number: 1 })
      expect(returnSnack().message).toBe("Voltar para Salmo 23 (22),1")
    })

    // Est 1 opens with addition A (stored 1-17) ahead of its own verse 1, so a
    // plain 1 would skip the addition; and with no verse named, a way back
    // within the chapter would not scroll at all.
    it.each([
      ["gen", 1, 1],
      ["est", 1, "A1"],
      ["sir", 1, "P1"],
      ["est", 3, 1],
    ])(
      "goes back to the first verse of %s %i from before it",
      (bookId, chapterNumber, verseStart) => {
        const toast = create(false)
        const navigate = vi
          .spyOn(TestBed.inject(Router), "navigate")
          .mockResolvedValue(true)
        toast.showReturn({ bookId, chapterNumber, number: 0 })
        expect(returnSnack().message).toBe(`Voltar para Gn ${chapterNumber},1`)
        returnSnack().returnUrl()
        expect(navigate).toHaveBeenCalledWith(["gn", chapterNumber], {
          queryParams: { verseStart, highlight: false },
        })
      },
    )

    it("offers the way back as a glass toast that is a button in the iOS app", () => {
      const toast = create(true)
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigate")
        .mockResolvedValue(true)

      toast.showReturn({ bookId: "gen", chapterNumber: 3, number: 5 })

      expect(snackBar.openFromComponent).not.toHaveBeenCalled()
      expect(nativeChrome.toast).toHaveBeenCalledTimes(1)
      expect(nativeChrome.toast).toHaveBeenCalledWith("Voltar para Gn 3,5", {
        symbol: "arrow.uturn.backward",
        onTap: expect.any(Function),
        // Android takes the way back down once the reader reads on.
        returnToPage: true,
        onReadOn: expect.any(Function),
        onClose: expect.any(Function),
      })
      lastCall(vi.mocked(nativeChrome.toast))[1].onTap()
      expect(navigate).toHaveBeenCalledWith(["gn", 3], {
        queryParams: { verseStart: 5, highlight: false },
      })
    })

    describe("once the reader has gone back by another route", () => {
      let toast: ToastService
      let router: Router

      /** Lets the router finish, a popstate's navigation too. */
      async function settle(): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve))
        await TestBed.inject(ApplicationRef).whenStable()
      }

      /** As bootstrapping does: the router then follows history's steps. */
      function start(native: boolean): void {
        toast = create(native)
        router = TestBed.inject(Router)
        router.initialNavigation()
      }

      /** Gn 1,1's heading reference "Jo 1,1-3", followed. */
      async function followReference(native: boolean): Promise<void> {
        start(native)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/jo/1?verseStart=1&verseEnd=3")
      }

      async function back(): Promise<void> {
        TestBed.inject(Location).back()
        await settle()
      }

      // Owner: «Voltar» went back one jump only (Mt 3 → Mc 1 → Is 40).
      it("goes back reference by reference, along the trail", async () => {
        start(true)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/gn/2")
        toast.showReturn({ bookId: "gen", chapterNumber: 2, number: 1 })
        await router.navigateByUrl("/gn/3")
        const toasts = vi.mocked(nativeChrome.toast)
        expect(lastCall(toasts)[0]).toBe("Voltar para Gn 2,1")

        lastCall(toasts)[1].onTap()
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(router.url.split("?")[0]).toBe("/gn/2")
        expect(lastCall(toasts)[0]).toBe("Voltar para Gn 1,1")

        lastCall(toasts)[1].onTap()
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(router.url.split("?")[0]).toBe("/gn/1")
      })

      // Review: a step back that never landed (cancelled) left the wait
      // open, so a later way away no longer cleared the way back showing.
      it("ends the wait for a step back that was cancelled", async () => {
        start(true)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/gn/2")
        toast.showReturn({ bookId: "gen", chapterNumber: 2, number: 1 })
        await router.navigateByUrl("/gn/3")
        const toasts = vi.mocked(nativeChrome.toast)
        // The step goes nowhere: the router reports it cancelled instead.
        vi.spyOn(TestBed.inject(Location), "historyGo").mockImplementation(
          () => {},
        )
        const navigate = vi.spyOn(router, "navigate").mockResolvedValue(false)
        const byUrl = vi.spyOn(router, "navigateByUrl").mockResolvedValue(false)
        lastCall(toasts)[1].onTap()
        ;(router.events as Subject<unknown>).next(
          new NavigationCancel(1, "/gn/2", "guard"),
        )
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(toast.wayBackShowing).toBe(false)

        navigate.mockRestore()
        byUrl.mockRestore()
        toast.showReturn({ bookId: "gen", chapterNumber: 3, number: 1 })
        expect(toast.wayBackShowing).toBe(true)
        await router.navigateByUrl("/search")
        expect(toast.wayBackShowing).toBe(false)
      })

      // Review: back from the trail, the plan's way back missed its 15 s and
      // the day's end, and stayed.
      it("still takes down the plan's way back brought back from the trail", async () => {
        start(true)
        // Each toast its own hide, as the apps' are.
        const hides: Mock[] = []
        vi.mocked(nativeChrome.toast).mockImplementation(() => {
          const hide = vi.fn()
          hides.push(hide)
          return hide
        })
        await router.navigateByUrl("/mais365")
        await router.navigateByUrl("/gn/1")
        toast.showReturnToPlan()
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/mt/3")
        const toasts = vi.mocked(nativeChrome.toast)
        lastCall(toasts)[1].onTap()
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(lastCall(toasts)[0]).toBe("Voltar ao plano de leitura")
        toast.dismissReturnToPlan()
        expect(hides.at(-1)).toHaveBeenCalled()
        expect(toast.wayBackShowing).toBe(false)
      })

      it("keeps the trail while a short toast covers the way back", async () => {
        start(true)
        await router.navigateByUrl("/mais365")
        await router.navigateByUrl("/gn/1")
        toast.showReturnToPlan()
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/mt/3")
        const toasts = vi.mocked(nativeChrome.toast)
        toast.showUndo("Nota apagada", "Desfazer", () => {})
        lastCall(toasts)[1].onClose?.()
        expect(lastCall(toasts)[0]).toBe("Voltar para Gn 1,1")

        lastCall(toasts)[1].onTap()
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))

        expect(lastCall(toasts)[0]).toBe("Voltar ao plano de leitura")
      })

      it("doesn't bring back a plan's way back that ended while covered", async () => {
        start(true)
        await router.navigateByUrl("/mais365")
        await router.navigateByUrl("/gn/1")
        toast.showReturnToPlan()
        const toasts = vi.mocked(nativeChrome.toast)
        toast.showUndo("Nota apagada", "Desfazer", () => {})
        const undo = lastCall(toasts)[1]
        toast.dismissReturnToPlan()
        const shown = toasts.mock.calls.length
        undo.onClose?.()

        expect(toasts.mock.calls.length).toBe(shown)
        expect(toast.wayBackShowing).toBe(false)
      })

      // Review (Android): read on past it, the toast went but the way back
      // stayed «showing», holding back the +365 offer.
      it("lets go of a way back the app took down itself", async () => {
        start(true)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/gn/2")
        expect(toast.wayBackShowing).toBe(true)
        lastCall(vi.mocked(nativeChrome.toast))[1].onReadOn?.()
        expect(toast.wayBackShowing).toBe(false)
      })

      it("never offers again a way back already taken", async () => {
        start(true)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/gn/2")
        expect(toast.wayBackShowing).toBe(true)
        const toasts = vi.mocked(nativeChrome.toast)
        lastCall(toasts)[1].onTap()
        expect(toast.wayBackShowing).toBe(false)
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(router.url.split("?")[0]).toBe("/gn/1")

        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 2 })
        await router.navigateByUrl("/gn/3")
        const shown = toasts.mock.calls.length
        lastCall(toasts)[1].onTap()
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 400))
        expect(router.url.split("?")[0]).toBe("/gn/1")
        expect(toasts.mock.calls.length).toBe(shown)
      })

      it("takes the snackbar down on a step back through history", async () => {
        // The back gesture, Android's back button and the browser's.
        await followReference(false)
        expect(snackRef.dismiss).not.toHaveBeenCalled()

        await back()

        expect(router.url).toBe("/gn/1")
        expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
      })

      it("takes the glass toast down in the iOS app", async () => {
        await followReference(true)
        expect(hideToast).not.toHaveBeenCalled()

        await back()

        expect(hideToast).toHaveBeenCalledTimes(1)
      })

      /** The reader's ‹ › arrows, a swipe or an arrow key. */
      const step = (url: string) =>
        router.navigateByUrl(url, { info: CHAPTER_STEP })

      it("keeps it while they read on with the chapter arrows", async () => {
        await followReference(false)
        await step("/jo/2")
        await step("/jo/3")

        expect(snackRef.dismiss).not.toHaveBeenCalled()
      })

      it("keeps it while the page opened rewrites its own address", async () => {
        start(true)
        await router.navigateByUrl("/search")
        toast.showReturnToSearch("Tt 2,11; Lc 2,1")
        await router.navigateByUrl("/jhn/1?verseStart=1")
        await router.navigateByUrl("/jo/1?verseStart=1", { replaceUrl: true })

        expect(hideToast).not.toHaveBeenCalled()
      })

      it("takes it down once reading on brings them back to its chapter", async () => {
        start(false)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })
        await router.navigateByUrl("/gn/3?verseStart=2")
        await step("/gn/2")
        expect(snackRef.dismiss).not.toHaveBeenCalled()

        await step("/gn/1")

        expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
      })

      // Owner's decision: it survived the passage picker, a search result, a
      // ribbon, another reference. Only reading on keeps it.
      for (const native of [false, true]) {
        it(`takes it down on any other way to a passage${native ? " in the apps" : ""}`, async () => {
          await followReference(native)

          // The passage picker, a search result, a ribbon or another reference.
          await router.navigateByUrl("/jo/5?verseStart=2")

          if (native) expect(hideToast).toHaveBeenCalledTimes(1)
          else expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
        })
      }

      // The undo replaces the way back, whose watch must not take the undo
      // down on the next passage.
      it("leaves an undo shown after it to its own time", async () => {
        await followReference(true)
        toast.showUndo("…", "Desfazer: o sublinhado volta a Jo 5,2", () => {})
        hideToast.mockClear()

        await router.navigateByUrl("/jo/5?verseStart=2")

        expect(hideToast).not.toHaveBeenCalled()
      })

      // "Gn 1,5 sublinhado a azul. Toque para desfazer." stayed over «As
      // minhas notas», undoing a change on a page they had left.
      it("takes an undo down when they leave the text", async () => {
        await followReference(true)
        toast.showUndo("…", "Toque para desfazer.", () => {})
        hideToast.mockClear()

        await router.navigateByUrl("/search?q=luz")

        expect(hideToast).toHaveBeenCalled()
      })

      it("takes the website's undo down too, but not for another passage", async () => {
        await followReference(false)
        const dismiss = vi.fn()
        snackBar.open.mockReturnValue({
          onAction: () => new Subject<void>(),
          afterDismissed: () => new Subject<void>(),
          dismiss,
        } as unknown as ReturnType<MatSnackBar["open"]>)
        toast.showUndo("Nota apagada", "…", () => {})

        await router.navigateByUrl("/ex/3")
        expect(dismiss).not.toHaveBeenCalled()

        await router.navigateByUrl("/search?q=luz")
        expect(dismiss).toHaveBeenCalledTimes(1)
      })

      it("takes it down on a passage after a step", async () => {
        await followReference(false)
        await step("/jo/2")

        await router.navigateByUrl("/ex/3")

        expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
      })

      // On iOS "Voltar para Gn 1,1" stayed over the search page.
      it("takes it down when they leave the text for search", async () => {
        await followReference(true)

        await router.navigateByUrl("/search?q=luz")

        expect(hideToast).toHaveBeenCalledTimes(1)
      })

      it("takes the snackbar down on the way to the book list", async () => {
        await followReference(false)

        await router.navigateByUrl("/livros")

        expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
      })

      // A ribbon on a theme: "/indice/amor" has a book's two segments.
      it("takes it down on the way to a theme of the index", async () => {
        await followReference(false)

        await router.navigateByUrl("/indice/amor")

        expect(snackRef.dismiss).toHaveBeenCalledTimes(1)
      })

      it("keeps it after a reference within the chapter", async () => {
        start(false)
        await router.navigateByUrl("/gn/1")
        toast.showReturn({ bookId: "gen", chapterNumber: 1, number: 1 })

        await router.navigateByUrl("/gn/1?verseStart=27")

        expect(snackRef.dismiss).not.toHaveBeenCalled()
      })

      it("still takes them back with its own button", async () => {
        await followReference(false)

        await returnSnack().returnUrl()
        await settle()

        expect(router.url).toBe("/gn/1?verseStart=1&highlight=false")
      })

      describe("in the app's history", () => {
        let platform: MockPlatformLocation

        async function followFrom(origin: string): Promise<void> {
          toast = create(false, true)
          router = TestBed.inject(Router)
          platform = TestBed.inject(PlatformLocation) as MockPlatformLocation
          router.initialNavigation()
          await router.navigateByUrl("/gn/4")
          await router.navigateByUrl(origin)
          toast.showReturn({ bookId: "gen", chapterNumber: 5, number: 1 })
          await router.navigateByUrl("/jo/1?verseStart=1&verseEnd=3")
        }

        const depth = () =>
          (platform.getState() as { appDepth?: number }).appDepth

        // It pushed /gn/5?verseStart=1…: Back afterwards returned to the
        // reference rather than to the page before.
        it("steps back to the entry the reference was followed from", async () => {
          await followFrom("/gn/5")
          const before = depth()

          returnSnack().returnUrl()
          await settle()

          expect(router.url).toBe("/gn/5?verseStart=1&highlight=false")
          expect(depth()).toBe((before ?? 0) - 1)
          TestBed.inject(Location).back()
          await settle()
          expect(router.url).toBe("/gn/4")
        })

        // On the website a verse's notes sheet keeps an entry of its own on
        // top (BackButtonService), which the reference's page takes over: the
        // way back counted from that entry, went there anew instead of back,
        // and Back afterwards returned to the reference.
        it("steps back over a notes sheet's entry to the page", async () => {
          toast = create(false, true)
          router = TestBed.inject(Router)
          platform = TestBed.inject(PlatformLocation) as MockPlatformLocation
          router.initialNavigation()
          await router.navigateByUrl("/gn/4")
          await router.navigateByUrl("/gn/5")
          const page = depth() ?? 0
          platform.pushState(
            {
              ...(platform.getState() as object),
              appDepth: page + 1,
              appPanel: true,
            },
            "",
            platform.url,
          )
          toast.showReturn({ bookId: "gen", chapterNumber: 5, number: 1 })
          await router.navigateByUrl("/jo/1?verseStart=1&verseEnd=3")
          expect(depth()).toBe(page + 1)

          returnSnack().returnUrl()
          await settle()

          expect(router.url).toBe("/gn/5?verseStart=1&highlight=false")
          expect(depth()).toBe(page)
          TestBed.inject(Location).back()
          await settle()
          expect(router.url).toBe("/gn/4")
        })

        // A citation with notes= opens the notes on the reference's page after
        // the way back shows: «Voltar» counted the sheet's entry as a page,
        // went there anew over it, and Back afterwards returned to the reference.
        it("steps back over a sheet opened on the reference's page", async () => {
          await followFrom("/gn/5")
          const reference = depth() ?? 0
          platform.pushState(
            {
              ...(platform.getState() as object),
              appDepth: reference + 1,
              appPanel: true,
            },
            "",
            platform.url,
          )

          returnSnack().returnUrl()
          await settle()

          expect(router.url).toBe("/gn/5?verseStart=1&highlight=false")
          expect(depth()).toBe(reference - 1)
          TestBed.inject(Location).back()
          await settle()
          expect(router.url).toBe("/gn/4")
        })

        it("goes there anew once the reader has read on", async () => {
          await followFrom("/gn/5")
          await router.navigateByUrl("/jo/2")
          const before = depth()

          returnSnack().returnUrl()
          await settle()

          expect(router.url).toBe("/gn/5?verseStart=1&highlight=false")
          expect(depth()).toBe((before ?? 0) + 1)
        })

        // From /indice with every theme open, back then onto the theme
        // pushed /indice/amor: Back then led to the index again.
        it("steps back to the index and opens the theme in that entry", async () => {
          toast = create(false, true)
          router = TestBed.inject(Router)
          platform = TestBed.inject(PlatformLocation) as MockPlatformLocation
          router.initialNavigation()
          await router.navigateByUrl("/gn/4")
          await router.navigateByUrl("/indice")
          const origin = depth()
          toast.showReturnToIndex("amor")
          await router.navigateByUrl("/gn/1")

          returnSnack().returnUrl()
          await settle()

          expect(router.url).toBe("/indice/amor")
          expect(depth()).toBe(origin)
        })
      })

      it("stops watching once the snackbar has closed", async () => {
        await followReference(false)
        snackClosed.next({ dismissedByAction: false })

        await back()

        expect(snackRef.dismiss).not.toHaveBeenCalled()
      })

      it("leaves a toast that has replaced it alone", async () => {
        await followReference(true)
        toast.show("Copiado")

        await back()

        expect(hideToast).not.toHaveBeenCalled()
      })
    })
  })
})

// "Voltar para …" stayed bright under a dialog's or a menu's backdrop, which
// took its taps: it looked tappable and wasn't. Over the notes it is on top.
describe("a toast under an overlay shown after it", () => {
  let service: ToastService

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MATERIAL_ANIMATIONS,
          useValue: { animationsDisabled: true },
        },
        { provide: NativeChromeService, useValue: { enabled: false } },
        { provide: BookService, useValue: {} },
        provideRouter([]),
      ],
    })
    service = TestBed.inject(ToastService)
    openWayBack()
  })

  const openWayBack = () => {
    TestBed.inject(MatSnackBar).openFromComponent(TwoActionSnackComponent, {
      data: { message: "Voltar para Gn 1,1", returnUrl: () => {} },
    })
    TestBed.tick()
  }

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll()
    TestBed.inject(MatBottomSheet).dismiss()
    TestBed.inject(MatSnackBar).dismiss()
  })

  const toast = () =>
    document.querySelector("mat-snack-bar-container") as HTMLElement
  /** What a tap on the toast's middle reaches. */
  const tapped = () => {
    const box = toast().getBoundingClientRect()
    return document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    )
  }
  /** Its content faded: its own opacity is its entry animation's. */
  const faded = () =>
    Number(
      getComputedStyle(
        toast().querySelector(".mdc-snackbar__surface > *") as Element,
      ).opacity,
    ) < 1
  const backdrops = (count: number) =>
    vi.waitFor(() =>
      expect(
        document.querySelectorAll(".cdk-overlay-backdrop-showing").length,
      ).toBe(count),
    )

  it("is faded under a dialog's backdrop, which takes its taps", async () => {
    expect(toast().contains(tapped())).toBe(true)
    expect(faded()).toBe(false)

    TestBed.inject(MatDialog).open(PassagePage)
    TestBed.tick()
    await backdrops(1)

    expect(tapped()?.classList).toContain("cdk-overlay-backdrop")
    expect(faded()).toBe(true)
  })

  it("is bright and tappable over the notes, and faded under a dialog over them", async () => {
    TestBed.inject(MatBottomSheet).open(PassagePage)
    TestBed.tick()
    await backdrops(1)
    service.bringToFront()

    expect(toast().contains(tapped())).toBe(true)
    expect(faded()).toBe(false)

    TestBed.inject(MatDialog).open(PassagePage)
    TestBed.tick()
    await backdrops(2)

    expect(toast().contains(tapped())).toBe(false)
    expect(faded()).toBe(true)
  })

  it("leaves an undo under the notes, and a way back replaced by it is not raised", async () => {
    TestBed.inject(MatSnackBar).open("Sublinhado", "Desfazer")
    TestBed.tick()
    TestBed.inject(MatBottomSheet).open(PassagePage)
    TestBed.tick()
    await backdrops(1)
    service.bringToFront()

    expect(tapped()?.classList).toContain("cdk-overlay-backdrop")
    expect(faded()).toBe(true)
  })
})
