import { NgZone } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatDialog, type MatDialogRef } from "@angular/material/dialog"
import { Router } from "@angular/router"
import type {
  BackButtonListenerEvent,
  URLOpenListenerEvent,
} from "@capacitor/app"
import { Capacitor, type PluginListenerHandle } from "@capacitor/core"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import { AppComponent, EXIT_BACK_WINDOW_MS } from "./app.component"
import { AnalyticsService } from "./services/analytics.service"
import { AppPromoService } from "./services/app-promo.service"
import { BackButtonService } from "./services/back-button.service"
import { BookService } from "./services/book.service"
import { Mais365ReminderService } from "./services/mais365-reminder.service"
import { NativeShellService } from "./services/native-shell.service"
import { NotesSyncService } from "./services/notes-sync.service"
import { OfflineDataService } from "./services/offline-data.service"
import { OnboardingService } from "./services/onboarding.service"
import { PreferencesService } from "./services/preferences.service"
import { SplashService } from "./services/splash.service"
import { ToastService } from "./services/toast.service"
import { UpdatePromptService } from "./services/update-prompt.service"
import { WebSplashService } from "./services/web-splash.service"
import { createSpyObj, type SpyObj } from "./testing/spy-obj"
import { APP_PLUGIN, PAGE_HOSTNAME } from "./tokens"

