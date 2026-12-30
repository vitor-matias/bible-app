import { ApplicationRef } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { NavigationEnd, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { Subject } from "rxjs"
import { commands } from "vitest/browser"
import { SPLASH_CONTENT_MAX_MS, SPLASH_MAX_MS } from "./native-shell.service"
import { SplashService } from "./splash.service"
import { SPLASH_FADE_MS, WebSplashService } from "./web-splash.service"

let page: Document
/** index.html's splash, put in this page as it is at launch. */
function mount(): HTMLElement {
  const style = document.createElement("style")
  style.className = "splash-spec"
  style.textContent = page.querySelector("body > style")?.textContent ?? ""
  const splash = page.getElementById("web-splash")?.cloneNode(true)
  document.body.append(style, splash as HTMLElement)
  return splash as HTMLElement
}

const installed = (value: boolean) =>
  Object.defineProperty(navigator, "standalone", {
    value,
    configurable: true,
  })

describe("WebSplashService", () => {
  let events: Subject<unknown>
  let stable: () => void

  beforeAll(async () => {
    // From the project's root, wherever the built spec runs.
    const html = await commands.readFile("src/index.html")
    page = new DOMParser().parseFromString(html, "text/html")
  })

  beforeEach(() => {
    vi.useFakeTimers()
    events = new Subject()
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events } },
        {
          provide: ApplicationRef,
          useValue: {
            whenStable: () =>
              new Promise<void>((resolve) => {
                stable = resolve
              }),
          },
        },
      ],
    })
    installed(true)
  })

  afterEach(() => {
    delete (navigator as { standalone?: boolean }).standalone
    for (const node of document.querySelectorAll(".splash-spec, #web-splash")) {
      node.remove()
    }
    document.documentElement.classList.remove("dark-theme")
  })

  const up = () => document.getElementById("web-splash") !== null
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  /** The page has its text. */
  async function ready() {
    events.next(new NavigationEnd(1, "/", "/"))
    stable()
    await wait(50)
  }

  function start() {
    mount()
    TestBed.inject(WebSplashService).init()
    return TestBed.inject(SplashService)
  }

  it("is taken out of a browser tab at once", () => {
    installed(false)
    expect(start().showing).toBe(false)
    expect(up()).toBe(false)
  })

  it("has what iOS reads the clock's strip from on top, in the sky's colour", () => {
    start()
    const splash = document.getElementById("web-splash") as HTMLElement
    const strip = document.elementFromPoint(innerWidth / 2, 5) as Element
    expect(strip.parentElement).toBe(splash)
    expect(getComputedStyle(strip).position).toBe("fixed")
    const { width, height } = strip.getBoundingClientRect()
    expect(width).toBe(document.documentElement.clientWidth)
    expect(height).toBeGreaterThan(10)
    // And it paints nothing over the picture: all of it is padding.
    const { backgroundClip, paddingTop } = getComputedStyle(strip)
    expect([backgroundClip, paddingTop]).toEqual(["content-box", `${height}px`])
    splash.style.backgroundColor = "rgb(1, 2, 3)"
    expect(getComputedStyle(strip).backgroundColor).toBe("rgb(1, 2, 3)")
  })

  it("draws iOS's startup image in a tab on an iPhone, light in any theme", async () => {
    installed(false)
    document.documentElement.classList.add("dark-theme")
    vi.spyOn(navigator, "maxTouchPoints", "get").mockReturnValue(5)
    const links = () =>
      document.querySelectorAll<HTMLLinkElement>(
        "link[rel=apple-touch-startup-image]",
      )
    expect(start().showing).toBe(false)
    await wait(50)
    expect(links().length).toBe(0)

    vi.useRealTimers()
    stable()
    await vi.waitFor(() => expect(up()).toBe(false))
    expect(links().length).toBe(1)
    const capable = document.querySelector(
      "meta[name=apple-mobile-web-app-capable]",
    )
    expect(capable?.getAttribute("content")).toBe("yes")

    const image = new Image()
    image.src = links()[0].href
    await image.decode()
    const ratio = devicePixelRatio
    const [short, long] = [screen.width, screen.height].sort((a, b) => a - b)
    expect([image.width, image.height]).toEqual([short * ratio, long * ratio])
    const canvas = document.createElement("canvas")
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext("2d") as CanvasRenderingContext2D
    context.drawImage(image, 0, 0)
    const at = (x: number, y: number) =>
      [...context.getImageData(x, y, 1, 1).data].slice(0, 3)
    // The sky, the field, and the book's cross in the middle.
    expect(at(0, 0)).toEqual([0xae, 0xc9, 0xd8])
    expect(at(1, image.height - 1)).toEqual([0xfb, 0xc0, 0x2a])
    expect(at(image.width / 2, image.height / 2)).toEqual([0xf4, 0xa2, 0x53])

    links()[0].remove()
    capable?.remove()
  })

  it("covers the window where only navigator.standalone says installed", () => {
    start()
    const style = getComputedStyle(
      document.getElementById("web-splash") as HTMLElement,
    )
    expect([style.display, style.position]).toEqual(["block", "fixed"])
  })

  it("never shows in the native apps", () => {
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true)
    expect(start().showing).toBe(false)
    expect(up()).toBe(false)
  })

  it("doesn't bring back a splash the stylesheet has given up on", () => {
    mount().style.visibility = "hidden"
    TestBed.inject(WebSplashService).init()
    expect(TestBed.inject(SplashService).showing).toBe(false)
    expect(up()).toBe(false)
  })

  // index.html paints it on a reload too: taken out at once, it only flashed.
  it("stays until the page is ready on a reload too", async () => {
    start()
    await ready()
    await wait(SPLASH_FADE_MS)
    expect(up()).toBe(false)

    mount()
    TestBed.inject(WebSplashService).init()
    expect(up()).toBe(true)
    await ready()
    await wait(SPLASH_FADE_MS)
    expect(up()).toBe(false)
  })

  it("leaves as soon as the page is ready, then lets the rest open", async () => {
    const service = start()
    const after = vi.fn()
    service.whenGone(after)
    await wait(SPLASH_CONTENT_MAX_MS)
    expect(up()).toBe(true)
    expect(after).not.toHaveBeenCalled()

    await ready()
    await wait(SPLASH_FADE_MS)
    expect(up()).toBe(false)
    expect(after).toHaveBeenCalledOnce()
    expect(service.showing).toBe(false)
  })

  it("gives iOS's strip the header's colour as it leaves", async () => {
    const theme = document.createElement("meta")
    theme.name = "theme-color"
    theme.content = "#543D27"
    theme.className = "splash-spec"
    document.head.append(theme)
    start()
    const splash = document.getElementById("web-splash") as HTMLElement
    const strip = splash.querySelector("i") as HTMLElement
    expect(getComputedStyle(strip).backgroundColor).toBe("rgb(174, 201, 216)")

    await ready()
    expect(up()).toBe(true)
    expect(getComputedStyle(strip).backgroundColor).toBe("rgb(84, 61, 39)")
    expect(splash.matches(".leaving")).toBe(true)
  })

  it("stops waiting for a page's text after 1.5 s", async () => {
    start()
    events.next(new NavigationEnd(1, "/", "/"))
    await wait(SPLASH_CONTENT_MAX_MS - 100)
    expect(up()).toBe(true)
    await wait(200 + SPLASH_FADE_MS)
    expect(up()).toBe(false)
  })

  it("never strands the reader without a navigation", async () => {
    start()
    await wait(SPLASH_MAX_MS - 100)
    expect(up()).toBe(true)
    await wait(100 + SPLASH_FADE_MS)
    expect(up()).toBe(false)
  })

  describe("with a page's text under it already", () => {
    let root: HTMLElement
    beforeEach(() => {
      root = document.createElement("app-root")
      root.setAttribute("ng-server-context", "ssg")
      root.className = "splash-spec"
      document.body.append(root)
    })

    it("counts the longest wait from when the splash appeared", async () => {
      const splash = mount()
      vi.spyOn(splash, "getAnimations").mockReturnValue([
        { currentTime: 3000 } as unknown as Animation,
      ])
      TestBed.inject(WebSplashService).init()
      await wait(SPLASH_MAX_MS - 3100)
      expect(up()).toBe(true)
      await wait(100 + SPLASH_FADE_MS)
      expect(up()).toBe(false)
    })

    it("has the stylesheet give up on it as soon, should the app never start", () => {
      mount()
      const longest = () =>
        getComputedStyle(document.body).getPropertyValue("--web-splash-max")
      expect(longest()).toBe(`${SPLASH_MAX_MS / 1000}s`)
      root.remove()
      expect(longest()).toBe("10s")
    })
  })
})
