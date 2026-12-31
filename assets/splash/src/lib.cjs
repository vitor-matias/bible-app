// Drawing helpers for the splash scenes. Scenes are functions in scenes/<id>.cjs that return
// the finished picture as a string in the splash file format (see player.js and check.cjs).
const pal = {}
/** Declares a palette token (light, dark) and returns its name. */
const T = (name, light, dark) => {
  if (pal[name] && (pal[name][0] !== light || pal[name][1] !== dark)) throw Error('token redefined: ' + name)
  pal[name] = [light, dark]
  return name
}
const num = (v) => String(+(+v).toFixed(1))
const paint = (v) => (/^(none$|linear\(|radial\()/.test(v) ? v : `token(${v})`)
const X = (extra) => (extra ? ' ' + extra : '')
/** Path data as the players get it: absolute M L H V C Z only, numbers separated by one space. */
const D = (d) => {
  if (/[^MLHVCZ0-9. \-]/.test(d)) throw Error('path command outside M L H V C Z: ' + d)
  return d.replace(/[MLHVCZ][^MLHVCZ]*/g, (seg) => {
    const n = seg.slice(1).match(/-?\d*\.?\d+/g) || [], per = { M: 2, L: 2, H: 1, V: 1, C: 6, Z: 0 }[seg[0]]
    if (per ? !n.length || n.length % per : n.length) throw Error(`${seg[0]} with ${n.length} numbers: ${seg}`)
    return seg[0] + n.map(num).join(' ')
  })
}
const p = (d, fill, extra) => `<path d="${D(d)}" fill="${paint(fill)}"${X(extra)}/>`
const c = (cx, cy, r, fill, extra) => `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fill="${paint(fill)}"${X(extra)}/>`
const e = (cx, cy, rx, ry, fill, extra) => `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(rx)}" ry="${num(ry)}" fill="${paint(fill)}"${X(extra)}/>`
const r = (x, y, w, h, fill, extra) => `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="${paint(fill)}"${X(extra)}/>`
/** A stroked line; `more` e.g. 'opacity=".5"'. */
const s = (d, stroke, w, more) => `<path d="${D(d)}" fill="none" stroke="${paint(stroke)}" stroke-width="${num(w)}" stroke-linecap="round" stroke-linejoin="round"${X(more)}/>`
const at = (tf, inner) => `<g transform="${tf}">${inner}</g>`
// One light per scene: light(1) comes from the right of the picture, light(-1) from the left. Figures carry both shadings (fig.cjs `lit`); put() keeps the one that fits.
const state = { light: 1 }
const light = (d) => { state.light = d }
const face = (m, keep) => m.replace(/<!([FB])>([\s\S]*?)<!\/>/g, (_, k, body) => (k === keep ? body : ''))
const front = (m) => face(m, 'F'), back = (m) => face(m, 'B'), settle = (m) => face(m, state.light > 0 ? 'F' : 'B')
const put = (x, y, sc, inner, flip) => at(`translate(${num(x)} ${num(y)}) scale(${flip ? num(-sc) + ' ' + num(sc) : num(sc)})`, face(inner, (flip ? -1 : 1) * state.light > 0 ? 'F' : 'B'))
// The hand-over from the still: the scene's sky and hill (plain fades starting at 0) cover the book by 0.22 s; land (groups rising with y:8, y:10 or y:14) comes as written;
// everything else (figures, animals, suns, trees, crosses) waits until 0.18 s and is complete by 0.55 s, so that it is practically never seen together with the book.
const handOver = (svg) => svg.replace(/<g data-from="([^"]*)" data-at="([^"]*)" data-for="([^"]*)"/g, (all, from, at0, dur) => { const t0 = +at0, d = +dur
  if (from === 'o:0' && t0 === 0) return `<g data-from="${from}" data-at="0" data-for="${Math.min(d, .22)}"`
  if (t0 >= .18 || /^o:0 y:(8|10|12|14)$/.test(from)) return all
  return `<g data-from="${from}" data-at="0.18" data-for="${Math.min(d, .37)}"` })
