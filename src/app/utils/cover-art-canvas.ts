import type { Colourway, CoverArt, Speaker } from "./cover-art"

/**
 * The web's drawing of the system's artwork (the browser's media session):
 * cover-art/SPEC.md, as ios/App/App/CoverArt.swift draws it for the apps,
 * on a 1000 × 1000 card. Its rules take a `measure` so specs can check them
 * without fonts.
 */

const SIDE = 1000
/** Literata's cap height, of the em. */
const CAP = 0.701
/** The +365 covers' cream, the podcast website's; on the dark chapter cards too. */
const PLAN_CREAM = "#FFF4D4"
const SERIF = '"Literata Variable", Georgia, serif'

type Way = {
  stops: [string, string, string]
  mid: number
  /** The light at the card's foot. */
  foot: string
  text: string
  /** The dots, their glow and the icon's outline. */
  dots: string
  light: boolean
}

const WAYS: Record<Colourway, Way> = {
  pentateuch: way(["#9E5435", "#763A25", "#431E10"], "#FFB777"),
  historical: way(["#4A7346", "#2E5132", "#152C1D"], "#CFE08F"),
  wisdom: {
    stops: ["#F8DC83", "#EBBB48", "#C98F23"],
    mid: 0.45,
    foot: "#FFF4D4",
    text: "#2A1A0A",
    dots: "#FFFFFF",
    light: true,
  },
  prophets: way(["#9A3B48", "#6C2231", "#380E19"], "#FFA08E"),
  gospels: {
    stops: ["#EAF3F9", "#B4D0E3", "#7FAACB"],
    mid: 0.45,
    foot: "#FFF9E6",
    text: "#15212C",
    dots: "#FFFFFF",
    light: true,
  },
  letters: way(["#2F7A7C", "#1C575C", "#0B3238"], "#9BE3C8"),
  apocalypse: way(["#7B4B88", "#532D61", "#2A1336"], "#F2AEDB"),
}

/** A dark colourway: the podcast's cream for text and dots. */
function way(stops: [string, string, string], foot: string): Way {
  return {
    stops,
    mid: 0.42,
    foot,
    text: PLAN_CREAM,
    dots: PLAN_CREAM,
    light: false,
  }
}

/** x, y, r, opacity */
const DOTS: [number, number, number, number][] = [
  [118, 470, 9, 0.55],
  [300, 232, 6, 0.45],
  [585, 150, 12, 0.35],
  [905, 392, 8, 0.6],
  [820, 575, 16, 0.28],
  [668, 742, 7, 0.5],
  [930, 820, 11, 0.4],
  [505, 935, 6, 0.45],
  [742, 905, 5, 0.5],
  [395, 610, 5, 0.35],
]
/** The dot that glows softly, as the +365 logo's star. */
const STAR = 3
/** The title's and the numeral's letter-spacing, of the em. */
const TRACKING = -0.015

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

/** The chapter card's title (SPEC §2.1). */
export const chapterTitle = (book: string, bold: Measure): TitleFit =>
  fit(
    book,
    820,
    {
      one: [100, 92, 84, 76],
      two: [92, 84, 76, 68, 60],
      single: [68, 60],
      scaleFrom: 60,
    },
    bold,
  )

export const numeralSize = (chapter: number): number =>
  String(chapter).length >= 3 ? 345 : 430

/** The psalm's "(18)": 112, down in steps of 4 to 56 until it ends by x = 910. */
export function liturgicalSize(
  text: string,
  startX: number,
  regular: Measure,
): number {
  let size = 112
  while (size > 56 && startX + regular(text, size) > 910) size -= 4
  return size
}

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
  colour: string,
  x: number,
  centre: number,
  width: number,
) {
  const layout = speakersLayout(
    art.speakers ?? [],
    art.credit,
    width,
    measurer(ctx, 400, false, podcast),
  )
  if (!layout) return
  const step = 1.3 * layout.size
  const top =
    centre - ((layout.lines.length - 1) * step) / 2 + (CAP * layout.size) / 2
  layout.lines.forEach((line, i) => {
    text(ctx, line, podcast(layout.size), colour, x, top + i * step)
  })
}

/**
 * The icon's book, its pages with the cross cut out, large and faint, tilted
 * off the bottom-right corner (a layer: the cut must not reach the card).
 */
function drawWatermark(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  colour: string,
) {
  const layer = document.createElement("canvas")
  layer.width = ctx.canvas.width
  layer.height = ctx.canvas.height
  const l = layer.getContext("2d")
  if (!l) return
  l.setTransform(ctx.getTransform())
  l.translate(330, 470)
  l.rotate((-6 * Math.PI) / 180)
  l.scale(1000, 1000)
  l.globalAlpha = alpha
  l.fillStyle = colour
  l.fillRect(0.149, 0.195, 0.32, 0.617)
  l.fillRect(0.492, 0.195, 0.344, 0.617)
  l.fillRect(0.368, 0.812, 0.038, 0.09)
  l.globalAlpha = 1
  l.globalCompositeOperation = "destination-out"
  l.fillRect(0.492, 0.195, 0.072, 0.617)
  l.fillRect(0.368, 0.313, 0.32, 0.074)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(layer, 0, 0)
  ctx.restore()
}

const serif = (size: number, weight = 400, italic = false) =>
  `${italic ? "italic " : ""}${weight} ${size}px ${SERIF}`

