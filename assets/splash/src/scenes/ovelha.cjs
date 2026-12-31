// Luke 15,3-7: the lost sheep. Late afternoon on the pasture; the shepherd comes back to the flock with the sheep on his shoulders.
const F = require('../fig.cjs')
module.exports = (L) => {
  L.light(-1)
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, grass } = L
  T('ov_sky_t', '#8cbfdc', '#0c1628'); T('ov_sky_h', '#f8e8b8', '#3c4a62'); T('ov_sun', '#fff2b4', '#d2cbb0'); T('ov_far', '#a9c4a4', '#1c2a32'); T('ov_cloud', '#fffaf0', '#26324a')
  T('ov_hill', '#c0bd4e', '#34421f'); T('ov_hill_sh', '#9aa942', '#28361c'); T('ov_f1', '#8ba43e', '#22331c'); T('ov_f2', '#6f8f36', '#1a2a18'); T('ov_f3', '#4f7030', '#101c12'); T('ov_rim', '#e9e27c', '#55683a')
  T('ov_leaf', '#4a6a2c', '#12201a'); T('ov_leaf2', '#7d9a3c', '#243826'); T('ov_trunk', '#5e3a1e', '#1a120c')
  const f1 = [[-240, 260], [-140, 250], [-40, 262], [40, 252], [130, 262], [220, 250], [320, 262], [420, 252]]
  const f2 = [[-240, 300], [-130, 290], [-20, 300], [60, 290], [150, 298], [250, 288], [420, 298]]
  const f3 = [[-240, 348], [-120, 340], [0, 350], [100, 342], [200, 350], [320, 340], [420, 348]]
  const sh = (x, y, k, graze, flip) => put(x, y, k, e(4, .3, 9, 1.3, 'shadow', op(.2)) + F.sheep(graze), flip)
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 ov_sky_t ov_sky_h)') + c(28, 104, 70, 'radial(28 104 70 ov_sun/.7 ov_sun/0)')) +
    fade(0, .3, c(28, 104, 20.4, 'ov_sun')) +
    fade(.2, .5, loop('x:-4:4 4 0', p(L.cloud(96, 84, 72) + L.cloud(150, 122, 46) + L.cloud(-170, 110, 90) + L.cloud(280, 96, 100), 'ov_cloud', op(.9)))) +
    anim('o:0 y:8', .05, .4, band([[-240, 198], [-150, 184], [-60, 204], [20, 196], [100, 210], [180, 198], [260, 184], [340, 202], [420, 190]], 'ov_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 ov_hill ov_hill_sh)') + s(L.HILL_TOP, 'ov_rim', 1.2, op(.7))) +
    anim('o:0 y:10', 0, .35, band(f1, 'ov_f1') + s(smooth(f1), 'ov_rim', 1, op(.5)) + put(160, 262, 1.5, F.tree('ov_leaf', 'ov_leaf2', 'ov_trunk')) + put(-90, 262, 1.3, F.tree('ov_leaf', 'ov_leaf2', 'ov_trunk')) + put(300, 262, 1.5, F.tree('ov_leaf', 'ov_leaf2', 'ov_trunk'))) +
    anim('o:0 y:14', .05, .35, band(f2, 'ov_f2') + L.ground('ov_f2', 298, { seed: 12, y1: 348, fore: 0, calm: [[110, 280, 160, 346]], stones: 2 }) + s(smooth(f2), 'ov_rim', 1, op(.4))) +
    anim('o:0 x:-8', .1, .4, sh(14, 268, .8, 1) + sh(40, 264, .74, 0, 1) + sh(-50, 270, .8, 1) + sh(230, 268, .8, 1, 1) + sh(20, 304, 1.3, 1) + sh(64, 298, 1.2, 1, 1) + sh(44, 322, 1.6, 0) + sh(-40, 316, 1.5, 1) + sh(-100, 304, 1.3, 0) + sh(240, 310, 1.4, 1, 1)) +
    anim('o:0 x:16', .05, .4, put(134, 338, 1.7, F.cast(18, 7, 8, .24) + F.shepherd(), true)) +
    anim('o:0 y:14', .1, .35, band(f3, 'ov_f3'))
}
