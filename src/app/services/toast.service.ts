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
import { type Observable, of, Subject, Subscription, timer } from "rxjs"
import {
  debounceTime,
  filter,
  switchMap,
  take,
  takeUntil,
} from "rxjs/operators"
import { TwoActionSnackComponent } from "../components/two-action-snackbar/two-action-snackbar.component"
import { passageLabel } from "../utils/passage-label"
import {
  chapterFirstRef,
  lastPrintedVerse,
  printedNumber,
  verseRefValue,
} from "../utils/verse-ref"
import { BookService } from "./book.service"
import { isPanelEntry, pageDepth } from "./depth-location-strategy"
import { NativeChromeService } from "./native-chrome.service"
import { OfflineDataService } from "./offline-data.service"
import { RETURN_TO_SEARCH } from "./search-memory.service"
import { SplashService } from "./splash.service"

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

/**
 * The longest a shell keeps a plain toast up (iOS's Toast.swift).
 * shortcut: the shells don't say when one goes; have them say it if the wait
 * after a short one bothers.
 */
const NATIVE_TOAST_MS = 5_000

/** The navigation «Voltar para o Índice» makes: the list comes back as left. */
export const RETURN_TO_INDEX = "return-to-index"

/** A passage of a typed list, and where it opens (ToastService.showNext). */
export interface NextPassage {
  label: string
  book: Pick<Book, "id">
  chapter: number
  /** A psalm the search asks about: the number the liturgy's answer opens. */
  otherChapter?: number
  /** False where the chapter lacks the verse named. */
  exists?: () => Promise<boolean>
  /** A range that ends in a later chapter: what «Continua em» needs. */
  range?: {
    book: Pick<Book, "id" | "shortName" | "chapterCount">
    verses: string
  }
  commands: (string | number)[]
  extras: NavigationExtras
}

