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
const INK = "#1f1b17"
/** The page's muted text and its accent, by day. */
const MUTED = "rgb(31 27 23 / 0.68)"
const BROWN = "#543d27"

type Line = {
  text: string
  font: string
  colour: string
  /** The line's height, its text in the middle of it. */
  height: number
}

/**
 * A milestone to share as a picture, in the +365 page's terms by day: the
 * flame and the days in a row (or the finished section's name) as its card's
 * title, its verse or fact and where that is from, and the site under them. A PNG data URL.
 */
export async function milestoneImage(
  due: Milestone,
  words: MilestoneWords,
  host: string,
): Promise<string> {
  const reading =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-reading")
      .trim() || "Georgia, serif"
  const serif = (size: number, style = "700") => `${style} ${size}px ${reading}`
  // Drawn with the fallback if the font can't be had: never held up by it.
  await Promise.all(
    [serif(100), serif(100, "400")].map((font) =>
      document.fonts.load(font, "0123456789 dias").catch(() => undefined),
    ),
  )

  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D canvas")
  const sans = (size: number) => `400 ${size}px sans-serif`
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
        { text: `${due.days}`, font: serif(200), colour: INK, height: 190 },
        ...lines("dias seguidos", serif(64), INK, 88),
        ...lines("a ler a Bíblia com o +365", sans(34), MUTED, 60),
      ]
    : [
        ...lines("PERÍODO CONCLUÍDO", sans(34), MUTED, 90),
        ...lines(
          due.section.charAt(0).toUpperCase() + due.section.slice(1),
          serif(104),
          INK,
          126,
        ),
      ]
  const rule = 80
  const body: Line[] = [
    ...lines(words.text, words.fact ? sans(40) : serif(42, "400"), INK, 62),
    {
      text: words.source,
      font: sans(32),
      colour: MUTED,
      height: 70,
    },
  ]
  const flame = streak ? 180 : 0
  const height =
    flame + [...head, ...body].reduce((sum, l) => sum + l.height, rule)

  ctx.fillStyle = "#fffbf7"
  ctx.fillRect(0, 0, SIDE, SIDE)
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  // All of it centred over the site's line.
  let y = (SIDE - 110 - height) / 2
  if (streak) {
    const scale = 150 / 64
    ctx.save()
    ctx.translate(MIDDLE - 24 * scale, y)
    ctx.scale(scale, scale)
    ctx.fillStyle = BROWN
    ctx.fill(new Path2D(FLAME), "evenodd")
    ctx.restore()
    y += flame
  }
  const draw = (line: Line) => {
    ctx.fillStyle = line.colour
    ctx.font = line.font
    ctx.fillText(line.text, MIDDLE, y + line.height / 2)
    y += line.height
  }
  head.forEach(draw)
  ctx.fillStyle = "rgb(31 27 23 / 0.14)"
  ctx.fillRect(120, y + rule / 2, SIDE - 240, 2)
  y += rule
  body.forEach(draw)

  ctx.fillStyle = BROWN
  ctx.font = sans(32)
  ctx.fillText(streak ? host : `+365 · ${host}`, MIDDLE, SIDE - 76)

  return canvas.toDataURL("image/png")
}
