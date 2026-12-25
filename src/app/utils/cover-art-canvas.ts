import type { Colourway, CoverArt, Speaker } from "./cover-art"

/**
 * The web's drawing of the system's artwork (the browser's media session):
 * as ios/App/App/CoverArt.swift and Android's CoverArt.kt draw it for the apps,
 * on a 1000 × 1000 card. A chapter's card is the +365's with the app's book
 * where the star is and the chapter where the 365 is, in its part's colour. Its rules take a `measure` so specs can check them
 * without fonts.
 */

const SIDE = 1000
/** The faces' cap height, of the em. */
const CAP = 0.7
/** The podcast website's cream: the ink of every card. */
const CREAM = "#FFF4D4"
/** Where the +365 logo's star is, and a chapter's book. */
const MARK = { x: 140.5, y: 556.6 }

/** A part's flat colour and the light at its foot: none the podcast's royal blue. */
const WAYS: Record<Colourway, { base: string; light: string }> = {
  pentateuch: { base: "#A03A17", light: "#FFB36B" },
  historical: { base: "#456117", light: "#D6E08A" },
  wisdom: { base: "#7F5400", light: "#FFD766" },
  prophets: { base: "#9B1B3C", light: "#FF9C8A" },
  gospels: { base: "#085D85", light: "#BFE9EE" },
  letters: { base: "#0B6B5E", light: "#9BE3C0" },
  apocalypse: { base: "#5E2C91", light: "#F0A3D6" },
}

export type Measure = (text: string, size: number) => number
export type TitleFit = { size: number; lines: string[] }

/** Words, a number or "(" glued to the word before, a leading number to the word after. */
export function units(text: string): string[] {
  const out: string[] = []
  for (const word of text.split(" ").filter(Boolean)) {
    if (out.length && /^[\d(]/.test(word)) out[out.length - 1] += ` ${word}`
    else out.push(word)
  }
  if (out.length > 1 && /^\d/.test(out[0])) {
    out[0] += ` ${out[1]}`
    out.splice(1, 1)
  }
  return out
}

/**
 * One line at the first size of `one` that fits; else two lines at the first
 * size of `two` where a break fits, the narrowest widest line; else one line
 * at `single`, then scaled down from `scaleFrom`.
 */
export function fit(
  text: string,
  maxWidth: number,
  sizes: { one: number[]; two: number[]; single: number[]; scaleFrom: number },
  measure: Measure,
): TitleFit {
  for (const size of sizes.one)
    if (measure(text, size) <= maxWidth) return { size, lines: [text] }
  const words = units(text)
  if (words.length > 1)
    for (const size of sizes.two) {
      let best: { lines: string[]; width: number } | undefined
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" ")
        const b = words.slice(i).join(" ")
        const width = Math.max(measure(a, size), measure(b, size))
        if (width <= maxWidth && width < (best?.width ?? Infinity))
          best = { lines: [a, b], width }
      }
      if (best) return { size, lines: best.lines }
    }
  for (const size of sizes.single)
    if (measure(text, size) <= maxWidth) return { size, lines: [text] }
  return {
    size: (sizes.scaleFrom * maxWidth) / measure(text, sizes.scaleFrom),
    lines: [text],
  }
}

/** A chapter's book: one line as «Dia 15» is set, or two that clear the speakers. */
export const chapterTitle = (book: string, italic: Measure): TitleFit =>
  fit(
    book,
    635,
    {
      one: [120, 108, 96, 84],
      two: [84, 76, 68, 60],
      single: [76, 68, 60],
      scaleFrom: 60,
    },
    italic,
  )

/** As tall as the +365 logo's figures; three only as wide as the logo. */
export const numeralSize = (chapter: number): number =>
  String(chapter).length >= 3 ? 385 : 460

