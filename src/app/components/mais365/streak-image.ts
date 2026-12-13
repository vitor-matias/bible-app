import { wrap } from "../../utils/cover-art-canvas"
import type { Milestone, MilestoneWords } from "./streak-milestone.component"

/**
 * Where the picture is shared: a story or status (9:16), a post (4:5, as the
 * podcast's own are), a chat (square).
 */
export type StreakImageFormat = "story" | "post" | "square"
/** The share image's width, in pixels, and each format's height. */
export const STREAK_IMAGE_SIZE = 1080
export const STREAK_IMAGE_HEIGHTS: Record<StreakImageFormat, number> = {
  story: 1920,
  post: 1350,
  square: 1080,
}

/** The flame, its heart cut out (even-odd), on a 48 × 64 box: the dialog's and the picture's. */
export const FLAME =
  "M25 2C27 15 41 23 41 41 41 53 33 62 24 62 15 62 7 53 7 41 7 33 11 27 15 22 16 28 18 31 21 32 19 21 20 11 25 2Z" +
  "M24 35C27 41 32 45 32 52 32 58 28 62 24 62 20 62 16 58 16 52 16 46 21 42 24 35Z"

const W = STREAK_IMAGE_SIZE
/** The margin its posts keep: all of it set from the left, as they are. */
const EDGE = 104
const WIDTH = W - 2 * EDGE
const BLUE = "#0a3bc9"
const CREAM = "#fdf4d5"
const YELLOW = "#fcd040"
/** Where the podcast itself is: its friars' page. */
const PODCAST_PAGE = "ejns.pt/mais365"
/** Its Instagram, as that page links it. */
const PODCAST_HANDLE = "@mais365_pt"
const APP_NAME = "Bíblia Sagrada"
/**
 * A format's measures: the signature's baseline, where the headline's room
 * starts, the sites' baseline and size, the verse's sizes (the first that
 * sets it in five lines) and its source's. A story keeps its type off the
 * top 250 px and the bottom 300, which the apps' own controls cover, and
 * has its small type larger: read on a phone, full screen.
 */
type Frame = {
  signature: number
  head: number
  sites: number
  site: number
  verse: number[]
  source: number
}
const FRAMES: Record<StreakImageFormat, Frame> = {
  story: {
    signature: 302,
    head: 390,
    sites: 1550,
    site: 34,
    verse: [76, 68, 60, 52, 46],
    source: 60,
  },
  post: {
    signature: 152,
    head: 250,
    sites: 1250,
    site: 28,
    verse: [60, 52, 46, 42],
    source: 50,
  },
  square: {
    signature: 128,
    head: 196,
    sites: 996,
    site: 26,
    verse: [52, 46, 40, 34],
    source: 44,
  },
}
/** The posts' height: the lights are placed on it, and follow a format's. */
const POST = STREAK_IMAGE_HEIGHTS.post
/** The logo in the signature: its own 857.3 × 354 shape. */
const LOGO_HEIGHT = 50
const LOGO_WIDTH = Math.round((LOGO_HEIGHT * 857.3) / 354)

/**
 * A post's colours: its ground from top to bottom, the soft lights on it
 * (x, y, radius, colour), its type's colour and its small type's.
 */
type Look = {
  ground: [string, string]
  lights: [number, number, number, string][]
  ink: string
  small: string
}

/** The posts' own palettes: the lights kept off the type's side. */
const LOOKS: Look[] = [
  // The cover's blue, a cyan light.
  {
    ground: [BLUE, "#0a36bd"],
    lights: [
      [1200, 1080, 640, "#2f9fe2"],
      [0, 0, 600, "#0c2fa8"],
    ],
    ink: YELLOW,
    small: CREAM,
  },
  // Terracotta, an amber light.
  {
    ground: ["#c4501d", "#b03d1b"],
    lights: [
      [1080, 60, 640, "#ea8a22"],
      [0, 1350, 700, "#98301a"],
    ],
    ink: CREAM,
    small: CREAM,
  },
  // Light blue, a yellow-green light.
  {
    ground: ["#a9cdf2", "#8fbdec"],
    lights: [
      [1000, 1180, 760, "#e9ec8c"],
      [80, 120, 620, "#cfe4fa"],
    ],
    ink: BLUE,
    small: BLUE,
  },
  // Warm yellow fading to cream.
  {
    ground: ["#f7cd48", "#fbefc9"],
    lights: [
      [1080, 200, 640, "#f4b23a"],
      [100, 1250, 700, "#fdf6dc"],
    ],
    ink: BLUE,
    small: BLUE,
  },
  // Pale blue to cream.
  {
    ground: ["#b7d3f3", "#fbf0d2"],
    lights: [
      [980, 260, 620, "#8fbdf0"],
      [140, 1200, 680, "#fdf3d8"],
    ],
    ink: BLUE,
    small: BLUE,
  },
  // Brick red, a cream light in its corner.
  {
    ground: ["#a8321f", "#b84a2c"],
    lights: [
      [1200, -120, 640, "#f1d2a6"],
      [0, 1350, 700, "#8f2619"],
    ],
    ink: CREAM,
    small: CREAM,
  },
]

