import { wrap } from "../../utils/cover-art-canvas"
import type { Milestone, MilestoneWords } from "./streak-milestone.component"

/** The share image's width and height, in pixels: 4:5, as the podcast's posts are. */
export const STREAK_IMAGE_SIZE = 1080
export const STREAK_IMAGE_HEIGHT = 1350

/** The flame, its heart cut out (even-odd), on a 48 × 64 box: the dialog's and the picture's. */
export const FLAME =
  "M25 2C27 15 41 23 41 41 41 53 33 62 24 62 15 62 7 53 7 41 7 33 11 27 15 22 16 28 18 31 21 32 19 21 20 11 25 2Z" +
  "M24 35C27 41 32 45 32 52 32 58 28 62 24 62 20 62 16 58 16 52 16 46 21 42 24 35Z"

const W = STREAK_IMAGE_SIZE
const H = STREAK_IMAGE_HEIGHT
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
/** Baselines: the signature's, the sites'; the headline's room between them. */
const SIGNATURE = 152
const SITES = H - 100
const TOP = 250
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
type Word = { text: string; face: (size: number) => string }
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
        ),
      ]
}

/**
 * A milestone to share as a picture, made as the podcast's own posts are
 * (owner): 4:5, a soft ground in one of their palettes, «PODCAST +365» at the
 * top, the days in a row (or the finished period) as the headline, bold sans
 * and serif italic in one sentence, then at the bottom its verse or fact,
 * where that is from, and the sites. A PNG data URL.
 */
export async function milestoneImage(
  due: Milestone,
  said: MilestoneWords,
  host: string,
): Promise<string> {
  // Drawn with the fallback if a font or picture can't be had.
  const [logo] = await Promise.all([
    picture("/cover/logo.png"),
    ...[serif(100), serif(40, "400")].map((font) =>
      document.fonts.load(font, "PODCAST dias").catch(() => undefined),
    ),
  ])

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
    const light = ctx.createRadialGradient(x, y, 0, x, y, r)
    light.addColorStop(0, `${colour}f2`)
    light.addColorStop(0.5, `${colour}73`)
    light.addColorStop(1, `${colour}00`)
    ctx.fillStyle = light
    ctx.fillRect(0, 0, W, H)
  }

  // The posts' signature.
  ctx.fillStyle = look.small
  const podcast = serif(56, "400")
  put("PODCAST", podcast, SIGNATURE)
  const after = EDGE + measure("PODCAST", podcast) + 10
  if (logo)
    ctx.drawImage(tinted(logo, look.small), after, SIGNATURE - LOGO_HEIGHT + 1)
  else put("+365", podcast, SIGNATURE, after)

  const head = headline(due)
  // The bottom block, as the posts end: the verse or fact in the serif's
  // italic, where it is from in the bold sans.
  const foot: [string, string][] = [
    ...wrap(said.text, WIDTH, 0, (t) => measure(t, serif(46))).map(
      (line): [string, string] => [line, serif(46)],
    ),
    [said.source, sans(44)],
  ]
  const footTop = SITES - 80 - foot.length * 64

  // The headline's lines at a size: each word where it falls.
  const set = (size: number) => {
    const lines: { text: string; font: string; x: number }[][] = [[]]
    let x = 0
    let fits = true
    for (const word of head) {
      const font = word.face(size)
      const width = measure(word.text, font)
      let at = x && x + measure(" ", font)
      if (at + width > WIDTH) {
        // Not at this size: a word wider than the line, or a line left to
        // a lone «e» or «dos».
        const line = lines[lines.length - 1]
        if (!x || (line.length === 1 && line[0].text.length < 4)) fits = false
        if (x) lines.push([])
        at = 0
      }
      lines[lines.length - 1].push({ text: word.text, font, x: at })
      x = at + width
    }
    const height = lines.length * size * 1.06
    return { lines, size, height, fits }
  }
  // As large as its room takes.
  const room = footTop - 70 - TOP
  let type = set(60)
  for (let size = 176; size > 60; size -= 4) {
    const tried = set(size)
    if (tried.fits && tried.height <= room) {
      type = tried
      break
    }
  }
  ctx.fillStyle = look.ink
  let y = TOP + (room - type.height) * 0.45 + type.size * 0.8
  for (const line of type.lines) {
    for (const word of line) put(word.text, word.font, y, EDGE + word.x)
    y += type.size * 1.06
  }

  ctx.fillStyle = look.small
  // The verse's opening mark hung in the margin, its letters on it.
  const hang = said.text.startsWith("«") ? measure("«", foot[0][1]) : 0
  foot.forEach(([text, font], i) => {
    put(text, font, footTop + 50 + i * 64, i ? EDGE : EDGE - hang)
  })
  // The podcast's page on the left, the Bible's site on the right (owner).
  const site = serif(28, "400")
  put(PODCAST_PAGE, site, SITES)
  put(host, site, SITES, EDGE + WIDTH - measure(host, site))
  put(PODCAST_HANDLE, site, SITES + 38)

  return canvas.toDataURL("image/png")
}
