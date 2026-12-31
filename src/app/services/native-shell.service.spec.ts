import { DOCUMENT } from "@angular/common"
import { ApplicationRef } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { NavigationEnd, Router } from "@angular/router"
import { Capacitor, SystemBarsStyle, SystemBarType } from "@capacitor/core"
import { Subject } from "rxjs"
import type { Mock } from "vitest"
import { NATIVE_CHROME_PLUGIN, SYSTEM_BARS_PLUGIN } from "../tokens"
import { LiveUpdateService } from "./live-update.service"
import { NativeChromeService } from "./native-chrome.service"
import {
  NativeShellService,
  SPLASH_CONTENT_MAX_MS,
  SPLASH_MAX_MS,
} from "./native-shell.service"
import { SplashService } from "./splash.service"

describe("NativeShellService", () => {
  // Before the beforeEach below, which stubs requestAnimationFrame: installing
  // the fake clock afterwards would replace that stub.
  beforeEach(() => {
    vi.useFakeTimers()
  })

  let events: Subject<unknown>
  let splash: {
    hideSplash: Mock
  }
  let systemBars: {
    setStyle: Mock
  }
  let liveUpdate: {
    readyAndCheck: Mock
  }
  let body: HTMLElement

  beforeEach(() => {
    events = new Subject()
    splash = {
      hideSplash: vi.fn().mockName("hideSplash").mockResolvedValue(undefined),
    }
    systemBars = {
      setStyle: vi.fn().mockName("setStyle").mockResolvedValue(undefined),
    }
    liveUpdate = {
      readyAndCheck: vi
        .fn()
        .mockName("readyAndCheck")
        .mockResolvedValue(undefined),
    }
    body = document.createElement("body")
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events } },
        { provide: NATIVE_CHROME_PLUGIN, useValue: splash },
        { provide: SYSTEM_BARS_PLUGIN, useValue: systemBars },
        { provide: LiveUpdateService, useValue: liveUpdate },
        { provide: DOCUMENT, useValue: { body } },
      ],
    })
    // The fake clock would not run requestAnimationFrame callbacks until advanced; run them inline.
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0)
      return 0
    })
  })

  function init(platform: "android" | "ios" | "web"): void {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(platform !== "web")
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform)
    TestBed.inject(NativeShellService).init()
  }

  // At 200% system font, Android's WebView draws a 100px font at 200px but
  // keeps a box 1em tall at 100px: their ratio is the system's text zoom.
  it("notes the system's text zoom on the root, for the stylesheet", async () => {
    const root = document.createElement("html")
    const page = document.createElement("div")
    document.body.appendChild(page)
    TestBed.overrideProvider(DOCUMENT, {
      useValue: {
        body: page,
        documentElement: root,
        defaultView: window,
        createElement: document.createElement.bind(document),
      },
    })
    const computed = window.getComputedStyle.bind(window)
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (element: Element) =>
        (element as HTMLElement).style.height === "1em"
          ? ({ fontSize: "200px" } as CSSStyleDeclaration)
          : computed(element),
    )

    init("android")

    expect(root.style.getPropertyValue("--text-zoom")).toBe("2")
    // The probe is gone.
    expect(page.children.length).toBe(0)

    // MainActivity, as the system's size changes.
    window.dispatchEvent(
      Object.assign(new Event("systemtextzoom"), { zoom: 1.3 }),
    )
    expect(root.style.getPropertyValue("--text-zoom")).toBe("1.3")
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
    page.remove()
  })

  it("tags the body with the native platform", async () => {
    init("ios")
    expect(body.classList).toContain("native-app")
    expect(body.classList).toContain("platform-ios")
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
  })

  it("hides the splash once, after the first navigation", async () => {
    init("android")
    expect(splash.hideSplash).not.toHaveBeenCalled()

    events.next(new NavigationEnd(1, "/", "/"))
    events.next(new NavigationEnd(2, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)

    expect(splash.hideSplash).toHaveBeenCalledTimes(1)
  })

  // Navigation ends before the chapter has loaded: hiding then showed a blank
  // page for up to a second.
  it("keeps the splash after navigation until the page has its text", async () => {
    let stable = () => {}
    vi.spyOn(TestBed.inject(ApplicationRef), "whenStable").mockReturnValue(
      new Promise((resolve) => {
        stable = resolve
      }),
    )
    init("ios")
    events.next(new NavigationEnd(1, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(SPLASH_CONTENT_MAX_MS - 1)
    expect(splash.hideSplash).not.toHaveBeenCalled()

    stable()
    await vi.advanceTimersByTimeAsync(0)
    expect(splash.hideSplash).toHaveBeenCalledTimes(1)
  })

  // The text jumped down as the bars came, just after the splash had gone.
  it("keeps the splash until the native bars are placed", async () => {
    let placed = () => {}
    Object.assign(TestBed.inject(NativeChromeService), {
      barsPlaced: new Promise<void>((resolve) => {
        placed = resolve
      }),
    })
    init("ios")
    events.next(new NavigationEnd(1, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(SPLASH_CONTENT_MAX_MS - 1)
    expect(splash.hideSplash).not.toHaveBeenCalled()

    placed()
    await vi.advanceTimersByTimeAsync(0)
    expect(splash.hideSplash).toHaveBeenCalledTimes(1)
  })

  it("stops waiting for the text on a slow network", async () => {
    vi.spyOn(TestBed.inject(ApplicationRef), "whenStable").mockReturnValue(
      new Promise(() => {}),
    )
    init("ios")
    events.next(new NavigationEnd(1, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(SPLASH_CONTENT_MAX_MS)
    expect(splash.hideSplash).toHaveBeenCalledTimes(1)
  })

  it("hides the splash anyway if no navigation completes", async () => {
    init("android")
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS - 1)
    expect(splash.hideSplash).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(splash.hideSplash).toHaveBeenCalledTimes(1)
  })

  it("retries from the timeout if the first hide fails", async () => {
    splash.hideSplash
      .mockReturnValueOnce(Promise.reject(new Error("not ready")))
      .mockReturnValueOnce(Promise.resolve())
    init("android")

    events.next(new NavigationEnd(1, "/", "/"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)

    expect(splash.hideSplash).toHaveBeenCalledTimes(2)
  })

  // A linked note's sheet opened over the splash, and a linked verse's mark
  // faded behind it.
  it("holds what waits for the splash until the shell says it is gone", async () => {
    let gone = () => {}
    splash.hideSplash.mockReturnValue(
      new Promise<void>((resolve) => {
        gone = resolve
      }),
    )
    init("ios")
    const state = TestBed.inject(SplashService)
    const after = vi.fn()
    state.whenGone(after)
    events.next(new NavigationEnd(1, "/", "/"))
    await vi.advanceTimersByTimeAsync(SPLASH_CONTENT_MAX_MS)
    expect(splash.hideSplash).toHaveBeenCalled()
    expect([state.showing, after.mock.calls.length]).toEqual([true, 0])

    gone()
    await vi.advanceTimersByTimeAsync(0)
    expect([state.showing, after.mock.calls.length]).toEqual([false, 1])
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
  })

  it("lets go of what waits if the shell never hides the splash", async () => {
    splash.hideSplash.mockRejectedValue(new Error("unavailable"))
    init("android")
    const state = TestBed.inject(SplashService)
    events.next(new NavigationEnd(1, "/", "/"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS - 1)
    expect(state.showing).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(state.showing).toBe(false)
  })

  it("does nothing on the web", async () => {
    init("web")
    events.next(new NavigationEnd(1, "/", "/"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
    expect(body.classList.length).toBe(0)
    expect(splash.hideSplash).not.toHaveBeenCalled()
  })

  // The toolbar is always brown: left to SystemBars' default, a light-mode
  // phone drew dark icons on it.
  it("styles the status bar icons light", async () => {
    init("android")
    expect(systemBars.setStyle).toHaveBeenCalledTimes(1)
    expect(systemBars.setStyle).toHaveBeenCalledWith({
      bar: SystemBarType.StatusBar,
      style: SystemBarsStyle.Dark,
    })
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
  })

  it("leaves the system bars alone on the web", async () => {
    init("web")
    TestBed.inject(NativeShellService).setNavigationBarTheme(true)
    expect(systemBars.setStyle).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
  })

  describe("on Android", () => {
    let shell: NativeShellService

    beforeEach(() => {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android")
      // The real document, so the shell can measure the safe area.
      TestBed.overrideProvider(DOCUMENT, { useValue: document })
      shell = TestBed.inject(NativeShellService)
    })

    const webView = (major: number) =>
      vi
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue(
          `Mozilla/5.0 (Linux; Android 15) Chrome/${major}.0.0.0`,
        )

    // The navigation bar draws over the page, so it follows the in-app
    // theme, not the device theme.
    it("styles the navigation bar for the in-app theme", () => {
      // No safe area yet, as at startup: the version alone decides.
      webView(157)

      shell.setNavigationBarTheme(true)
      expect(systemBars.setStyle).toHaveBeenCalledWith({
        bar: SystemBarType.NavigationBar,
        style: SystemBarsStyle.Dark,
      })

      shell.setNavigationBarTheme(false)
      expect(systemBars.setStyle).toHaveBeenCalledWith({
        bar: SystemBarType.NavigationBar,
        style: SystemBarsStyle.Light,
      })
    })

    // Older WebViews (Android 8, 9) report no safe area: the page stops at
    // the bars, which show MainActivity's brown window background instead.
    it("keeps the navigation bar icons light where the page stops at the bars", () => {
      webView(138)

      shell.setNavigationBarTheme(false)

      expect(systemBars.setStyle).toHaveBeenCalledTimes(1)

      expect(systemBars.setStyle).toHaveBeenCalledWith({
        bar: SystemBarType.NavigationBar,
        style: SystemBarsStyle.Dark,
      })
    })
  })

  it("does not surface a failed system bar call", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
    systemBars.setStyle.mockRejectedValue(new Error("unavailable"))
    expect(() =>
      TestBed.inject(NativeShellService).setNavigationBarTheme(true),
    ).not.toThrow()
    await Promise.resolve()
  })

  // ready() is what stops the live-update plugin rolling back: only a page
  // that actually rendered may call it.
  it("confirms the bundle and checks for updates after the first navigation", async () => {
    init("android")
    expect(liveUpdate.readyAndCheck).not.toHaveBeenCalled()

    events.next(new NavigationEnd(1, "/", "/"))
    events.next(new NavigationEnd(2, "/gn/1", "/gn/1"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)

    expect(liveUpdate.readyAndCheck).toHaveBeenCalledTimes(1)
  })

  // NavigationEnd alone does not mean the page painted.
  it("waits for Angular to render the page before confirming the bundle", () => {
    // Angular schedules its render on a frame; hold frames so only tick() renders.
    vi.mocked(window.requestAnimationFrame).mockImplementation(() => 0)
    init("android")
    events.next(new NavigationEnd(1, "/", "/"))
    expect(liveUpdate.readyAndCheck).not.toHaveBeenCalled()

    TestBed.tick()
    expect(liveUpdate.readyAndCheck).toHaveBeenCalledTimes(1)
  })

  it("lets a bundle that never navigates roll back", async () => {
    init("android")
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
    expect(liveUpdate.readyAndCheck).not.toHaveBeenCalled()
  })

  it("does not check for live updates on the web", async () => {
    init("web")
    events.next(new NavigationEnd(1, "/", "/"))
    await vi.advanceTimersByTimeAsync(SPLASH_MAX_MS)
    expect(liveUpdate.readyAndCheck).not.toHaveBeenCalled()
  })
})
