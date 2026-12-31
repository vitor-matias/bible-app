import { playScene, prepareNextScene, SCENES } from "./web-splash-scene"

const NS = "http://www.w3.org/2000/svg"

describe("web splash scene", () => {
  let splash: HTMLElement

  beforeEach(() => {
    splash = document.createElement("div")
    const svg = document.createElementNS(NS, "svg")
    svg.setAttribute("viewBox", "-240 -30 660 450")
    splash.append(svg)
    document.body.append(splash)
  })

  afterEach(() => {
    splash.remove()
    localStorage.removeItem("next-scene")
  })

  const scene = {
    k: [
      {
        d: "M0 0L10 0L10 10Z",
        f: { g: [0, 0, 0, 10], c: [-1, -16777216, 0x7fff0000, -16776961] },
      },
      {
        m: [2, 0, 0, 2, 1, 1],
        v: [5, 5],
        e: { x: -60, o: 0 },
        t: [1, 0.5] as [number, number],
        l: { p: "r" as const, a: -2, b: 2, d: 4, h: 1 },
        k: [
          {
            d: "M0 0L5 5",
            s: { c: [-1, -16777216] },
            w: 2,
            t: [0, 1] as [number, number],
          },
        ],
      },
    ],
  }

  const stops = (svg: SVGSVGElement) =>
    [...svg.querySelectorAll("stop")].map((s) => s.getAttribute("stop-color"))

  it("draws the theme's colours and moves what the scene moves", () => {
    const light = playScene(splash, scene, {
      delay: 750,
      moves: true,
      dark: false,
    })
    expect(stops(light)).toEqual(["#ffffffff", "#ff00007f"])

    const timings = light
      .getAnimations({ subtree: true })
      .map((animation) => animation.effect?.getTiming())
    // The entrance, the loop and the line that draws itself.
    expect(timings.map((t) => [t?.delay, t?.duration]).sort()).toEqual(
      [
        [1750, 500],
        [750, 1000],
        [750, 4000],
      ].sort(),
    )
    expect(timings.find((t) => t?.duration === 4000)?.iterationStart).toBe(0.25)

    const dark = playScene(splash, scene, { delay: 0, moves: true, dark: true })
    expect(stops(dark)).toEqual(["#000000ff", "#0000ffff"])
  })

  it("draws a gradient of three values as a circle's", () => {
    const sun = {
      k: [{ d: "M0 0L9 9Z", f: { g: [90, 40, 30], c: [-1, -1, -1, -1] } }],
    }
    const svg = playScene(splash, sun, { delay: 0, moves: true, dark: false })
    const gradient = svg.querySelector("radialGradient")
    expect(
      ["cx", "cy", "r"].map((name) => gradient?.getAttribute(name)),
    ).toEqual(["90", "40", "30"])
    expect(svg.querySelector("path")?.getAttribute("fill")).toBe(
      `url(#${gradient?.id})`,
    )
  })

  it("with reduced motion only brings in the finished scene", () => {
    const svg = playScene(splash, scene, {
      delay: 750,
      moves: false,
      dark: false,
    })
    expect(svg.getAnimations({ subtree: true }).length).toBe(1)
    expect(getComputedStyle(svg).opacity).toBe("0")
    svg.getAnimations()[0].finish()
    expect(getComputedStyle(svg).opacity).toBe("1")
  })

  // iOS colours the strip behind the clock from it.
  it("takes the background to the sky's colour at the screen's top", () => {
    splash.style.cssText = "position: fixed; inset: 0"
    const svg = splash.querySelector("svg") as SVGSVGElement
    // Its top is 45 units of 450 above the screen's.
    svg.style.cssText =
      "position: absolute; left: 0; top: -60px; width: 880px; height: 600px"
    const sky = {
      k: [
        {
          e: { o: 0 },
          t: [0, 0.352] as [number, number],
          k: [
            {
              d: "M-240 -30L420 -30L420 420L-240 420Z",
              // The screen's top, y = 15, is a quarter of the way down.
              f: { g: [0, 0, 0, 60], c: [-16777216, -1, -1, -16777216] },
            },
          ],
        },
      ],
    }
    const seen = () => getComputedStyle(splash).backgroundColor

    playScene(splash, sky, { delay: 750, moves: true, dark: false })
    const [change] = splash.getAnimations()
    expect(change.effect?.getTiming()).toMatchObject({
      delay: 750,
      duration: 352,
    })
    change.finish()
    expect(seen()).toBe("rgb(64, 64, 64)")
    change.cancel()

    playScene(splash, sky, { delay: 750, moves: false, dark: true })
    const [still] = splash.getAnimations()
    expect(still.effect?.getTiming()).toMatchObject({ delay: 750, duration: 0 })
    still.finish()
    expect(seen()).toBe("rgb(191, 191, 191)")
  })

  const server = (season: string[]) =>
    vi
      .spyOn(window, "fetch")
      .mockImplementation(async (url) =>
        String(url).endsWith("seasons.json")
          ? new Response(JSON.stringify([["2026-12-24", "2027-01-06", season]]))
          : new Response(JSON.stringify({ k: [], from: String(url) })),
      )
  const kept = () => JSON.parse(localStorage.getItem("next-scene") ?? "{}").from

  it("picks from today's season half the time, else from all", async () => {
    server(["natal"])
    const random = vi.spyOn(Math, "random").mockReturnValue(0.4)
    await prepareNextScene("next-scene", "2026-12-29")
    expect(kept()).toBe("native-splash/scenes/natal.json")

    random.mockReturnValue(0)
    await prepareNextScene("next-scene", "2026-06-29")
    expect(kept()).toBe(`native-splash/scenes/${SCENES[0]}.json`)

    random.mockReturnValue(0.99)
    await prepareNextScene("next-scene", "2026-12-29")
    expect(kept()).toBe(`native-splash/scenes/${SCENES.at(-1)}.json`)
  })

  it("keeps the last scene when a server answers with a page", async () => {
    localStorage.setItem("next-scene", "kept")
    vi.spyOn(window, "fetch").mockImplementation(
      async () => new Response("<!doctype html>"),
    )
    await expect(prepareNextScene("next-scene")).rejects.toThrow()
    expect(localStorage.getItem("next-scene")).toBe("kept")
  })

  it("keeps the last scene when the new one is not found", async () => {
    localStorage.setItem("next-scene", "kept")
    // An error's body that reads as a scene: only the status tells.
    vi.spyOn(window, "fetch").mockImplementation(async (url) =>
      String(url).endsWith("seasons.json")
        ? Response.json([])
        : new Response('{"k":[]}', { status: 404 }),
    )
    await prepareNextScene("next-scene")
    expect(localStorage.getItem("next-scene")).toBe("kept")
  })
})