export function wrap(
  text: string,
  maxWidth: number,
  size: number,
  measure: Measure,
): string[] {
  const lines: string[] = []
  let current = ""
  for (const word of text.split(" ").filter(Boolean)) {
    const next = current ? `${current} ${word}` : word
    if (!current || measure(next, size) <= maxWidth) current = next
    else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines
}

export type PlanLayout = {
  title: TitleFit
  subtitleSize: number
  subtitle: string[]
}

/** The reading block (SPEC §3.1): at most three lines; with three, subtitle 40 and title at most 50. */
export function planLayout(
  title: string,
  subtitle: string | undefined,
  intro: boolean,
  bold: Measure,
  italic: Measure,
): PlanLayout {
  const subtitleLines = (size: number): string[] => {
    if (!subtitle) return []
    // The tagline breaks after its comma, as on the cover.
    const comma = subtitle.indexOf(",")
    const parts =
      intro && comma >= 0
        ? [
            subtitle.slice(0, comma + 1),
            subtitle.slice(comma + 1).trim(),
          ].filter(Boolean)
        : [subtitle]
    return parts.flatMap((part) => wrap(part, 625, size, italic))
  }
  const titleFit = (cap: number): TitleFit =>
    fit(
      title,
      625,
      {
        one: [64, 58, 52].map((size) => Math.min(size, cap)),
        two: [Math.min(52, cap)],
        single: [],
        scaleFrom: Math.min(52, cap),
      },
      bold,
    )
  let layout: PlanLayout = {
    title: titleFit(64),
    subtitleSize: 46,
    subtitle: subtitleLines(46),
  }
  if (
    layout.title.lines.length + layout.subtitle.length < 3 ||
    !layout.subtitle.length
  )
    return layout
  layout = {
    title: titleFit(50),
    subtitleSize: 40,
    subtitle: subtitleLines(40),
  }
  const allowed = Math.max(1, 3 - layout.title.lines.length)
  // A little smaller before cut: «…um dia de cada…» lacked only «vez.»
  // (owner). One line left, the tagline whole on it, not broken at its comma.
  for (const size of [40, 38, 36, 34]) {
    if (layout.subtitle.length <= allowed) break
    let lines = subtitleLines(size)
    if (
      lines.length > allowed &&
      allowed === 1 &&
      subtitle &&
      italic(subtitle, size) <= 625
    )
      lines = [subtitle]
    if (lines.length <= allowed)
      layout = { ...layout, subtitleSize: size, subtitle: lines }
  }
  if (layout.subtitle.length > allowed) {
    const words = layout.subtitle
      .slice(allowed - 1)
      .join(" ")
      .split(" ")
    while (words.length > 1 && italic(`${words.join(" ")}…`, 40) > 625)
      words.pop()
    layout.subtitle = [
      ...layout.subtitle.slice(0, allowed - 1),
      `${words.join(" ")}…`,
    ]
  }
  return layout
}

const SPEAKER_SIZES = [38, 36, 34, 32, 30, 28]

/** «Reflexão de Pe. João Moita @handle»: «Padre» short, the handle only when there is one. */
export function speakerLabel(speaker: Speaker, credit?: string): string {
  const short = speaker.name.replace(/^Padre /, "Pe. ")
  const named = speaker.instagram ? `${short} @${speaker.instagram}` : short
  return credit ? `${credit} ${named}` : named
}

/**
 * The speakers' line(s): one line at the largest size that fits `width`; else
 * two (split where the widest line is narrowest) at the largest size they fit;
 * else the smallest size, each line cut with "…". A lone speaker is one line, cut.
 */
export function speakersLayout(
  speakers: Speaker[],
  credit: string | undefined,
  width: number,
  measure: Measure,
): TitleFit | null {
  const labels = speakers.map((s, i) => speakerLabel(s, i ? undefined : credit))
  if (!labels.length) return null
  const one = labels.join(" · ")
  for (const size of SPEAKER_SIZES)
    if (measure(one, size) <= width) return { size, lines: [one] }
  const small = SPEAKER_SIZES[SPEAKER_SIZES.length - 1]
  const cut = (value: string) => {
    if (measure(value, small) <= width) return value
    let chars = value
    while (chars.length > 1 && measure(`${chars}…`, small) > width)
      chars = chars.slice(0, -1)
    return `${chars.trimEnd()}…`
  }
  if (labels.length < 2) return { size: small, lines: [cut(one)] }
  const split = (size: number) => {
    let best = { lines: [""], width: Infinity }
    for (let i = 1; i < labels.length; i++) {
      const a = labels.slice(0, i).join(" · ")
      const b = labels.slice(i).join(" · ")
      const w = Math.max(measure(a, size), measure(b, size))
      if (w < best.width) best = { lines: [a, b], width: w }
    }
    return best
  }
  for (const size of SPEAKER_SIZES) {
    const best = split(size)
    if (best.width <= width) return { size, lines: best.lines }
  }
  return { size: small, lines: split(small).lines.map(cut) }
}

// Drawing

function drawSpeakers(
  ctx: CanvasRenderingContext2D,
  art: { speakers?: Speaker[]; credit?: string },
  x: number,
  centre: number,
  width: number,
) {
  const layout = speakersLayout(
    art.speakers ?? [],
    art.credit,
    width,
    measurer(ctx, 400),
  )
  if (!layout) return
  const step = 1.3 * layout.size
  const top =
    centre - ((layout.lines.length - 1) * step) / 2 + (CAP * layout.size) / 2
  layout.lines.forEach((line, i) => {
    text(ctx, line, podcast(layout.size), CREAM, x, top + i * step)
  })
}

/** The cream glow of the podcast's website, round the mark. */
function drawHalo(ctx: CanvasRenderingContext2D) {
  const halo = ctx.createRadialGradient(MARK.x, MARK.y, 0, MARK.x, MARK.y, 190)
  halo.addColorStop(0, `${CREAM}73`)
  halo.addColorStop(0.45, `${CREAM}29`)
  halo.addColorStop(1, `${CREAM}00`)
  ctx.fillStyle = halo
  ctx.fillRect(0, 366, 331, 381)
}

/** The app icon's book where the +365 has its star: two pages, the cross between them, a ribbon. */
function drawBook(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = CREAM
  // Each page is cut by its half of the cross.
  for (const [x, y, w, h] of BOOK) ctx.fillRect(x, y, w, h)
}

/** x, y, width, height */
const BOOK: [number, number, number, number][] = [
  [70, 493, 64, 26],
  [70, 519, 44, 16],
  [70, 535, 64, 85],
  [147, 493, 64, 26],
  [167, 519, 44, 16],
  [147, 535, 64, 85],
  [110, 620, 9, 20],
]

/**
 * The covers' faces, as the podcast's website (owner): Satoshi, with
 * PT Serif for the italic. PT Serif too where Satoshi wasn't fetched.
 */
const podcast = (size: number, weight = 400, italic = false) =>
  italic
    ? `italic ${weight} ${size}px "PT Serif", serif`
    : `${weight} ${size}px "Satoshi", "PT Serif", serif`

let satoshi: Promise<unknown> | undefined
/** Declared here: a url() in the styles fails the build without the files. */
const loadSatoshi = () => {
  satoshi ??= Promise.all(
    [
      ["Regular", "400"],
      ["Bold", "700"],
    ].map(async ([name, weight]) => {
      const face = new FontFace(
        "Satoshi",
        `url(/fonts/satoshi/Satoshi-${name}.ttf)`,
        { weight },
      )
      document.fonts.add(await face.load())
    }),
  ).catch(() => {
    satoshi = undefined
  })
  return satoshi
}

function measurer(
  ctx: CanvasRenderingContext2D,
  weight: number,
  italic = false,
): Measure {
  return (text, size) => {
    ctx.font = podcast(size, weight, italic)
    return ctx.measureText(text).width
  }
}

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  font: string,
  colour: string,
  x: number,
  baseline: number,
) {
  ctx.font = font
  ctx.fillStyle = colour
  ctx.textBaseline = "alphabetic"
  ctx.fillText(value, x, baseline)
}

