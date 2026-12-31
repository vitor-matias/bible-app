// Luke 22,39-46: Gethsemane. Night under an old olive tree; Jesus kneels in the light that comes down, the disciples asleep.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band } = L
  T('ge_sky_t', '#383f78', '#090b1a'); T('ge_sky_h', '#8d93c6', '#262c50'); T('ge_moon', '#fff5d8', '#efe6c8'); T('ge_stars', '#e8ecff', '#a9b0d0')
  T('ge_hill', '#5f7c86', '#18252c'); T('ge_hill_sh', '#4b6672', '#111c23'); T('ge_f1', '#476470', '#0f1a20'); T('ge_f2', '#375460', '#0b141a')
  T('ge_trunk', '#3b2c2a', '#0c0a0c'); T('ge_trunk_l', '#8d7a78', '#4a4450'); T('ge_leaf', '#2f4638', '#0b1512'); T('ge_leaf2', '#6d8f7c', '#2c4a40'); T('ge_rock', '#8fa0b0', '#3a4654'); T('ge_rock_sh', '#5d6f80', '#222b36')
  const f1 = [[-240, 258], [-140, 250], [-40, 260], [40, 252], [140, 258], [240, 250], [340, 260], [420, 252]]
  const f2 = [[-240, 312], [-120, 304], [-10, 314], [80, 308], [180, 314], [300, 304], [420, 312]]
  const st = (x, y, k) => `M${x} ${y - k}L${x + k * .25} ${y - k * .25}L${x + k} ${y}L${x + k * .25} ${y + k * .25}L${x} ${y + k}L${x - k * .25} ${y + k * .25}L${x - k} ${y}L${x - k * .25} ${y - k * .25}Z`
  const rnd = L.rng(11), stars = Array.from({ length: 30 }, () => [Math.round(-240 + rnd() * 660), Math.round(-20 + rnd() * 200), .7 + rnd() * 1.3]).filter(([x, y]) => Math.hypot(x - 152, y - 84) > 30 && (x > 130 || x < -70)).map((k) => st(...k)).join('')
  const tree = () => F.tree('ge_leaf', 'ge_leaf2', 'ge_trunk')
  const big = p('M-16 420C-10 380-6 330 0 284C-2 264-8 252-4 234C0 216 8 204 10 186C12 170 6 158 0 148C-12 140-26 138-40 128L-36 122C-22 130-8 132 4 138C10 126 22 118 36 114C60 108 84 112 104 104L106 110C86 120 60 116 40 124C28 130 22 142 22 156C24 172 26 184 24 198C22 214 18 226 18 240C18 256 26 266 26 284C26 306 24 340 40 420Z', 'ge_trunk') +
    p('M22 156C24 172 26 184 24 198C22 214 18 226 18 240C18 256 26 266 26 284C26 306 24 340 40 420L30 420C22 350 21 306 20 286C19 268 12 256 13 240C14 224 18 212 19 198C20 184 18 170 22 156Z', 'ge_trunk_l')
  const canopy = [[-58, 104, 30, 20], [-22, 84, 36, 24], [24, 70, 40, 24], [70, 78, 36, 22], [108, 92, 24, 16], [-80, 128, 22, 12], [52, 100, 30, 14], [-10, 110, 26, 14]].map(([x, y, a, b]) => e(x, y, a, b, 'ge_leaf')).join('') +
    [[-16, 70, 22, 9], [34, 56, 24, 9], [78, 66, 20, 8], [112, 84, 12, 6], [-56, 92, 16, 7]].map(([x, y, a, b]) => e(x, y, a, b, 'ge_leaf2', op(.8))).join('')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 ge_sky_t ge_sky_h)')) + fade(.2, .5, p(stars, 'ge_stars')) +
    fade(.1, .4, c(152, 84, 56, 'radial(152 84 56 ge_moon/.5 ge_moon/0)')) +
    fade(0, .3, c(152, 84, 16.4, 'ge_moon')) +
    fade(0, .35, L.hill('linear(0 205 0 262 ge_hill ge_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'ge_f1') + put(-150, 262, 1.4, tree()) + put(250, 262, 1.6, tree()) + put(330, 258, 1.1, tree())) +
    anim('o:0 y:14', .05, .35, put(62, 290, 1.9, tree()) + band(f2, 'ge_f2') + L.ground('ge_f2', 312, { seed: 6, calm: [[24, 300, 94, 328], [112, 296, 176, 346]] })) +
    anim('o:0 y:9', .05, .35, put(40, 311, 1, F.sleeper('blue', 'hair_grey', 'hair_grey')) + put(74, 316, 1, F.sleeper('plum', 'hair_brown'), true) + put(58, 323, 1.05, F.sleeper('olive', 'hair_dark', 'hair_dark'))) +
    fade(.2, .5, loop('o:.7:1 2.4 0', p('M147 100H157L182 336H112Z', 'linear(152 100 146 336 ge_moon/.42 ge_moon/.04)'))) +
    fade(.15, .4, at('translate(140 336) scale(1 0.2)', c(0, 0, 44, 'radial(0 0 44 ge_moon/.5 ge_moon/0)'))) +
    at('translate(160 337) scale(1.22) translate(-160 -337)', anim('o:0 y:6', .05, .4, p('M148 336L150 318L158 312L166 316L170 336Z', 'ge_rock_sh') + p('M150 318L158 312L166 316L160 322Z', 'ge_rock') + put(134, 336, 1.36, F.cast(-16, 5, 9, .3) + F.jesusKneel()))) +
    anim('o:0 x:-14', 0, .4, big + loop('r:-.8:.8 3 0', canopy, '10 150'))
}
