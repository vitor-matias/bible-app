// The website's player of native-splash/scenes, beside SplashView.swift and
// SplashView.kt (the format: scripts/build-splash-scenes.mjs). Loaded only by
// an installed web app (WebSplashService).

/** native-splash/scenes, which scripts/check-web-splash.mjs holds it to. */
export const SCENES = [
  "anunciacao",
  "calvario",
  "eden",
  "elias",
  "emaus",
  "getsemani",
  "magos",
  "mar",
  "margem",
  "montanha",
  "natal",
  "noe",
  "ovelha",
  "pascoa",
  "paulo",
  "rute",
  "semeador",
  "tempestade",
  "templo",
  "tobias",
]

type Values = Partial<Record<"x" | "y" | "r" | "s" | "sx" | "sy" | "o", number>>

/** Light and dark ARGB for each stop, and a gradient's line or circle. */
interface Paint {
  c: number[]
  g?: number[]
}

/** A group (it has children) or a shape. */
export interface SceneNode {
  k?: SceneNode[]
  m?: number[]
  o?: number
  v?: number[]
  e?: Values
  t?: [number, number]
  l?: { p: keyof Values; a: number; b: number; d: number; h: number }
  d?: string
  f?: Paint
  s?: Paint
  w?: number
  c?: number
  j?: number
}

export interface Scene {
  k: SceneNode[]
}

export interface PlayOptions {
  /** Before the scene comes in, in ms. */
  delay: number
  /** False with reduced motion: the finished scene, still. */
  moves: boolean
  dark: boolean
}

type Attributes = Record<string, string | number | undefined>