function image(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function drawChapter(
  ctx: CanvasRenderingContext2D,
  art: Extract<CoverArt, { kind: "chapter" }>,
) {
  const { base, light } = WAYS[art.colourway] ?? WAYS.pentateuch
  ctx.fillStyle = base
  ctx.fillRect(0, 0, SIDE, SIDE)
  const glow = ctx.createRadialGradient(1000, 1130, 0, 1000, 1130, 560)
  glow.addColorStop(0, `${light}E6`)
  glow.addColorStop(0.5, `${light}40`)
  glow.addColorStop(1, `${light}00`)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, SIDE, SIDE)
  drawHalo(ctx)
  drawBook(ctx)

  // The book over its number, as «Dia 15» is over the +365.
  const title = chapterTitle(art.book, measurer(ctx, 400, true))
  title.lines.forEach((line, i) => {
    const back = (title.lines.length - 1 - i) * 1.05 * title.size
    text(ctx, line, podcast(title.size, 400, true), CREAM, 285, 318 - back)
  })
  const size = numeralSize(art.chapter)
  text(
    ctx,
    String(art.chapter),
    `400 ${size}px "PT Serif", serif`,
    CREAM,
    270,
    MARK.y + (CAP * size) / 2,
  )
  if (art.liturgical)
    text(ctx, `(${art.liturgical})`, podcast(72, 400, true), CREAM, 285, 806)
  ctx.letterSpacing = "-1px"
  text(ctx, "Bíblia Sagrada", podcast(52, 700), CREAM, 285, 914)
  ctx.letterSpacing = "0px"
  drawSpeakers(ctx, art, 285, 110, 635)
}

