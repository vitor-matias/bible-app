// Luke 24,13-35: the road to Emmaus at evening. The sun goes down behind the book; the road leads to it.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, ribbon, hillY, leaves } = L
  T('em_sky_t', '#a3b3d0', '#131b2d'); T('em_sky_h', '#f8bd7c', '#7a4048'); T('em_sun', '#fff6d2', '#dba56c'); T('em_sun2', '#ffbf5a', '#93503e')
  T('em_far1', '#d9a79a', '#3d2c40'); T('em_far2', '#cf8e5c', '#33253a'); T('em_hill', '#eda83a', '#5e4519'); T('em_hill_sh', '#d98a28', '#4a3513')
  T('em_f1', '#dd922c', '#4a3413'); T('em_f2', '#c67824', '#3a2910'); T('em_rim', '#ffdc8c', '#8a6a34'); T('em_row', '#a85f1c', '#2a1e0c')
  T('em_road', '#fdeac0', '#9c8468'); T('em_road_sh', '#efcc8e', '#7a6650')
  T('em_leaf', '#55572a', '#161d13'); T('em_leaf2', '#84823a', '#2e3820'); T('em_trunk', '#5e3a1e', '#1a120c')
  T('em_wall', '#fde6ba', '#806a54'); T('em_wall_sh', '#d8975a', '#4b3a34'); T('em_win', '#7a4424', '#ffc76a'); T('em_bird', '#6b4a3a', '#8a6f7a')
  const tr = (x, y, k) => put(x, y, k, e(-7, .6, 9, 1.6, 'shadow', op(.22)) + F.tree('em_leaf', 'em_leaf2', 'em_trunk'))
  const house = (x, y, w, h, win = 1) => r(x, y, w, h, 'em_wall') + r(x, y, w * .36, h, 'em_wall_sh') + (win ? r(x + w * .56, y + 4, 2.6, 4, 'em_win') : '')
  const village = (x) => { const y = (k) => hillY(x + k)
    return house(x, y(6) - 12, 13, 20) + house(x + 21, y(27) - 10, 12, 18) + house(x + 10, y(17) - 23, 14, 30) + p(`M${x + 10} ${y(17) - 23}C${x + 10} ${y(17) - 32} ${x + 24} ${y(17) - 32} ${x + 24} ${y(17) - 23}Z`, 'em_wall') + r(x + 19, y(17) - 9, 2.6, 4, 'em_win') }
  const cyp = (x, k) => put(x, hillY(x) + 3, k, F.cypress('em_leaf', 'em_leaf2'))
  const mid = (f) => roadL.map(([x, y], i) => [x + (roadR[i][0] - x) * f, y + (roadR[i][1] - y) * f])
  const roadL = [[96, 232], [91, 242], [92, 252], [108, 264], [122, 276], [112, 290], [70, 304], [30, 322], [4, 350], [-10, 420]]
  const roadR = [[97, 232], [102, 241], [106, 250], [126, 260], [146, 274], [146, 292], [128, 310], [126, 330], [138, 356], [152, 420]]
  const f1 = [[-240, 262], [-150, 252], [-60, 262], [30, 254], [90, 260], [150, 252], [220, 262], [320, 252], [420, 262]]
  const f2 = [[-240, 296], [-140, 284], [-40, 296], [40, 284], [110, 292], [180, 280], [280, 294], [420, 282]]
  const down = (pts, d) => pts.map(([x, y]) => [x, y + d])
  const branch = s('M-4 -30C0 10 14 40 44 62M8 22C20 30 34 32 50 30', 'em_trunk', 1.6) +
    p(leaves([[2, 4, 70, 15, 3.4], [6, 18, 150, 14, 3.2], [10, 30, 95, 16, 3.6], [18, 42, 160, 13, 3.2], [22, 46, 80, 17, 3.6], [32, 55, 110, 15, 3.4], [42, 61, 60, 15, 3.4], [44, 62, 120, 13, 3], [20, 28, 60, 14, 3.2], [34, 31, 100, 15, 3.4], [48, 30, 40, 14, 3.2], [-2, -8, 130, 14, 3.2]]), 'em_leaf') +
    p(leaves([[4, 10, 20, 13, 3], [14, 36, 30, 14, 3.2], [28, 51, 20, 14, 3], [26, 30, 130, 12, 3], [40, 31, 75, 12, 3]]), 'em_leaf2')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 236 em_sky_t em_sky_h)') + c(90, 214, 170, 'radial(90 214 170 em_sun/.9 em_sun/0)')) +
    fade(0, .35, c(90, 216, 80.4, 'linear(0 136 0 236 em_sun em_sun2)')) +
    anim('o:0 y:8', .05, .4,
      band([[-240, 196], [-170, 178], [-110, 200], [-50, 186], [0, 204], [50, 214], [130, 212], [180, 200], [240, 180], [300, 198], [360, 184], [420, 200]], 'em_far1') +
      band([[-240, 214], [-180, 204], [-120, 216], [-40, 206], [10, 216], [170, 218], [230, 204], [290, 214], [350, 202], [420, 214]], 'em_far2')) +
    fade(.1, .35, village(1) + village(-150) + village(300) + cyp(153, .84) + cyp(164, 1.04) + cyp(174, .7) + cyp(-60, .9) + cyp(-50, .7) + cyp(240, .9)) +
    fade(0, .35, L.hill('linear(0 205 0 262 em_hill em_hill_sh)') + s(L.HILL_TOP, 'em_rim', 1.2, op(.7))) +
    anim('o:0 y:10', 0, .35, band(f1, 'em_f1') + s(smooth(f1), 'em_rim', 1, op(.5)) + tr(-150, 262, .7) + tr(-138, 268, 1) + tr(290, 262, .7) + tr(304, 268, 1)) +
    anim('o:0 y:14', .05, .35, band(f2, 'em_f2') + s(smooth(f2), 'em_rim', 1, op(.45)) +
      s(smooth(down(f2, 14)) + smooth(down(f2, 32)), 'em_row', .9, op(.35)) + L.ground('em_f2', 290, { seed: 22, stones: 2 })) +
    fade(.05, .4, ribbon(roadL, roadR, 'em_road') + ribbon(roadL, roadL.map(([x, y], i) => [x + 1.5 + i * 1.6, y]), 'em_road_sh') + s(smooth(mid(.3).slice(4)) + smooth(mid(.72).slice(4)), 'em_road_sh', 1.1, op(.75))) +
    fade(.1, .35, tr(152, 300, .8) + tr(166, 310, 1.25) + tr(178, 298, .66) + tr(-60, 312, 1.3) + tr(250, 306, 1.1)) +
    anim('o:0 x:-12 y:5', .05, .4, put(40, 336, 1.12, F.cast(-10, 13) + at('rotate(7)', F.walker('blue', { arm: 'staff', beard: 'hair_grey', mantle: 'brown', hem: 'rb_cream', hd: [4.4, -43, 8] }))) + put(75, 331, 1.2, F.cast(-10, 13) + F.jesus([2.4, -33, 8.6, -27.6, 14.6, -34])) + put(108, 325, 1.14, F.cast(-10, 13) + at('rotate(-3)', F.walker('plum', { back: 1, cover: 'hair', hair: 'hair_brown', hem: 'gold', hd: [], arms: [[[2.4, -33, 7.6, -26.6, 3.6, -29.6], 0]] })))) +
    fade(.3, .5, loop('x:0:5 3 0', s('M112 84C114 81 116 81 118 84C120 81 122 81 124 84M130 96C131.6 94 133.4 94 135 96C136.6 94 138.4 94 140 96M100 100C101.4 98 102.6 98 104 100C105.4 98 106.6 98 108 100', 'em_bird', 1))) +
    anim('o:0 y:-10', .15, .5, loop('r:-1.5:1.5 2.6 0', branch, '-4 -30'))
}
