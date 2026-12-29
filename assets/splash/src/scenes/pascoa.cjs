// Matthew 28,1-8: Easter morning. Sunrise, the stone rolled away, the tomb open and empty, the angel, the women arriving.
const F = require('../fig.cjs')
module.exports = (L) => {
  L.light(-1)
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band } = L
  T('pa_sky_t', '#9db4d8', '#141a33'); T('pa_sky_h', '#ffd6ae', '#8a4a50'); T('pa_sun', '#fff7d6', '#d9946a'); T('pa_ray', '#fff3c4', '#a85c4c'); T('pa_far', '#d9b3ae', '#3a2c46')
  T('pa_hill', '#e6b84c', '#4a4420'); T('pa_hill_sh', '#cfa23e', '#3a371a'); T('pa_f1', '#aeb05a', '#2a3520'); T('pa_f2', '#8f9c52', '#1f2a1a')
  T('pa_rock', '#e9d2b4', '#6e6258'); T('pa_rock_sh', '#c4a482', '#4a4038'); T('pa_tomb', '#3d2a22', '#0c0908'); T('pa_linen', '#fff6e0', '#d9cdb0')
  T('pa_leaf', '#55682f', '#18241a'); T('pa_leaf2', '#7d8f3e', '#2a3a22')
  const f1 = [[-240, 258], [-140, 250], [-40, 262], [40, 254], [140, 260], [240, 250], [340, 262], [420, 254]]
  const f2 = [[-240, 308], [-120, 300], [0, 308], [120, 302], [240, 308], [420, 300]]
  const rays = Array.from({ length: 9 }, (_, i) => { const a = ((-168 + i * 21) * Math.PI) / 180, b = ((-168 + i * 21 + 9) * Math.PI) / 180
    return `M14 214L${14 + 330 * Math.cos(a)} ${214 + 330 * Math.sin(a)}L${14 + 330 * Math.cos(b)} ${214 + 330 * Math.sin(b)}Z` }).join('')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 pa_sky_t pa_sky_h)')) +
    fade(.15, .5, p(rays, 'radial(14 214 300 pa_ray/.75 pa_ray/0)')) +
    fade(0, .3, c(14, 214, 30.4, 'pa_sun')) +
    anim('o:0 y:8', .05, .4, band([[-240, 204], [-150, 188], [-60, 208], [20, 214], [100, 212], [180, 200], [260, 186], [340, 204], [420, 192]], 'pa_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 pa_hill pa_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'pa_f1') + put(-90, 262, 1, F.cypress('pa_leaf', 'pa_leaf2')) + put(-76, 266, 1.3, F.cypress('pa_leaf', 'pa_leaf2')) + put(300, 264, 1.2, F.cypress('pa_leaf', 'pa_leaf2'))) +
    anim('o:0 y:14', .05, .35, band(f2, 'pa_f2') + L.ground('pa_f2', 308, { seed: 13, calm: [[8, 290, 70, 346], [88, 300, 180, 346]] })) +
    anim('o:0 x:12', 0, .4,
      p('M122 338C124 318 128 300 138 288C148 276 164 272 180 274C198 276 216 268 232 276C252 286 262 312 266 338Z', 'pa_rock_sh') +
      p('M138 288C148 276 164 272 180 274C198 276 216 268 232 276C214 280 196 282 180 284C164 284 150 286 138 288Z', 'pa_rock') +
      p('M148 338V308C148 294 174 294 174 308V338Z', 'pa_tomb') + p('M154 338C156 334 164 333 169 335L170 338Z', 'pa_linen')) +
    anim('o:0 x:10 y:-8', .05, .4, put(128, 336, 1.15, F.cast(-18, 5, 7, .16) + loop('r:-2.500:2.500 2.200 0', F.angelWing(), '0 -35') + F.angel([2.4, -33, 9, -28, 13, -34]) + F.reach([0, -32, -5.6, -28, -11.6, -25.6], 'an_robe', 'an_wing'), true)) +
    anim('o:0 x:-10', .1, .4, at('translate(-10 0)', e(112, 337, 18, 2.4, 'shadow', op(.2))) + c(104, 322, 15.6, 'pa_rock_sh') + c(102.6, 320.6, 13.6, 'pa_rock')) +
    anim('o:0 x:-14', .05, .4, put(22, 337, 1.16, F.cast(16, 6, 8, .2) + at('rotate(-7)', F.walker('plum', { arm: 'jar', cover: 'veil', cloth: 'rb_ochre', hem: 'gold', hd: [3, -43.6, -6] }))) + put(52, 334, 1.02, F.cast(16, 6, 8, .2) + at('rotate(-2)', F.walker('blue', { cover: 'veil', cloth: 'rb_cream', hd: [], arms: [[[2.4, -33, 8, -29.6, 7.4, -38.4], 0]] }))))
}