const anim = (from, t0, dur, inner, pivot) => `<g data-from="${from}" data-at="${t0}" data-for="${dur}"${pivot ? ` data-pivot="${pivot}"` : ''}>${inner}</g>`
const fade = (t0, dur, inner) => anim('o:0', t0, dur, inner)
const loop = (spec, inner, pivot) => `<g data-loop="${spec}"${pivot ? ` data-pivot="${pivot}"` : ''}>${inner}</g>`
/** Lights on water: the strokes of `d` in two sets that slide past each other. */
const ripple = (d, tok, w, extra, amp = 7, sec = .8) => { const set = (k) => d.split(/(?=M)/).filter((_, i) => i % 2 === k).join('')
  return loop(`x:${-amp}:${amp} ${sec} 0`, s(set(0), tok, w, extra)) + loop(`x:${amp}:${-amp} ${num(sec * 1.25)} .2`, s(set(1), tok, w, extra)) }
const op = (v) => `opacity="${num(v)}"`

/** Smooth open curve through points (Catmull-Rom as cubic Béziers). */
const smooth = (pts, lead = 'M') => {
  let d = `${lead}${num(pts[0][0])} ${num(pts[0][1])}`
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i - 1] || pts[i], b = pts[i], q = pts[i + 1], z = pts[i + 2] || q
    d += `C${num(b[0] + (q[0] - a[0]) / 6)} ${num(b[1] + (q[1] - a[1]) / 6)} ${num(q[0] - (z[0] - b[0]) / 6)} ${num(q[1] - (z[1] - b[1]) / 6)} ${num(q[0])} ${num(q[1])}`
  }
  return d
}
/** Ground band: smooth top edge through pts, filled to the bottom of the canvas. */
const band = (pts, fill, extra) => p(`${smooth(pts)}V420H${num(pts[0][0])}Z`, fill, extra)
/** Closed shape between two smooth edges (a road, a river). */
const ribbon = (left, right, fill, extra) => p(`${smooth(left)}${smooth([...right].reverse(), 'L')}Z`, fill, extra)

// ---- the opening still: identical in every scene, never animated except the disc ----
T('sky', '#aec9d8', '#1c2b36'); T('disc', '#91aab4', '#2f4654'); T('hill', '#fbc02a', '#8c6414')
T('cover', '#a0522d', '#a0522d'); T('cross', '#f4a253', '#f4a253'); T('ribbon', '#8b4513', '#c4703a')
const HILL_SEGS = [[-240, 228, -200, 205, -160, 250, -120, 236], [-120, 236, -80, 222, -20, 251, 0, 232], [0, 232, 34, 200, 72, 214, 100, 232], [100, 232, 128, 250, 150, 206, 180, 222], [180, 222, 210, 238, 250, 200, 300, 222], [300, 222, 340, 240, 380, 210, 420, 224]]
const HILL_TOP = 'M-240 228' + HILL_SEGS.map((q) => `C${q.slice(2).join(' ')}`).join('')
const HILL = HILL_TOP + 'V420H-240Z'
/** Height of the still's hill line at x. */
const hillY = (x) => {
  const q = HILL_SEGS.find((k) => x >= k[0] && x <= k[6]) || HILL_SEGS[0]
  let lo = 0, hi = 1
  const B = (t, i) => (1 - t) ** 3 * q[i] + 3 * (1 - t) ** 2 * t * q[i + 2] + 3 * (1 - t) * t * t * q[i + 4] + t ** 3 * q[i + 6]
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (B(m, 0) < x) lo = m; else hi = m }
  return B(lo, 1)
}
const SKY = 'x="-240" y="-30" width="660" height="450"'
const sky = (fill = 'sky', extra) => `<rect ${SKY} fill="${paint(fill)}"${X(extra)}/>`
const hill = (fill = 'hill', extra) => p(HILL, fill, extra)
const BOOK_ART = p('M67 90H239V422H67ZM252 90H437V422H252Z', 'cover') + p('M185 154H239V193H185ZM252 90H291V154H357V193H291V422H252Z', 'cross') + p('M185 422H206V471H185Z', 'ribbon')
/** The still's book: full size, 108 wide, its cover standing on the ground line at 90 240.9. */
const BOOK = at('translate(90 240.9) scale(0.2919) translate(-252 -422)', BOOK_ART)
/** How every scene opens: the still, exactly. The scene then fades in over it (its own sky, its own hill), which is how the book leaves: there is no fade-out. */
const still = () => sky() + DISC + hill() + BOOK
const DISC = c(150, 159, 54, 'disc')
/** Deterministic pseudo-random numbers in [0, 1). */
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

