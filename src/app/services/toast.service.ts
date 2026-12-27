import { Location } from "@angular/common"
import { DOCUMENT, Injectable, inject } from "@angular/core"
import { MatSnackBar } from "@angular/material/snack-bar"
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  type NavigationExtras,
  NavigationStart,
  Router,
} from "@angular/router"
import { type Observable, type Subscription, timer } from "rxjs"
import { filter, take, takeUntil } from "rxjs/operators"
import { TwoActionSnackComponent } from "../components/two-action-snackbar/two-action-snackbar.component"
import { passageLabel } from "../utils/passage-label"
import {
  chapterFirstRef,
  printedNumber,
  verseRefValue,
} from "../utils/verse-ref"
import { BookService } from "./book.service"
import { isPanelEntry, pageDepth } from "./depth-location-strategy"
import { NativeChromeService } from "./native-chrome.service"
import { OfflineDataService } from "./offline-data.service"
import { RETURN_TO_SEARCH } from "./search-memory.service"

/**
 * Navigation `info` of a step to the next or previous chapter (the reader's
 * ‹ › arrows, swipes, arrow keys): reading on, which keeps "Voltar para …".
 */
export const CHAPTER_STEP = "chapter-step"

/** Navigation `info` of a link opened from outside the app. */
export const OPENED_LINK = "opened-link"

export interface ToastOptions {
  /** The snackbar's button on the web ("" for none); the native toast has none. */
  action?: string
  duration?: number
  /** Runs when the snackbar's button, or the whole native toast, is pressed. */
  onAction?: () => void
}

/**
 * A short message: a Material snackbar on the web, a native glass toast in
 * the iOS app, a native Material snackbar in the Android app
 * (NativeChromeService).
 */
/** How long an undo is offered: the longest Material allows, for a slow hand. */
export const UNDO_MS = 10_000

@Injectable({
  providedIn: "root",
})
export class ToastService {
  private readonly snackBar = inject(MatSnackBar)
  private readonly nativeChrome = inject(NativeChromeService)
  private readonly bookService = inject(BookService)
  private readonly router = inject(Router)
  private readonly document = inject(DOCUMENT)
  private readonly location = inject(Location)
  private readonly offlineData = inject(OfflineDataService)
  /** Takes down the "Voltar para …" showing, if any; see showReturn. */
  private returnWatch?: Subscription

  show(message: string, options: ToastOptions = {}): void {
    this.put(message, options)
  }

  /** How many toasts have been put up: whether one is still the last. */
  private puts = 0