/**
 * The +365 day covers' faces, as the podcast's website (owner): Satoshi, with
 * PT Serif for the italic. PT Serif too where Satoshi wasn't fetched. A
 * chapter's card takes it for «BÍBLIA SAGRADA» and the speakers.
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
  face = serif,
): Measure {
  return (text, size) => {
    ctx.font = face(size, weight, italic)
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

/** A soft round light: `alpha` at its centre, `midAlpha` of it at `mid`, none at `r`. */
function light(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  colour: string,
  alpha: number,
  mid: number,
  midAlpha: number,
) {
  const hex = (a: number) =>
    Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r)
  glow.addColorStop(0, colour + hex(alpha))
  glow.addColorStop(mid, colour + hex(alpha * midAlpha))
  glow.addColorStop(1, `${colour}00`)
  ctx.fillStyle = glow
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
}

function drawChapter(
  ctx: CanvasRenderingContext2D,
  art: Extract<CoverArt, { kind: "chapter" }>,
  icon: HTMLImageElement | null,
) {
  const w = WAYS[art.colourway] ?? WAYS.pentateuch
  const glow = ctx.createRadialGradient(900, 1000, 0, 900, 1000, 1250)
  glow.addColorStop(0, w.stops[0])
  glow.addColorStop(w.mid, w.stops[1])
  glow.addColorStop(1, w.stops[2])
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, SIDE, SIDE)
  // At the foot, shining through the watermark; on the dark cards smaller, as
  // the cream numeral needs 4.5:1 beside it.
  light(
    ctx,
    1000,
    1080,
    w.light ? 700 : 540,
    w.foot,
    w.light ? 0.95 : 0.7,
    0.45,
    0.35,
  )
  DOTS.forEach(([x, y, r, opacity], i) => {
    if (i === STAR)
      light(ctx, x, y, r * 17, w.dots, w.light ? 0.634 : 0.396, 0.45, 0.36)
    light(ctx, x, y, r, w.dots, opacity * 1.4, 0.4, 0.8)
  })
  drawWatermark(ctx, w.light ? 0.3 : 0.1, w.light ? w.dots : w.text)
  // The top row: the app's icon and its name.
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(90, 84, 112, 112, 25)
  ctx.save()
  ctx.clip()
  if (icon) ctx.drawImage(icon, 90, 84, 112, 112)
  ctx.restore()
  ctx.lineWidth = 2
  ctx.strokeStyle = w.dots + (w.light ? "d9" : "66")
  ctx.stroke()
  ctx.restore()
  ctx.letterSpacing = "4.2px"
  text(ctx, "BÍBLIA SAGRADA", podcast(31, 700), w.text, 232, 151)
  ctx.letterSpacing = "0px"

  // Set a little tight; measured without, so it always fits.
  const title = chapterTitle(art.book, measurer(ctx, 700))
  ctx.letterSpacing = `${TRACKING * title.size}px`
  title.lines.forEach((line, i) => {
    text(
      ctx,
      line,
      serif(title.size, 700),
      w.text,
      90,
      282 + CAP * title.size + i * 1.08 * title.size,
    )
  })
  const size = numeralSize(art.chapter)
  const numeral = String(art.chapter)
  ctx.letterSpacing = `${TRACKING * size}px`
  const width = measurer(ctx, 700)(numeral, size)
  text(ctx, numeral, serif(size, 700), w.text, 80, 900)
  ctx.letterSpacing = "0px"
  if (art.liturgical) {
    const label = `(${art.liturgical})`
    const x = 80 + width + 26
    const small = liturgicalSize(label, x, measurer(ctx, 400))
    ctx.globalAlpha = 0.7
    text(ctx, label, serif(small), w.text, x, 900)
    ctx.globalAlpha = 1
  }
  drawSpeakers(ctx, art, w.text, 90, 532, 820)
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
  // The website's glow round the logo's star.
  const halo = ctx.createRadialGradient(140.5, 556.6, 0, 140.5, 556.6, 190)
  halo.addColorStop(0, `${PLAN_CREAM}73`)
  halo.addColorStop(0.45, `${PLAN_CREAM}29`)
  halo.addColorStop(1, `${PLAN_CREAM}00`)
  ctx.fillStyle = halo
  ctx.fillRect(0, 366, 331, 381)
  if (logo) ctx.drawImage(logo, 71.7, 371.7, 857.3, 354)
  // «Dia 365» in the italic, as the website heads each day.
  if (art.day != null)
    text(ctx, `Dia ${art.day}`, podcast(120, 400, true), PLAN_CREAM, 285, 318)
  const layout = planLayout(
    art.title,
    art.subtitle,
    art.stage === "intro",
    measurer(ctx, 700, false, podcast),
    measurer(ctx, 400, true, podcast),
  )
  const step = 1.2 * layout.subtitleSize
  const first = 914 - Math.max(0, layout.subtitle.length - 1) * step
  layout.subtitle.forEach((line, i) => {
    text(
      ctx,
      line,
      podcast(layout.subtitleSize, 400, true),
      PLAN_CREAM,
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
    text(
      ctx,
      line,
      podcast(layout.title.size, 700),
      PLAN_CREAM,
      285,
      last - back,
    )
  })
  ctx.letterSpacing = "0px"
  drawSpeakers(ctx, art, PLAN_CREAM, 285, 150, 635)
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
  // Literata before measuring: a fallback font would set other line breaks.
  await Promise.all([
    document.fonts?.load(serif(100, 700), "Ág"),
    document.fonts?.load(serif(100), "(1)"),
    document.fonts?.load(podcast(100), "Ág"),
    document.fonts?.load(podcast(100, 700), "Ág"),
    ...(art.kind === "plan"
      ? [document.fonts?.load(podcast(40, 400, true), "Dª")]
      : []),
  ]).catch(() => undefined)
  ctx.scale(size / SIDE, size / SIDE)
  if (art.kind === "chapter")
    drawChapter(ctx, art, await optional("/icons/maskable_icon_x512.png"))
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
