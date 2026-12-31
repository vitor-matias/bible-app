import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  inject,
  input,
  type OnDestroy,
  output,
  ViewChild,
} from "@angular/core"
import { toSignal } from "@angular/core/rxjs-interop"
import {
  MatBottomSheet,
  type MatBottomSheetRef,
} from "@angular/material/bottom-sheet"
import { MatDividerModule } from "@angular/material/divider"
import { MatIconModule } from "@angular/material/icon"
import { MatMenu, MatMenuModule } from "@angular/material/menu"
import { Router } from "@angular/router"
import { PRIVACY_POLICY_URL, shareableUrl } from "../../config"
import type { TextSize } from "../../directives/unified-gesture.directive"
import { AnalyticsService } from "../../services/analytics.service"
import {
  AppPromoService,
  type StoreLink,
} from "../../services/app-promo.service"
import { BackButtonService } from "../../services/back-button.service"
import type { DisplayVersion } from "../../services/build-version.service"
import { OnboardingService } from "../../services/onboarding.service"
import { PwaInstallService } from "../../services/pwa-install.service"
import { TextAlignService } from "../../services/text-align.service"
import { ThemeService } from "../../services/theme.service"
import { ToastService } from "../../services/toast.service"
import { shownLocation } from "../../utils/shown-location"
import type { HeaderButton } from "../header/header-buttons"
import {
  TextThemeSheetComponent,
  type TextThemeSheetData,
} from "../text-theme-sheet/text-theme-sheet.component"

/**
 * The pages' menu button. What an entry opens gives the focus back to it on
 * closing: the entry itself is gone by then, and the focus fell to the page.
 */
export const MENU_BUTTON = ".menuButton"

const THEME_LABELS = {
  system: "Automático",
  light: "Claro",
  dark: "Escuro",
} as const
const VIEW_LABELS = {
  scrolling: "Texto contínuo",
  paged: "Página a página",
} as const

/** What the menu says of study mode: the way into it, or the way back out. */
export type StudyModeItem = "off" | "on"

/**
 * The menu of the reader's header, which the pastoral index shares: the page
 * opens it with `[matMenuTriggerFor]="menu.menu"` and answers what is its own.
 */
import { StudyModeService } from "../../services/study-mode.service"

