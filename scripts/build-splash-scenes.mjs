#!/usr/bin/env node
// Splash scenes for the native apps: turns the drawings in assets/splash/*.svg
// into native-splash/scenes/*.json, which SplashView.swift and SplashView.kt play.
// `npm run splash` writes them; `-- --check` only says whether they are stale.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"

const SOURCE = "assets/splash"
const TARGET = "native-splash/scenes"
const palette = JSON.parse(readFileSync(`${SOURCE}/palette.json`, "utf8"))
const round = (n) => Math.round(n * 100) / 100
const numbers = (text) =>
  (text?.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? []).map(Number)

/** [light, dark] as signed 32-bit ARGB, the form Android's Color takes. */
function colours(token) {
  const [name, opacity = "1"] = token.split("/")
  if (!palette[name]) throw new Error(`unknown colour ${name}`)
  const alpha = Math.round(Number(opacity) * 255)
  return palette[name].map(
    (hex) => ((alpha << 24) | Number.parseInt(hex.slice(1), 16)) | 0,
  )
}

function paint(value) {
  if (!value || value === "none") return undefined
  const [, kind, body] = value.match(/^(token|linear|radial)\((.+)\)$/) ?? []
  if (!kind) throw new Error(`unknown paint ${value}`)
  if (kind === "token") return { c: colours(body.trim()) }
  const parts = body.trim().split(/[\s,]+/)
  const count = kind === "linear" ? 4 : 3
  return {
    g: parts.slice(0, count).map(Number),
    c: parts.slice(count).flatMap(colours),
  }
}

// Affine matrices as SVG's [a b c d e f].
const multiply = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
]
function matrix(text) {
  let m = [1, 0, 0, 1, 0, 0]
  for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = numbers(args)
    const turn = (degrees) => {
      const a = (degrees * Math.PI) / 180
      return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]
    }
    if (name === "translate") m = multiply(m, [1, 0, 0, 1, v[0], v[1] ?? 0])
    else if (name === "scale") m = multiply(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0])
    else if (name === "matrix") m = multiply(m, v)
    else if (name === "rotate") {
      const [angle, x = 0, y = 0] = v
      m = multiply(m, [1, 0, 0, 1, x, y])
      m = multiply(multiply(m, turn(angle)), [1, 0, 0, 1, -x, -y])
    } else throw new Error(`unknown transform ${name}`)
  }
  return m
}

/** An arc as cubic curves (SVG implementation notes, F.6.5). */
function arc(x1, y1, rx, ry, angle, large, sweep, x2, y2) {
  if (!rx || !ry) return [["L", x2, y2]]
  const p = (angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(p), Math.sin(p)]
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const [x, y] = [cos * dx + sin * dy, cos * dy - sin * dx]
  const grow = Math.max(1, Math.hypot(x / rx, y / ry))
  const [a, b] = [Math.abs(rx) * grow, Math.abs(ry) * grow]
  const below = (a * y) ** 2 + (b * x) ** 2
  if (!below) return []
  const k =
    (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (a * b) ** 2 / below - 1))
  const [u, v] = [(k * a * y) / b, (-k * b * x) / a]
  const [cx, cy] = [
    cos * u - sin * v + (x1 + x2) / 2,
    sin * u + cos * v + (y1 + y2) / 2,
  ]
  const from = Math.atan2((y - v) / b, (x - u) / a)
  let by = Math.atan2((-y - v) / b, (-x - u) / a) - from
  if (sweep && by < 0) by += 2 * Math.PI
  if (!sweep && by > 0) by -= 2 * Math.PI
  const steps = Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6)
  const t = (4 / 3) * Math.tan(by / steps / 4)
  const at = (px, py) => [
    cx + a * px * cos - b * py * sin,
    cy + a * px * sin + b * py * cos,
  ]
  return Array.from({ length: steps }, (_, i) => {
    const [s, e] = [from + (by * i) / steps, from + (by * (i + 1)) / steps]
    return [
      "C",
      ...at(Math.cos(s) - t * Math.sin(s), Math.sin(s) + t * Math.cos(s)),
      ...at(Math.cos(e) + t * Math.sin(e), Math.sin(e) - t * Math.cos(e)),
      ...at(Math.cos(e), Math.sin(e)),
    ]
  })
}