/** Lens-shaped leaves as one path: each item is [x, y, angle in degrees, length, width]. */
const leaves = (list) => list.map(([x, y, a, len, w]) => {
  const k = (a * Math.PI) / 180, ux = Math.cos(k), uy = Math.sin(k), tx = x + ux * len, ty = y + uy * len, nx = -uy * w, ny = ux * w, mx = x + ux * len * .5, my = y + uy * len * .5
  return `M${num(x)} ${num(y)}C${num(mx + nx)} ${num(my + ny)} ${num(mx + nx)} ${num(my + ny)} ${num(tx)} ${num(ty)}C${num(mx - nx)} ${num(my - ny)} ${num(mx - nx)} ${num(my - ny)} ${num(x)} ${num(y)}Z`
}).join('')
/** Grass tufts as one path: each item is [x, y, height]. */
const grass = (list) => list.map(([x, y, h]) => `M${num(x - 2.2)} ${num(y)}L${num(x - 3.4)} ${num(y - h * .7)}L${num(x - .8)} ${num(y)}L${num(x)} ${num(y - h)}L${num(x + .9)} ${num(y)}L${num(x + 3.2)} ${num(y - h * .8)}L${num(x + 2.4)} ${num(y)}Z`).join('')
/** A flat-bottomed cloud as path data, left end at x y, w wide. */
const cloud = (x, y, w) => `M${x} ${y}C${x} ${y - 4} ${x + w * .15} ${y - 6} ${x + w * .25} ${y - 5}C${x + w * .3} ${y - 10} ${x + w * .5} ${y - 11} ${x + w * .58} ${y - 6}C${x + w * .7} ${y - 9} ${x + w * .85} ${y - 7} ${x + w * .88} ${y - 3}C${x + w * .95} ${y - 3} ${x + w} ${y - 1} ${x + w} ${y}Z`
// Texture trial 2. A hard-edged, uneven patch lying flat on the ground.
const patch = (cx, cy, rx, ry, seed, n = 9) => { const rn = rng(seed); return Array.from({ length: n }, (_, i) => { const a = (i + (rn() - .5) * .7) / n * 2 * Math.PI, k = .72 + rn() * .5; return `${i ? 'L' : 'M'}${num(cx + Math.cos(a) * rx * k)} ${num(cy + Math.sin(a) * ry * k)}` }).join('') + 'Z' }
const patches = (list, seed) => list.map(([x, y, rx, ry], i) => patch(x, y, rx, ry, seed + i * 7)).join('')
// A low, calm, dark edge along the bottom (a ridge, a bank, a dune): under the figures on a phone, rising in the corners of wider screens, which end near y 345.
const fore = (seed, base = 374) => { const rn = rng(seed); let d = 'M-240 420'
  for (let x = -240; x <= 420; x += 12 + rn() * 14) { const out = Math.max(0, -4 - x, x - 184); d += `L${num(x)} ${num(base - Math.min(base - 330, out * 1.3) + (rn() - .5) * 6)}` }
  return d + 'L420 420Z' }