const frame = ({ x = 0, y = 0, r = 0, s = 1, sx = s, sy = s, o }: Values) => ({
  transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(${sx}, ${sy})`,
  ...(o === undefined ? {} : { opacity: o }),
})

/** Draws the scene over the opening picture, which each scene starts from. */
export function playScene(
  splash: Element,
  scene: Scene,
  { delay, moves, dark }: PlayOptions,
): SVGSVGElement {
  const still = splash.querySelector("svg") as SVGSVGElement
  const svg = still.cloneNode(false) as SVGSVGElement
  let gradients = 0

  const add = (parent: Element, name: string, attributes: Attributes = {}) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name)
    for (const [key, value] of Object.entries(attributes)) {
      if (value !== undefined) element.setAttribute(key, `${value}`)
    }
    return parent.appendChild(element)
  }

  const colour = (argb: number) => {
    const hex = (argb >>> 0).toString(16).padStart(8, "0")
    return `#${hex.slice(2)}${hex.slice(0, 2)}`
  }

  const paint = (value: Paint | undefined): string => {
    if (!value) return "none"
    const shade = (stop: number) => colour(value.c[stop * 2 + (dark ? 1 : 0)])
    if (!value.g) return shade(0)
    const id = `web-splash-paint-${++gradients}`
    const [a, b, c, d] = value.g
    const gradient =
      value.g.length === 3
        ? add(svg, "radialGradient", { cx: a, cy: b, r: c })
        : add(svg, "linearGradient", { x1: a, y1: b, x2: c, y2: d })
    gradient.id = id
    gradient.setAttribute("gradientUnits", "userSpaceOnUse")
    add(gradient, "stop", { offset: 0, "stop-color": shade(0) })
    add(gradient, "stop", { offset: 1, "stop-color": shade(1) })
    return `url(#${id})`
  }

  /** A group that is animated about a point of its parent's. */
  const animated = (
    parent: Element,
    [x, y]: number[],
    frames: Keyframe[],
    timing: KeyframeAnimationOptions,
  ) => {
    const to = add(parent, "g", { transform: `translate(${x} ${y})` })
    const moving = add(to, "g")
    moving.animate(frames, timing)
    return add(moving, "g", { transform: `translate(${-x} ${-y})` })
  }

  const draw = (node: SceneNode, parent: Element): void => {
    if (!node.k) {
      const path = add(parent, "path", {
        d: node.d,
        fill: paint(node.f),
        stroke: node.s && paint(node.s),
        "stroke-width": node.w,
        "stroke-linecap": node.c && "round",
        "stroke-linejoin": node.j && "round",
        opacity: node.o,
      })
      if (moves && node.s && node.t) {
        const [at, length] = node.t
        path.setAttribute("pathLength", "1")
        // A gap of 2: a round cap would show a dot where the line is to end.
        path.setAttribute("stroke-dasharray", "1 2")
        path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
          delay: delay + at * 1000,
          duration: length * 1000,
          easing: "ease-out",
          fill: "backwards",
        })
      }
      return
    }
    let inner = add(parent, "g", {
      transform: node.m && `matrix(${node.m.join(" ")})`,
      opacity: node.o,
    })
    const pivot = node.v ?? [0, 0]
    if (moves && node.e && node.t) {
      const [at, length] = node.t
      const rest = node.e.o === undefined ? {} : { o: 1 }
      inner = animated(inner, pivot, [frame(node.e), frame(rest)], {
        delay: delay + at * 1000,
        duration: length * 1000,
        easing: "ease-out",
        fill: "backwards",
      })
    }
    if (moves && node.l) {
      const { p, a, b, d, h } = node.l
      inner = animated(inner, pivot, [frame({ [p]: a }), frame({ [p]: b })], {
        delay,
        duration: d * 1000,
        iterationStart: h / d,
        iterations: Number.POSITIVE_INFINITY,
        direction: "alternate",
        easing: "ease-in-out",
        fill: "backwards",
      })
    }
    for (const child of node.k) draw(child, inner)
  }

  for (const node of scene.k) draw(node, svg)
  splash.appendChild(svg)

  // iOS paints the strip behind the clock in the splash's background colour
  // (index.html), so it follows the sky: the scene's first gradient, at the top.
  const sky = scene.k.find((node) => node.k?.[0].f?.g?.length === 4)
  const fill = sky?.k?.[0].f
  if (sky && fill?.g) {
    const [x1, y1, x2, y2] = fill.g
    const box = svg.getBoundingClientRect()
    const { top } = splash.getBoundingClientRect()
    const [x, y] = [90, ((top - box.top) * 450) / box.height - 30]
    const along =
      ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) /
      ((x2 - x1) ** 2 + (y2 - y1) ** 2)
    const part = Math.min(1, Math.max(0, along))
    const mixed = [16, 8, 0].map((shift) => {
      const [from, to] = [0, 2].map(
        (stop) => (fill.c[stop + (dark ? 1 : 0)] >> shift) & 255,
      )
      return Math.round(from + (to - from) * part)
    })
    splash.animate(
      { backgroundColor: `rgb(${mixed})` },
      {
        delay,
        duration: moves ? (sky.t?.[1] ?? 0) * 1000 : 0,
        easing: "ease-out",
        fill: "forwards",
      },
    )
  }
  // Still, the finished scene takes the opening picture's place at once.
  if (!moves) svg.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay })
  return svg
}

/** yyyy-mm-dd where the reader is. */
const today = () => new Date().toLocaleDateString("sv-SE")

const pick = (names: string[]) =>
  names[Math.floor(Math.random() * names.length)]

/**
 * Fetches the next launch's scene and keeps it under `key`. Half the launches
 * pick from today's season, as SplashView.kt's scenesInSeason.
 */
export async function prepareNextScene(
  key: string,
  day = today(),
): Promise<void> {
  const seasons: [string, string, string[]][] = await fetch(
    "native-splash/seasons.json",
  )
    .then((response) => response.json())
    .catch(() => [])
  const season = seasons
    .filter(([first, last]) => first <= day && day <= last)
    .flatMap(([, , names]) => names)
  const name = pick(season.length && Math.random() < 0.5 ? season : SCENES)
  const response = await fetch(`native-splash/scenes/${name}.json`)
  if (!response.ok) return
  const text = await response.text()
  // A server's fallback page is not a scene.
  if (Array.isArray((JSON.parse(text) as Scene).k)) {
    localStorage.setItem(key, text)
  }
}