const SIZE = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
/** Any SVG path as absolute M, L, C and Z only, all the players read. */
function simplify(d) {
  const out = []
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0]
  let last = ""
  for (const [, letter, text] of d.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    let type = letter.toUpperCase()
    const relative = letter !== type
    if (!(type in SIZE)) throw new Error(`unknown path command ${letter}`)
    // An arc's two flags may be written without a space after them.
    const args =
      type === "A"
        ? [...text.matchAll(/([^\s,]+)[\s,]+([^\s,]+)[\s,]+([^\s,]+)[\s,]+([01])[\s,]*([01])[\s,]*(-?[\d.]+)[\s,]*(-?[\d.]+)/g)].flatMap((m) => m.slice(1).map(Number))
        : numbers(text)
    const size = SIZE[type]
    if (size ? !args.length || args.length % size : args.length)
      throw new Error(`bad path data ${letter}${text}`)
    for (let i = 0; i === 0 || i < args.length; i += size || 1) {
      const v = args.slice(i, i + size)
      if (relative) {
        if (type === "H") v[0] += x
        else if (type === "V") v[0] += y
        else if (type === "A") [v[5], v[6]] = [v[5] + x, v[6] + y]
        else for (let j = 0; j < v.length; j++) v[j] += j % 2 ? y : x
      }
      if (type === "Z") {
        out.push(["Z"])
        ;[x, y] = [startX, startY]
        last = type
        continue
      }
      const quad = (qx, qy, ex, ey) => {
        ;[controlX, controlY] = [qx, qy]
        const third = (from, to) => from + ((to - from) * 2) / 3
        out.push(["C", third(x, qx), third(y, qy), third(ex, qx), third(ey, qy), ex, ey])
      }
      let end = v.slice(-2)
      if (type === "M") {
        out.push(["M", ...v])
        ;[startX, startY] = v
      } else if (type === "L") out.push(["L", ...v])
      else if (type === "H" || type === "V") {
        end = type === "H" ? [v[0], y] : [x, v[0]]
        out.push(["L", ...end])
      } else if (type === "C" || type === "S") {
        const mirrored = /[CS]/.test(last) ? [2 * x - controlX, 2 * y - controlY] : [x, y]
        const c = type === "C" ? v : [...mirrored, ...v]
        out.push(["C", ...c])
        ;[controlX, controlY] = c.slice(2, 4)
      } else if (type === "Q") quad(...v)
      else if (type === "T")
        quad(...(/[QT]/.test(last) ? [2 * x - controlX, 2 * y - controlY] : [x, y]), ...v)
      else out.push(...arc(x, y, ...v))
      ;[x, y] = end
      last = type
      // More pairs after a move are lines.
      if (type === "M") type = "L"
    }
  }
  return out
}