// Tones derived from a ground's own colour: a little darker, a little lighter, and a dark one for the foreground edge.
const mix = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - Math.abs(k)) + (k > 0 ? 255 : 0) * Math.abs(k)).toString(16).padStart(2, '0')).join('')
const tone = (tok, name, kl, kd) => T(`${tok}_g${name}`, mix(pal[tok][0], kl), mix(pal[tok][1], kd))
/** The surface of a ground whose colour is `tok` and which begins at y0: a few large hard-edged patches (darker anywhere, lighter towards the scene's light), bigger towards the front,
 *  stones in clusters, and the low dark edge along the bottom. `calm` boxes [x0, y0, x1, y1] stay free (figures). `water`: wide flat facets, no stones. Put it inside the group that brings the ground in. */
const ground = (tok, y0, { seed = 1, y1 = 404, calm = [], stones = 3, fore: base = 374, water } = {}) => {
  const rn = rng(seed * 97 + 13), dk = tone(tok, 'd', -.1, -.2), lt = tone(tok, 'l', .14, .09), R = state.light > 0
  const free = (x, y) => !calm.some(([a, b, c2, d]) => x > a && x < c2 && y > b && y < d)
  const spot = (xa, xb, ta, tb) => { for (let k = 0; k < 14; k++) { const t = ta + rn() * (tb - ta), x = xa + rn() * (xb - xa), y = y0 + 6 + (y1 - y0 - 6) * t; if (free(x, y)) return [x, y, t] } return null }
  const dark = [], lite = [], peb = [], cap = [], wide = water ? [1.5, .6] : [1, 1]
  for (const [xa, xb] of [[0, 180], [0, 180], [0, 180], [-240, 0], [-240, 0], [180, 420], [180, 420], [-60, 240]]) { const q = spot(xa, xb, .1, 1); if (q) dark.push([q[0], q[1], (20 + 46 * q[2]) * wide[0], (4 + 8 * q[2]) * wide[1]]) }
  for (const [xa, xb] of [R ? [70, 190] : [-10, 110], R ? [70, 190] : [-10, 110], R ? [180, 420] : [-240, 0], R ? [-240, 0] : [180, 420]]) { const q = spot(xa, xb, 0, .55); if (q) lite.push([q[0], q[1], (24 + 40 * q[2]) * wide[0], (3 + 6 * q[2]) * wide[1]]) }
  if (!water) for (let i = 0; i < stones * 3; i++) { const q = spot(...[[0, 180], [-240, 0], [180, 420]][i % 3], .15, 1); if (!q) continue
    for (let k = 0, n = 3 + Math.floor(rn() * 3); k < n; k++) { const z = (1 + rn()) * (.7 + 1.6 * q[2]), x = q[0] + (rn() - .5) * z * 9, y = q[1] + (rn() - .5) * z * 3
      peb.push(`M${num(x - z)} ${num(y)}L${num(x - z * .4)} ${num(y - z * .6)}L${num(x + z * .5)} ${num(y - z * .5)}L${num(x + z)} ${num(y + z * .1)}L${num(x)} ${num(y + z * .45)}Z`); cap.push(`M${num(x - z * .7)} ${num(y - z * .1)}L${num(x - z * .3)} ${num(y - z * .6)}L${num(x + z * .4)} ${num(y - z * .5)}L${num(x + z * .1)} ${num(y - z * .15)}Z`) } }
  const fr = base || peb.length ? tone(tok, 'f', -.36, -.5) : ''
  return (lite.length ? p(patches(lite, seed + 3), lt) : '') + (dark.length ? p(patches(dark, seed + 5), dk) : '') + (peb.length ? p(peb.join(''), fr, op(.7)) + p(cap.join(''), lt) : '') + (base ? p(fore(seed, base), fr) : '')
}
module.exports = { ground, tone, light, front, back, settle, handOver, patch, patches, fore, cloud, leaves, grass, D, pal, T, num, p, c, e, r, s, at, put, anim, fade, loop, ripple, op, smooth, band, ribbon, hill, hillY, sky, HILL, HILL_TOP, BOOK, still, DISC, rng }
