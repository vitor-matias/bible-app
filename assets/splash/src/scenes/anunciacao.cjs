// Luke 1,26-38: the Annunciation. Morning in Nazareth; the angel, tall and bright, greets Mary at her door.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, hillY } = L
  T('au_sky_t', '#a9c6dc', '#0e1626'); T('au_sky_h', '#fde6c4', '#3a3558'); T('au_halo', '#ffe7a0', '#ffd98a'); T('au_far', '#b9c7b4', '#232c44')
  T('au_hill', '#c2b656', '#2f3a2a'); T('au_hill_sh', '#a3a046', '#243022'); T('au_f1', '#98a04a', '#1f2b22'); T('au_yard', '#ecd7a8', '#4a4136')
  T('au_wall', '#fbe9c6', '#6f6252'); T('au_wall_sh', '#e2c492', '#51473c'); T('au_door', '#7a4a2a', '#2a1c14'); T('au_leaf', '#55682f', '#18241a'); T('au_leaf2', '#7d8f3e', '#2a3a22'); T('au_trunk', '#5e3a1e', '#1a120c')
  T('au_cloud', '#fff6e4', '#2c2f50'); T('au_lily', '#fffdf4', '#f1e8d4'); T('au_pot', '#b9603a', '#7e4229')
  const f1 = [[-240, 258], [-140, 250], [-40, 262], [40, 254], [140, 260], [240, 250], [340, 262], [420, 254]]
  const yard = [[-240, 304], [-120, 298], [0, 304], [120, 300], [240, 304], [420, 298]]
  const bloom = (x, y, a) => at(`translate(${x} ${y}) rotate(${a})`, p('M0 0C-3-3-4.400-7-3.400-10.600L-1.200-7.400L0-11.600L1.200-7.400L3.400-10.600C4.400-7 3-3 0 0Z', 'au_lily'))
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 au_sky_t au_sky_h)')) +
    fade(.2, .5, loop('x:-4:4 4 0', p(L.cloud(96, 92, 70) + L.cloud(-10, 124, 54) + L.cloud(-180, 100, 80) + L.cloud(260, 120, 90), 'au_cloud', op(.8)))) +
    anim('o:0 y:8', .05, .4, band([[-240, 200], [-150, 184], [-60, 204], [20, 196], [100, 210], [180, 198], [260, 184], [340, 202], [420, 190]], 'au_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 au_hill au_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'au_f1') + put(-80, 262, 1, F.tree('au_leaf', 'au_leaf2', 'au_trunk')) + put(-64, 268, 1.3, F.tree('au_leaf', 'au_leaf2', 'au_trunk')) + put(300, 264, 1.2, F.tree('au_leaf', 'au_leaf2', 'au_trunk'))) +
    anim('o:0 y:14', .05, .35, band(yard, 'au_yard') + L.ground('au_yard', 304, { seed: 2, calm: [[18, 290, 72, 346], [100, 290, 220, 346]] })) +
    fade(.1, .4, c(49, 276, 78, 'radial(49 276 78 au_halo/.6 au_halo/0)')) +
    anim('o:0 x:14', .05, .4,
      put(222, 300, 1.2, F.cypress('au_leaf', 'au_leaf2')) + r(160, 250, 54, 30, 'au_wall') + r(196, 250, 18, 30, 'au_wall_sh') + p('M166 250C166 238 190 238 190 250Z', 'au_wall') +
      r(112, 272, 102, 66, 'au_wall') + r(112, 272, 102, 2.6, 'au_wall_sh') + r(196, 272, 18, 66, 'au_wall_sh') +
      p('M150 338V300C150 286 174 286 174 300V338Z', 'au_door')) +
    anim('o:0 x:8', .08, .4, put(136, 338, 1.42, F.cast(14, 4, 8, .2) + L.front(at('rotate(-5)', F.maryKneel('heart'))), true)) +
    anim('o:0', .12, .4, p('M80 338C78 334 78 330 80 328H88C90 330 90 334 88 338Z', 'au_pot') + s('M84 328C84 320 83 314 81 308M84 322C85 316 87 312 89 309', 'au_leaf', 1) + bloom(81, 308, -14) + bloom(89, 309, 18)) +
    anim('o:0 x:-26 y:-12', 0, .45, c(49.2, 271.2, 9.6, 'au_halo') + put(44, 334, 1.44, F.cast(18, 5, 7, .16) + loop('r:-2.500:2.500 2.200 0', F.angelWing(), '0 -35') + F.angel([2.4, -33, 10, -31, 17, -33.6])))
}
