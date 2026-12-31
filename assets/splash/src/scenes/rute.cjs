// Ruth 2: Ruth gleaning in the barley field of Boaz. Harvest light in the logo's own gold and blue; the ears sway the whole time.
const F = require('../fig.cjs')
module.exports = (L) => {
  L.light(-1)
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, num } = L
  T('ru_sky_t', '#9fc6e0', '#0e1a2e'); T('ru_sky_h', '#f8ecc4', '#40506a'); T('ru_sun', '#fff6c8', '#d8d0b0'); T('ru_far', '#b9cfae', '#1e2c36'); T('ru_cloud', '#fffaf0', '#26324a')
  T('ru_hill_sh', '#f0a81e', '#6e4d10'); T('ru_f1', '#eba51c', '#5e410e'); T('ru_f1_sh', '#c98412', '#3e2a0a'); T('ru_f2', '#f6cf6e', '#7a5c22'); T('ru_stub', '#d99a26', '#4f3a12')
  T('ru_ear', '#c7810f', '#c99834'); T('ru_ear2', '#8f5a0c', '#8a6420'); T('ru_ear_l', '#ffd45a', '#e9c05a')
  const f1 = [[-240, 258], [-140, 252], [-40, 260], [40, 254], [130, 260], [220, 252], [320, 260], [420, 254]]
  const f2 = [[-240, 298], [-130, 292], [-20, 300], [60, 294], [150, 300], [250, 292], [420, 298]]
  const hatch = (pts, n, h) => Array.from({ length: n }, (_, i) => { const x = -236 + (i * 656) / n, k = pts.findIndex((q) => q[0] > x), a = pts[k - 1] || pts[0], b = pts[k] || a, y = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1); return `M${num(x)} ${num(y + 1)}V${num(y + 1 + h + (i % 3) * 2)}` }).join('')
  const stook = (x, y, k) => put(x, y, k, e(5, .4, 7, 1.2, 'shadow', op(.2)) + p('M-5 0L-1.5-10L-4.5-15L-1.5-13.5L0-16L1.5-13.5L4.5-15L1.5-10L5 0Z', 'ru_ear') + p('M-5 0L-1.5-10L-4.5-15L-1.5-13.5L0-16L-.5 0Z', 'ru_ear2') + r(-2, -10.6, 4, 1.4, 'ru_ear_l'))
  /** A tuft of stalks growing from below the screen, swaying about its foot. */
  const tuft = (x, top, n, seed, tok, phase) => { const R = L.rng(seed); let d = ''
    for (let i = 0; i < n; i++) { const x0 = x + (i - (n - 1) / 2) * 6 + R() * 4, lean = (R() - .5) * 26, y = top + R() * 22, bx = x0 + lean * .9
      d += `M${num(x0 - .7)} 404L${num(bx - .45)} ${num(y)}L${num(bx + .45)} ${num(y)}L${num(x0 + .7)} 404Z` + F.ear(bx, y + 1, lean * 1.5, 15 + R() * 4, 2.7) }
    return loop(`r:-2.2:3 ${num(1.5 + (seed % 3) * .15)} ${num(phase)}`, p(d, tok), `${x} 404`) }
  const wheat = [[-228, 318, 7, 3, 'ru_ear2', .1], [-170, 306, 7, 5, 'ru_ear', .7], [-112, 316, 7, 8, 'ru_ear2', 1.2], [-56, 308, 7, 9, 'ru_ear', .3], [-8, 300, 5, 12, 'ru_ear2', .9], [12, 312, 5, 14, 'ru_ear', .2], [48, 338, 5, 17, 'ru_ear', 1.1], [92, 344, 5, 19, 'ru_ear2', .5], [128, 336, 4, 21, 'ru_ear', 1.4],
    [158, 306, 5, 24, 'ru_ear2', .6], [180, 296, 5, 27, 'ru_ear', 0], [232, 308, 7, 30, 'ru_ear2', .8], [290, 314, 7, 33, 'ru_ear', 1.3], [348, 306, 7, 35, 'ru_ear2', .4], [404, 312, 7, 38, 'ru_ear', 1]].map((k) => tuft(...k)).join('')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 ru_sky_t ru_sky_h)') + c(30, 152, 80, 'radial(30 152 80 ru_sun/.75 ru_sun/0)')) +
    fade(0, .3, c(30, 152, 27.4, 'ru_sun')) +
    fade(.2, .5, loop('x:-4:4 4 0', p(L.cloud(92, 78, 76) + L.cloud(-150, 100, 90) + L.cloud(250, 90, 100) + L.cloud(130, 112, 44), 'ru_cloud', op(.9))) + band([[-240, 200], [-150, 186], [-60, 206], [20, 198], [100, 210], [180, 200], [260, 186], [340, 204], [420, 192]], 'ru_far')) +
    fade(0, .2, L.hill()) +
    anim('o:0 y:10', 0, .35, L.hill('linear(0 215 0 262 hill ru_hill_sh)') + band(f1, 'ru_f1') + s(hatch(f1, 150, 5), 'ru_f1_sh', 1, op(.6)) + band(f2, 'ru_f2') + L.ground('ru_f2', 300, { seed: 15, fore: 0, calm: [[60, 290, 120, 346]], stones: 2 }) + s(hatch(f2, 90, 2), 'ru_stub', 1, op(.7)) +
      stook(22, 302, 1.2) + stook(40, 298, 1) + stook(164, 300, 1.1) + stook(-80, 304, 1.2) + stook(-160, 300, 1) + stook(270, 302, 1.2) + stook(340, 298, 1)) +
    anim('o:0 x:-10', .05, .4, put(84, 337, 1.5, F.cast(18, 6, 9, .22) + F.ruth('ru_ear'))) +
    anim('o:0 y:26', .05, .4, wheat)
}