/**
 * A milestone's look: the same one each time it is shared. The hash's two
 * numbers were picked for an even spread: no two milestones in a row alike,
 * a year's days in the cover's own blue.
 */
function lookOf(due: Milestone): Look {
  const key = "days" in due ? `${due.days}` : due.section
  let n = 81
  for (const c of key) n = (n * 22 + c.charCodeAt(0)) % 9973
  return LOOKS[n % LOOKS.length]
}

/** A cover's picture; null if it can't be had: drawn without it, never held up. */
async function picture(src: string): Promise<HTMLImageElement | null> {
  const image = new Image()
  image.src = src
  return image.decode().then(
    () => image,
    () => null,
  )
}

/** The cream logo in a look's colour. */
function tinted(logo: HTMLImageElement, colour: string): CanvasImageSource {
  const layer = document.createElement("canvas")
  layer.width = LOGO_WIDTH
  layer.height = LOGO_HEIGHT
  const l = layer.getContext("2d")
  if (!l) return logo
  l.drawImage(logo, 0, 0, LOGO_WIDTH, LOGO_HEIGHT)
  l.globalCompositeOperation = "source-in"
  l.fillStyle = colour
  l.fillRect(0, 0, LOGO_WIDTH, LOGO_HEIGHT)
  return layer
}

const serif = (size: number, style = "italic 400") =>
  `${style} ${size}px "PT Serif", serif`
/** shortcut: the posts' geometric sans isn't in the app; Avenir Next where the system has it (Apple's), else its own bold sans. */
const sans = (size: number) =>
  `700 ${size}px "Avenir Next", system-ui, sans-serif`

/** A headline's word and its face: the posts mix the two in a sentence. */
type Word = {
  text: string
  face: (size: number) => string
  /** Starts a line: a name under what is said of it. */
  fresh?: boolean
}
const words = (text: string, face: Word["face"]): Word[] =>
  text
    .split(" ")
    .filter(Boolean)
    .map((text) => ({ text, face }))

/** The achievement as a headline: the days or the period bold, the rest in the serif's italic. */
function headline(due: Milestone): Word[] {
  return "days" in due
    ? [
        ...words(`${due.days} dias`, sans),
        ...words("seguidos a ler a Bíblia com o +365", serif),
      ]
    : [
        ...words("Período concluído", serif),
        ...words(
          due.section.charAt(0).toUpperCase() + due.section.slice(1),
          sans,
        ).map((word, i) => ({ ...word, fresh: !i })),
      ]
}

/**
 * A milestone to share as a picture, made as the podcast's own posts are
 * (owner), in the format of where it goes: a soft ground in one of their
 * palettes, «PODCAST +365» at the top, the days in a row (or the finished
 * period) as the headline, bold sans and serif italic in one sentence, then
 * at the bottom its verse or fact, where that is from, and the sites.
 * A PNG data URL.
 */