function drawPlan(
  ctx: CanvasRenderingContext2D,
  art: Extract<CoverArt, { kind: "plan" }>,
  background: HTMLImageElement | null,
  logo: HTMLImageElement | null,
) {
  ctx.imageSmoothingQuality = "low" // bilinear, as the SPEC draws the 48 px background
  if (background) ctx.drawImage(background, 0, 0, SIDE, SIDE)
  else {
    const fallback = ctx.createLinearGradient(0, 0, SIDE, SIDE)
    fallback.addColorStop(0, "#073BCC")
    fallback.addColorStop(1, "#4AA1CD")
    ctx.fillStyle = fallback
    ctx.fillRect(0, 0, SIDE, SIDE)
  }
  drawHalo(ctx)
  if (logo) ctx.drawImage(logo, 71.7, 371.7, 857.3, 354)
  // «Dia 365» in the italic, as the website heads each day.
  if (art.day != null)
    text(ctx, `Dia ${art.day}`, podcast(120, 400, true), CREAM, 285, 318)
  const layout = planLayout(
    art.title,
    art.subtitle,
    art.stage === "intro",
    measurer(ctx, 700),
    measurer(ctx, 400, true),
  )
  const step = 1.2 * layout.subtitleSize
  const first = 914 - Math.max(0, layout.subtitle.length - 1) * step
  layout.subtitle.forEach((line, i) => {
    text(
      ctx,
      line,
      podcast(layout.subtitleSize, 400, true),
      CREAM,
      285,
      first + i * step,
    )
  })
  const last = layout.subtitle.length ? first - (step + 8) : 914
  const lines = layout.title.lines
  // Set tight, as the website's headings; measured without, so it always fits.
  ctx.letterSpacing = `${-0.02 * layout.title.size}px`
  lines.forEach((line, i) => {
    const back = (lines.length - 1 - i) * 1.08 * layout.title.size
    text(ctx, line, podcast(layout.title.size, 700), CREAM, 285, last - back)
  })
  ctx.letterSpacing = "0px"
  drawSpeakers(ctx, art, 285, 150, 635)
}

// Each src loaded once (a failure is tried again): a card is drawn per part.
const loaded = new Map<string, Promise<HTMLImageElement | null>>()
const optional = (src: string) => {
  let img = loaded.get(src)
  if (!img) {
    img = image(src).catch(() => {
      loaded.delete(src)
      return null
    })
    loaded.set(src, img)
  }
  return img
}

/**
 * The card as a PNG, `size` px square; null where the browser can't draw it
 * (no canvas, or the page is prerendering).
 */
export async function renderCoverArt(
  art: CoverArt,
  size = 512,
): Promise<Blob | null> {
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  if (document.fonts) await loadSatoshi()
  // Before measuring: a fallback font would set other line breaks.
  await Promise.all([
    document.fonts?.load(podcast(100), "Ág"),
    document.fonts?.load(podcast(100, 700), "Ág"),
    document.fonts?.load(podcast(40, 400, true), "Dª"),
    document.fonts?.load('400 100px "PT Serif"', "1"),
  ]).catch(() => undefined)
  ctx.scale(size / SIDE, size / SIDE)
  if (art.kind === "chapter") drawChapter(ctx, art)
  else {
    // The drawn card, with its day and reading (owner: the podcast's cover
    // was only for the iPhone's Dynamic Island).
    const [background, logo] = await Promise.all([
      optional("/cover/bg48.png"),
      optional("/cover/logo.png"),
    ])
    drawPlan(ctx, art, background, logo)
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"))
}
