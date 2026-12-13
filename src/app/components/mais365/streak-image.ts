import { fit, wrap } from "../../utils/cover-art-canvas"
import type { Milestone, MilestoneWords } from "./streak-milestone.component"

/** The share image's side, in pixels: square, as the feeds crop it. */
export const STREAK_IMAGE_SIZE = 1080

/** The flame, its heart cut out (even-odd), on a 48 × 64 box: the dialog's and the picture's. */
export const FLAME =
  "M25 2C27 15 41 23 41 41 41 53 33 62 24 62 15 62 7 53 7 41 7 33 11 27 15 22 16 28 18 31 21 32 19 21 20 11 25 2Z" +
  "M24 35C27 41 32 45 32 52 32 58 28 62 24 62 20 62 16 58 16 52 16 46 21 42 24 35Z"

const SIDE = STREAK_IMAGE_SIZE
/** The margin its posts keep: all of it set from the left, as they are. */
const EDGE = 96
const WIDTH = SIDE - 2 * EDGE
/** The podcast's cream, as its covers set it, and its posts' yellow. */
const CREAM = "#fdf4d5"
const MUTED = "rgb(253 244 213 / 0.8)"
const YELLOW = "#fcd040"
/** Where the podcast itself is: its friars' page. */
const PODCAST_PAGE = "ejns.pt/mais365"
/** Baselines: the signature's, the site's, the source's; where the hero starts. */
const SIGNATURE = 140
const HOST = 1004
const SOURCE = 920
const HEAD = 206
/** The logo in the signature: its own 857.3 × 354 shape. */
const LOGO_HEIGHT = 60
const LOGO_WIDTH = Math.round((LOGO_HEIGHT * 857.3) / 354)

/** A cover's picture; null if it can't be had: drawn without it, never held up. */
async function picture(src: string): Promise<HTMLImageElement | null> {
  const image = new Image()
  image.src = src
  return image.decode().then(
    () => image,
    () => null,
  )
}

/** The logo's four-point star, `size` tall, about (x, y). */
function star(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  const u = size / 418
  const [a, r, v, h] = [21 * u, 108 * u, 209 * u, 156 * u]
  ctx.beginPath()
  ctx.moveTo(x - a, y - v)
  ctx.lineTo(x + a, y - v)
  ctx.arcTo(x + a, y - a, x + h, y - a, r)
  ctx.lineTo(x + h, y - a)
  ctx.lineTo(x + h, y + a)
  ctx.arcTo(x + a, y + a, x + a, y + v, r)
  ctx.lineTo(x + a, y + v)
  ctx.lineTo(x - a, y + v)
  ctx.arcTo(x - a, y + a, x - h, y + a, r)
  ctx.lineTo(x - h, y + a)
  ctx.lineTo(x - h, y - a)
  ctx.arcTo(x - a, y - a, x - a, y - v, r)
  ctx.closePath()
  ctx.fill()
}

/**
 * A milestone to share as a picture, in the look of the podcast's own posts
 * (owner: the first was dull): its cover's blue, set from the left under the
 * «PODCAST +365» signature, the days in a row (or the finished period's name)
 * as large as the picture has room for, in the posts' yellow, then its verse
 * or fact, where that is from, and the site. A PNG data URL.
 */