@Component({
  selector: "reader-menu",
  exportAs: "readerMenu",
  imports: [MatMenuModule, MatIconModule, MatDividerModule],
  templateUrl: "./reader-menu.component.html",
  styleUrl: "./reader-menu.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderMenuComponent implements OnDestroy {
  private readonly themeService = inject(ThemeService)
  private readonly onboardingService = inject(OnboardingService)
  private readonly pwaInstallService = inject(PwaInstallService)
  private readonly cdr = inject(ChangeDetectorRef)
  private readonly textAlign = inject(TextAlignService)
  private readonly appPromo = inject(AppPromoService)
  private readonly toast = inject(ToastService)
  private readonly router = inject(Router)
  private readonly bottomSheet = inject(MatBottomSheet)
  private textSheet?: MatBottomSheetRef<TextThemeSheetComponent>
  private readonly backButton = inject(BackButtonService)
  readonly analyticsService = inject(AnalyticsService)

  /** Static: the page's trigger reads it before this view's first check. */
  @ViewChild(MatMenu, { static: true }) menu!: MatMenu

  /**
   * What the header shows as buttons of its own, which the menu then leaves
   * out; null on a page whose header has none.
   */
  readonly inHeader = input<ReadonlySet<HeaderButton> | null>(null)

  /** Today's +365 episode is unread: a dot on its entry. */
  readonly podcastBadge = input(false)
  /** Its days read up to today: the entry's star shines. */
  readonly podcastUpToDate = input(false)

  readonly canShare = input(false)
  /** The passage a copied link names before it, as a share does; none, the link alone. */
  readonly shareText = input("")
  /** Small print under the last item; null until it is known. */
  readonly version = input<DisplayVersion | null>(null)
  /** A chapter's way of reading, or null where there is none to switch. */
  readonly viewMode = input<"scrolling" | "paged" | null>(null)
  /** Whether auto-scroll's controls show, or null on a page without them. */
  readonly autoScrollControlsVisible = input<boolean | null>(null)
  /** Study mode's entry, or null where the page has none. */
  readonly studyMode = input<StudyModeItem | null>(null)
  /** On screen, not merely asked for: its chunk may never come. */
  protected readonly studyShown = inject(StudyModeService).shown
  /** Whether the list of study mode's keys is on offer. */
  readonly shortcuts = input(false)
  /** The text's size and range, or null until it is known. */
  readonly textSize = input<TextSize | null>(null)
  /** The justified/ragged button, for a page with no view mode that sets its text so too. */
  readonly alignText = input(false)
  readonly atMinSize = computed(() => {
    const size = this.textSize()
    return !!size && size.percent <= size.min
  })
  readonly atMaxSize = computed(() => {
    const size = this.textSize()
    return !!size && size.percent >= size.max
  })

  readonly decreaseFontSize = output<void>()
  readonly increaseFontSize = output<void>()
  readonly toggleViewMode = output<void>()
  readonly bookmarks = output<void>()
  readonly myNotes = output<void>()
  readonly toggleStudyMode = output<void>()
  readonly openShortcuts = output<void>()
  readonly toggleAutoScrollControls = output<void>()
  /**
   * The chapter's +365 audio, apart from auto-scroll (owner): null where the
   * chapter has none, else whether its player is open.
   */
  readonly listening = input<boolean | null>(null)
  readonly listen = output<void>()
  readonly share = output<void>()
  readonly about = output<void>()
  readonly reportProblem = output<void>()

  readonly privacyPolicyUrl = PRIVACY_POLICY_URL
  /** Where the page can't share (desktop browsers), the link can be copied. */
  readonly canCopyLink =
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function"
  /** Browsers that can't prompt (iOS, Firefox) get the tutorial's steps instead. */
  readonly canInstall = toSignal(this.pwaInstallService.canPromptInstall$, {
    requireSync: true,
  })
  /** The native app's store for this phone or tablet, if it has one. */
  readonly appStore = this.appPromo.deviceStore("menu")
  /** Read at each check: installing the website mid-visit changes the words. */
  get appStoreLabel(): string {
    return this.appStore ? this.appPromo.menuLabel(this.appStore) : ""
  }

  /** For the page's trigger: the store entry tells the visitor about the app,
   *  so no prompt follows it. */
  opened(): void {
    if (this.appStore) this.appPromo.markSeen()
  }

  /** The menu link itself opens the store. */
  openAppStore(store: StoreLink): void {
    this.appPromo.trackStoreOpen(store, "menu")
  }

  /** A signal: another tab's choice has to redraw the menu. */
  private readonly theme = toSignal(this.themeService.themeMode$, {
    requireSync: true,
  })

  /** The choices of the sheet, in one line: theme, view, size. */
  get textThemeSummary(): string {
    const parts = [
      THEME_LABELS[this.theme()],
      this.viewChoice() && VIEW_LABELS[this.viewMode() ?? "scrolling"],
      !this.viewChoice() && this.alignmentChoice() && this.alignLabel,
      this.textSize() && `${this.textSize()?.percent}%`,
    ]
    return parts.filter(Boolean).join(" · ")
  }

  private get alignLabel(): string {
    return this.textAlign.ragged ? "À esquerda" : "Justificado"
  }

  /** Study mode never pages: a switch would change only what is saved. */
  private readonly viewChoice = computed(
    () =>
      this.viewMode() !== null &&
      !(this.studyMode() === "on" && this.studyShown()),
  )
  private readonly sheetView = computed(() =>
    this.viewChoice() ? this.viewMode() : null,
  )
  private readonly alignmentChoice = computed(
    () => this.viewMode() !== null || this.alignText(),
  )

  /** The sheet applies each choice as it is made; the menu has closed. */
  openTextAndTheme(): void {
    const sheet = this.bottomSheet.open(TextThemeSheetComponent, {
      data: {
        viewMode: this.sheetView,
        alignment: this.alignmentChoice(),
        textSize: this.textSize,
        toggleViewMode: () => this.toggleViewMode.emit(),
        decreaseFontSize: () => this.decreaseFontSize.emit(),
        increaseFontSize: () => this.increaseFontSize.emit(),
      } satisfies TextThemeSheetData,
      ariaLabel: "Texto e aparência",
      ariaModal: true,
      restoreFocus: MENU_BUTTON,
    })
    this.textSheet = sheet
    this.backButton.closeOnBack(sheet)
    // The summary under the entry is read at the next opening.
    sheet.afterDismissed().subscribe(() => {
      if (this.textSheet === sheet) this.textSheet = undefined
      this.cdr.markForCheck()
    })
  }

  /**
   * The header swaps menus when the window crosses the study-mode breakpoint;
   * the sheet's controls emit through this instance, so it goes with it.
   */
  ngOnDestroy(): void {
    this.textSheet?.dismiss()
  }

  async copyLink(): Promise<void> {
    try {
      const url = shareableUrl(shownLocation())
      const text = this.shareText()
      // On a line of its own, as Android's share sheet sends it.
      await navigator.clipboard.writeText(text ? `${text}\n${url}` : url)
      this.toast.show("Ligação copiada")
    } catch {
      // The browser refused; nothing was copied, so nothing to confirm.
    }
  }

  /** The +365 reading plan's page. */
  openSearch(): void {
    void this.router.navigate(["/search"])
  }

  openPlan(): void {
    void this.router.navigate(["/mais365"])
  }

  openHelp(): void {
    this.onboardingService.open("menu", MENU_BUTTON)
  }

  async install(): Promise<void> {
    const outcome = await this.pwaInstallService.promptInstall()
    // AnalyticsService.track overwrites `platform`, hence the distinct key.
    void this.analyticsService.track("pwa_install_prompt", {
      outcome,
      installPlatform: this.pwaInstallService.detectPlatform(),
    })
  }
}
