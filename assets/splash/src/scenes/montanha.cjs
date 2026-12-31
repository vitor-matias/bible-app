// Matthew 5,1-12: the Sermon on the Mount. Jesus sits on a rise of the hillside and teaches; the people sit on the grass below. The lake lies behind, lilies of the field in front, birds of the air above.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band } = L
  T('mo_sky_t', '#5fa8dc', '#0e1a34'); T('mo_sky_h', '#dcf0f4', '#3a4c6a'); T('mo_sun', '#fffbe0', '#e6e0c8'); T('mo_cloud', '#ffffff', '#27344e'); T('mo_far', '#a9b8d0', '#222c44'); T('mo_lake', '#4f96c4', '#1c3a58'); T('mo_lake_l', '#cfe8f2', '#5a7a94')
  T('mo_hill', '#a4c85c', '#2c4424'); T('mo_hill_sh', '#7fae4a', '#22361e'); T('mo_f1', '#8fbc4c', '#263c20'); T('mo_f2', '#6fa040', '#1c301a'); T('mo_f3', '#55863a', '#152616'); T('mo_rim', '#d6ea8c', '#4a6a3a')
  T('mo_lily', '#fffdf4', '#ece2cc'); T('mo_red', '#d9503a', '#a8402e'); T('mo_stem', '#3f6a2c', '#0f1e12'); T('mo_bird', '#3a4a5e', '#9aa8c0'); T('mo_glow', '#fff6c8', '#d8c080')
  const f1 = [[-240, 300], [-100, 304], [0, 300], [60, 294], [110, 284], [146, 280], [180, 284], [240, 292], [420, 298]]
  const f2 = [[-240, 318], [-100, 322], [0, 316], [80, 320], [160, 314], [260, 320], [420, 316]]
  const jesus = F.sit('j_tunic', 'j_tunic_sh', { cover: 'jesus' }, [2.4, -15, 8.6, -13, 13, -21.6], { sash: null, hk: 1.12, over:
    p('M-4-15C-3-19 0-20.6 2.6-20.2L8-8.8C10-9.8 12.6-9.6 14.2-8.4C15.2-6.4 15.6-4 15.6-2.6C9-.6-1-1.6-7-3.4C-6.8-8-5.6-11.6-4-15Z', 'j_mantle') + p('M-7-3.4C-6.8-8-5.6-11.6-4-15C-3.4-17.4-2-19.2-.4-20C-1.6-14-1.6-8-1-2.2C-3.2-2.6-5.2-3-7-3.4Z', 'j_mantle_sh') + s('M1-17C3-13 5.4-9.6 8.6-6.6M-1-12C1-9 3.6-6.6 6.6-4.6', 'j_mantle_sh', .6) })
  const lily = (x, y, h, lean, red) => s(`M${x} ${y}C${x} ${y - h * .5} ${x + lean * .4} ${y - h * .8} ${x + lean} ${y - h}`, 'mo_stem', .9) + p(L.leaves([[x, y - h * .3, 250 + lean * 3, 6, 1.2], [x, y - h * .45, 300 + lean * 3, 6, 1.2]]), 'mo_stem') +
    at(`translate(${x + lean} ${y - h}) rotate(${lean * 5})`, red ? c(0, -1.6, 2.6, 'mo_red') + c(0, -1.6, .9, 'sandal') : p('M0 0C-3-3-4.4-7-3.4-10.6L-1.2-7.4L0-11.6L1.2-7.4L3.4-10.6C4.4-7 3-3 0 0Z', 'mo_lily'))
  const shade = e(1, .4, 11, 1.6, 'shadow', op(.2))
  const v = (x, y, w) => `M${x - w} ${y - w * .5}C${x - w * .5} ${y - w * .7} ${x - w * .2} ${y - w * .3} ${x} ${y}C${x + w * .2} ${y - w * .3} ${x + w * .5} ${y - w * .7} ${x + w} ${y - w * .5}`
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 230 mo_sky_t mo_sky_h)')) +
    fade(0, .3, c(150, 72, 15.4, 'mo_sun')) +
    fade(.2, .5, loop('x:-6:6 5 0', p(L.cloud(4, 96, 84) + L.cloud(-160, 70, 100) + L.cloud(110, 128, 56) + L.cloud(250, 100, 110), 'mo_cloud', op(.9)))) +
    fade(.3, .4, loop('x:-10:10 4 0', s(v(22, 60, 5) + v(40, 50, 4) + v(140, 130, 4) + v(-90, 110, 5) + v(280, 60, 5), 'mo_bird', .9))) +
    anim('o:0 y:8', .05, .4, band([[-240, 190], [-170, 168], [-110, 188], [-40, 172], [30, 190], [100, 176], [170, 192], [250, 170], [330, 188], [420, 174]], 'mo_far') +
      r(-240, 204, 660, 80, 'mo_lake') + L.ripple('M-30 212H10M96 214H132M56 209H84M-200 216H-150M108 222H128M210 214H270', 'mo_lake_l', .9, op(.8))) +
    fade(0, .35, L.hill('linear(0 205 0 290 mo_hill mo_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'mo_f1') + s(L.smooth(f1), 'mo_rim', 1.2, op(.7)) + put(-60, 300, 1.2, F.tree('mo_f3', 'mo_f2', 'sandal')) + put(250, 292, 1.3, F.tree('mo_f3', 'mo_f2', 'sandal'))) +
    fade(.15, .4, c(142, 278, 38, 'radial(142 278 38 mo_glow/.6 mo_glow/0)')) +
    anim('o:0 y:9', .05, .4, put(148, 304, 1.6, shade + jesus, true)) +
    anim('o:0 y:10', .05, .35, band(f2, 'mo_f2') + L.ground('mo_f2', 320, { seed: 10, calm: [[0, 300, 126, 348]], stones: 2 }) + p(L.grass([[30, 318, 5], [130, 316, 5], [-50, 320, 6], [220, 318, 6]]), 'mo_f1')) +
    anim('o:0 y:9', .1, .4,
      put(10, 326, 1.2, shade + F.sit('rb_olive', 'rb_olive_sh', { beard: 'hair_grey' }, [2.4, -15, 7.4, -10.4, 6.6, -19.4], { hk: 1.1 })) + put(44, 324, 1.04, shade + F.sit('rb_plum', 'rb_plum_sh', { cover: 'veil', cloth: 'rb_cream' }, 'lap', { hk: 1.1 })) + put(60, 327, .62, F.sit('rb_cream', 'rb_cream_sh', { cover: 'hair', hair: 'hair_dark' }, 'rest', { sash: 'rb_brown', hk: 1.25 })) + put(84, 326, 1.1, shade + at('rotate(11)', F.sit('rb_ochre', 'rb_ochre_sh', { cover: 'hair', hair: 'hair_brown' }, 'rest', { sash: 'rb_brown', hk: 1.1 }))) +
      put(26, 344, 1.18, F.sitBack('blue')) + put(64, 344, 1.14, F.sitBack('mary', { veil: 1, cloth: 'rb_cream' })) + put(84, 344, .8, F.sitBack('cream', { cloth: 'rb_ochre' })) + put(112, 344, 1.18, F.sitBack('brown', { cloth: 'rb_olive' }))) +
    anim('o:0 y:8', .15, .4, loop('r:-2.5:2.5 2.2 0', lily(140, 346, 20, 2) + lily(150, 348, 26, -2) + lily(160, 346, 18, 3, 1) + lily(170, 348, 24, 1) + lily(132, 348, 13, -2, 1) + lily(-20, 346, 22, 2) + lily(-34, 348, 16, -2, 1) + lily(210, 346, 22, 2) + lily(230, 348, 18, -2, 1), '150 348') +
      p(L.grass([[126, 348, 7], [146, 349, 6], [166, 349, 7], [176, 348, 6], [4, 349, 6], [200, 349, 7]]), 'mo_f3'))
}
