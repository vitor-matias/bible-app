import { isPlatformBrowser } from "@angular/common"
import { Injectable, inject, PLATFORM_ID } from "@angular/core"
import { MatBottomSheet } from "@angular/material/bottom-sheet"
import { MatDialog } from "@angular/material/dialog"
import { MatSnackBar } from "@angular/material/snack-bar"
import { Capacitor } from "@capacitor/core"
import {
  AppPromptSnackComponent,
  type AppPromptSnackData,
} from "../components/app-prompt-snackbar/app-prompt-snackbar.component"
import type { StoreApps } from "../config"
import { STORE_APPS } from "../tokens"
import { AnalyticsService } from "./analytics.service"
import { NetworkService } from "./network.service"
import { PreferencesService } from "./preferences.service"
import { type InstallPlatform, PwaInstallService } from "./pwa-install.service"

/** Where on the website a visitor was sent to a store, for the analytics. */
export type StoreSource = "onboarding" | "prompt" | "menu"

export interface StoreLink {
  store: "app_store" | "play"
  url: string
  /**
   * The store's official badge for the install step, self-hosted and used
   * unaltered, as both stores' badge guidelines require.
   */
  badge: string
  /** The badge's own words, as its alt text. */
  label: string
  /**
   * The menu entry inside the installed website, which its user already
   * calls "the app": what is new is the store's.
   */
  newApp: string
}

/** Long enough into a visit that the visitor has started reading. */
export const PROMPT_DELAY_MS = 30_000
export const PROMPT_DURATION_MS = 12_000

/**
 * The store listing for a platform, or null while it has none. Play's
 * referrer reaches its acquisition reports, which then tell the website's
 * installs apart by where they came from.
 */
export function storeLink(
  platform: InstallPlatform,
  apps: StoreApps,
  source: StoreSource,
): StoreLink | null {
  if (platform === "ios" && apps.appStoreId) {
    return {
      store: "app_store",
      url: `https://apps.apple.com/app/id${encodeURIComponent(apps.appStoreId)}`,
      badge: "imgs/badges/app-store-pt-pt.svg",
      label: "Descarregar na App Store",
      newApp: "Nova aplicação na App Store",
    }
  }
  if (platform === "android" && apps.playPackage) {
    const referrer = `utm_source=web&utm_medium=${source}`
    return {
      store: "play",
      url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(apps.playPackage)}&referrer=${encodeURIComponent(referrer)}`,
      badge: "imgs/badges/google-play-pt.png",
      label: "Obter no Google Play",
      newApp: "Nova aplicação no Google Play",
    }
  }
  return null
}

/**
 * Points website visitors on phones and tablets at the native apps: the
 * install step's store button, a menu entry, and a one-time prompt for those
 * who went through onboarding before the apps existed. Never inside the apps.
 */
@Injectable({
  providedIn: "root",
})
export class AppPromoService {
  private readonly apps = inject(STORE_APPS)
  private readonly pwaInstall = inject(PwaInstallService)
  private readonly preferences = inject(PreferencesService)
  private readonly analytics = inject(AnalyticsService)
  private readonly snackBar = inject(MatSnackBar)
  private readonly dialog = inject(MatDialog)
  private readonly bottomSheet = inject(MatBottomSheet)
  private readonly network = inject(NetworkService)
  private readonly platformId = inject(PLATFORM_ID)
  /** Held so the browser can't discard a badge before it's needed. */
  private readonly preloadedBadges = new Map<string, HTMLImageElement>()

  storeFor(platform: InstallPlatform, source: StoreSource): StoreLink | null {
    if (Capacitor.isNativePlatform()) return null
    return storeLink(platform, this.apps, source)
  }

  /** The store for the device in hand, if it has one. */
  deviceStore(source: StoreSource): StoreLink | null {
    return this.storeFor(this.pwaInstall.detectPlatform(), source)
  }

  /** Fetches a store's badge ahead of showing it, so it doesn't pop in. */
  preloadBadge(platform: InstallPlatform): void {
    const badge = this.storeFor(platform, "prompt")?.badge
    if (!badge || this.preloadedBadges.has(badge)) return
    const image = new Image()
    image.src = badge
    this.preloadedBadges.set(badge, image)
  }

  /** The menu entry's words for a store link. */
  menuLabel(link: StoreLink): string {
    return this.pwaInstall.isInstalled ? link.newApp : "Instalar a aplicação"
  }

  /** The visitor has been shown the app for their device: no prompt now. */
  markSeen(): void {
    this.preferences.setAppPromoSeen(true)
  }

  trackStoreOpen(link: StoreLink, source: StoreSource): void {
    void this.analytics.track("app_store_open", { store: link.store, source })
  }

  /**
   * Schedules the prompt for a visitor who has already been through
   * onboarding (whose install step now shows the store), or was offered it
   * on an earlier visit, once, on a device with a store app.
   */
  scheduleOnce(): boolean {
    if (!isPlatformBrowser(this.platformId)) return false
    if (!this.canPrompt()) return false
    this.preloadBadge(this.pwaInstall.detectPlatform())
    setTimeout(() => this.showPrompt(), PROMPT_DELAY_MS)
    return true
  }

  private canPrompt(): boolean {
    return (
      !!this.deviceStore("prompt") &&
      (this.preferences.getOnboardingSeen() ||
        this.preferences.getTourOffered()) &&
      !this.preferences.getAppPromoSeen()
    )
  }

  private showPrompt(): void {
    // Re-check: onboarding's install step may have shown the store meanwhile.
    if (!this.canPrompt()) return
    // Don't cover a dialog or sheet, replace another message such as "Voltar
    // para…", or be spent offline or in a background tab: the next visit tries
    // again.
    if (
      this.dialog.openDialogs.length > 0 ||
      // shortcut: Material has no public "is one open"; if an upgrade drops
      // these accessors the build fails, then track them ourselves.
      this.bottomSheet._openedBottomSheetRef ||
      this.snackBar._openedSnackBarRef ||
      this.network.isOffline ||
      document.visibilityState === "hidden"
    ) {
      return
    }

    const link = this.deviceStore("prompt")
    if (!link) return
    this.markSeen()
    void this.analytics.track("app_prompt_shown", { store: link.store })
    this.snackBar.openFromComponent(AppPromptSnackComponent, {
      data: {
        // Beside the badge, which names the store. Inside the installed
        // website, which its user already calls "the app", the news is the
        // store's.
        message: this.pwaInstall.isInstalled
          ? "Nova aplicação"
          : "Leia na aplicação",
        link,
        onOpen: () => this.trackStoreOpen(link, "prompt"),
      } satisfies AppPromptSnackData,
      duration: PROMPT_DURATION_MS,
    })
  }
}
