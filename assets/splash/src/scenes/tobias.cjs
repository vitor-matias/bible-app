// Tobit 6: young Tobias on the road with his companion (the angel Raphael, unknown to him) and his dog, by the river Tigris, where the great fish leaps from the water.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band, ribbon } = L
  T('tb_sky_t', '#8fb6c9', '#101a2c'); T('tb_sky_h', '#fbe2b0', '#4a3f55'); T('tb_sun', '#fff2c4', '#d9cfae'); T('tb_far', '#c9b79a', '#262a3a'); T('tb_cloud', '#fff6e2', '#2a3048')
  T('tb_hill', '#d9b85a', '#4a4022'); T('tb_hill_sh', '#b99a48', '#3a321c'); T('tb_bank', '#dcc07c', '#4a4028'); T('tb_bank_sh', '#b89a58', '#342c1c'); T('tb_road', '#f6e6bc', '#7c6c4e')
  T('tb_water', '#4fa3a8', '#16424c'); T('tb_water2', '#2f7f8c', '#0e2c36'); T('tb_glint', '#e6faf4', '#86b4b4'); T('tb_glow', '#fff3c8', '#e9cf8a')
  T('tb_leaf', '#5c7a34', '#1a2a1c'); T('tb_leaf2', '#8aa244', '#2c4026'); T('tb_trunk', '#6a4426', '#1c130c')
  const palm = (h) => s(`M0 0C1 ${-h * .4} -1 ${-h * .7} 1 ${-h}`, 'tb_trunk', 1.6) + p(L.leaves([[1, -h, 200, 13, 2.4], [1, -h, 240, 12, 2.4], [1, -h, 300, 12, 2.4], [1, -h, 340, 13, 2.4], [1, -h, 160, 10, 2], [1, -h, 20, 10, 2]]), 'tb_leaf') + p(L.leaves([[1, -h, 220, 11, 1.6], [1, -h, 320, 11, 1.6]]), 'tb_leaf2')
  const tobias = F.walker('ochre', { cover: 'hair', hair: 'hair_brown', sash: 'rb_blue', hem: 'rb_blue', hd: [3.6, -44, -4, 1.3], arms: [[[2.4, -33, 9, -33.6, 14.6, -38.6], 1]] }) + s('M4-34.4L-10-41', 'sandal', .9) + c(-10.4, -42.4, 3.6, 'rb_cream') + p('M-10.4-42.4C-9-41-7.6-41.4-7.4-43.4C-8-45.6-11-46-12.6-44.6C-11.6-44-10.6-43.4-10.4-42.4Z', 'rb_cream_sh') + F.hand(4.4, -34.6, 200)
  const raphael = F.walker('cream', { arm: 'staff', cover: 'long', hair: 'hair_brown', mantle: 'olive', sash: 'rb_brown', hem: 'gold' }) + F.reach([2.4, -33, 9.6, -32.4, 16.6, -33.6], 'rb_cream', 'rb_cream_sh')
  const splash = (a, b) => `M${150 - a} 318C${150 - a} ${318 - b} ${150 + a} ${318 - b} ${150 + a} 318C${150 + a} ${318 + b} ${150 - a} ${318 + b} ${150 - a} 318`
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 tb_sky_t tb_sky_h)')) +
    fade(0, .3, c(146, 96, 18.4, 'tb_sun')) +
    fade(.2, .5, loop('x:-4:4 4.5 0', p(L.cloud(10, 84, 70) + L.cloud(-150, 110, 90) + L.cloud(230, 76, 90), 'tb_cloud', op(.8)))) +
    anim('o:0 y:8', .05, .4, band([[-240, 202], [-160, 184], [-80, 204], [0, 192], [90, 208], [180, 190], [260, 206], [340, 188], [420, 202]], 'tb_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 tb_hill tb_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band([[-240, 264], [-120, 260], [0, 264], [120, 260], [240, 264], [420, 260]], 'linear(0 260 0 420 tb_bank tb_bank_sh)') + L.ground('tb_bank', 266, { seed: 19, calm: [[8, 290, 112, 348]] }) +
      put(20, 268, 1, palm(26)) + put(8, 272, 1.2, palm(22)) + put(-90, 268, 1.1, palm(26)) + put(250, 270, 1.2, palm(26)) + put(300, 266, 1, palm(22)) +
      ribbon([[146, 262], [130, 280], [118, 300], [112, 322], [114, 348], [122, 420]], [[170, 262], [196, 278], [240, 296], [310, 320], [420, 346], [420, 420]], 'linear(0 262 0 400 tb_water tb_water2)') +
      ribbon([[-240, 322], [-60, 326], [40, 322], [86, 306], [118, 278], [136, 262]], [[-240, 348], [-60, 350], [60, 346], [102, 326], [128, 290], [142, 262]], 'tb_road') +
      L.ripple('M150 274H166M136 290H168M160 304H196M126 336H160M170 330H220M126 366H150M220 300H260M146 380H176M250 330H310', 'tb_glint', 1, op(.7), 5)) +
    fade(.15, .4, c(31, 298, 40, 'radial(31 298 40 tb_glow/.42 tb_glow/0)')) +
    anim('o:0 x:-12', .05, .4,
      put(28, 336, 1.4, F.cast(-14, 4, 8, .2) + raphael) + put(77, 340, .84, F.cast(-12, 3, 7, .2) + at('rotate(-9)', tobias)) +
      put(101, 343, 1.05, e(0, .4, 9, 1.4, 'shadow', op(.22)) + loop('r:-20:20 .32 0', F.dogTail(), '-7 -6.6') + F.dog())) +
    fade(.3, .3, loop('s:.75:1.25 .9 0', s(splash(9, 2) + splash(16, 3.6), 'tb_glint', .9, op(.8)), '150 318')) +
    anim('o:0 y:20 r:-40', .12, .42, loop('y:-2:2 1.5 0', put(150, 294, 1.5, at('rotate(-38)', F.fish()))), '150 300')
}
