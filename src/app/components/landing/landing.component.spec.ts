import { TestBed } from "@angular/core/testing"
import { provideRouter, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { AnalyticsService } from "../../services/analytics.service"
import {
  type InstallPlatform,
  PwaInstallService,
} from "../../services/pwa-install.service"
import { SeoService } from "../../services/seo.service"
import {
  AUTO_OPEN_MS,
  CHOSE_KEY,
  EVENT_WAIT_MS,
  LandingComponent,
} from "./landing.component"

describe("LandingComponent", () => {
  const seo = { updateForLanding: vi.fn() }

  beforeEach(() => sessionStorage.removeItem(CHOSE_KEY))
  afterAll(() => sessionStorage.removeItem(CHOSE_KEY))

  async function setup(platform: InstallPlatform) {
    vi.useFakeTimers()
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: seo },
        {
          provide: PwaInstallService,
          useValue: { detectPlatform: () => platform },
        },
      ],
    })
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true)
    const fixture = TestBed.createComponent(LandingComponent)
    fixture.detectChanges()
    fixture.detectChanges()
    return { el: fixture.nativeElement as HTMLElement, fixture, navigate }
  }

  it("links the website and both stores", async () => {
    const { el } = await setup("desktop")
    const hrefs = [...el.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    )
    expect(hrefs).toEqual([
      "/",
      "/ios",
      "/android",
      "https://www.difusorabiblica.com",
      "https://www.capuchinhos.org",
    ])
  })

  it("names each store link by its badge", async () => {
    const { el } = await setup("desktop")
    const alts = [...el.querySelectorAll<HTMLImageElement>("a img")].map(
      (img) => img.alt,
    )
    expect(alts).toEqual(["Descarregar na App Store", "Obter no Google Play"])
  })

  it("leaves the bottom inset to the body, which already pads by it", async () => {
    document.documentElement.style.setProperty("--app-inset-bottom", "34px")
    try {
      const { el } = await setup("desktop")
      const main = el.querySelector("main") as HTMLElement
      expect(getComputedStyle(main).paddingBottom).toBe("40px")
      expect(getComputedStyle(el).minHeight).toBe("0px")
    } finally {
      document.documentElement.style.removeProperty("--app-inset-bottom")
    }
  })

  it("reports which of the three buttons was chosen", async () => {
    const { el } = await setup("desktop")
    const track = vi
      .spyOn(TestBed.inject(AnalyticsService), "track")
      .mockResolvedValue()
    for (const href of ["/", "/ios", "/android"]) {
      el.querySelector<HTMLElement>(`nav a[href="${href}"]`)?.click()
    }
    expect(track.mock.calls).toEqual([
      ["landing_web_open", {}],
      ["app_store_open", { store: "app_store", source: "landing" }],
      ["app_store_open", { store: "play", source: "landing" }],
    ])
  })

  for (const [platform, store] of [
    ["ios", "app_store"],
    ["android", "play"],
  ] as const) {
    it(`reports the ${store} it opens by itself, once, with no tap`, async () => {
      const { navigate } = await setup(platform)
      const track = vi
        .spyOn(TestBed.inject(AnalyticsService), "track")
        .mockResolvedValue()
      await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS - 1)
      expect(track).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(navigate).toHaveBeenCalledWith(`/${platform}`)
      expect(track.mock.calls).toEqual([
        ["app_store_open", { store, source: "landing", auto: true }],
      ])
    })
  }

  // Leaving for the store unloads the page: the event has to be out first.
  it("holds a store tap until its event has gone out", async () => {
    const { el, navigate } = await setup("desktop")
    let sent!: () => void
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockReturnValue(
      new Promise<void>((resolve) => {
        sent = resolve
      }),
    )
    el.querySelector<HTMLElement>('a[href="/ios"]')?.click()
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS - 1)
    expect(navigate).not.toHaveBeenCalled()
    sent()
    await vi.advanceTimersByTimeAsync(0)
    expect(navigate).toHaveBeenCalledWith("/ios")
  })

  it("goes to the store anyway if the event never leaves", async () => {
    const { el, navigate } = await setup("desktop")
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockReturnValue(
      new Promise<void>(() => {}),
    )
    el.querySelector<HTMLElement>('a[href="/android"]')?.click()
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
    expect(navigate).toHaveBeenCalledWith("/android")
  })

  it("leaves a new-tab click to the browser", async () => {
    const { el, navigate } = await setup("desktop")
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockResolvedValue()
    let prevented: boolean | undefined
    el.addEventListener("click", (event) => {
      prevented = event.defaultPrevented
      event.preventDefault() // the spec page must not open the store itself
    })
    el.querySelector("a[href='/ios']")?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    )
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
    expect(prevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it("holds the automatic hop until its event has gone out", async () => {
    const { navigate } = await setup("ios")
    let sent!: () => void
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockReturnValue(
      new Promise<void>((resolve) => {
        sent = resolve
      }),
    )
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS)
    expect(navigate).not.toHaveBeenCalled()
    sent()
    await vi.advanceTimersByTimeAsync(0)
    expect(navigate).toHaveBeenCalledWith("/ios")
  })

  // The hop waits for its event, up to a second. It has reported its store by
  // then, so it is final: nothing may cancel it and nothing may count twice.
  it("commits the automatic hop once it has reported its store", async () => {
    const { el, fixture, navigate } = await setup("ios")
    let sent!: () => void
    const track = vi
      .spyOn(TestBed.inject(AnalyticsService), "track")
      .mockReturnValue(
        new Promise<void>((resolve) => {
          sent = resolve
        }),
      )
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS)
    fixture.detectChanges()
    expect(el.querySelector(".auto, .status, button")).toBeNull()
    el.querySelector<HTMLElement>('a[href="/android"]')?.click()
    el.querySelector<HTMLElement>("a.open")?.click()
    sent()
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
    expect(track.mock.calls).toEqual([
      ["app_store_open", { store: "app_store", source: "landing", auto: true }],
    ])
    expect(navigate.mock.calls).toEqual([["/ios"]])
  })

  // The store routes cancel their navigation: back from the store app the
  // same page is still there, and its buttons must work.
  it("gives the buttons back once the automatic hop has gone", async () => {
    const { el, navigate } = await setup("ios")
    const track = vi
      .spyOn(TestBed.inject(AnalyticsService), "track")
      .mockResolvedValue()
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS + EVENT_WAIT_MS)
    expect(navigate.mock.calls).toEqual([["/ios"]])
    el.querySelector<HTMLElement>("a.open")?.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(track).toHaveBeenLastCalledWith("landing_web_open", {})
    expect(navigate).toHaveBeenLastCalledWith("/")
  })

  it("does not finish the automatic hop for a page that has gone", async () => {
    const { fixture, navigate } = await setup("ios")
    let sent!: () => void
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockReturnValue(
      new Promise<void>((resolve) => {
        sent = resolve
      }),
    )
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS)
    fixture.destroy()
    sent()
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
    expect(navigate).not.toHaveBeenCalledWith("/ios")
  })

  // A tapped badge waits for its event too, with the page still shown.
  for (const [what, leave] of [
    [
      "the website's button",
      (el: HTMLElement) => el.querySelector<HTMLElement>("a.open")?.click(),
    ],
    [
      "leaving the page",
      (_el: HTMLElement, f: { destroy(): void }) => f.destroy(),
    ],
  ] as const) {
    it(`calls off a tapped store hop on ${what} while its event is out`, async () => {
      const { el, fixture, navigate } = await setup("desktop")
      let sent!: () => void
      vi.spyOn(TestBed.inject(AnalyticsService), "track").mockReturnValue(
        new Promise<void>((resolve) => {
          sent = resolve
        }),
      )
      el.querySelector<HTMLElement>('a[href="/ios"]')?.click()
      leave(el, fixture)
      sent()
      await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
      expect(navigate).not.toHaveBeenCalledWith("/ios")
    })
  }

  it("lets only the last of two store taps leave", async () => {
    const { el, navigate } = await setup("desktop")
    vi.spyOn(TestBed.inject(AnalyticsService), "track").mockResolvedValue()
    el.querySelector<HTMLElement>('a[href="/ios"]')?.click()
    el.querySelector<HTMLElement>('a[href="/android"]')?.click()
    await vi.advanceTimersByTimeAsync(EVENT_WAIT_MS)
    expect(navigate.mock.calls).toEqual([["/android"]])
  })

  it("stays put on a desktop", async () => {
    const { el, navigate } = await setup("desktop")
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(el.querySelector(".auto, .status")).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })

  for (const platform of ["ios", "android"] as const) {
    it(`sends ${platform} to its store at 5000 ms, but not at 4999 ms`, async () => {
      const { el, navigate } = await setup(platform)
      expect(el.querySelector("a.auto")?.getAttribute("href")).toBe(
        `/${platform}`,
      )
      await vi.advanceTimersByTimeAsync(4999)
      expect(navigate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(navigate).toHaveBeenCalledWith(`/${platform}`)
    })
  }

  it("goes straight to the reader inside the apps", async () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
    const { el, navigate } = await setup("android")
    expect(navigate).toHaveBeenCalledWith("/", { replaceUrl: true })
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(el.querySelector(".auto")).toBeNull()
  })

  it("sets its own head, for the link previews", async () => {
    seo.updateForLanding.mockClear()
    await setup("desktop")
    expect(seo.updateForLanding).toHaveBeenCalledTimes(1)
  })

  // The store routes cancel their navigation, so the page stays alive: an
  // iPhone visitor who tapped Google Play was still sent to the App Store.
  it("stops the countdown once a store link is tapped", async () => {
    const { el, navigate } = await setup("ios")
    el.querySelector<HTMLElement>('a[href="/android"]')?.click()
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(navigate.mock.calls).toEqual([["/android"]])
  })

  // The publishers' sites open in a new tab; this one still left for the store.
  it("stops the countdown once a footer link is tapped", async () => {
    const { el, navigate } = await setup("ios")
    const link = el.querySelector<HTMLAnchorElement>(
      'footer a[href="https://www.capuchinhos.org"]',
    )
    link?.addEventListener("click", (e) => e.preventDefault())
    link?.click()
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(navigate).not.toHaveBeenCalled()
    expect(el.querySelector(".auto, .status")).toBeNull()
  })

  // Back from the reader recreates the page: it sent the visitor to the store
  // they had just turned down.
  for (const [what, selector] of [
    ["Cancelar", "button"],
    ["Abrir no navegador", 'a[href="/"]'],
  ]) {
    it(`does not count down again after ${what}, on coming back`, async () => {
      const first = await setup("android")
      first.el.querySelector<HTMLElement>(selector)?.click()
      first.fixture.destroy()
      TestBed.resetTestingModule()

      const { el, navigate } = await setup("android")
      await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
      expect(el.querySelector(".auto, .status")).toBeNull()
      expect(navigate).not.toHaveBeenCalled()
    })
  }

  it("leaves a crawler on the page it is to index", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    )
    const { el, navigate } = await setup("android")
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(el.querySelector(".auto, .status")).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })

  it("does not take a phone with bot in its model name for a crawler", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (Linux; Android 11; CUBOT NOTE 20 PRO; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Mobile Safari/537.36",
    )
    const { navigate } = await setup("android")
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS)
    expect(navigate).toHaveBeenCalledWith("/android")
  })

  it("Cancelar keeps the visitor on the page", async () => {
    const { el, fixture, navigate } = await setup("android")
    el.querySelector("button")?.click()
    fixture.detectChanges()
    await vi.advanceTimersByTimeAsync(AUTO_OPEN_MS * 2)
    expect(el.querySelector(".auto, .status")).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })
})
