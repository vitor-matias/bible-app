// Acts 9,1-9: on the road to Damascus a light from heaven flashes round Saul; he falls to the ground, and the men with him stand speechless.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band, ribbon } = L
  T('pl_sky_t', '#6fa6d0', '#0c1220'); T('pl_sky_h', '#f4e6c0', '#2e2c40'); T('pl_light', '#fffbe0', '#ffe9a8'); T('pl_glow', '#fff2b0', '#b89850'); T('pl_far', '#cdbfa6', '#1e2030')
  T('pl_hill', '#e0c078', '#3e3424'); T('pl_hill_sh', '#c9a05c', '#2e261c'); T('pl_ground', '#ecd49c', '#4a3e2c'); T('pl_ground_sh', '#cfae74', '#2a2218'); T('pl_road', '#f8ecc8', '#6e6048')
  T('pl_wall', '#f2dcb0', '#5a4c40'); T('pl_wall_sh', '#d0ac78', '#3c322c'); T('pl_gate', '#7a4a2a', '#1c120c'); T('pl_dust', '#f6e6c0', '#8a7860'); T('pl_leaf', '#5c6a34', '#161e14'); T('pl_leaf2', '#84923c', '#28341e')
  const H = F.horse('rb_blue'), [c0, c1] = F.robes.plum, [m0, m1] = F.robes.blue
  const saul = p('M-27-2C-33-6-38-5-44-9C-40-2-34 1-27 1.6Z', m0) + p('M-20 0C-10-3.4 0-3.4 10-1.4C16-.4 21 1.4 24 3C8 4-8 3.4-22 1.8Z', m0) + s('M-12 0C-2-1.6 8-1 18 1.6', m1, .6) +
    p('M-26-5.2L-30.4-6.6L-31-2.8L-26.6-1.6Z', 'skin') + s('M-30.6-3L-27-2M-29-6V-2.6', 'sandal', .6) +
    F.arm([9, -15, 5.6, -7, 11, -1], c1, c0, 2.6) +
    p('M-27 0C-27-3-25-5.6-21-6.2C-13-7.4-6-9-1-11L4-2C2-.6 0 0-2 0Z', c0) + p('M-27 0C-27-1.6-26-3-24-4C-15-2.6-6-1.2 2-.6C0 0-2 0-2 0Z', c1) + s('M-18-6.4C-17-4.4-17-2.4-17.6-.6M-9-8.4C-8-6-8-3.6-8.6-1', c1, .6) +
    p('M-3-10.6C1-14 6-17.6 10-19.6C13-20.6 15.6-19 16-16C16-11 12-5 7-1.6C4 0 0 .4-3 0Z', c0) + p('M-3 0C0 .4 4 0 7-1.6C9-3 11-5 12.6-7.4C8-5.6 2-4.6-3-4.6Z', c1) + p('M-2.6-9C1-8 5-5.4 7-2.6L5-1C3-3.4 0-5.6-3.4-6.6Z', 'rb_cream') +
    s('M-21-6.2C-13-7.4-6-9-1-11M-2.6-11C1-14.2 6-17.6 10-19.6', 'rb_cream', .5, op(.5)) + F.big([17.4, -23.4, -30, 1.14], F.head({ cover: 'hair', hair: 'hair_dark', beard: 'hair_dark' })) + F.reach([12, -17.6, 19.6, -15.6, 21.4, -26.6], c0, c1, 2.6, 1.3, 1)
  const rot = ([x, y], a, [cx, cy]) => { const k = (a * Math.PI) / 180; return [cx + (x - cx) * Math.cos(k) - (y - cy) * Math.sin(k), cy + (x - cx) * Math.sin(k) + (y - cy) * Math.cos(k)] }
  const bit = rot(rot([-34, -60.2], 12, [-14, -38]), 13, [16, 0]).map((v, i) => L.num(v * .9 + [62, 325][i])), hand = rot([13.4, -31.6], -9, [0, 0]).map((v, i) => L.num(v * 1.12 + [21, 323][i]))
  const tower = (x, y, w, h) => r(x, y - h, w, h, 'pl_wall') + r(x + w * .6, y - h, w * .4, h, 'pl_wall_sh') + p(`M${x - 1} ${y - h}V${y - h - 3}H${x + w * .25}V${y - h - 1.4}H${x + w * .45}V${y - h - 3}H${x + w * .7}V${y - h - 1.4}H${x + w * .85}V${y - h - 3}H${x + w + 1}V${y - h}Z`, 'pl_wall')
  const mate = (robe, o, cloak) => loop('r:-4:5 1.6 0', p('M-3.6-31C-9-27-13-19-14-11C-10-15-6-18-3-20Z', F.robes[cloak][1]), '-3.6 -31') + F.walker(robe, { ...o, hd: [2.4, -43.4, -8], arms: [[[2.4, -33, -3.6, -36.6, -6.6, -44.6], 1], [[2.4, -33, 8, -30, 13.4, -31.6], 0]] })
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 pl_sky_t pl_sky_h)')) +
    anim('o:0 y:8', .05, .4, band([[-240, 204], [-160, 188], [-80, 206], [0, 194], [90, 210], [180, 198], [260, 208], [340, 190], [420, 204]], 'pl_far')) +
    fade(.05, .35, c(90, 96, 120, 'radial(90 96 120 pl_glow/.85 pl_glow/0)')) +
    fade(0, .25, c(90, 96, 27.4, 'pl_light')) +
    fade(0, .35, L.hill('linear(0 205 0 262 pl_hill pl_hill_sh)')) +
    anim('o:0 y:10', 0, .35,
      r(120, 244, 300, 22, 'pl_wall') + r(120, 258, 300, 8, 'pl_wall_sh') + tower(150, 266, 9, 32) + tower(170, 266, 9, 32) + tower(214, 266, 10, 28) + tower(270, 266, 10, 30) + tower(126, 266, 8, 26) + p('M160.4 266V254C160.4 249 168.6 249 168.6 254V266Z', 'pl_gate') +
      p('M196 244C196 236 206 236 206 244Z', 'pl_wall_sh') + put(236, 246, .5, F.cypress('pl_leaf', 'pl_leaf2')) + put(300, 246, .6, F.cypress('pl_leaf', 'pl_leaf2')) +
      band([[-240, 266], [-120, 262], [0, 266], [120, 264], [240, 266], [420, 262]], 'linear(0 262 0 420 pl_ground pl_ground_sh)') + L.ground('pl_ground', 268, { seed: 14, calm: [[0, 284, 150, 346]] }) +
      ribbon([[160, 265], [150, 280], [110, 300], [30, 318], [-60, 330], [-240, 338]], [[169, 265], [172, 284], [160, 312], [130, 350], [110, 384], [100, 420]], 'pl_road') +
      put(-40, 292, 1.2, F.tree('pl_leaf', 'pl_leaf2', 'pl_gate')) + put(176, 300, 1.1, F.tree('pl_leaf', 'pl_leaf2', 'pl_gate')) + put(330, 296, 1.3, F.tree('pl_leaf', 'pl_leaf2', 'pl_gate'))) +
    anim('o:0 sy:.15', .08, .3, loop('o:.7:1 1.8 0', p('M72 96L108 96L250 350L-70 350Z', 'linear(0 96 0 350 pl_light/.75 pl_light/0)') + p('M84 96L96 96L150 350L30 350Z', 'linear(0 96 0 350 pl_light/.6 pl_light/0)')), '90 96') +
    anim('o:0 x:-8', .1, .4, s(`M${hand[0]} ${hand[1]}L${bit[0]} ${bit[1]}`, 'sandal', .7) + put(21, 323, 1.12, F.cast(-14, 3, 7, .25) + at('rotate(-9)', mate('olive', { arm: 'talk', beard: 'hair_grey', mantle: 'brown' }, 'brown')))) +
    anim('o:0 x:-6', .1, .4, put(62, 325, .9, e(8, .4, 22, 2, 'shadow', op(.28)) + at('rotate(13 16 0)', loop('r:-4:14 .9 0', H.tail, '23.6 -38') + H.body + anim('r:10', .15, .4, at('rotate(12 -14 -38)', H.neck + loop('r:-4:5 .8 0', H.mane, '-20 -66') + H.head), '-14 -38')))) +
    anim('o:0 y:-6', .12, .33, put(102, 338, 1.6, e(-2, .6, 27, 2.4, 'shadow', op(.3)) + saul)) +
    fade(.3, .4, loop('x:-3:5 2.6 0', e(66, 337, 12, 3, 'pl_dust', op(.5)) + e(142, 340, 10, 2.6, 'pl_dust', op(.5)) + e(112, 345, 14, 3, 'pl_dust', op(.4))))
}
