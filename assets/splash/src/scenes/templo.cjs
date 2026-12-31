// Ezekiel 47,1-12: water flows out from under the threshold (here, from under the book), deepens into a river and gives life: trees on both banks.
const F = require('../fig.cjs')
module.exports = (L) => {
  L.light(-1)
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, ribbon, grass } = L
  T('tp_sky_t', '#7db6dc', '#0c1830'); T('tp_sky_h', '#f6ecc8', '#3e4c66'); T('tp_sun', '#fff4c0', '#d8d0b0'); T('tp_far', '#d9b48e', '#2a2430'); T('tp_cloud', '#fffaf0', '#26324a')
  T('tp_hill', '#e9bd6a', '#4e3f24'); T('tp_hill_sh', '#d3a052', '#3c301c'); T('tp_f1', '#dba858', '#42351e'); T('tp_f2', '#c9924a', '#342a1a')
  T('tp_bank', '#86a83c', '#263a1c'); T('tp_bank2', '#6a9034', '#1c2e18'); T('tp_water', '#5fc0c8', '#1f5a6c'); T('tp_water2', '#2f8fa8', '#123a4c'); T('tp_glint', '#e9fbf6', '#8fc6c8')
  T('tp_leaf', '#3f6e2c', '#102216'); T('tp_leaf2', '#74a03a', '#274222'); T('tp_trunk', '#5e3a1e', '#1a120c'); T('tp_fruit', '#d9503a', '#a8402e'); T('tp_fish', '#1f6680', '#0a2a3a')
  const f1 = [[-240, 260], [-140, 252], [-40, 262], [40, 254], [130, 262], [220, 252], [320, 262], [420, 254]]
  const rl = [[89.6, 236], [87, 246], [86, 254], [74, 266], [66, 282], [84, 300], [70, 322], [36, 344], [14, 380], [6, 420]]
  const rr = [[90.4, 236], [93, 245], [96, 253], [92, 266], [96, 280], [122, 296], [128, 318], [120, 344], [136, 380], [150, 420]]
  const off = (pts, d, g) => pts.map(([x, y], i) => [x + d * (2 + i * g), y])
  const tr = (x, y, k, fruit = 1) => put(x, y, k, e(6, .6, 9, 1.6, 'shadow', op(.22)) + F.tree('tp_leaf', 'tp_leaf2', 'tp_trunk') + (fruit ? c(-4, -12, 1, 'tp_fruit') + c(1.4, -10, 1, 'tp_fruit') + c(4.6, -13.6, 1, 'tp_fruit') + c(-1, -16.4, 1, 'tp_fruit') : ''))
  const fish = (x, y, k, a) => at(`translate(${x} ${y}) rotate(${a}) scale(${k})`, p('M-6 0C-3-2.6 2-2.6 5 0L8-2.2V2.2L5 0C2 2.6-3 2.6-6 0Z', 'tp_fish', op(.55)))
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 tp_sky_t tp_sky_h)') + c(34, 92, 64, 'radial(34 92 64 tp_sun/.7 tp_sun/0)')) +
    fade(0, .3, c(34, 92, 18.4, 'tp_sun')) +
    fade(.2, .5, loop('x:-4:4 4 0', p(L.cloud(96, 84, 72) + L.cloud(-160, 116, 90) + L.cloud(250, 90, 100) + L.cloud(136, 120, 40), 'tp_cloud', op(.9)))) +
    anim('o:0 y:8', .05, .4, band([[-240, 204], [-170, 180], [-110, 204], [-50, 190], [0, 208], [100, 212], [180, 202], [240, 180], [300, 202], [360, 188], [420, 204]], 'tp_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 tp_hill tp_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'tp_f1') + band([[-240, 310], [-120, 302], [0, 310], [120, 302], [240, 310], [420, 302]], 'tp_f2') + L.ground('tp_f2', 310, { seed: 18, stones: 2 })) +
    fade(.05, .4, ribbon(off(rl, -1, 4.4), off(rr, 1, 4.4), 'tp_bank') + ribbon(off(rl, -1, 2), off(rr, 1, 2), 'tp_bank2') + ribbon(rl, rr, 'linear(0 240 0 400 tp_water tp_water2)') +
      loop('s:.93:1.1 1.8 .4', s('M89 250C88 256 84 262 81 268M84 284C88 292 96 298 102 304M98 314C94 324 82 334 70 342M106 330C104 340 98 350 92 358M60 356C52 366 46 378 44 390M112 366C114 376 118 386 122 396', 'tp_glint', 1.2, op(.75)), '90 243') +
      loop('y:6:-6 1.4 0', fish(98, 322, .9, 60) + fish(70, 364, 1.2, 110) + fish(104, 352, 1, 80))) +
    fade(.1, .4, s('M86 243C88 246 92 246 94 243', 'tp_glint', 1.4)) +
    anim('o:0 sy:.3', .1, .4, tr(62, 268, .62, 0) + tr(104, 270, .66, 0) + tr(50, 288, .95) + tr(118, 286, 1) + tr(144, 304, 1.3) + tr(40, 314, 1.4) + tr(-60, 300, 1.2) + tr(230, 300, 1.3), '90 300') +
    anim('o:0 sy:.3', .15, .4, tr(160, 344, 2.3) + tr(4, 350, 2.5) + p(grass([[60, 346, 8], [72, 340, 6], [128, 350, 8], [118, 342, 6]]), 'tp_leaf2'), '90 350')
}
