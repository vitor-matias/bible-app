import { wrap } from "../../utils/cover-art-canvas"
import type { Milestone, MilestoneWords } from "./streak-milestone.component"

/** The share image's side, in pixels: square, as the feeds crop it. */
export const STREAK_IMAGE_SIZE = 1080

/** The flame, its heart cut out (even-odd), on a 48 × 64 box: the dialog's and the picture's. */
export const FLAME =
  "M25 2C27 15 41 23 41 41 41 53 33 62 24 62 15 62 7 53 7 41 7 33 11 27 15 22 16 28 18 31 21 32 19 21 20 11 25 2Z" +
  "M24 35C27 41 32 45 32 52 32 58 28 62 24 62 20 62 16 58 16 52 16 46 21 42 24 35Z"

const SIDE = STREAK_IMAGE_SIZE
const MIDDLE = SIDE / 2
/** The podcast's cream, as its covers set it. */
const CREAM = "#fdf4d5"
const MUTED = "rgb(253 244 213 / 0.82)"
/** The logo as drawn: its own 857.3 × 354 shape. */
const LOGO_WIDTH = 520
const LOGO_HEIGHT = Math.round((LOGO_WIDTH * 354) / 857.3)

type Line = {
  text: string
  font: string
  colour: string
  /** The line's height, its text in the middle of it. */
  height: number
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

/**
 * A milestone to share as a picture, in the podcast's own look (owner): its
 * cover's colours, logo and type, the days in a row (or the finished period's
 * name), its verse or fact and where that is from, and the site under them.
 * A PNG data URL.
 */
export async function milestoneImage(
  due: Milestone,
  words: MilestoneWords,
  host: string,
): Promise<string> {
  const serif = (size: number, style = "700") =>
    `${style} ${size}px "PT Serif", serif`
  // Drawn with the fallback if a font or picture can't be had.
  const [background, logo] = await Promise.all([
    picture("/cover/bg48.png"),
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
    return ctx.measureText(text).width
  }
  const lines = (
    text: string,
    font: string,
    colour: string,
    height: number,
  ): Line[] =>
    wrap(text, SIDE - 240, 0, (words) => measure(words, font)).map((text) => ({
      text,
      font,
      colour,
      height,
    }))

  const streak = "days" in due
  const head: Line[] = streak
    ? [
        { text: `${due.days}`, font: serif(190), colour: CREAM, height: 180 },
        ...lines("dias seguidos", serif(62), CREAM, 84),
        ...lines("a ler a Bíblia com o +365", serif(34, "400"), MUTED, 52),
      ]
    : [
        ...lines("PERÍODO CONCLUÍDO", serif(34, "400"), MUTED, 80),
        ...lines(
          due.section.charAt(0).toUpperCase() + due.section.slice(1),
          serif(92),
          CREAM,
          110,
        ),
      ]
  const rule = 70
  const body: Line[] = [
    ...lines(
      words.text,
      serif(words.fact ? 40 : 42, words.fact ? "400" : "italic 400"),
      CREAM,
      58,
    ),
    { text: words.source, font: serif(32, "400"), colour: MUTED, height: 64 },
  ]
  const gap = 24
  const height =
    LOGO_HEIGHT +
    gap +
    [...head, ...body].reduce((sum, l) => sum + l.height, rule)

  if (background) ctx.drawImage(background, 0, 0, SIDE, SIDE)
  else {
    const fallback = ctx.createLinearGradient(0, 0, SIDE, SIDE)
    fallback.addColorStop(0, "#4E97C8")
    fallback.addColorStop(1, "#0B3ECB")
    ctx.fillStyle = fallback
    ctx.fillRect(0, 0, SIDE, SIDE)
  }
  // The cover's light corner: deepened, for cream small type to read on it.
  ctx.fillStyle = "rgb(8 36 130 / 0.3)"
  ctx.fillRect(0, 0, SIDE, SIDE)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  // All of it centred over the site's line.
  let y = (SIDE - 100 - height) / 2
  if (logo) {
    ctx.drawImage(logo, MIDDLE - LOGO_WIDTH / 2, y, LOGO_WIDTH, LOGO_HEIGHT)
  }
  y += LOGO_HEIGHT + gap
  const draw = (line: Line) => {
    ctx.fillStyle = line.colour
    ctx.font = line.font
    ctx.fillText(line.text, MIDDLE, y + line.height / 2)
    y += line.height
  }
  head.forEach(draw)
  ctx.fillStyle = "rgb(253 244 213 / 0.4)"
  ctx.fillRect(MIDDLE - 90, y + rule / 2, 180, 2)
  y += rule
  body.forEach(draw)

  ctx.fillStyle = MUTED
  ctx.font = serif(30, "400")
  ctx.fillText(host, MIDDLE, SIDE - 64)

  return canvas.toDataURL("image/png")
}
