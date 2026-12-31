// John 21,1-14: dawn on the lake. The risen Jesus kneels by a charcoal fire with fish and bread; the boat lies close in with a full net, and Peter wades ashore.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band } = L
  T('mg_sky_t', '#8fa6c4', '#141a30'); T('mg_sky_h', '#ffd9a0', '#6a4a50'); T('mg_sun', '#fff0c0', '#e8a878'); T('mg_far', '#b9a0b0', '#2a2438'); T('mg_cloud', '#ffc9a0', '#4a3448')
  T('mg_hill', '#c9a09a', '#3a2c40'); T('mg_hill_sh', '#a98490', '#2c2234'); T('mg_w1', '#ffdcb0', '#5a4658'); T('mg_w2', '#7fb0be', '#1a3444'); T('mg_glint', '#fff6e0', '#c9a890'); T('mg_shal', '#9cc6c6', '#244452')
  T('mg_sand', '#f0d8a8', '#5a4c3a'); T('mg_sand_sh', '#d6b680', '#42382c'); T('mg_coal', '#3a2418', '#1a100c'); T('mg_ember', '#f0702c', '#f0702c'); T('mg_ember2', '#ffd27a', '#ffd27a'); T('mg_smoke', '#e6ded6', '#6a6470')
  T('mg_hull', '#8f5c34', '#6a4226'); T('mg_hull_sh', '#643c20', '#432814'); T('mg_net', '#6a5a3c', '#8a7a5a'); T('mg_bread', '#d9a25a', '#a87a40')
  const boat = s('M6-8L8-44', 'mg_hull_sh', 1.5) + s('M-4-40L20-37', 'mg_hull_sh', 1.1) + p('M-3-39L19-36.4L17-33L-2-35.6Z', 'rb_cream') +
    put(-22, -6, 1, F.bust('olive', 'rb_cream', { arm: 'grip', beard: 'hair_dark' }), true) + put(-6, -6, 1, F.bust('plum', 'rb_cream', { arm: 'grip', cover: 'hair', hair: 'hair_brown' }), true) + put(22, -5, 1, F.bust('brown', 'rb_blue', { beard: 'hair_grey' }), true) +
    p('M-40-12C-34-2-18 6 2 6C22 6 36-2 44-17C30-10 14-7 2-7C-14-7-30-8-40-12Z', 'mg_hull') + p('M-34-5C-24 2-10 6 2 6C18 6 30 1 38-8C26-1 14 2 2 2C-12 2-24 0-34-5Z', 'mg_hull_sh') +
    p('M-36-9L-14-7L-18 10L-42 8Z', 'mg_net', op(.55)) + s('M-32-8.6L-37 8.4M-26-8L-30 9M-20-7.6L-23 9.6M-37-3L-16-1.4M-39 3L-17 4.6', 'mg_net', .5) +
    at('translate(-30 2) rotate(20) scale(.3)', F.fish()) + at('translate(-24 6) rotate(-30) scale(.3)', F.fish()) + at('translate(-34 6) rotate(70) scale(.28)', F.fish())
  const fire = e(0, 0, 9, 2.4, 'mg_coal') + p('M-6-1L-2-3.4L2-1.6L6-3L7-.6L-7-.4Z', 'mg_coal') + loop('o:.55:1 .7 0', e(0, -.8, 6, 1.5, 'mg_ember') + c(-2.6, -1.4, 1, 'mg_ember2') + c(2.4, -1, .9, 'mg_ember2') + c(.2, -2.4, .7, 'mg_ember2')) +
    at('translate(-1 -4.4) rotate(-8) scale(.42)', F.fish()) + s('M-7-3.4H6', 'mg_coal', .5) + e(13, -1, 3.4, 1.6, 'mg_bread') + e(18.4, -.4, 3, 1.4, 'mg_bread') + s('M11.6-1.4L14.4-.8M17-.8L19.6-.2', 'mg_sand_sh', .5)
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 250 mg_sky_t mg_sky_h)') + c(150, 206, 80, 'radial(150 206 80 mg_sun/.7 mg_sun/0)')) +
    fade(0, .3, c(150, 206, 27.4, 'mg_sun')) +
    fade(.2, .5, loop('x:-4:4 5 0', p(L.cloud(-20, 150, 80) + L.cloud(60, 118, 60) + L.cloud(-180, 130, 100) + L.cloud(250, 140, 100), 'mg_cloud', op(.7)))) +
    anim('o:0 y:8', .05, .4, band([[-240, 206], [-160, 190], [-80, 208], [0, 198], [90, 212], [180, 200], [260, 208], [340, 192], [420, 206]], 'mg_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 mg_hill mg_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band([[-240, 262], [-120, 260], [0, 263], [120, 260], [240, 263], [420, 260]], 'linear(0 260 0 320 mg_w1 mg_w2)') + loop('x:-8:8 1.1 .3', L.ground('mg_w1', 264, { seed: 8, y1: 312, water: 1, fore: 0, calm: [[120, 280, 176, 312]] })) +
      L.ripple('M132 268H176M142 276H170M20 272H56M-80 280H-30M60 286H100M200 274H260M10 298H50M220 296H280', 'mg_glint', 1, op(.75))) +
    anim('o:0 x:14', .05, .4, loop('y:-1:3 .8 .3', loop('r:-4.5:4.5 1 0', put(146, 300, .82, boat), '146 302'))) +
    anim('o:0 x:10', .1, .4, put(104, 326, 1.25, at('rotate(7) scale(1.16 1)', F.walker('blue', { cover: 'hair', hair: 'hair_grey', beard: 'hair_grey', hd: [4, -43.2, 4], arms: [[[2.4, -31.6, 8.6, -27.6, 14, -29.6], 1], [[2.4, -33, 9, -32, 15, -35], 1]] })), true)) +
    anim('o:0 y:10', .05, .35, loop('y:2:-3 .9 0', band([[-240, 312], [0, 311], [100, 312], [180, 311], [420, 312]], 'mg_shal') + s('M92 315C96 313 110 313 114 315M88 319H118M130 316H170M150 321H190M-60 317H-20M20 316H44', 'mg_glint', .9, op(.7))) +
      band([[-240, 328], [-60, 324], [20, 320], [70, 324], [120, 331], [180, 338], [300, 344], [420, 346]], 'mg_sand') + band([[-240, 352], [0, 348], [120, 352], [420, 356]], 'mg_sand_sh') + L.ground('mg_sand', 326, { seed: 9, calm: [[18, 300, 100, 348]], stones: 2, fore: 380 })) +
    anim('o:0 y:9', .08, .4, put(38, 342, 1.35, F.cast(-14, 3, 10, .2) + F.jesusKneel([3, -29, 9.6, -25, 15.6, -27.6]) + e(18.4, -29, 2.8, 1.6, 'mg_bread')) + put(78, 341, 1.45, fire)) +
    fade(.3, .4, loop('y:1:-3 2.4 0', s('M78 330C75 322 82 314 79 304C77 296 83 290 82 282C81.6 277 83 273 84 270', 'mg_smoke', 1.5, op(.6))))
}