function outline(name, a) {
  const n = (key) => Number(a[key] ?? 0)
  if (name === "path") return simplify(a.d)
  if (name === "rect") {
    const [x, y, w, h] = ["x", "y", "width", "height"].map(n)
    const r = Math.min(n("rx") || n("ry"), w / 2, h / 2)
    return simplify(
      r
        ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`
        : `M${x} ${y}h${w}v${h}h${-w}z`,
    )
  }
  const [rx, ry] = name === "circle" ? [n("r"), n("r")] : [n("rx"), n("ry")]
  const [cx, cy] = [n("cx"), n("cy")]
  return simplify(
    `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}z`,
  )
}

/** "x:-60 o:0" as {x: -60, o: 0}. */
const pairs = (text) =>
  Object.fromEntries(
    text.trim().split(/\s+/).map((pair) => {
      const [key, value] = pair.split(":")
      return [key, Number(value)]
    }),
  )
const clean = (node) =>
  Object.fromEntries(Object.entries(node).filter(([, v]) => v !== undefined))
const opacity = (a) =>
  a.opacity === undefined || a.opacity === "1" ? undefined : Number(a.opacity)
/** Every movement takes this many times what its drawing says: at 1 they were too quick on a phone. */
const PACE = 1.6
const paced = (seconds) => Math.round(Number(seconds) * PACE * 1000) / 1000
const timing = (a) => [paced(a["data-at"] ?? 0), paced(a["data-for"] ?? 0.6)]

const GROUP = ["transform", "opacity", "data-from", "data-at", "data-for", "data-pivot", "data-loop", "id"]
const SHAPE = ["d", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "transform", "opacity", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "data-draw", "data-at", "data-for", "id"]
const INHERITED = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"]

function group(a, kids) {
  const from = a["data-from"] ? pairs(a["data-from"]) : undefined
  if (from && "s" in from) {
    from.sx ??= from.s
    from.sy ??= from.s
    delete from.s
  }
  const loop = a["data-loop"]?.trim().split(/\s+/)
  const [property, low, high] = loop?.[0].split(":") ?? []
  return clean({
    k: kids,
    m: a.transform ? matrix(a.transform).map((n) => Math.round(n * 1e4) / 1e4) : undefined,
    o: opacity(a),
    v: a["data-pivot"] ? numbers(a["data-pivot"]) : undefined,
    e: from,
    t: from ? timing(a) : undefined,
    l: loop
      ? { p: property, a: Number(low), b: Number(high), d: paced(loop[1]), h: paced(loop[2] ?? 0) }
      : undefined,
  })
}

function shape(name, a) {
  const m = a.transform ? matrix(a.transform) : [1, 0, 0, 1, 0, 0]
  const move = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
  const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
  const d = outline(name, a)
    .map(([command, ...v]) => {
      const points = []
      for (let i = 0; i < v.length; i += 2) points.push(...move(v[i], v[i + 1]).map(round))
      return command + points.join(" ")
    })
    .join("")
  const fill = paint(a.fill)
  if (fill?.g) {
    const g = fill.g
    fill.g = (g.length === 4 ? [...move(g[0], g[1]), ...move(g[2], g[3])] : [...move(g[0], g[1]), g[2] * scale]).map(round)
  }
  const stroke = paint(a.stroke)
  if (stroke?.g) throw new Error("a stroke cannot have a gradient")
  return clean({
    d,
    f: fill,
    s: stroke,
    w: stroke ? round(Number(a["stroke-width"] ?? 1) * scale) : undefined,
    c: a["stroke-linecap"] === "round" ? 1 : undefined,
    j: a["stroke-linejoin"] === "round" ? 1 : undefined,
    o: opacity(a),
    t: a["data-draw"] ? timing(a) : undefined,
  })
}

function compile(svg) {
  const root = { kids: [], a: {} }
  const open = [root]
  for (const [, close, name, text, self] of svg
    .replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, "")
    .matchAll(/<(\/?)([\w-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (name === "svg") continue
    if (close) {
      if (name === "g") {
        const done = open.pop()
        open.at(-1).kids.push(group(done.a, done.kids))
      }
      continue
    }
    const a = Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => m.slice(1)))
    const allowed = name === "g" ? [...GROUP, ...INHERITED] : SHAPE
    const odd = Object.keys(a).find((key) => !allowed.includes(key))
    if (odd) throw new Error(`<${name}> cannot have ${odd}`)
    const style = { ...open.at(-1).style }
    for (const key of INHERITED) if (a[key] !== undefined) style[key] = a[key]
    if (name === "g") {
      const entry = { a, kids: [], style }
      if (self) continue
      open.push(entry)
    } else if (["path", "circle", "ellipse", "rect"].includes(name))
      open.at(-1).kids.push(shape(name, { ...style, ...a }))
    else throw new Error(`<${name}> is not allowed`)
  }
  if (open.length !== 1) throw new Error("a <g> is not closed")
  return `${JSON.stringify({ k: root.kids })}\n`
}

/** Easter Sunday, by the Gregorian calendar's anonymous algorithm. */
function easter(year) {
  const a = year % 19
  const century = Math.floor(year / 100)
  const c = year % 100
  const g = Math.floor((8 * century + 13) / 25)
  const h = (19 * a + century - Math.floor(century / 4) - g + 15) % 30
  const l = (32 + 2 * (century % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1))
}

/**
 * When an episode is likelier: [first day, last day, scenes], both included.
 * shortcut: the dates stop in 2050, after which every day is plain random.
 */
function seasons() {
  const all = []
  for (let year = 2026; year <= 2050; year++) {
    const day = (offset) => {
      const date = easter(year)
      date.setUTCDate(date.getUTCDate() + offset)
      return date.toISOString().slice(0, 10)
    }
    all.push(
      [`${year}-01-02`, `${year}-01-08`, ["magos"]],
      [`${year}-01-25`, `${year}-01-25`, ["paulo"]],
      [`${year}-03-25`, `${year}-03-25`, ["anunciacao"]],
      // Palm Sunday to Good Friday, then Easter to Pentecost.
      [day(-7), day(-2), ["getsemani", "calvario"]],
      [day(0), day(49), ["pascoa", "emaus", "margem"]],
      [`${year}-12-01`, `${year}-12-23`, ["anunciacao"]],
      [`${year}-12-24`, `${year + 1}-01-06`, ["natal"]],
    )
  }
  return `${JSON.stringify(all)}\n`
}

const check = process.argv.includes("--check")
mkdirSync(TARGET, { recursive: true })
let stale = false
function write(target, json) {
  if (!check) return writeFileSync(target, json)
  let current = ""
  try {
    current = readFileSync(target, "utf8")
  } catch {}
  if (current === json) return
  stale = true
  console.error(`${target} is stale: run npm run splash`)
}
write("native-splash/seasons.json", seasons())
for (const file of readdirSync(SOURCE).filter((name) => name.endsWith(".svg"))) {
  // The opening picture is not one of the scenes to pick from: the first start shows it alone.
  const folder = file === "still.svg" ? "native-splash" : TARGET
  const target = `${folder}/${file.replace(".svg", ".json")}`
  let json
  try {
    json = compile(readFileSync(`${SOURCE}/${file}`, "utf8"))
  } catch (error) {
    throw new Error(`${file}: ${error.message}`)
  }
  write(target, json)
}
if (stale) process.exit(1)