describe("AppComponent", () => {
  let routerSpy: SpyObj<Router>
  let ngZone: NgZone
  /** Where the page is served from (PAGE_HOSTNAME). */
  let pageHostname: string
  // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
  let mockAppPlugin: SpyObj<any>
  let onboardingSpy: SpyObj<OnboardingService>
  let nativeShellSpy: SpyObj<NativeShellService>
  let dialogStub: {
    openDialogs: MatDialogRef<unknown>[]
  }
  let toastSpy: SpyObj<ToastService>
  let appPromoSpy: SpyObj<AppPromoService>
  let books$: Subject<Book[]>
  let updatePromptSpy: SpyObj<UpdatePromptService>
  let notesSyncSpy: SpyObj<NotesSyncService>
  const reminders = vi.fn(() => ({}))

  beforeEach(async () => {
    pageHostname = "localhost"
    routerSpy = createSpyObj("Router", ["navigateByUrl", "navigate"])
    mockAppPlugin = createSpyObj("App", [
      "addListener",
      "minimizeApp",
      "getLaunchUrl",
    ])
    mockAppPlugin.getLaunchUrl.mockResolvedValue({})
    dialogStub = { openDialogs: [] }
    toastSpy = createSpyObj("ToastService", ["show"])
    appPromoSpy = createSpyObj("AppPromoService", ["scheduleOnce"])
    updatePromptSpy = createSpyObj("UpdatePromptService", ["init"])
    notesSyncSpy = createSpyObj("NotesSyncService", ["init"])

    const offlineDataSpy = createSpyObj("OfflineDataService", [
      "preloadAllBooksAndChapters",
    ])
    books$ = new Subject<Book[]>()
    const analyticsSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsSpy.track.mockResolvedValue(undefined)
    onboardingSpy = createSpyObj("OnboardingService", ["showOnFirstLaunch"])

    nativeShellSpy = createSpyObj("NativeShellService", [
      "init",
      "setNavigationBarTheme",
    ])

    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: OfflineDataService, useValue: offlineDataSpy },
        { provide: BookService, useValue: { books$ } },
        { provide: AnalyticsService, useValue: analyticsSpy },
        { provide: APP_PLUGIN, useValue: mockAppPlugin },
        { provide: OnboardingService, useValue: onboardingSpy },
        { provide: MatDialog, useValue: dialogStub },
        { provide: NativeShellService, useValue: nativeShellSpy },
        { provide: ToastService, useValue: toastSpy },
        { provide: AppPromoService, useValue: appPromoSpy },
        { provide: UpdatePromptService, useValue: updatePromptSpy },
        { provide: Mais365ReminderService, useFactory: reminders },
        { provide: NotesSyncService, useValue: notesSyncSpy },
        { provide: PAGE_HOSTNAME, useFactory: () => pageHostname },
      ],
    }).compileComponents()

    ngZone = TestBed.inject(NgZone)
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
  })

  // Nothing else starts it: without this the notes would never sync.
  it("starts the notes' iCloud sync", () => {
    mockAppPlugin.addListener.mockResolvedValue({ remove: () => {} })
    TestBed.createComponent(AppComponent).detectChanges()

    expect(notesSyncSpy.init).toHaveBeenCalledOnce()
  })

  // Nothing else takes the installed website's splash down, and the welcome
  // only waits for one that is already up.
  it("starts the splash before the welcome", () => {
    mockAppPlugin.addListener.mockResolvedValue({ remove: () => {} })
    const splash = vi.spyOn(TestBed.inject(WebSplashService), "init")
    TestBed.createComponent(AppComponent).detectChanges()

    expect(splash).toHaveBeenCalledOnce()
    expect(splash.mock.invocationCallOrder[0]).toBeLessThan(
      onboardingSpy.showOnFirstLaunch.mock.invocationCallOrder[0],
    )
  })

  // Nothing else asks for these two: ThemeService applies the saved theme, and
  // PwaInstallService must catch the one-shot `beforeinstallprompt`.
  it("drops the half of a double tap that its first half left astray", () => {
    mockAppPlugin.addListener.mockResolvedValue({ remove: () => {} })
    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()
    const [button, behind] = ["button", "a"].map((name) =>
      fixture.nativeElement.appendChild(document.createElement(name)),
    )
    const clicked = vi.fn()
    behind.addEventListener("click", clicked)
    for (const target of [button, behind]) {
      target.dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 1 }),
      )
    }
    expect(clicked).not.toHaveBeenCalled()
  })

  it("creates the theme and install services at startup", () => {
    const savedTheme = vi
      .spyOn(PreferencesService.prototype, "getTheme")
      .mockReturnValue(undefined as unknown as null)
    const listen = vi.spyOn(window, "addEventListener")

    TestBed.createComponent(AppComponent)

    expect(savedTheme).toHaveBeenCalled()
    expect(listen).toHaveBeenCalledWith(
      "beforeinstallprompt",
      expect.any(Function),
    )
  })

  // Early, for the apps' notification taps and resumes: nothing else asks.
  it("creates the reminder service at startup", () => {
    reminders.mockClear()
    TestBed.createComponent(AppComponent)
    expect(reminders).toHaveBeenCalled()
  })

  it("should create the app", () => {
    const fixture = TestBed.createComponent(AppComponent)
    const app = fixture.componentInstance
    expect(app).toBeTruthy()
  })

  describe("Vercel Speed Insights", () => {
    const speedInsightsScripts = () =>
      document.head.querySelectorAll('script[src*="speed-insights"]')

    beforeEach(() => {
      for (const script of Array.from(speedInsightsScripts())) script.remove()

      // Never let the real script run: all spec files share this page, so it
      // stays, and its web-vitals calls requestIdleCallback with a timeout. A
      // fake clock files that under setTimeout, and the next visibilitychange
      // cancels it: an unhandled error in whichever spec is running by then.
      const append = document.head.appendChild.bind(document.head)
      vi.spyOn(document.head, "appendChild").mockImplementation(
        <T extends Node>(node: T): T => {
          if (node instanceof HTMLScriptElement) node.type = "text/plain"
          return append(node)
        },
      )
    })

    const servedFrom = (hostname: string) => {
      pageHostname = hostname
    }

    it("is not loaded in the native apps", () => {
      servedFrom("localhost")
      TestBed.createComponent(AppComponent)
      expect(speedInsightsScripts().length).toBe(0)
    })

    // The website is nginx: the script 404'd on every page.
    it("is not loaded on the website", () => {
      ;(Capacitor.isNativePlatform as Mock).mockReturnValue(false)
      servedFrom("biblia.capuchinhos.org")
      TestBed.createComponent(AppComponent)
      expect(speedInsightsScripts().length).toBe(0)
    })

    it("is loaded on the Vercel deployment", () => {
      ;(Capacitor.isNativePlatform as Mock).mockReturnValue(false)
      servedFrom("bible-app-ten-psi.vercel.app")
      TestBed.createComponent(AppComponent)
      expect(speedInsightsScripts().length).toBe(1)
      expect(speedInsightsScripts()[0].getAttribute("type")).toBe("text/plain")
    })
  })

  it("should set up the native shell on init", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    TestBed.createComponent(AppComponent).detectChanges()

    expect(nativeShellSpy.init).toHaveBeenCalled()
  })

  // Android's Back is the app's own; the browser's closes panels on the website.
  it("has the browser's Back close panels on the website only", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)
    const closeOnBrowserBack = vi
      .spyOn(TestBed.inject(BackButtonService), "closeOnBrowserBack")
      .mockImplementation(() => {})

    TestBed.createComponent(AppComponent).detectChanges()
    expect(closeOnBrowserBack).not.toHaveBeenCalled()

    ;(Capacitor.isNativePlatform as Mock).mockReturnValue(false)
    TestBed.createComponent(AppComponent).detectChanges()
    expect(closeOnBrowserBack).toHaveBeenCalledTimes(1)
  })

  it("should send app_open event on init", async () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()
    await fixture.whenStable()

    const analyticsService = TestBed.inject(AnalyticsService)
    expect(analyticsService.track).toHaveBeenCalledWith("app_open")
  })

  // On 2G the Bible's download, queued ahead of the book list, made it
  // time out: «Não foi possível carregar a Bíblia» on a first launch.
  it("preloads books for offline use once the book list is in", async () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()
    await fixture.whenStable()

    const offlineDataService = TestBed.inject(OfflineDataService)
    expect(offlineDataService.preloadAllBooksAndChapters).not.toHaveBeenCalled()
    books$.next([])
    expect(offlineDataService.preloadAllBooksAndChapters).toHaveBeenCalledWith()
  })

  // The splash waits for the requests under way: it stayed over the text.
  it("preloads books only once the splash is gone", async () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)
    const splash = TestBed.inject(SplashService)
    splash.shown()

    TestBed.createComponent(AppComponent).detectChanges()
    books$.next([])
    const { preloadAllBooksAndChapters } = TestBed.inject(OfflineDataService)
    expect(preloadAllBooksAndChapters).not.toHaveBeenCalled()

    splash.gone()
    expect(preloadAllBooksAndChapters).toHaveBeenCalledTimes(1)
  })

  it("should route a title-only share to search with q", async () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)
    const originalUrl = window.location.href
    history.replaceState(null, "", "/?title=Salmo%2023")

    try {
      const fixture = TestBed.createComponent(AppComponent)
      fixture.detectChanges()
      await fixture.whenStable()

      expect(routerSpy.navigate).toHaveBeenCalledWith(["/search"], {
        queryParams: { q: "Salmo 23" },
        replaceUrl: false,
      })
    } finally {
      history.replaceState(null, "", originalUrl)
    }
  })

  // A share sheet that sends every field emits "" for the empty ones, and ??
  // treats "" as a value — the share then went nowhere.
  it("should route a share with empty text and url to search with the title", async () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)
    const originalUrl = window.location.href
    history.replaceState(null, "", "/?text=&url=&title=Salmo%2023")

    try {
      const fixture = TestBed.createComponent(AppComponent)
      fixture.detectChanges()
      await fixture.whenStable()

      expect(routerSpy.navigate).toHaveBeenCalledWith(["/search"], {
        queryParams: { q: "Salmo 23" },
        replaceUrl: false,
      })
    } finally {
      history.replaceState(null, "", originalUrl)
    }
  })

  it("should offer the onboarding wizard on first launch", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()

    expect(onboardingSpy.showOnFirstLaunch).toHaveBeenCalled()
  })

  it("should offer the native app once to visitors past onboarding", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    TestBed.createComponent(AppComponent).detectChanges()

    expect(appPromoSpy.scheduleOnce).toHaveBeenCalled()
  })

  it("should start watching for a new version on startup", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    TestBed.createComponent(AppComponent).detectChanges()

    expect(updatePromptSpy.init).toHaveBeenCalled()
  })

  it("should setup app links listener on native platform", () => {
    mockAppPlugin.addListener.mockResolvedValue({
      remove: async () => {},
    } as unknown as PluginListenerHandle)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges() // triggers ngOnInit

    expect(mockAppPlugin.addListener).toHaveBeenCalledWith(
      "appUrlOpen",
      expect.any(Function),
    )
  })

  it("should route to correct path when valid app link is opened", async () => {
    let capturedCallback: (event: URLOpenListenerEvent) => void = () => {}
    mockAppPlugin.addListener.mockImplementation(((
      eventName: string,
      callback: (event: URLOpenListenerEvent) => void,
    ) => {
      if (eventName === "appUrlOpen") {
        capturedCallback = callback
      }
      return Promise.resolve({
        remove: async () => {},
      } as unknown as PluginListenerHandle)
      // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
    }) as any)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()

    expect(mockAppPlugin.addListener).toHaveBeenCalledWith(
      "appUrlOpen",
      expect.any(Function),
    )

    const mockEvent: URLOpenListenerEvent = {
      url: "https://biblia.capuchinhos.org/book/gn/1?query=test#hash",
    }

    ngZone.run(() => {
      capturedCallback(mockEvent)
    })

    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith(
      "/book/gn/1?query=test#hash",
      { replaceUrl: false, info: "opened-link" },
    )
  })

  describe("the link that launched the app", () => {
    const link = "https://biblia.capuchinhos.org/indice/amor"
    let openUrl: (event: URLOpenListenerEvent) => void
    /** Answers the second getLaunchUrl, which comes after any held link. */
    let answerAfterHeldLink: () => void

    beforeEach(() => {
      openUrl = () => {}
      mockAppPlugin.getLaunchUrl.mockResolvedValueOnce({ url: link })
      mockAppPlugin.getLaunchUrl.mockReturnValueOnce(
        new Promise((resolve) => {
          answerAfterHeldLink = () => resolve({ url: link })
        }),
      )
      mockAppPlugin.addListener.mockImplementation(((
        eventName: string,
        callback: (event: URLOpenListenerEvent) => void,
      ) => {
        if (eventName === "appUrlOpen") openUrl = callback
        return Promise.resolve({
          remove: async () => {},
        } as unknown as PluginListenerHandle)
        // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
      }) as any)
      TestBed.createComponent(AppComponent).detectChanges()
    })

    // A cold link pushed onto "/", so Back showed the last passage read
    // before the exit toast.
    it("opens in place of the start page", async () => {
      await Promise.resolve()
      ngZone.run(() => openUrl({ url: link }))
      answerAfterHeldLink()
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith("/indice/amor", {
        replaceUrl: true,
        info: "opened-link",
      })

      // The same link again, from a running app, is a page of its own.
      ngZone.run(() => openUrl({ url: link }))
      expect(routerSpy.navigateByUrl).toHaveBeenLastCalledWith("/indice/amor", {
        replaceUrl: false,
        info: "opened-link",
      })
    })

    // An activity recreated from saved state still reports its launch URL,
    // but MainActivity drops the replayed link: tapping it later replaced
    // the passage being read.
    it("is a page of its own once the start has passed without it", async () => {
      answerAfterHeldLink()
      await new Promise((resolve) => setTimeout(resolve))
      ngZone.run(() => openUrl({ url: link }))
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith("/indice/amor", {
        replaceUrl: false,
        info: "opened-link",
      })
    })
  })

  // MainActivity rewrites a share that starts the app into a share-target URL
  // on the root; Back from what it opens showed the last passage read.
  describe("the share that launched the app", () => {
    let openUrl: (event: URLOpenListenerEvent) => void

    const launchWith = async (link: string) => {
      openUrl = () => {}
      mockAppPlugin.getLaunchUrl.mockResolvedValueOnce({ url: link })
      mockAppPlugin.getLaunchUrl.mockReturnValueOnce(new Promise(() => {}))
      mockAppPlugin.addListener.mockImplementation(((
        eventName: string,
        callback: (event: URLOpenListenerEvent) => void,
      ) => {
        if (eventName === "appUrlOpen") openUrl = callback
        return Promise.resolve({
          remove: async () => {},
        } as unknown as PluginListenerHandle)
        // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
      }) as any)
      TestBed.createComponent(AppComponent).detectChanges()
      await Promise.resolve()
      ngZone.run(() => openUrl({ url: link }))
    }

    it("opens its search in place of the start page", async () => {
      await launchWith("https://biblia.capuchinhos.org/?text=amai-vos")
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/search"], {
        queryParams: { q: "amai-vos" },
        replaceUrl: true,
      })
    })

    it("opens its link in place of the start page", async () => {
      await launchWith(
        `https://biblia.capuchinhos.org/?text=${encodeURIComponent(
          "Lê isto: https://biblia.capuchinhos.org/mc/7",
        )}`,
      )
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith("/mc/7", {
        replaceUrl: true,
        info: "opened-link",
      })
    })
  })

  it("should not route when invalid domain app link is opened", async () => {
    let capturedCallback: (event: URLOpenListenerEvent) => void = () => {}
    mockAppPlugin.addListener.mockImplementation(((
      eventName: string,
      callback: (event: URLOpenListenerEvent) => void,
    ) => {
      if (eventName === "appUrlOpen") {
        capturedCallback = callback
      }
      return Promise.resolve({
        remove: async () => {},
      } as unknown as PluginListenerHandle)
      // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
    }) as any)

    const fixture = TestBed.createComponent(AppComponent)
    fixture.detectChanges()

    expect(mockAppPlugin.addListener).toHaveBeenCalledWith(
      "appUrlOpen",
      expect.any(Function),
    )

    const mockEvent: URLOpenListenerEvent = {
      url: "https://other-domain.dev/book/gn/1",
    }

    ngZone.run(() => {
      capturedCallback(mockEvent)
    })

    expect(routerSpy.navigateByUrl).not.toHaveBeenCalled()
  })

  describe("Android back button", () => {
    let backButton: (event: BackButtonListenerEvent) => void

    beforeEach(() => {
      backButton = () => expect.fail("backButton listener was not registered")
      mockAppPlugin.addListener.mockImplementation(((
        eventName: string,
        callback: (event: BackButtonListenerEvent) => void,
      ) => {
        if (eventName === "backButton") backButton = callback
        return Promise.resolve({
          remove: async () => {},
        } as unknown as PluginListenerHandle)
        // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
      }) as any)
      TestBed.createComponent(AppComponent).detectChanges()
    })

    it("closes the topmost dialog first", () => {
      const lower = createSpyObj<MatDialogRef<unknown>>("MatDialogRef", [
        "close",
      ])
      const top = createSpyObj<MatDialogRef<unknown>>("MatDialogRef", ["close"])
      dialogStub.openDialogs = [lower, top]
      const closePanel = vi.fn().mockName("closePanel").mockReturnValue(true)
      const unregister = TestBed.inject(BackButtonService).register(closePanel)
      const historyBack = vi
        .spyOn(window.history, "back")
        .mockReturnValue(undefined)

      backButton({ canGoBack: true })

      expect(top.close).toHaveBeenCalled()
      expect(lower.close).not.toHaveBeenCalled()
      expect(closePanel).not.toHaveBeenCalled()
      expect(historyBack).not.toHaveBeenCalled()
      unregister()
    })

    it("goes back in history when it can", () => {
      const historyBack = vi
        .spyOn(window.history, "back")
        .mockReturnValue(undefined)

      backButton({ canGoBack: true })

      expect(historyBack).toHaveBeenCalled()
      expect(mockAppPlugin.minimizeApp).not.toHaveBeenCalled()
    })

    // On a fresh launch, the WebView skips on Back a page opened from the
    // native bars before any tap on the page, and says it can't go back.
    it("goes back to a page the WebView skips, by the app's own count", () => {
      const historyBack = vi
        .spyOn(window.history, "back")
        .mockReturnValue(undefined)
      const state = window.history.state
      window.history.replaceState({ ...state, appDepth: 1 }, "")
      try {
        backButton({ canGoBack: false })
      } finally {
        window.history.replaceState(state, "")
      }

      expect(historyBack).toHaveBeenCalled()
      expect(toastSpy.show).not.toHaveBeenCalled()
    })

    it("closes a registered panel, such as the book drawer, before going back", () => {
      const closeDrawer = vi.fn().mockName("closeDrawer").mockReturnValue(true)
      const unregister = TestBed.inject(BackButtonService).register(closeDrawer)
      const historyBack = vi
        .spyOn(window.history, "back")
        .mockReturnValue(undefined)

      backButton({ canGoBack: true })

      expect(closeDrawer).toHaveBeenCalled()
      expect(historyBack).not.toHaveBeenCalled()
      unregister()
    })

    // A single back used to leave from the first screen, so a stray back
    // gesture dropped the reader out of the app.
    it("sends the app to the background on a second back from the first screen", async () => {
      vi.useFakeTimers()
      const historyBack = vi
        .spyOn(window.history, "back")
        .mockReturnValue(undefined)

      backButton({ canGoBack: false })
      expect(mockAppPlugin.minimizeApp).not.toHaveBeenCalled()
      expect(toastSpy.show).toHaveBeenCalledTimes(1)
      expect(toastSpy.show).toHaveBeenCalledWith(
        "Volte atrás outra vez para sair.",
        { action: "", duration: EXIT_BACK_WINDOW_MS },
      )

      await vi.advanceTimersByTimeAsync(EXIT_BACK_WINDOW_MS - 1)
      backButton({ canGoBack: false })

      expect(historyBack).not.toHaveBeenCalled()
      expect(mockAppPlugin.minimizeApp).toHaveBeenCalledTimes(1)
    })

    it("leaves on one back while the splash holds the warning back", () => {
      TestBed.inject(SplashService).shown()
      backButton({ canGoBack: false })

      expect(mockAppPlugin.minimizeApp).toHaveBeenCalledTimes(1)
      expect(toastSpy.show).not.toHaveBeenCalled()
    })

    it("only warns again when the second back comes too late", async () => {
      vi.useFakeTimers()
      backButton({ canGoBack: false })
      await vi.advanceTimersByTimeAsync(EXIT_BACK_WINDOW_MS)
      backButton({ canGoBack: false })

      expect(mockAppPlugin.minimizeApp).not.toHaveBeenCalled()
      expect(toastSpy.show).toHaveBeenCalledTimes(2)
    })

    it("needs two backs again after a back that closed a panel in between", async () => {
      vi.useFakeTimers()
      backButton({ canGoBack: false })
      const unregister = TestBed.inject(BackButtonService).register(() => true)
      backButton({ canGoBack: false })
      unregister()
      backButton({ canGoBack: false })

      expect(mockAppPlugin.minimizeApp).not.toHaveBeenCalled()
      expect(toastSpy.show).toHaveBeenCalledTimes(2)
    })

    it("needs two backs again after coming back to the app", async () => {
      vi.useFakeTimers()
      backButton({ canGoBack: false })
      backButton({ canGoBack: false })
      backButton({ canGoBack: false })

      expect(mockAppPlugin.minimizeApp).toHaveBeenCalledTimes(1)
      expect(toastSpy.show).toHaveBeenCalledTimes(2)
    })
  })

  describe("shares from other apps", () => {
    let openUrl: (url: string) => void

    beforeEach(() => {
      let capturedCallback: (event: URLOpenListenerEvent) => void = () => {}
      mockAppPlugin.addListener.mockImplementation(((
        eventName: string,
        callback: (event: URLOpenListenerEvent) => void,
      ) => {
        if (eventName === "appUrlOpen") capturedCallback = callback
        return Promise.resolve({
          remove: async () => {},
        } as unknown as PluginListenerHandle)
        // biome-ignore lint/suspicious/noExplicitAny: Mocking Capacitor plugin
      }) as any)
      TestBed.createComponent(AppComponent).detectChanges()
      openUrl = (url) => ngZone.run(() => capturedCallback({ url }))
    })

    // MainActivity rewrites Android share intents into this URL; routing it
    // as a plain page left the app on the home screen.
    it("searches for shared text delivered as an app URL", () => {
      openUrl(
        "https://biblia.capuchinhos.org/?text=amai-vos%20uns%20aos%20outros",
      )
      expect(routerSpy.navigate).toHaveBeenCalledWith(["/search"], {
        queryParams: { q: "amai-vos uns aos outros" },
        replaceUrl: false,
      })
      expect(routerSpy.navigateByUrl).not.toHaveBeenCalled()
    })

    // Android share sheets put the link inside the text, often mid-sentence.
    it("opens a link to this site found inside shared text", () => {
      openUrl(
        `https://biblia.capuchinhos.org/?text=${encodeURIComponent(
          "Lê isto: https://biblia.capuchinhos.org/mc/7.",
        )}`,
      )
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith("/mc/7", {
        replaceUrl: false,
        info: "opened-link",
      })
      expect(routerSpy.navigate).not.toHaveBeenCalled()
    })

    it("still opens plain app links on the root", () => {
      openUrl("https://biblia.capuchinhos.org/?ref=x")
      expect(routerSpy.navigateByUrl).toHaveBeenCalledWith("/?ref=x", {
        replaceUrl: false,
        info: "opened-link",
      })
    })
  })
})