/** A toast that short ones only cover (ToastService.stand). */
interface Standing {
  present: (gone: () => void) => () => void
  hide: () => void
  watch?: Subscription
  /** Set while covered: what brings it back. */
  back?: Subscription
}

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
  private readonly splash = inject(SplashService)
  /**
   * The way back after a reference, or «Continua em»: what a short toast
   * («Copiado», an undo) only covers for its own time.
   */
  private standing?: Standing

  /** How many toasts have been put up: whether one is still the last. */
  private puts = 0

  show(message: string, options: ToastOptions = {}): void {
    // A snackbar is in the top layer, over the splash.
    this.splash.whenGone(() => this.showNow(message, options))
  }

  private showNow(message: string, options: ToastOptions): void {
    // One with a button of its own takes the place for good.
    if (options.onAction) this.endStanding()
    const covered = this.cover()
    covered(this.open(message, options).gone)
  }

  /**
   * Puts up what stays through short toasts. `present` shows it, calling
   * `gone` when it leaves by itself; `watch` calls `end` when the reader
   * moved on from what it is about. The trail of ways back is the caller's.
   */
  private stand(
    present: Standing["present"],
    watch: (end: () => void) => Subscription,
  ): void {
    this.dropStanding()
    this.puts++
    const standing: Standing = { present, hide: () => {} }
    this.standing = standing
    this.present(standing)
    standing.watch = watch(() => {
      // Covered, it isn't on screen to take down.
      if (!standing.back) standing.hide()
      this.endStanding(standing)
    })
  }

  /** A toast with a button, standing (stand). */
  private put(
    message: string,
    options: ToastOptions,
    watch: (end: () => void) => Subscription,
  ): void {
    this.forgetTrail()
    this.stand((gone) => this.open(message, options, gone).hide, watch)
  }

  private present(standing: Standing): void {
    this.splash.whenGone(() => {
      // Left behind, or covered, while it waited for the splash.
      if (standing !== this.standing || standing.back) return
      standing.hide = standing.present(() => {
        // Covered, not gone: it comes back.
        if (!standing.back) this.endStanding(standing)
      })
    })
  }

  /** Gone for good, and unless a way back took it there, the ways back too. */
  private endStanding(standing = this.standing): void {
    if (!standing || standing !== this.standing) return
    this.dropStanding()
    if (!this.stepping) this.forgetTrail()
  }

  private dropStanding(): void {
    const standing = this.standing
    if (!standing) return
    standing.watch?.unsubscribe()
    standing.back?.unsubscribe()
    this.standing = undefined
  }

  /**
   * Before a short toast goes up. Given when that one is gone, the covered
   * toast returns, unless another has gone up since.
   */
  private cover(): (gone: () => Observable<unknown>) => void {
    const shown = ++this.puts
    const standing = this.standing
    standing?.back?.unsubscribe()
    if (standing) standing.back = new Subscription()
    return (gone) => {
      if (!standing || standing !== this.standing) return
      standing.back = gone()
        .pipe(
          take(1),
          switchMap(() =>
            this.nativeChrome.enabled
              ? this.nativeChrome.afterNotes()
              : of(null),
          ),
        )
        .subscribe(() => {
          if (this.puts !== shown) return
          standing.back = undefined
          this.present(standing)
        })
    }
  }

  /** A toast on screen: what takes it away, and when it has gone. */
  private open(
    message: string,
    options: ToastOptions,
    left?: () => void,
  ): { hide: () => void; gone: () => Observable<unknown> } {
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const { onAction, duration = 3000 } = options
      // The shell doesn't say when one goes: the longest it may stay.
      const gone = () => timer(Math.max(duration, NATIVE_TOAST_MS))
      if (!onAction) return { hide: this.nativeChrome.toast(message), gone }
      const hide = this.nativeChrome.toast(message, {
        symbol: "arrow.forward",
        onClose: () => {
          this.clearAction()
          left?.()
        },
        onTap: () => {
          this.clearAction()
          onAction()
        },
      })
      const up = setTimeout(() => {
        this.actionTimer = undefined
        hide()
        left?.()
      }, duration)
      this.actionTimer = up
      return {
        gone,
        hide: () => {
          // Not the timer of a toast that took its place.
          if (this.actionTimer === up) this.clearAction()
          hide()
        },
      }
    }
    const snack = this.snackBar.open(message, options.action ?? "Fechar", {
      duration: options.duration ?? 3000,
    })
    if (options.onAction) snack.onAction().subscribe(options.onAction)
    if (left) snack.afterDismissed().subscribe(left)
    return { hide: () => snack.dismiss(), gone: () => snack.afterDismissed() }
  }

  /**
   * Runs while the apps' toast with an action is up.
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
      this.splash.showing ||
      this.actionTimer !== undefined ||
      !!this.document.querySelector("mat-snack-bar-container")
    )
  }

  /**
   * Somewhere to go, for a tap: the glass toast in the apps, the snackbar's
   * button on the web.
   */
  showOpen(
    message: string,
    action: string,
    open: () => void,
    // The apps' toast has no button's words: say what a tap does.
    native = { message, symbol: "headphones" },
  ): void {
    this.endStanding()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      const hide = this.nativeChrome.toast(native.message, {
        symbol: native.symbol,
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
    const covered = this.cover()
    this.clearAction()
    if (this.nativeChrome.enabled) {
      // Closed, used or taken down, as the website's snackbar says itself.
      const gone = new Subject<void>()
      const hide = this.nativeChrome.toast(undoLabel, {
        symbol: "arrow.uturn.backward",
        undone: message,
        onTap: () => {
          undo()
          gone.next()
        },
        onClose: () => gone.next(),
      })
      const dismiss = () => {
        hide()
        gone.next()
      }
      this.hideOn((url) => !this.isReader(url), dismiss)
      setTimeout(dismiss, UNDO_MS)
      covered(() => gone)
      return dismiss
    }
    const snack = this.snackBar.open(message, "Desfazer", {
      duration: UNDO_MS,
    })
    this.hideOn(
      (url) => !this.isReader(url),
      () => snack.dismiss(),
    )
    snack.onAction().subscribe(undo)
    covered(() => snack.afterDismissed())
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
  showReturnToIndex(slug: string, indexFilter = ""): void {
    this.showWayBack(
      "Voltar para o Índice",
      // `replaceUrl` after a step back to an /indice with every theme open:
      // that entry's state goes with it, so the filter is passed again.
      (extras: NavigationExtras = {}) =>
        this.router.navigate(["/indice", slug], {
          ...extras,
          info: RETURN_TO_INDEX,
          ...(indexFilter && { state: { indexFilter } }),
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
    const shown = this.standing
    this.planStanding = shown
    // Not for good: over the text or the copyright it stayed (owner: 15 s).
    clearTimeout(this.planTimer)
    this.planTimer = setTimeout(() => {
      if (this.standing === shown) this.dismissReturnToPlan()
    }, RETURN_TO_PLAN_MS)
  }

  private planTimer?: ReturnType<typeof setTimeout>
  private planStanding?: Standing

  /** The way back to the plan, gone with its day (ended, or let go). */
  dismissReturnToPlan(): void {
    const standing = this.planStanding
    if (!standing || standing !== this.standing) return
    this.planStanding = undefined
    // Covered, it isn't on screen to take down.
    if (!standing.back) standing.hide()
    // Gone: nothing showing, so the +365 offer may show again (review).
    this.endStanding(standing)
  }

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
  private owed?: () => void

  /** Runs at once, or once no «Voltar …» is left. The last one asked wins. */
  afterWayBack(action: () => void): void {
    if (this.currentWayBack) this.owed = action
    else action()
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
    const said = this.continuation(book, chapter, verses)
    if (!said) return
    // It is about this chapter's text: gone with it, or «Abrir» led from
    // another book to this one's next chapter.
    this.put(said.message, said.options, this.leaving(book, chapter))
    this.cutToLastVerse(book, chapter, said.endChapter, said.endVerse)
  }

  /** Calls `end` once the reader leaves the chapter. */
  private leaving(book: Pick<Book, "id">, chapter: number) {
    return (end: () => void) =>
      this.router.events
        .pipe(
          filter(
            (event) =>
              event instanceof NavigationEnd &&
              !this.isPassage(event.urlAfterRedirects, book, chapter),
          ),
          take(1),
        )
        .subscribe(end)
  }

  /**
   * One of a typed list («Jo 3,16; 1 Jo 2,3») was opened: offers the next,
   * and after it the one after, until the reader leaves the chapter.
   */
  showNext(
    { book, chapter }: Pick<NextPassage, "book" | "chapter">,
    [next, ...rest]: NextPassage[],
  ): void {
    if (!next) return
    const options: ToastOptions = {
      action: "Abrir",
      duration: UNDO_MS,
      onAction: async () => {
        this.endStanding()
        // The check can take seconds: not to pull back a reader who moved on.
        let left = false
        // Any navigation: another verse of this chapter counts too.
        const watch = this.router.events
          .pipe(filter((event) => event instanceof NavigationStart))
          .subscribe(() => {
            left = true
          })
        const exists = await next.exists?.()
        watch.unsubscribe()
        if (left || this.router.currentNavigation()) return
        if (exists === false) {
          this.showNext({ book, chapter }, rest)
          this.show(`«${next.label}» não existe.`)
          return
        }
        const opened = await this.router.navigate(next.commands, next.extras)
        if (!opened) return
        if (next.otherChapter) this.showNextOnceRead(next, rest)
        else if (rest.length) this.showNext(next, rest)
        // Last of the list: nothing else would say where its range goes on.
        else if (next.range) {
          const { book, verses } = next.range
          this.showContinuation(book, next.chapter, verses)
        }
      },
    }
    this.put(`A seguir: ${next.label}`, options, this.leaving(book, chapter))
  }

  /** The search asks which psalm: the list goes on once one of them opens. */
  private showNextOnceRead(
    { book, chapter, otherChapter }: NextPassage,
    rest: NextPassage[],
  ): void {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
      )
      .subscribe(({ urlAfterRedirects }) => {
        const read = [chapter, otherChapter ?? chapter].find((number) =>
          this.isPassage(urlAfterRedirects, book, number),
        )
        if (read) this.showNext({ book, chapter: read }, rest)
      })
  }

  /** What «Continua em» says and opens; undefined for a range that ends here. */
  private continuation(
    book: Pick<Book, "id" | "shortName" | "chapterCount">,
    chapter: number,
    verses: string | undefined,
  ) {
    const end = /-(\d+),(\d+)$/.exec(verses ?? "")
    if (!end) return undefined
    const [endChapter, endVerse] = end.slice(1).map(Number)
    // «Mt 28,16-29,5»: there is no chapter 29 to go on to.
    if (endChapter <= chapter || endChapter > book.chapterCount)
      return undefined
    const next = chapter + 1
    const rest = next < endChapter ? `1-${endChapter},${endVerse}` : undefined
    const label = passageLabel(
      book,
      next,
      rest ?? (endVerse > 1 ? `1-${endVerse}` : 1),
    )
    const options: ToastOptions = {
      action: "Abrir",
      duration: UNDO_MS,
      onAction: () => {
        this.endStanding()
        void this.router.navigate(["/", book.id, next], {
          queryParams: {
            verseStart: 1,
            ...(rest ? { verses: rest } : { verseEnd: endVerse }),
          },
        })
      },
    }
    return { message: `Continua em ${label}`, options, endChapter, endVerse }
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
    const standing = this.standing
    void this.offlineData
      .getCachedChapterAsync(book.id, endChapter)
      .then((end) => {
        const last = lastPrintedVerse(end?.verses ?? [])
        // Used, closed or left behind while the chapter was read.
        if (!standing || this.standing !== standing) return
        if (!last || endVerse <= last) return
        const verses = `1-${endChapter},${last}`
        if (!standing.back) {
          this.showContinuation(book, chapter, verses)
          return
        }
        // Covered by a short toast: said so when it comes back.
        const cut = this.continuation(book, chapter, verses)
        if (!cut) return
        standing.present = (gone) =>
          this.open(cut.message, cut.options, gone).hide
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
    resumed?: WayBack,
    plan = resumed?.plan ?? false,
  ): void {
    // Followed from the page another way back leads from: that one waits.
    if (!resumed && this.currentWayBack) {
      this.trail.push(this.currentWayBack)
    }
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
    const present: Standing["present"] = (gone) => {
      this.clearAction()
      if (this.nativeChrome.enabled) {
        return this.nativeChrome.toast(message, {
          symbol: "arrow.uturn.backward",
          onTap: goBack,
          returnToPage: true,
          onReadOn: gone,
          onClose: gone,
        })
      }
      const snack = this.snackBar.openFromComponent(TwoActionSnackComponent, {
        data: { message, returnUrl: goBack },
      })
      // Closed with its ✕, or used.
      snack.afterDismissed().subscribe(gone)
      return () => snack.dismiss()
    }
    this.stand(present, (end) => this.hideOnReturn(isOrigin, end, !!resumed))
    if (plan) this.armPlanWayBack()
  }

  private forgetTrail(): void {
    this.trail = []
    this.currentWayBack = undefined
    const owed = this.owed
    this.owed = undefined
    // After whatever is taking the way back's place.
    if (owed) queueMicrotask(() => this.afterWayBack(owed))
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
    })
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
