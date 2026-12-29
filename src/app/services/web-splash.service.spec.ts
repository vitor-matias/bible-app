import { ApplicationRef } from "@angular/core"
import { TestBed } from "@angular/core/testing"
import { NavigationEnd, Router } from "@angular/router"
import { Capacitor } from "@capacitor/core"
import { Subject } from "rxjs"
import { commands } from "vitest/browser"
import still from "../../../native-splash/still.json"
import { SPLASH_CONTENT_MAX_MS, SPLASH_MAX_MS } from "./native-shell.service"
import { SplashService } from "./splash.service"
import {
  SPLASH_FADE_MS,
  SPLASH_SCENE_KEY,
  SPLASH_SCENE_MS,
  SPLASH_SESSION_KEY,
  SPLASH_STILL_MS,
  WebSplashService,
} from "./web-splash.service"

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

const scene = JSON.stringify(still)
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
    sessionStorage.clear()
    localStorage.removeItem(SPLASH_SCENE_KEY)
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
    // The next launch's scene is another test's.
    vi.spyOn(window, "fetch").mockRejectedValue(new Error("offline"))
  })

  afterEach(() => {
    delete (navigator as { standalone?: boolean }).standalone
    sessionStorage.clear()
    localStorage.removeItem(SPLASH_SCENE_KEY)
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

  it("doesn't play again after a reload", () => {
    sessionStorage.setItem(SPLASH_SESSION_KEY, "1")
    expect(start().showing).toBe(false)
    expect(up()).toBe(false)
  })

  it("keeps the opening picture 0.75 s on a ready page, then lets the rest open", async () => {
    const service = start()
    const after = vi.fn()
    service.whenGone(after)
    await ready()
    await wait(SPLASH_STILL_MS - 100)
    expect(up()).toBe(true)
    expect(after).not.toHaveBeenCalled()

    await wait(100 + SPLASH_FADE_MS)
    expect(up()).toBe(false)
    expect(after).toHaveBeenCalledOnce()
    expect(service.showing).toBe(false)
  })

  it("is seen for the scene's time when there is one", async () => {
    localStorage.setItem(SPLASH_SCENE_KEY, scene)
    start()
    await vi.waitFor(() =>
      expect(document.querySelectorAll("#web-splash svg").length).toBe(2),
    )
    await ready()
    await wait(SPLASH_STILL_MS + SPLASH_SCENE_MS - 500)
    expect(up()).toBe(true)

    await wait(500 + SPLASH_FADE_MS)
    expect(up()).toBe(false)
  })

  it("keeps a scene for the next launch once it has gone", async () => {
    vi.mocked(window.fetch).mockImplementation(async (url) =>
      String(url).endsWith("seasons.json")
        ? Response.json([])
        : new Response(scene),
    )
    start()
    await ready()
    expect(window.fetch).not.toHaveBeenCalled()
    await wait(SPLASH_STILL_MS + SPLASH_FADE_MS)

    await vi.waitFor(() =>
      expect(localStorage.getItem(SPLASH_SCENE_KEY)).toBe(scene),
    )
  })

  it("leaves with the page when the remembered scene is broken", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    localStorage.setItem(SPLASH_SCENE_KEY, "<!doctype html>")
    start()
    await ready()
    await wait(SPLASH_STILL_MS + SPLASH_FADE_MS)
    expect(up()).toBe(false)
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

  it("has in index.html the shapes and colours of still.json", () => {
    const splash = mount()
    installed(false)
    const leaves = (node: {
      k?: unknown[]
      d?: string
      f?: { c: number[] }
    }): { d: string; c: number[] }[] =>
      node.k
        ? (node.k as Parameters<typeof leaves>[0][]).flatMap(leaves)
        : [{ d: node.d as string, c: node.f?.c as number[] }]
    const shapes = leaves(still)
    const paths = [...splash.querySelectorAll("path")]
    const rgb = (argb: number) =>
      `rgb(${(argb >> 16) & 255}, ${(argb >> 8) & 255}, ${argb & 255})`

    expect(paths.map((path) => path.getAttribute("d"))).toEqual(
      shapes.map((shape) => shape.d),
    )
    expect(splash.querySelector("g")?.getAttribute("transform")).toBe(
      `matrix(${still.k.at(-1)?.m?.join(" ")})`,
    )
    for (const [mode, dark] of [false, true].entries()) {
      document.documentElement.classList.toggle("dark-theme", dark)
      expect(paths.map((path) => getComputedStyle(path).fill)).toEqual(
        shapes.map((shape) => rgb(shape.c[mode])),
      )
    }
  })
})
