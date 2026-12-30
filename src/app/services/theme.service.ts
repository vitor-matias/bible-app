import { isPlatformBrowser } from "@angular/common"
import { DestroyRef, Injectable, inject, PLATFORM_ID } from "@angular/core"
import { BehaviorSubject } from "rxjs"
import { AnalyticsService } from "./analytics.service"
import { NativeShellService } from "./native-shell.service"
import { PreferencesService } from "./preferences.service"

export type ThemeMode = "light" | "dark" | "system"

@Injectable({
  providedIn: "root",
})
export class ThemeService {
  private preferencesService = inject(PreferencesService)
  private analyticsService = inject(AnalyticsService)

  private readonly platformId = inject(PLATFORM_ID)
  private readonly nativeShell = inject(NativeShellService)
  private themeMode = new BehaviorSubject<ThemeMode>("system")
  // window/document are absent while server-rendering; the server output
  // stays on the default (light) theme and the browser applies the real one.
  private nightModeQuery = !isPlatformBrowser(this.platformId)
    ? null
    : window.matchMedia("(prefers-color-scheme: dark)")

  constructor() {
    // Check localStorage for saved theme preference
    const savedTheme = this.preferencesService.getTheme()

    if (savedTheme) {
      this.themeMode.next(savedTheme)
    } else {
      this.themeMode.next("system")
    }

    this.applyTheme(this.themeMode.value)

    // Watch for system theme changes
    const handler = () => {
      if (this.themeMode.value === "system") {
        this.applyTheme("system")
      }
    }
    // No query while server rendering: nothing to watch.
    if (this.nightModeQuery?.addEventListener) {
      this.nightModeQuery.addEventListener("change", handler)
    } else {
      this.nightModeQuery?.addListener(handler)
    }

    // Chosen in another tab: this one follows, or its menu would show, and the
    // next choice start from, a theme no longer the reader's.
    if (isPlatformBrowser(this.platformId)) {
      const onStorage = ({ key }: StorageEvent) => {
        if (key !== "theme" && key !== null) return
        this.themeMode.next(this.preferencesService.getTheme() ?? "system")
        this.applyTheme(this.themeMode.value)
      }
      window.addEventListener("storage", onStorage)
      inject(DestroyRef).onDestroy(() =>
        window.removeEventListener("storage", onStorage),
      )
    }
  }

  themeMode$ = this.themeMode.asObservable()

  get currentMode(): ThemeMode {
    return this.themeMode.value
  }

  toggleTheme(): void {
    const modes: ThemeMode[] = ["light", "dark", "system"]
    const currentIndex = modes.indexOf(this.themeMode.value)
    this.setTheme(modes[(currentIndex + 1) % modes.length])
  }

  /**
   * Choosing the theme already on does nothing: not saved again, and not
   * counted as a change.
   */
  setTheme(mode: ThemeMode): void {
    if (mode === this.themeMode.value) return
    this.themeMode.next(mode)
    this.applyTheme(mode)
    this.preferencesService.setTheme(mode)

    void this.analyticsService.track(`theme-${mode}`)
  }

  private applyTheme(mode: ThemeMode): void {
    if (!isPlatformBrowser(this.platformId)) return
    let isDark = false
    if (mode === "system") {
      isDark = this.nightModeQuery?.matches ?? false
    } else {
      isDark = mode === "dark"
    }
    document.documentElement.classList.toggle("dark-theme", isDark)
    this.nativeShell.setNavigationBarTheme(isDark)
  }
}
