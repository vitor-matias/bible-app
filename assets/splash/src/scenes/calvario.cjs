// John 19,25-30: Golgotha. Jesus on the cross, his head bowed and at rest; his mother and the beloved disciple stand at its foot. The sky is darkened, with a band of low light on the horizon.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band } = L
  T('ca_sky_t', '#5e6480', '#090a12'); T('ca_low', '#f2dab0', '#6e4c5c'); T('ca_cloud', '#474c66', '#04050a'); T('ca_cloud2', '#787d9a', '#1a1c2c'); T('ca_sun', '#8a8ea6', '#2a2c3e')
  T('ca_far', '#8e7e8a', '#1c161e'); T('ca_hill', '#6e5e5a', '#1e1816'); T('ca_hill_l', '#8e7c72', '#30282a'); T('ca_wood', '#4e3220', '#0e0906'); T('ca_wood_l', '#74502e', '#34241a'); T('ca_cloth', '#fffaf0', '#e6dcc6'); T('ca_cloth_sh', '#d6c8ac', '#a89c84')
  const cross = r(-2.6, -62, 5.2, 63, 'ca_wood') + r(-21, -50, 42, 4.6, 'ca_wood') + r(-2.6, -62, 1.3, 63, 'ca_wood_l') + r(-21, -50, 42, 1.1, 'ca_wood_l') + r(-4, -59.6, 8, 4, 'ca_cloth_sh') + r(-2.4, -5.4, 4.8, 1.6, 'ca_wood_l')
  const body = s('M-18.6-47.8L-5-42.8M18.6-47.8L5-42.8', 'skin', 2.3) + s('M-18-46.6L-5-41.8M18-46.6L5-41.8', 'skin_sh', .7) + c(-19, -48, 1.4, 'skin') + c(19, -48, 1.4, 'skin') +
    p('M-5.4-43.8C-2-44.8 2-44.8 5.4-43.8C5-38 4.4-33 3.8-29H-3.8C-4.4-33-5-38-5.4-43.8Z', 'skin') + p('M1-44.4C2.6-44.4 4-44.2 5.4-43.8C5-38 4.4-33 3.8-29H1.6C2-34 1.8-39 1-44.4Z', 'skin_sh') +
    p('M-3.4-22L-2.8-9L-2-4.4H2L2.8-9L3.4-22Z', 'skin') + p('M.8-22L1-4.4H2L2.8-9L3.4-22Z', 'skin_sh') + p('M-2-4.6L-2.8-3.6H2.6L2-4.6Z', 'skin') +
    p('M-4.4-30.4C-1-31.4 2-31.4 4.4-30.4L4.8-21.6C2-20.2-2-20.6-4.6-21.8Z', 'ca_cloth') + s('M-4.2-28C-1-26.6 2-26.8 4.4-28M-2-30.6C-1-27 0-24 2-21.4', 'ca_cloth_sh', .6) + p('M3.6-30L6.4-28.6L5.8-22.4L4.6-23.6Z', 'ca_cloth_sh') +
    at('rotate(-16 0 -43.6)', e(0, -47.6, 3.9, 4.3, 'j_hair') + p('M-3.8-47C-4.8-44-4.8-41.6-3.6-39.6L-1.8-42ZM3.8-47C4.8-44 4.6-42 3.4-40L1.8-42Z', 'j_hair') + e(0, -46.4, 2.7, 3.3, 'skin') +
      p('M-2.9-47.4C-2.6-50.8 2.6-50.8 2.9-47.4C1.6-49-1.6-49-2.9-47.4Z', 'j_hair') + p('M-2.5-45.4C-2.2-42.4 2.2-42.4 2.5-45.4C1-44.2-1-44.2-2.5-45.4Z', 'j_hair') + s('M-1.7-46.6H-.6M.6-46.6H1.7', 'j_hair', .4))
  const plain = (x, y, k) => put(x, y, k, r(-1.3, -34, 2.6, 34, 'ca_wood') + r(-9, -27, 18, 2.4, 'ca_wood'))
  const strata = (list, tok, o) => p(L.leaves(list.map(([x, y, len, w]) => [x, y, 0, len, w])), tok, op(o))
  return L.still() +
    fade(0, .45, L.sky('linear(0 70 0 322 ca_sky_t ca_low)')) +
    fade(0, .3, c(150, 112, 27.4, 'ca_sun')) +
    fade(.1, .4, loop('o:.6:1 4 0', at('translate(96 322) scale(1 .3)', c(0, 0, 170, 'radial(0 0 170 ca_low/.95 ca_low/0)')))) +
    anim('o:0 x:16', .1, .5, loop('x:0:-10 6 0', strata([[-240, 20, 300, 16], [20, 44, 240, 12], [-120, 84, 220, 12], [150, 78, 260, 13], [-240, 150, 200, 9], [60, 196, 240, 8], [-60, 232, 180, 6]], 'ca_cloud', .9) +
      strata([[-80, 30, 200, 7], [120, 60, 200, 6], [-200, 112, 220, 7], [40, 136, 260, 8], [180, 170, 220, 6], [-160, 208, 200, 5], [130, 250, 160, 4]], 'ca_cloud2', .7))) +
    anim('o:0 y:8', .05, .4, p('M-240 420V316H-180V310H-150V314H-90V306H-70V312H-20V318H40V312H60V316H130V310H160V304H176V314H240V308H280V316H340V310H420V420Z', 'ca_far')) +
    anim('o:0 y:6', .05, .4, plain(30, 326, .9) + plain(162, 326, .9)) +
    anim('o:0 y:10', .05, .4, band([[-240, 346], [-60, 342], [30, 336], [70, 330], [96, 328], [124, 330], [160, 336], [240, 342], [420, 346]], 'ca_hill') + L.ground('ca_hill', 338, { seed: 3, calm: [[40, 320, 152, 350]], stones: 2, fore: 380 }) + s('M30 336C50 332 70 329 96 328C122 329 142 332 160 336', 'ca_hill_l', 1.2) +
      p('M40 344L48 338L58 340L62 346ZM126 346L134 339L146 341L150 347Z', 'ca_hill_l', op(.6))) +
    anim('o:0 y:6', .05, .4, put(96, 334, 1.75, cross + body)) +
    anim('o:0', .12, .4, put(52, 340, 1.36, e(2, .4, 9, 1.4, 'shadow', op(.3)) + loop('r:-5:4 2.6 0', p('M-1.2-45C-3-40-5.6-36-9-33.4C-6-32.4-3-33.4-1-36Z', 'rb_mary_sh'), '-1.2 -45') + F.walker('mary', { cover: 'veil', cloth: 'rb_mary', stand: 1, arm: 'talk', sash: null })) +
      put(142, 340, 1.36, e(2, .4, 9, 1.4, 'shadow', op(.3)) + F.walker('olive', { cover: 'hair', hair: 'hair_brown', stand: 1, arm: 'down', mantle: 'plum' }), true))
}