export async function milestoneImage(
  due: Milestone,
  words: MilestoneWords,
  host: string,
): Promise<string> {
  const serif = (size: number, style = "700") =>
    `${style} ${size}px "PT Serif", serif`
  // Drawn with the fallback if a font or picture can't be had.
  const [logo] = await Promise.all([
    picture("/cover/logo.png"),
    ...[serif(100), serif(40, "400"), serif(40, "italic 400")].map((font) =>
      document.fonts.load(font, "0123456789 dias").catch(() => undefined),
    ),
  ])

  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D canvas")
  const measure = (text: string, font: string) => {
    ctx.font = font
    return ctx.measureText(text)
  }
  const put = (
    text: string,
    font: string,
    colour: string,
    y: number,
    x = EDGE,
  ) => {
    ctx.font = font
    ctx.fillStyle = colour
    ctx.fillText(text, x, y)
  }

  // The cover's blue, its light from the top right and its pale band, drawn
  // here: the day covers' picture is too pale at the top for cream type.
  ctx.fillStyle = "#0a3bc9"
  ctx.fillRect(0, 0, SIDE, SIDE)
  const light = ctx.createRadialGradient(870, 330, 0, 870, 330, 760)
  light.addColorStop(0, "rgb(96 176 226 / 0.5)")
  light.addColorStop(0.45, "rgb(60 130 215 / 0.3)")
  light.addColorStop(1, "rgb(10 59 201 / 0)")
  ctx.fillStyle = light
  ctx.fillRect(0, 0, SIDE, SIDE)
  ctx.save()
  ctx.translate(260, 470)
  ctx.rotate(-0.2)
  ctx.scale(1, 0.24)
  const band = ctx.createRadialGradient(0, 0, 0, 0, 0, 640)
  band.addColorStop(0, "rgb(236 214 170 / 0.24)")
  band.addColorStop(1, "rgb(236 214 170 / 0)")
  ctx.fillStyle = band
  ctx.fillRect(-640, -640, 1280, 1280)
  ctx.restore()
  // The logo's star in that light, as on the cover; faint, the hero goes over it.
  ctx.fillStyle = "rgb(253 244 213 / 0.14)"
  star(ctx, 870, 330, 520)

  // The posts' signature.
  ctx.letterSpacing = "7px"
  const podcast = serif(30, "400")
  put("PODCAST", podcast, CREAM, SIGNATURE)
  const after = EDGE + measure("PODCAST", podcast).width + 12
  ctx.letterSpacing = "0px"
  if (logo)
    ctx.drawImage(
      logo,
      after,
      SIGNATURE - LOGO_HEIGHT + 1,
      LOGO_WIDTH,
      LOGO_HEIGHT,
    )
  else put("+365", serif(56), CREAM, SIGNATURE, after)

  // The verse or fact, over its source: `size` px, and where its block starts.
  const body = (size: number) => {
    const font = serif(size, words.fact ? "400" : "italic 400")
    const lines = wrap(words.text, WIDTH, 0, (t) => measure(t, font).width)
    const step = Math.round(size * 1.36)
    const last = SOURCE - Math.round(size * 1.5)
    const first = last - (lines.length - 1) * step
    return { font, lines, step, first, top: first - size }
  }
  let text = body(44)

  if ("days" in due) {
    // The days, as large as the width and the verse leave room for.
    const digits = `${due.days}`
    const at100 = measure(digits, serif(100))
    const ascent = (at100.actualBoundingBoxAscent || 70) / 100
    const size = Math.floor(
      Math.min(
        540,
        (WIDTH * 100) / at100.width,
        (text.top - 60 - 172 - HEAD) / ascent,
      ),
    )
    const y = HEAD + ascent * size
    // Its ink on the margin, not its side bearing.
    const ink = ((at100.actualBoundingBoxLeft || 0) * size) / 100
    put(digits, serif(size), YELLOW, y, EDGE + ink)
    put("dias seguidos", serif(86), CREAM, y + 110)
    put("a ler a Bíblia com o +365", serif(38, "italic 400"), MUTED, y + 172)
  } else {
    ctx.letterSpacing = "6px"
    put("PERÍODO CONCLUÍDO", serif(32, "400"), CREAM, HEAD + 40)
    ctx.letterSpacing = "0px"
    const name = fit(
      due.section.charAt(0).toUpperCase() + due.section.slice(1),
      WIDTH,
      {
        one: [224, 200, 176, 160, 144],
        two: [160, 144, 128, 112],
        single: [112, 96],
        scaleFrom: 96,
      },
      (t, size) => measure(t, serif(size)).width,
    )
    let y = HEAD + 76 + 0.72 * name.size
    for (const line of name.lines) {
      put(line, serif(name.size), YELLOW, y)
      y += 1.06 * name.size
    }
    // The verse larger where the name leaves it room.
    const end = y - 0.8 * name.size
    text = [58, 52, 46].map(body).find((b) => b.top - 60 >= end) ?? text
  }

  text.lines.forEach((line, i) => {
    put(line, text.font, CREAM, text.first + i * text.step)
  })
  put(words.source, serif(36, "italic 400"), YELLOW, SOURCE)

  ctx.fillStyle = "rgb(253 244 213 / 0.3)"
  ctx.fillRect(EDGE, HOST - 46, WIDTH, 2)
  // The podcast's page on the left, the Bible's site on the right (owner).
  const site = serif(30, "400")
  put(PODCAST_PAGE, site, MUTED, HOST)
  put(host, site, MUTED, HOST, EDGE + WIDTH - measure(host, site).width)

  return canvas.toDataURL("image/png")
}