  /** show, returning what takes the toast away sooner. */
  private put(message: string, options: ToastOptions): () => void {
    this.puts++
    // It replaces the way back, if that is showing.
    this.returnWatch?.unsubscribe()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const { onAction, duration = 3000 } = options
      if (!onAction) return this.nativeChrome.toast(message)
      const hide = this.nativeChrome.toast(message, {
        symbol: "arrow.forward",
        onTap: () => {
          this.clearAction()
          onAction()
        },
      })
      const up = setTimeout(() => {
        this.actionTimer = undefined
        hide()
      }, duration)
      this.actionTimer = up
      return () => {
        // Not the timer of a toast that took its place.
        if (this.actionTimer === up) this.clearAction()
        hide()
      }
    }
    const snack = this.snackBar.open(message, options.action ?? "Fechar", {
      duration: options.duration ?? 3000,
    })
    if (options.onAction) snack.onAction().subscribe(options.onAction)
    return () => snack.dismiss()
  }

  /**
   * Runs while the apps' toast with an action is up.
   * shortcut: a ✕ or swipe in the app isn't heard here, so it runs its full
   * time; have the plugin say so if waiting that out ever matters.
   */
  private actionTimer?: ReturnType<typeof setTimeout>

  /** The toast with an action is gone: tapped, or another in its place. */
  private clearAction(): void {
    clearTimeout(this.actionTimer)
    this.actionTimer = undefined
  }

  /**
   * Whether a snackbar is on screen, or a button toast of the apps, for what
   * must not cover another.
   */
  get showing(): boolean {
    return (
      this.actionTimer !== undefined ||
      !!this.document.querySelector("mat-snack-bar-container")
    )
  }

  /**
   * Undo for a change made in one tap: the snackbar's message with its
   * «Desfazer» action, or in the apps the glass toast as a button saying so
   * ("Mt 5,3 sublinhado a azul. Toque para desfazer."). It goes after a
   * while, when another toast replaces it, or once the reader leaves the
   * text it is about («As minhas notas», search). Returns what takes it away
   * sooner.
   */
  showUndo(message: string, undoLabel: string, undo: () => void): () => void {
    this.returnWatch?.unsubscribe()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(undoLabel, {
        symbol: "arrow.uturn.backward",
        undone: message,
        onTap: undo,
      })
      this.hideOn((url) => !this.isReader(url), hide)
      setTimeout(hide, UNDO_MS)
      return hide
    }
    const snack = this.snackBar.open(message, "Desfazer", {
      duration: UNDO_MS,
    })
    this.hideOn(
      (url) => !this.isReader(url),
      () => snack.dismiss(),
    )
    snack.onAction().subscribe(undo)
    return () => snack.dismiss()
  }

  /** Hides once, on the first page within UNDO_MS that `leaves`. */
  private hideOn(leaves: (url: string) => boolean, hide: () => void): void {
    this.router.events
      .pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd && leaves(event.urlAfterRedirects),
        ),
        take(1),
        takeUntil(timer(UNDO_MS)),
      )
      .subscribe(hide)
  }

  /** The chapter's page, by any of its book's names ("/is/8", "/isaias/8"). */
  private isPassage(
    url: string,
    book: Pick<Book, "id">,
    chapter: number,
  ): boolean {
    const [name, segment, ...rest] =
      this.router.parseUrl(url).root.children["primary"]?.segments ?? []
    // As the reader reads it: "joao" is João, not «Cartas de João».
    return (
      segment !== undefined &&
      rest.length === 0 &&
      this.bookService.parseChapterUrlSegment(segment.path) === chapter &&
      this.bookService.findUrlBook(name.path, chapter).id === book.id
    )
  }

  /**
   * Puts the way back, if it is the snackbar showing, on top of what opened
   * after it, as the notes do. An undo or a message stays under, as under a
   * dialog. Overlays are popovers: the browser stacks them by the order they
   * were shown, whatever their z-index, so this shows it anew.
   */
  bringToFront(): void {
    // The latest one: a way back that another toast replaced may still be
    // leaving the DOM.
    const popover = [
      ...this.document.querySelectorAll("mat-snack-bar-container"),
    ]
      .at(-1)
      ?.closest<HTMLElement>("[popover]")
    if (
      !popover?.querySelector("app-two-action-snack") ||
      !popover.matches(":popover-open")
    )
      return
    popover.hidePopover()
    // Last among the overlays too, so that their order is the stacking order
    // that styles.css reads to fade a toast under another's backdrop.
    popover.parentElement?.append(popover)
    popover.showPopover()
  }

  /**
   * The way back after following a reference, from a verse's cross-references
   * or its notes: "Voltar para Gn 3,5".
   */
  showReturn(
    from: Pick<Verse, "bookId" | "chapterNumber" | "number"> &
      Partial<Pick<Verse, "numberLabel" | "supplement">>,
  ): void {
    // As printed: a verse after one of Ester's additions is stored under
    // another number, and the link names the addition's verses by letter.
    const printed = from.number > 0 ? printedNumber(from) : 1
    // From before the first verse (a heading on verse 0) the way back is the
    // chapter's first stored verse, which an addition at its head (Est 1's A)
    // keeps from being printed verse 1.
    const verseStart =
      from.number > 0
        ? verseRefValue(from, from.bookId, from.chapterNumber)
        : chapterFirstRef(from.bookId, from.chapterNumber)
    const book = this.bookService.findBook(from.bookId)
    const urlAbrv = this.bookService.getUrlAbrv(book)
    // As the title and the share write it: "Salmo 23 (22),1", not "Salmos 23,1".
    const message = `Voltar para ${passageLabel(book, from.chapterNumber, printed)}`
    const goBack = (extras: NavigationExtras = {}) =>
      this.router.navigate([urlAbrv, from.chapterNumber], {
        queryParams: { verseStart, highlight: false },
        ...extras,
      })

    this.showWayBack(message, goBack, (url) =>
      this.isChapter(url, urlAbrv, from.chapterNumber),
    )
  }

  /** The way back after following a citation in the Índice Bíblico-Pastoral. */
  showReturnToIndex(slug: string): void {
    this.showWayBack(
      "Voltar para o Índice",
      // `replaceUrl` after a step back to an /indice with every theme open.
      (extras: NavigationExtras = {}) =>
        this.router.navigate(["/indice", slug], extras),
      (url) => this.isIndex(url),
    )
  }

  /**
   * The reader marks a passage in one chapter: of "Is 8,23-9,6", 8,23. The
   * rest is said, and opened from there. `verses` is a link's ("23-9,6").
   */
  showContinuation(
    book: Pick<Book, "id" | "shortName" | "chapterCount">,
    chapter: number,
    verses: string | undefined,
  ): void {
    const end = /-(\d+),(\d+)$/.exec(verses ?? "")
    if (!end) return
    const [endChapter, endVerse] = end.slice(1).map(Number)
    // «Mt 28,16-29,5»: there is no chapter 29 to go on to.
    if (endChapter <= chapter || endChapter > book.chapterCount) return
    const next = chapter + 1
    const rest = next < endChapter ? `1-${endChapter},${endVerse}` : undefined
    const label = passageLabel(
      book,
      next,
      rest ?? (endVerse > 1 ? `1-${endVerse}` : 1),
    )
    const hide = this.put(`Continua em ${label}`, {
      action: "Abrir",
      duration: UNDO_MS,
      onAction: () =>
        void this.router.navigate(["/", book.id, next], {
          queryParams: {
            verseStart: 1,
            ...(rest ? { verses: rest } : { verseEnd: endVerse }),
          },
        }),
    })
    // It is about this chapter's text: gone with it, or «Abrir» led from
    // another book to this one's next chapter.
    this.hideOn((url) => !this.isPassage(url, book, chapter), hide)
    this.cutToLastVerse(book, chapter, endChapter, endVerse)
  }

  /**
   * «Is 8,23-9,60», of a chapter of 20 verses: said again at its real last
   * verse, when that chapter is stored (no request for a label).
   */
  private cutToLastVerse(
    book: Pick<Book, "id" | "shortName" | "chapterCount">,
    chapter: number,
    endChapter: number,
    endVerse: number,
  ): void {
    const shown = this.puts
    void this.offlineData
      .getCachedChapterAsync(book.id, endChapter)
      .then((end) => {
        const last = end?.verses?.at(-1)?.number
        if (!last || endVerse <= last || this.puts !== shown) return
        this.showContinuation(book, chapter, `1-${endChapter},${last}`)
      })
      .catch(() => {})
  }

  /** The way back to a search's results, or its list of passages, after opening one. */
  showReturnToSearch(query: string): void {
    this.showWayBack(
      "Voltar à pesquisa",
      (extras: NavigationExtras = {}) =>
        this.router.navigate(["/search"], {
          queryParams: { q: query },
          info: RETURN_TO_SEARCH,
          ...extras,
        }),
      (url) => this.firstSegment(url) === "search",
    )
  }

  private showWayBack(
    message: string,
    goTo: (extras?: NavigationExtras) => void,
    isOrigin: (url: string) => boolean,
  ): void {
    this.returnWatch?.unsubscribe()
    this.clearAction()
    // Still on the page the reader leaves for the reference: its entry. Not a
    // sheet's on top of it (BackButtonService), which the reference's page
    // takes over (DepthLocationStrategy): the page's is the one beneath.
    const origin = pageDepth(this.location.getState())
    const goBack = () => {
      const state = this.location.getState()
      // Elsewhere, or no such entry (a reload, a replaced history): go there.
      if (pageDepth(state) !== origin + 1) {
        goTo()
        return
      }
      // Its entry is the one before: step back to it, so Back afterwards
      // doesn't return to the reference, then to the place in it.
      this.router.events
        .pipe(
          filter(
            (event) =>
              event instanceof NavigationEnd ||
              event instanceof NavigationCancel ||
              event instanceof NavigationError,
          ),
          take(1),
        )
        .subscribe((event) => {
          if (event instanceof NavigationEnd) goTo({ replaceUrl: true })
        })
      // Over a sheet opened since (the linked notes) too: its entry goes, and
      // the step to another address closes the sheet.
      this.location.historyGo(isPanelEntry(state) ? -2 : -1)
    }
    // The way back is the button, as Books' "Back to Page" is: the iOS glass
    // toast, or the snackbar elsewhere.
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(message, {
        symbol: "arrow.uturn.backward",
        onTap: goBack,
        returnToPage: true,
      })
      this.returnWatch = this.hideOnReturn(isOrigin, hide)
      return
    }
    const snack = this.snackBar.openFromComponent(TwoActionSnackComponent, {
      data: { message, returnUrl: goBack },
    })
    this.returnWatch = this.hideOnReturn(
      isOrigin,
      () => snack.dismiss(),
      snack.afterDismissed(),
    )
  }

  /**
   * The way back stays only while the reader reads on from the reference,
   * chapter by chapter (CHAPTER_STEP: the ‹ › arrows, swipes, arrow keys), as
   * Books does. It goes on any other navigation (the passage picker, search, a
   * ribbon, another reference, a link), on a step through history (the back
   * gesture, Android's back button or the browser's), and once reading on
   * brings them back to where they were. In every app: the iOS pill and the
   * Android snackbar are taken down through `hide` too.
   */
  private hideOnReturn(
    isOrigin: (url: string) => boolean,
    hide: () => void,
    closed?: Observable<unknown>,
  ): Subscription {
    // A reference within the chapter doesn't leave it, so landing there
    // isn't a return.
    let away = !isOrigin(this.router.url)
    // The first navigation to end is the reference's own.
    let followed = false
    let step = false
    const watch = this.router.events.subscribe((event) => {
      let done = false
      if (event instanceof NavigationStart) {
        done = event.navigationTrigger === "popstate"
        const extras = this.router.currentNavigation()?.extras
        // Or the page correcting its own address: search opens /tit/2, which
        // the reader rewrites as /tt/2.
        step = extras?.info === CHAPTER_STEP || !!extras?.replaceUrl
      } else if (event instanceof NavigationEnd) {
        const url = event.urlAfterRedirects
        const here = isOrigin(url)
        done = followed ? !step || (here && away) : !this.isReader(url)
        followed = true
        away ||= !here
      }
      if (!done) return
      watch.unsubscribe()
      hide()
    })
    if (closed) watch.add(closed.subscribe(() => watch.unsubscribe()))
    return watch
  }

  /** A passage, or the last one read (/): not search, the book list or the index. */
  private isReader(url: string): boolean {
    const segments =
      this.router.parseUrl(url).root.children["primary"]?.segments ?? []
    return segments.length !== 1 && !this.isIndex(url)
  }

  private isIndex(url: string): boolean {
    return this.firstSegment(url) === "indice"
  }

  private firstSegment(url: string): string | undefined {
    return this.router.parseUrl(url).root.children["primary"]?.segments[0]?.path
  }

  private isChapter(url: string, urlAbrv: string, chapter: number): boolean {
    const [book, segment, ...rest] =
      this.router.parseUrl(url).root.children["primary"]?.segments ?? []
    return (
      segment !== undefined &&
      rest.length === 0 &&
      book.path.toLowerCase() === urlAbrv &&
      this.bookService.parseChapterUrlSegment(segment.path) === chapter
    )
  }
}