export async function milestoneImage(
  due: Milestone,
  said: MilestoneWords,
  host: string,
  format: StreakImageFormat = "story",
): Promise<string> {
  // Drawn with the fallback if a font or picture can't be had.
  const [logo, icon, cover] = await Promise.all([
    picture("/cover/logo.png"),
    picture("/icons/maskable_icon_x192.png"),
    picture("/imgs/mais365-cover.jpg"),
    ...[serif(100), serif(40, "400")].map((font) =>
      document.fonts.load(font, "PODCAST dias").catch(() => undefined),
    ),
  ])

  const frame = FRAMES[format]
  const H = STREAK_IMAGE_HEIGHTS[format]
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D canvas")
  const measure = (text: string, font: string) => {
    ctx.font = font
    return ctx.measureText(text).width
  }
  const put = (text: string, font: string, y: number, x = EDGE) => {
    ctx.font = font
    ctx.fillText(text, x, y)
  }

  const look = lookOf(due)
  const ground = ctx.createLinearGradient(0, 0, 0, H)
  ground.addColorStop(0, look.ground[0])
  ground.addColorStop(1, look.ground[1])
  ctx.fillStyle = ground
  ctx.fillRect(0, 0, W, H)
  for (const [x, y, r, colour] of look.lights) {
    const at = (y * H) / POST
    // No wider on a shorter picture: the type's side stays clear of them.
    const reach = r * Math.min(1, H / POST)
    const light = ctx.createRadialGradient(x, at, 0, x, at, reach)
    light.addColorStop(0, `${colour}f2`)
    light.addColorStop(0.5, `${colour}73`)
    light.addColorStop(1, `${colour}00`)
    ctx.fillStyle = light
    ctx.fillRect(0, 0, W, H)
  }

  // The posts' signature.
  ctx.fillStyle = look.small
  const podcast = serif(56, "400")
  put("PODCAST", podcast, frame.signature)
  const after = EDGE + measure("PODCAST", podcast) + 10
  if (logo)
    ctx.drawImage(
      tinted(logo, look.small),
      after,
      frame.signature - LOGO_HEIGHT + 1,
    )
  else put("+365", podcast, frame.signature, after)

  // The bottom block, as the posts end: the verse or fact in the serif's
  // italic, where it is from in the bold sans, over the sites.
  const verses = frame.verse.map((size) => ({
    size,
    lines: wrap(said.text, WIDTH, 0, (t) => measure(t, serif(size))),
  }))
  const verse =
    verses.find((v) => v.lines.length <= 5) ?? verses[verses.length - 1]
  const step = Math.round(verse.size * 1.38)
  const source = frame.sites - Math.round(frame.site * 3.3)
  const first = source - verse.lines.length * step
  const room = first - Math.round(verse.size * 2.6) - frame.head

  // The headline at a size, in `most` lines at most: each word where it
  // falls, the lines as even as they go, none left to a lone «dos» or «+365».
  const head = headline(due)
  const set = (size: number, most: number) => {
    const sized = head.map((word) => {
      const font = word.face(size)
      return {
        ...word,
        font,
        width: measure(word.text, font),
        space: measure(" ", font),
      }
    })
    const breaks = (
      from: number,
      left: number,
    ): { cost: number; ends: number[] } | null => {
      if (from === sized.length) return { cost: 0, ends: [] }
      if (!left) return null
      let found: { cost: number; ends: number[] } | null = null
      let x = 0
      for (let end = from + 1; end <= sized.length; end++) {
        const word = sized[end - 1]
        x += (end - 1 > from ? word.space : 0) + word.width
        if (x > WIDTH || (word.fresh && end - 1 > from)) break
        if (end - from === 1 && word.text.length < 5) continue
        const rest = breaks(end, left - 1)
        const cost = rest ? rest.cost + (WIDTH - x) ** 2 : Infinity
        if (rest && cost < (found?.cost ?? Infinity))
          found = { cost, ends: [end, ...rest.ends] }
      }
      return found
    }
    const ends = breaks(0, most)?.ends
    if (!ends) return null
    let from = 0
    return ends.map((end) => {
      let x = 0
      const line = sized.slice(from, end).map((word, i) => {
        const at = i ? x + word.space : 0
        x = at + word.width
        return { text: word.text, font: word.font, x: at }
      })
      from = end
      return line
    })
  }
  // As large as its room takes, a line fewer worth a little of its size
  // («Evangelho de / São Mateus», not «Evangelho / de São / Mateus»).
  let size = 60
  let lines = set(size, head.length) ?? []
  let best = 0
  for (let tried = 176; tried > 60; tried -= 4) {
    const fit = set(tried, Math.floor(room / (tried * 1.06)))
    const worth = fit ? tried * (1 - 0.04 * fit.length) : 0
    if (fit && worth > best) {
      best = worth
      size = tried
      lines = fit
    }
  }
  ctx.fillStyle = look.ink
  let y = frame.head + (room - lines.length * size * 1.06) * 0.45 + size * 0.8
  for (const line of lines) {
    for (const word of line) put(word.text, word.font, y, EDGE + word.x)
    y += size * 1.06
  }

  ctx.fillStyle = look.small
  // The verse's opening mark hung in the margin, its letters on it.
  const italic = serif(verse.size)
  const hang = said.text.startsWith("«") ? measure("«", italic) : 0
  verse.lines.forEach((line, i) => {
    put(line, italic, first + i * step, i ? EDGE : EDGE - hang)
  })
  put(said.source, sans(frame.source), source)
  // The podcast on the left, this app on the right, each with its icon
  // (owner): the podcast's cover, its page and Instagram; the app's name and site.
  const site = serif(frame.site, "400")
  const under = frame.sites + Math.round(frame.site * 1.3)
  // As tall as the two lines, rounded as an app's on a home screen.
  const tile = Math.round(frame.site * 2.3)
  const gap = Math.round(frame.site * 0.5)
  const top = frame.sites - Math.round(frame.site * 0.85)
  const badge = (image: HTMLImageElement, x: number) => {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, top, tile, tile, tile * 0.22)
    ctx.clip()
    ctx.drawImage(image, x, top, tile, tile)
    ctx.restore()
  }
  const beside = cover ? EDGE + tile + gap : EDGE
  if (cover) badge(cover, EDGE)
  put(PODCAST_PAGE, site, frame.sites, beside)
  put(PODCAST_HANDLE, site, under, beside)
  const name = sans(frame.site)
  const left =
    EDGE + WIDTH - Math.max(measure(APP_NAME, name), measure(host, site))
  if (icon) badge(icon, left - tile - gap)
  put(APP_NAME, name, frame.sites, left)
  put(host, site, under, left)

  return canvas.toDataURL("image/png")
}
