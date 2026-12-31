// Genesis 2,8-25: the garden in Eden before the fall. Adam and Eve stand together among the tall plants, under the great tree, with the river and gentle animals around them.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band, ribbon } = L
  T('ed_sky_t', '#7fc4e0', '#0c1c30'); T('ed_sky_h', '#eaf6d8', '#2c4a50'); T('ed_sun', '#fff6c0', '#e0dcb8'); T('ed_far', '#9ccfb0', '#1a3438')
  T('ed_hill', '#8cc452', '#255028'); T('ed_hill_sh', '#5fa43e', '#1a3c22'); T('ed_g1', '#58a03e', '#1c4022'); T('ed_g2', '#3f8436', '#12301a'); T('ed_water', '#4fb8d0', '#1c5a74'); T('ed_glint', '#eafcf8', '#8fc6d0')
  T('ed_leaf', '#2f7a34', '#0e2a1a'); T('ed_leaf2', '#4c9c3c', '#1a4424'); T('ed_leaf3', '#86c44e', '#2e6230'); T('ed_trunk', '#6e4526', '#3a2818'); T('ed_trunk_sh', '#4e2f18', '#24170e')
  T('ed_fruit', '#f08a2c', '#d9742a'); T('ed_bush', '#2a6c30', '#0c2416'); T('ed_fl1', '#fffdf4', '#ece2cc'); T('ed_fl2', '#f0709a', '#b8506e'); T('ed_fl3', '#ffd24a', '#d8a838'); T('ed_bird', '#d9503a', '#b8402e'); T('ed_fly', '#ffb03a', '#e89a34')
  T('ed_c1', '#256b30', '#17402a'); T('ed_c2', '#3f9238', '#24603a'); T('ed_c3', '#7cc04a', '#3f8a48')
  // the fruit tree of the temple river, grown up: soft round masses in three tones, one short trunk that divides inside the crown
  const el = (list, tok) => list.map(([x, y, a, b]) => e(x, y, a, b, tok)).join('')
  const trunk = p('M104 306C110 303 112 296 112 286C112 262 108 228 96 196L104 190C112 214 117 240 119 260C121 240 126 214 136 190L144 194C132 224 127 258 127 286C127 296 130 303 136 306C128 308 122 306 119 303C116 306 110 308 104 306Z', 'ed_trunk') +
    p('M104 306C110 303 112 296 112 286C112 262 108 228 96 196L99.6 193.6C110 226 116 262 116 290C116 298 113 304 110 307C108 307.6 106 307 104 306Z', 'ed_trunk_sh')
  const MASS = [[116, 160, 56, 44], [80, 172, 30, 24], [152, 170, 26, 24], [100, 130, 34, 24], [138, 132, 30, 22]], FRUIT = [[86, 184], [92, 188], [126, 180], [132, 185], [156, 176], [161, 170], [104, 166], [70, 176], [144, 166]]
  const rl = L.rng(77), inside = (x, y) => MASS.some(([cx, cy, a, b]) => ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 < 1)
  // where the crown's outline lies in the direction `deg` from its middle
  const rim = (deg) => { const k = (deg * Math.PI) / 180; let r = 20; while (inside(116 + Math.cos(k) * r, 158 + Math.sin(k) * r)) r += 1; return [116 + Math.cos(k) * (r - 2), 158 + Math.sin(k) * (r - 2)] }
  // a loose spray of pointed leaves from one point, fanning round `deg` and dipping a little
  const spray = (x, y, deg, n, len = 8) => Array.from({ length: n }, (_, i) => [x + (rl() - .5) * 9, y + (rl() - .5) * 7, deg + (i - (n - 1) / 2) * 40 + (rl() - .5) * 16 + (Math.cos((deg * Math.PI) / 180) >= 0 ? 12 : -12), len * (.8 + rl() * .4), len * .27])
  const edge = [-150, -122, -96, -70, -44, -18, 34, 58, 122, 146, 172, 198].flatMap((d, i) => spray(...rim(d), d, 3 + (i % 2), 10.5))
  const lit = [[132, 120, -40, 4], [152, 144, -10, 4], [110, 142, -110, 4], [136, 156, 40, 3], [96, 124, -140, 3], [86, 160, 190, 3]].flatMap(([x, y, d, n]) => spray(x, y, d, n, 11.5))
  const dark = [[100, 176, 110, 4], [142, 174, 70, 4], [80, 182, 150, 3], [120, 190, 90, 3]].flatMap(([x, y, d, n]) => spray(x, y, d, n, 10))
  const byFruit = FRUIT.flatMap(([x, y], i) => [[x, y - 2, i % 2 ? -40 : -140, 8, 2.4], [x, y - 2, i % 2 ? -100 : -80, 7, 2.2]])
  const crownBack = el(MASS, 'ed_c1') + el([[106, 152, 36, 24], [143, 152, 23, 18], [83, 168, 20, 14], [121, 125, 25, 14]], 'ed_c2') + s('M74 157L60 152', 'ed_trunk', 1.2) + p(L.leaves(edge.concat(dark, spray(62, 153, 200, 3, 7))), 'ed_c1') +
    p(L.leaves(byFruit), 'ed_c3') + FRUIT.map(([x, y]) => c(x, y, 2.5, 'ed_fruit')).join('')
  const crown = p(L.leaves(lit), 'ed_c3')
  const shadeUnder = p(L.patch(97, 307, 50, 5, 41, 11), 'ed_g2', op(.8))
  const frond = (x, y, h, lean, tok) => p(L.leaves([[x, y, 270 + lean, h, h * .16], [x, y, 250 + lean, h * .8, h * .14], [x, y, 292 + lean, h * .8, h * .14], [x, y, 228 + lean, h * .55, h * .11], [x, y, 314 + lean, h * .55, h * .11]]), tok)
  const flower = (x, y, tok) => c(x, y, 2.6, tok) + c(x, y, .9, 'ed_fl3')
  const shoulders = p('M-5.6-29C-4.8-33.6-3-37 0-38.4C2-38.8 5-38 6.6-35.6C7.6-33.6 8-31 8.2-29Z', 'skin') + p('M-5.6-29C-4.8-33.6-3-37 0-38.4L1.4-38.4C.6-35 .4-32 .6-29Z', 'skin_sh')
  const adam = shoulders + F.head({ cover: 'hair', hair: 'hair_dark', beard: 'hair_dark' })
  const eve = shoulders + p('M-.4-46C-1.6-42-1.8-37-4.4-32.6C-2-31.6 1-32.6 2-35L1.8-40Z', 'hair_brown') + F.head({ cover: 'long', hair: 'hair_brown', band: 'none' })
  const wingB = p(L.leaves([[0, 0, 235, 5, 1.8], [0, 0, 300, 5, 1.8]]), 'ed_fly')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 ed_sky_t ed_sky_h)')) +
    fade(0, .3, c(158, 68, 16.4, 'ed_sun')) +
    anim('o:0 y:8', .05, .4, band([[-240, 200], [-160, 180], [-80, 202], [0, 190], [90, 206], [180, 188], [260, 204], [340, 184], [420, 200]], 'ed_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 ed_hill ed_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band([[-240, 262], [-120, 258], [0, 262], [120, 258], [240, 262], [420, 258]], 'linear(0 258 0 420 ed_g1 ed_g2)') + L.ground('ed_g1', 288, { seed: 4, calm: [[20, 286, 146, 420]], stones: 2 }) +
      ribbon([[-240, 270], [-100, 266], [0, 272], [60, 268], [120, 273], [200, 266], [420, 272]], [[-240, 282], [-100, 279], [0, 285], [60, 280], [120, 286], [200, 279], [420, 284]], 'ed_water') +
      L.ripple('M6 276H26M34 279H52M150 278H172M130 275H144M-80 274H-50M210 274H250M-180 276H-150M290 276H320', 'ed_glint', 1, op(.8)) +
      put(-70, 262, 1.6, F.tree('ed_leaf', 'ed_leaf2', 'ed_trunk')) + put(-140, 266, 2, F.tree('ed_leaf', 'ed_leaf3', 'ed_trunk')) + put(240, 262, 1.8, F.tree('ed_leaf', 'ed_leaf2', 'ed_trunk')) + put(320, 266, 2, F.tree('ed_leaf', 'ed_leaf3', 'ed_trunk'))) +
    anim('o:0 s:.86', .04, .4, shadeUnder + at('translate(116 0) scale(1.25 1) translate(-119 0)', trunk) + at('translate(-9 22)', crownBack + loop('x:-.8:.8 3.2 0', crown)), '119 306') +
    anim('o:0 y:9', .1, .4, put(18, 332, 1.1, e(0, .4, 10, 1.5, 'shadow', op(.25)) + F.deer()) + put(160, 342, .95, e(0, .4, 15, 1.6, 'shadow', op(.25)) + F.lion()) + put(136, 344, .62, F.sheep())) +
    anim('o:0 y:6', .08, .4, put(96, 344, 1.5, eve, true) + put(66, 344, 1.5, adam)) +
    anim('o:0 y:12', .05, .4, p('M22 420C28 380 32 346 38 328C42 312 48 300 58 296C66 293 72 297 80 294C90 291 100 293 106 297C116 301 121 314 125 330C131 348 136 382 142 420Z', 'linear(0 300 0 372 ed_bush ed_g2)') +
      loop('r:-1.6:1.6 2.4 0', frond(48, 336, 40, -8, 'ed_leaf2') + frond(116, 338, 38, 10, 'ed_leaf2') + frond(66, 340, 44, -2, 'ed_leaf') + frond(98, 340, 44, 4, 'ed_leaf') + frond(82, 346, 50, 0, 'ed_leaf2'), '82 346') +
      loop('r:1.2:-1.2 2.9 .5', frond(56, 348, 30, -14, 'ed_leaf3') + frond(108, 348, 30, 14, 'ed_leaf3') + frond(82, 352, 30, 0, 'ed_leaf3') + frond(-6, 350, 30, 6, 'ed_leaf2') + frond(180, 356, 26, -8, 'ed_leaf2') + frond(-60, 350, 34, 0, 'ed_leaf') + frond(240, 350, 34, 0, 'ed_leaf'), '82 352') +
      flower(50, 310, 'ed_fl1') + flower(114, 312, 'ed_fl2') + flower(74, 322, 'ed_fl2') + flower(96, 326, 'ed_fl1') + flower(60, 334, 'ed_fl3') + flower(110, 336, 'ed_fl1') + flower(84, 340, 'ed_fl2') + flower(4, 340, 'ed_fl1') + flower(-14, 344, 'ed_fl2') + flower(174, 348, 'ed_fl1')) +
    fade(.3, .4, loop('x:-8:8 3.4 0', loop('y:-4:4 1.3 0', put(30, 296, 1, loop('s:.6:1 .22 0', wingB, '0 0') + s('M0 0L-.6 2.6', 'sandal', .6))))) +
    anim('o:0 x:-20 y:-12', .2, .45, put(56, 172.4, .8, s('M-1 1.4V4M1.6 1.4V4', 'sandal', .7) + F.birdWing('ed_bird') + F.bird('ed_bird')))
}
