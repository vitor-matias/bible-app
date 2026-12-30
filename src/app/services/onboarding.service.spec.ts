import { signal } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { MatDialog, type MatDialogRef } from "@angular/material/dialog"
import {
  type Event,
  NavigationEnd,
  NavigationStart,
  Router,
} from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import {
  OnboardingComponent,
  type OnboardingResult,
} from "../components/onboarding/onboarding.component"
import type { NativeOnboardingStep } from "../components/onboarding/onboarding-content"
import { createSpyObj, lastCall, type SpyObj } from "../testing/spy-obj"
import { AnalyticsService } from "./analytics.service"
import { NativeChromeService } from "./native-chrome.service"
import {
  FIRST_LAUNCH_DELAY_MS,
  HOME_REDIRECT_WAIT_MS,
  OnboardingService,
} from "./onboarding.service"
import { PodcastPlayerService } from "./podcast-player.service"
import { PreferencesService } from "./preferences.service"
import { SplashService } from "./splash.service"

describe("OnboardingService", () => {
  let service: OnboardingService
  let dialogSpy: SpyObj<MatDialog>
  let dialogRefSpy: SpyObj<MatDialogRef<OnboardingComponent>>
  let preferencesSpy: SpyObj<PreferencesService>
  let analyticsSpy: SpyObj<AnalyticsService>
  let afterClosed$: Subject<OnboardingResult | undefined>
  let routerEvents$: Subject<Event>

  beforeEach(() => {
    afterClosed$ = new Subject()
    routerEvents$ = new Subject()
    dialogRefSpy = createSpyObj("MatDialogRef", ["afterClosed"])
    dialogRefSpy.afterClosed.mockReturnValue(afterClosed$.asObservable())
    dialogSpy = createSpyObj("MatDialog", ["open"])
    dialogSpy.open.mockReturnValue(dialogRefSpy)
    preferencesSpy = createSpyObj("PreferencesService", [
      "getOnboardingSeen",
      "setOnboardingSeen",
      "getNativeBarsOnboardingSeen",
      "setNativeBarsOnboardingSeen",
      "getTourOffered",
      "setTourOffered",
    ])
    preferencesSpy.getOnboardingSeen.mockReturnValue(false)
    preferencesSpy.getNativeBarsOnboardingSeen.mockReturnValue(false)
    analyticsSpy = createSpyObj("AnalyticsService", ["track"])
    analyticsSpy.track.mockResolvedValue(undefined)

    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialog, useValue: dialogSpy },
        { provide: PreferencesService, useValue: preferencesSpy },
        { provide: AnalyticsService, useValue: analyticsSpy },
        { provide: Router, useValue: { events: routerEvents$ } },
      ],
    })
    service = TestBed.inject(OnboardingService)
  })

  describe("showOnFirstLaunch", () => {
    it("opens the wizard on a first visit once the reader has had time to paint", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/livros")).toBe(true)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      const [component, config] = lastCall(vi.mocked(dialogSpy.open))
      expect(component).toBe(OnboardingComponent)
      // The wizard reads no dialog data; the source only feeds analytics.
      expect(config?.data).toBeUndefined()
      expect(analyticsSpy.track).toHaveBeenCalledWith("onboarding_open", {
        source: "first_launch",
      })
    })

    it("waits for the installed website's splash to go", async () => {
      vi.useFakeTimers()
      let gone = () => {}
      vi.spyOn(TestBed.inject(SplashService), "whenGone").mockImplementation(
        (action) => {
          gone = action
        },
      )
      service.showOnFirstLaunch("", "/livros")
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS * 2)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      gone()
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledOnce()
    })

    it("stays quiet once the wizard has been seen", async () => {
      vi.useFakeTimers()
      preferencesSpy.getOnboardingSeen.mockReturnValue(true)

      expect(service.showOnFirstLaunch("")).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      expect(dialogSpy.open).not.toHaveBeenCalled()
    })

    it("does not reopen once the timer fires after the wizard was already seen", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/livros")).toBe(true)

      // The user opens the wizard from the menu and dismisses it before the
      // first-launch timer fires, which marks it seen — the stale timer must
      // not undo that and reopen it a moment later.
      service.open("menu")
      preferencesSpy.getOnboardingSeen.mockReturnValue(true)
      afterClosed$.next(undefined)
      dialogSpy.open.mockClear()

      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      expect(dialogSpy.open).not.toHaveBeenCalled()
    })

    it("does not get in the way of a share-target launch", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("?text=Jo%203,16")).toBe(false)
      expect(
        service.showOnFirstLaunch(
          "?url=https%3A%2F%2Fbiblia.capuchinhos.org%2Fjo%2F3",
        ),
      ).toBe(false)
      // A share sheet that only sends a title (no url/text) is still a share,
      // matching AppComponent.handleShareTarget's three-field detection.
      expect(service.showOnFirstLaunch("?title=Salmo%2023")).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      expect(dialogSpy.open).not.toHaveBeenCalled()
    })

    it("does not cover the /app landing page", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/app")).toBe(false)
      expect(service.showOnFirstLaunch("", "/app/")).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      expect(service.showOnFirstLaunch("", "/")).toBe(true)
    })

    // A shared verse opens to the verse; the tour is offered by a toast.
    it("owes a toast, not the wizard, to a first visit at a passage", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("?verseStart=16", "/jo/3")).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      expect(dialogSpy.open).not.toHaveBeenCalled()
      expect(service.firstVisitOfferOwed).toBe(true)
      service.settleFirstVisitOffer()
      expect(service.firstVisitOfferOwed).toBe(false)
    })

    // Let time out, the toast came back on every passage link opened.
    it("owes the toast no more once it was shown, on later visits too", () => {
      service.showOnFirstLaunch("", "/jo/3")
      service.settleFirstVisitOffer(true)
      expect(preferencesSpy.setTourOffered).toHaveBeenCalled()

      preferencesSpy.getTourOffered.mockReturnValue(true)
      expect(service.showOnFirstLaunch("", "/jo/3")).toBe(false)
      expect(service.firstVisitOfferOwed).toBe(false)
      // The welcome elsewhere is still to come.
      expect(service.showOnFirstLaunch("", "/livros")).toBe(true)
    })

    it("owes it again on the next visit when it was let go unseen", () => {
      service.showOnFirstLaunch("", "/jo/3")
      service.settleFirstVisitOffer()
      expect(preferencesSpy.setTourOffered).not.toHaveBeenCalled()
    })

    // «/jo/999» looks like a passage but ends on the not-found page, which
    // nothing else would settle the owed toast for.
    it("opens the wizard after all when the passage is not found", async () => {
      vi.useFakeTimers()
      service.showOnFirstLaunch("", "/jo/999")
      expect(service.firstVisitOfferOwed).toBe(true)

      service.welcomeInstead()
      expect(service.firstVisitOfferOwed).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
    })

    it("opens nothing for a not-found page when no toast is owed", async () => {
      vi.useFakeTimers()
      service.welcomeInstead()
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).not.toHaveBeenCalled()
    })

    it("owes no toast once the tour has been opened", () => {
      service.showOnFirstLaunch("", "/jo/3")
      expect(service.firstVisitOfferOwed).toBe(true)

      service.open("menu")
      expect(service.firstVisitOfferOwed).toBe(false)
    })

    it("still opens the wizard at the About page", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/sobre/1")).toBe(true)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)

      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
      expect(service.firstVisitOfferOwed).toBe(false)
    })

    // «/» is passed on to «Sobre» once the books load: on a slow first visit
    // the wizard opened first, the redirect closed it, and it counted as seen.
    it("waits at «/» for the redirect before opening", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/")).toBe(true)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS * 2)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      routerEvents$.next(new NavigationEnd(1, "/", "/"))
      routerEvents$.next(new NavigationEnd(1, "/?x=1", "/?x=1"))
      routerEvents$.next(new NavigationEnd(1, "/#f", "/#f"))
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      routerEvents$.next(new NavigationEnd(2, "/", "/sobre/1"))
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
    })

    // The books loaded after the wait: the redirect closed the open welcome
    // (DepthLocationStrategy closes the panels), and it counted as seen.
    it("brings the welcome back when a late redirect closes it", async () => {
      vi.useFakeTimers()
      service.showOnFirstLaunch("", "/")
      await vi.advanceTimersByTimeAsync(
        HOME_REDIRECT_WAIT_MS + FIRST_LAUNCH_DELAY_MS,
      )
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)

      routerEvents$.next(new NavigationStart(2, "/sobre/1"))
      routerEvents$.next(new NavigationEnd(2, "/", "/sobre/1"))
      // Closed after its exit animation, once the navigation is over.
      afterClosed$.next(undefined)
      expect(preferencesSpy.setOnboardingSeen).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(2)
    })

    it("opens at «/» anyway when no redirect comes", async () => {
      vi.useFakeTimers()
      service.showOnFirstLaunch("", "/")
      await vi.advanceTimersByTimeAsync(
        HOME_REDIRECT_WAIT_MS + FIRST_LAUNCH_DELAY_MS,
      )
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
    })

    // A theme of the index is no passage: it got only the toast.
    it("welcomes a first visit at a theme of the index", async () => {
      vi.useFakeTimers()
      expect(service.showOnFirstLaunch("", "/indice/amor")).toBe(true)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
      expect(service.firstVisitOfferOwed).toBe(false)
    })

    // /app is where new visitors arrive: skipping the wizard there left them
    // without one for the whole visit.
    it("opens once the visitor moves on from /app into the site", async () => {
      vi.useFakeTimers()
      service.showOnFirstLaunch("", "/app")

      routerEvents$.next(new NavigationEnd(1, "/app?x=1", "/app?x=1"))
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).not.toHaveBeenCalled()

      routerEvents$.next(new NavigationEnd(2, "/", "/"))
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)

      routerEvents$.next(new NavigationEnd(3, "/livros", "/livros"))
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
    })
  })

  // «Ouvir e ler» from a shared link: the reader plays the day, and the
  // wizard waited for it, covering it with nothing to pause behind.
  it("doesn't open over a +365 day playing, but after it", async () => {
    vi.useFakeTimers()
    const player = TestBed.inject(PodcastPlayerService)
    service.showOnFirstLaunch("?dia=3", "/mais365")
    player.throughEpisode.set(true)
    routerEvents$.next(new NavigationEnd(1, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).not.toHaveBeenCalled()
    player.throughEpisode.set(false)
    routerEvents$.next(new NavigationEnd(2, "/gn/2", "/gn/2"))
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).toHaveBeenCalledTimes(1)
  })

  it("holds back when a +365 day starts during the delay", async () => {
    vi.useFakeTimers()
    const player = TestBed.inject(PodcastPlayerService)
    expect(service.showOnFirstLaunch("", "/livros")).toBe(true)
    player.throughEpisode.set(true)
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).not.toHaveBeenCalled()

    player.throughEpisode.set(false)
    routerEvents$.next(new NavigationEnd(1, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).toHaveBeenCalledTimes(1)
  })

  it("schedules nothing while a +365 day plays", () => {
    TestBed.inject(PodcastPlayerService).throughEpisode.set(true)
    expect(service.showOnFirstLaunch("", "/livros")).toBe(false)
  })

  it("waits out a shared +365 link, then shows the wizard once the visitor moves on", async () => {
    vi.useFakeTimers()
    expect(service.showOnFirstLaunch("?dia=5", "/mais365")).toBe(false)
    routerEvents$.next(new NavigationEnd(1, "/mais365?dia=5", "/mais365?dia=5"))
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).not.toHaveBeenCalled()

    routerEvents$.next(new NavigationEnd(2, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).toHaveBeenCalledTimes(1)
  })

  // /365 is the page's first address, kept for links shared before: it
  // redirects, but the wizard reads the address it was opened on.
  it("waits out a shared link to /365 too", async () => {
    vi.useFakeTimers()
    expect(service.showOnFirstLaunch("?dia=120", "/365")).toBe(false)
    await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
    expect(dialogSpy.open).not.toHaveBeenCalled()
  })

  describe("open", () => {
    it("opens the wizard with an accessible, size-constrained dialog", () => {
      const ref = service.open("menu")

      expect(ref).toBe(dialogRefSpy)
      expect(dialogSpy.open).toHaveBeenCalledWith(
        OnboardingComponent,
        expect.objectContaining({
          ariaLabelledBy: "onboarding-title",
          ariaModal: true,
          maxHeight: "90vh",
          restoreFocus: true,
        }),
      )
    })

    it("gives the focus where the caller says on closing", () => {
      service.open("menu", ".menuButton")

      expect(lastCall(dialogSpy.open)?.[1]?.restoreFocus).toBe(".menuButton")
    })

    it("reuses the open dialog instead of stacking a second one", () => {
      service.open("menu")
      service.open("first_launch")

      expect(dialogSpy.open).toHaveBeenCalledTimes(1)
    })

    it("remembers the wizard as seen when it is completed", () => {
      service.open("menu")

      afterClosed$.next({ completed: true, lastStep: "install" })

      expect(preferencesSpy.setOnboardingSeen).toHaveBeenCalledWith(true)
      expect(analyticsSpy.track).toHaveBeenCalledWith("onboarding_close", {
        source: "menu",
        completed: true,
        lastStep: "install",
      })
    })

    it("remembers the wizard as seen even when dismissed with the backdrop", () => {
      service.open("first_launch")

      afterClosed$.next(undefined)

      expect(preferencesSpy.setOnboardingSeen).toHaveBeenCalledWith(true)
      expect(analyticsSpy.track).toHaveBeenCalledWith("onboarding_close", {
        source: "first_launch",
        completed: false,
        lastStep: undefined,
      })
    })

    it("can be opened again after it closes", () => {
      service.open("menu")
      afterClosed$.next(undefined)

      service.open("menu")

      expect(dialogSpy.open).toHaveBeenCalledTimes(2)
    })
  })

  // The native apps show the steps themselves instead of the dialog.
  describe("in the native apps", () => {
    let showOnboarding: Mock
    let finish: (result: OnboardingResult) => void

    beforeEach(() => {
      showOnboarding = vi
        .fn()
        .mockName("showOnboarding")
        .mockImplementation(
          () =>
            new Promise<OnboardingResult>((resolve) => {
              finish = resolve
            }),
        )
      TestBed.resetTestingModule()
      TestBed.configureTestingModule({
        providers: [
          { provide: MatDialog, useValue: dialogSpy },
          { provide: PreferencesService, useValue: preferencesSpy },
          { provide: AnalyticsService, useValue: analyticsSpy },
          {
            provide: NativeChromeService,
            useValue: { enabled: true, showOnboarding },
          },
          // Only whether a +365 day plays: the player itself isn't these specs'.
          {
            provide: PodcastPlayerService,
            useValue: { throughEpisode: signal(false) },
          },
        ],
      })
      service = TestBed.inject(OnboardingService)
    })

    it("shows the native sheet, without the install step", () => {
      expect(service.open("menu")).toBeNull()

      expect(dialogSpy.open).not.toHaveBeenCalled()
      const steps = lastCall(vi.mocked(showOnboarding))[0]
      expect(steps.map((step: { id: string }) => step.id)).toEqual([
        "welcome",
        "books",
        "tools",
        "customize",
      ])
      expect(analyticsSpy.track).toHaveBeenCalledWith("onboarding_open", {
        source: "menu",
      })
    })

    it("words it for the Android app's bars there", () => {
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android")
      service.open("menu")

      const steps: NativeOnboardingStep[] = lastCall(
        vi.mocked(showOnboarding),
      )[0]
      const customize = steps.find((step) => step.id === "customize")
      expect(customize?.intro).toContain("«Texto e aparência» (TT)")
      expect(customize?.intro).not.toContain("AA")
    })

    it("words it for the iOS app's bars elsewhere", () => {
      service.open("menu")

      const steps: NativeOnboardingStep[] = lastCall(
        vi.mocked(showOnboarding),
      )[0]
      expect(steps.find((step) => step.id === "customize")?.intro).toContain(
        "AA",
      )
    })

    it("remembers it as seen and reports how it ended", async () => {
      service.open("first_launch")
      finish({ completed: false, lastStep: "books" })
      await Promise.resolve()

      expect(preferencesSpy.setOnboardingSeen).toHaveBeenCalledWith(true)
      expect(analyticsSpy.track).toHaveBeenCalledWith("onboarding_close", {
        source: "first_launch",
        completed: false,
        lastStep: "books",
      })
    })

    // UIKit refuses a sheet while another is on its way (say the passage
    // picker as the first-launch timer fires): it was never seen.
    it("keeps it unseen when the sheet never came up", async () => {
      showOnboarding.mockResolvedValue(null)
      service.open("first_launch")
      await Promise.resolve()
      await Promise.resolve()

      expect(preferencesSpy.setOnboardingSeen).not.toHaveBeenCalled()
      expect(analyticsSpy.track).not.toHaveBeenCalledWith(
        "onboarding_close",
        expect.anything(),
      )

      // Nor does it stay "open": Ajuda in the menu still shows it.
      service.open("menu")
      expect(showOnboarding).toHaveBeenCalledTimes(2)
    })

    // The Android app's native bars replaced the web header (☰) that the
    // onboarding taught: those who saw it before see it once more.
    describe("after the Android app's update to native bars", () => {
      beforeEach(() => {
        vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android")
        preferencesSpy.getOnboardingSeen.mockReturnValue(true)
      })

      it("shows it once more to those who saw it before", async () => {
        vi.useFakeTimers()
        expect(service.showOnFirstLaunch("")).toBe(true)
        await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
        expect(showOnboarding).toHaveBeenCalledTimes(1)
      })

      it("doesn't once it was seen with the native bars", async () => {
        vi.useFakeTimers()
        preferencesSpy.getNativeBarsOnboardingSeen.mockReturnValue(true)
        expect(service.showOnFirstLaunch("")).toBe(false)
        await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
        expect(showOnboarding).not.toHaveBeenCalled()
      })

      it("remembers it as seen with the native bars", async () => {
        service.open("first_launch")
        finish({ completed: true, lastStep: "tools" })
        await Promise.resolve()
        expect(preferencesSpy.setNativeBarsOnboardingSeen).toHaveBeenCalledWith(
          true,
        )
      })
    })

    // The iOS app had its native bars from the start: nothing to show again.
    it("doesn't show it again in the iOS app", async () => {
      vi.useFakeTimers()
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("ios")
      preferencesSpy.getOnboardingSeen.mockReturnValue(true)
      expect(service.showOnFirstLaunch("")).toBe(false)
      await vi.advanceTimersByTimeAsync(FIRST_LAUNCH_DELAY_MS)
      expect(showOnboarding).not.toHaveBeenCalled()
      service.open("menu")
      expect(preferencesSpy.setNativeBarsOnboardingSeen).not.toHaveBeenCalled()
    })

    it("shows one sheet at a time", async () => {
      service.open("menu")
      service.open("menu")
      expect(showOnboarding).toHaveBeenCalledTimes(1)

      finish({ completed: true, lastStep: "tools" })
      await Promise.resolve()
      service.open("menu")
      expect(showOnboarding).toHaveBeenCalledTimes(2)
    })
  })
})
