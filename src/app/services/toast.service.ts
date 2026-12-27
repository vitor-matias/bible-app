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
import { debounceTime, filter, take, takeUntil } from "rxjs/operators"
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
/** How long a «+365 · Agora: …» toast stays. */
const OPEN_TOAST_MS = 8000

/** How long «Voltar ao plano de leitura» stays (owner). */
export const RETURN_TO_PLAN_MS = 15_000

/** A way back: what it says, where it leads and the page's history depth. */
interface WayBack {
  message: string
  goTo: (extras?: NavigationExtras) => void
  isOrigin: (url: string) => boolean
  origin: number
  /** The way back to the +365 plan: its 15 s and the day's end take it down. */
  plan?: boolean
}

/** How long an undo is offered: the longest Material allows, for a slow hand. */
export const UNDO_MS = 10_000

/** The navigation «Voltar para o Índice» makes: the list comes back as left. */
export const RETURN_TO_INDEX = "return-to-index"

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
  /** Takes down the "Voltar para …" showing, if any; see showReturn. */
  private returnWatch?: Subscription

  show(message: string, options: ToastOptions = {}): void {
    // It replaces the way back, if that is showing.
    this.returnWatch?.unsubscribe()
    this.forgetTrail()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const { onAction, duration = 3000 } = options
      if (!onAction) {
        this.nativeChrome.toast(message)
        return
      }
      const hide = this.nativeChrome.toast(message, {
        symbol: "arrow.forward",
        onTap: () => {
          this.clearAction()
          onAction()
        },
      })
      this.actionTimer = setTimeout(() => {
        this.actionTimer = undefined
        hide()
      }, duration)
      return
    }
    const snack = this.snackBar.open(message, options.action ?? "Fechar", {
      duration: options.duration ?? 3000,
    })
    if (options.onAction) snack.onAction().subscribe(options.onAction)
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
   * Somewhere to go, for a tap: the glass toast in the apps, the snackbar's
   * button on the web.
   */
  showOpen(message: string, action: string, open: () => void): void {
    this.returnWatch?.unsubscribe()
    this.forgetTrail()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(message, {
        symbol: "headphones",
        onTap: open,
      })
      // As long as the web's snackbar: it went stale over the card (an
      // «Agora: Reflexão» still up through the next day).
      setTimeout(hide, OPEN_TOAST_MS)
      return
    }
    this.snackBar
      .open(message, action, { duration: OPEN_TOAST_MS })
      .onAction()
      .subscribe(open)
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
    this.forgetTrail()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(undoLabel, {
        symbol: "arrow.uturn.backward",
        undone: message,
        onTap: undo,
      })
      this.hideOffText(hide)
      setTimeout(hide, UNDO_MS)
      return hide
    }
    const snack = this.snackBar.open(message, "Desfazer", {
      duration: UNDO_MS,
    })
    this.hideOffText(() => snack.dismiss())
    snack.onAction().subscribe(undo)
    return () => snack.dismiss()
  }

  /** Hides once, on the first page within UNDO_MS that isn't the text. */
  private hideOffText(hide: () => void): void {
    this.router.events
      .pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd &&
            !this.isReader(event.urlAfterRedirects),
        ),
        take(1),
        takeUntil(timer(UNDO_MS)),
      )
      .subscribe(hide)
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
        this.router.navigate(["/indice", slug], {
          ...extras,
          info: RETURN_TO_INDEX,
        }),
      (url) => this.isIndex(url),
    )
  }

  /** The way back to the +365 reflection still playing, from one of its readings. */
  showReturnToPlan(day?: number): void {
    this.showWayBack(
      "Voltar ao plano de leitura",
      (extras: NavigationExtras = {}) =>
        this.router.navigate(["/mais365"], {
          ...extras,
          // The day picked lives in the address alone (Mais365Component).
          ...(day !== undefined && { queryParams: { dia: day } }),
        }),
      (url) => url.split(/[?#]/)[0] === "/mais365",
      undefined,
      true,
    )
  }

  /**
   * The plan's way back now showing, shown anew or back from the trail
   * (review: back from it, its timer and the day's end missed it).
   */
  private armPlanWayBack(): void {
    this.planWayBack = this.wayBackHide
    // Not for good: over the text or the copyright it stayed (owner: 15 s).
    clearTimeout(this.planTimer)
    const shown = this.wayBackHide
    this.planTimer = setTimeout(() => {
      if (this.wayBackHide === shown) this.dismissReturnToPlan()
    }, RETURN_TO_PLAN_MS)
  }

  private planTimer?: ReturnType<typeof setTimeout>

  /** The way back to the plan, gone with its day (ended, or let go). */
  dismissReturnToPlan(): void {
    if (!this.planWayBack || this.planWayBack !== this.wayBackHide) return
    this.returnWatch?.unsubscribe()
    this.planWayBack()
    this.planWayBack = this.wayBackHide = undefined
    // Gone: nothing showing, so the +365 offer may show again (review).
    this.forgetTrail()
  }

  /** The way back showing, to take it down; the plan's, when that's it. */
  private wayBackHide?: () => void
  private planWayBack?: () => void

  /**
   * The ways back before the one showing: a reference followed from a
   * reference (Mt 3 → Mc 1 → Is 40). Taking one back offers the one before
   * (owner: «Voltar» went back one jump only). Gone with any other way away.
   */
  private trail: WayBack[] = []
  private currentWayBack?: WayBack

  /** A «Voltar …» on screen: what else would replace it waits (review). */
  get wayBackShowing(): boolean {
    return !!this.currentWayBack
  }
  private stepping = false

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
    this.show(`Continua em ${label}`, {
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
    resumed?: WayBack,
    plan = resumed?.plan ?? false,
  ): void {
    // Followed from the page another way back leads from: that one waits.
    if (!resumed && this.currentWayBack && this.wayBackHide) {
      this.trail.push(this.currentWayBack)
    }
    this.returnWatch?.unsubscribe()
    this.clearAction()
    // Still on the page the reader leaves for the reference: its entry. Not a
    // sheet's on top of it (BackButtonService), which the reference's page
    // takes over (DepthLocationStrategy): the page's is the one beneath.
    const origin = resumed?.origin ?? pageDepth(this.location.getState())
    const wayBack: WayBack = { message, goTo, isOrigin, origin, plan }
    this.currentWayBack = wayBack
    const goBack = () => {
      this.stepping = true
      // Taken: spent, never pushed onto the trail by the next way back.
      if (this.currentWayBack === wayBack) this.currentWayBack = undefined
      // Where it landed (the last of a step's navigations): back there, the
      // way back before it, if any; anywhere else, or none, the trail is over.
      this.router.events
        .pipe(
          filter(
            (event) =>
              event instanceof NavigationEnd ||
              event instanceof NavigationCancel ||
              event instanceof NavigationError,
          ),
          debounceTime(300),
          take(1),
        )
        .subscribe((event) => {
          this.stepping = false
          const before =
            event instanceof NavigationEnd && isOrigin(event.urlAfterRedirects)
              ? this.trail.pop()
              : undefined
          if (!before) {
            this.forgetTrail()
            return
          }
          this.showWayBack(before.message, before.goTo, before.isOrigin, before)
        })
      this.goBackTo(origin, goTo)
    }
    // The way back is the button, as Books' "Back to Page" is: the iOS glass
    // toast, or the snackbar elsewhere.
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(message, {
        symbol: "arrow.uturn.backward",
        onTap: goBack,
        returnToPage: true,
        // Read on past it (Android): gone, so nothing holds back the +365 offer (review).
        onHidden: () => {
          if (this.currentWayBack !== wayBack) return
          this.returnWatch?.unsubscribe()
          this.wayBackHide = undefined
          this.forgetTrail()
        },
      })
      this.returnWatch = this.hideOnReturn(isOrigin, hide, undefined, !!resumed)
      this.wayBackHide = hide
      if (plan) this.armPlanWayBack()
      return
    }
    const snack = this.snackBar.openFromComponent(TwoActionSnackComponent, {
      data: { message, returnUrl: goBack },
    })
    this.returnWatch = this.hideOnReturn(
      isOrigin,
      () => snack.dismiss(),
      snack.afterDismissed(),
      !!resumed,
    )
    this.wayBackHide = () => snack.dismiss()
    if (plan) this.armPlanWayBack()
  }

  private forgetTrail(): void {
    this.trail = []
    this.currentWayBack = undefined
  }

  /** Back to the page a way back leads from: its history entry, else there. */
  private goBackTo(
    origin: number,
    goTo: (extras?: NavigationExtras) => void,
  ): void {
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
    resumed = false,
  ): Subscription {
    // A reference within the chapter doesn't leave it, so landing there
    // isn't a return.
    let away = !isOrigin(this.router.url)
    // The first navigation to end is the reference's own; a way back shown
    // again (the trail's) has none to wait for.
    let followed = resumed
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
      // Gone some other way than taken: the ways back before it go too.
      if (!this.stepping) this.forgetTrail()
    })
    if (closed)
      watch.add(
        closed.subscribe(() => {
          watch.unsubscribe()
          // Closed by its ✕: the ways back before it go too.
          if (!this.stepping) this.forgetTrail()
        }),
      )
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
