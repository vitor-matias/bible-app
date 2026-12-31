// Mark 4,35-41: the storm on the lake. Jesus stands in the boat, his hand out over the water; the sea grows calm before him.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band } = L
  T('te_sky_l', '#4f6280', '#080d18'); T('te_sky_r', '#f8e2b4', '#3d4c66'); T('te_sun', '#fff6d2', '#e6e0c8'); T('te_cloud', '#3d4b66', '#05080f'); T('te_cloud2', '#63738f', '#141c2c')
  T('te_shore', '#6f8496', '#1c2836'); T('te_shore_sh', '#566c80', '#141e2a'); T('te_sea1', '#5a86a4', '#1d354c'); T('te_sea2', '#44708e', '#162b40'); T('te_sea3', '#325a78', '#0f2133'); T('te_foam', '#eef6fa', '#9fb6c8'); T('te_calm', '#ffe9b4', '#b9c4cc')
  T('te_hull', '#8f5c34', '#6a4226'); T('te_hull_sh', '#643c20', '#432814'); T('te_sail', '#f4e6c8', '#bdb09a'); T('te_sail_sh', '#d6bf94', '#8f846e')
  const sea1 = [[-240, 252], [-150, 248], [-60, 253], [30, 249], [120, 252], [210, 250], [300, 252], [420, 250]]
  const sea2 = [[-280, 280], [-240, 292], [-204, 272], [-170, 294], [-132, 270], [-100, 296], [-62, 270], [-32, 296], [-6, 268], [20, 296], [42, 278], [64, 292], [94, 290], [130, 287], [180, 289], [260, 288], [460, 289]]
  const sea3 = [[-280, 326], [-240, 336], [-200, 322], [-160, 340], [-118, 320], [-80, 340], [-44, 322], [-12, 342], [14, 318], [42, 340], [74, 330], [120, 336], [160, 332], [220, 334], [460, 333]]
  const P = require('../pose.cjs'), R = F.robes, rim = (d) => p(d, 'rb_cream', op(.45)), fold = (d) => p(d, 'shadow', op(.22))
  // wind from the prow: the sail bellies aft and the cloaks trail aft
  const flap = (x, y, tok, k = 1) => at(`translate(${x} ${y}) scale(${k})`, p('M0 0C-4-2.4-8-1-12.6-3.6C-10.6 .8-7 3.6-2 5Z', tok))
  // grips the mast with both arms, head tucked against it: young, slight, bare-headed
  const d1 = p('M-6 0C-6.6-5-5-9.6-1.6-11.6C1.4-13 5-12 6.4-9.4C7.4-6 7-2 6.6 0Z', R.olive[0]) + p('M6.4-9.4C7.4-6 7-2 6.6 0L2.4 0L3.4-5L2-10.4Z', R.olive[1]) + fold('M-1.6-9.6L.2-.2L-2.4-.2Z') + rim('M-6 0C-6.6-5-5-9.6-1.6-11.6L-1.2-10.8C-4.2-9-5.6-5-5.1 0Z') +
    P.HD(4.6, -17, { cover: 'hair', hair: 'hair_brown' }, 10) + P.AR([2, -9.6, 6.4, -12.4, 10.2, -10.4], R.olive[0], R.olive[1], 2.6, 1.25, 0) + P.AR([2, -7, 6.6, -5.6, 10.2, -6.4], R.olive[0], R.olive[1], 2.6, 1.25, 0)
  // holds the side of the boat with a straight arm, ducked low: older, heavy, grey beard
  const d2 = p('M-8 0C-8-6-4.6-11 0-11C4.4-11 7.6-7.6 8-3L8 0Z', R.brown[0]) + p('M8 0L8-3C7.6-7.6 4.4-11 1.6-10.9L3.4-6L2.6 0Z', R.brown[1]) + fold('M-2.6-9L-.6-.2L-3.6-.2Z') + rim('M-8 0C-8-6-4.6-11 0-11L.2-10.1C-4-10-7.1-6-7.1 0Z') +
    P.HD(5, -14.6, { beard: 'hair_grey', cloth: 'rb_cream' }, 22) + P.AR([3, -8.6, 7.6, -7.4, 10.6, -2.6], R.brown[0], R.brown[1], 3, 1.3, 0)
  // curled up with both arms over his head
  const d3 = flap(-3, -8.6, R.plum[1], .9) + p('M-6.4 0C-7-5-4.6-9.2-1-9.8C3-10.4 6-7 6.6-3L6.6 0Z', R.plum[0]) + p('M6.6 0L6.6-3C6-7 3-10.2 1-9.9L2.6-5L2 0Z', R.plum[1]) + rim('M-6.4 0C-7-5-4.6-9.2-1-9.8L-.8-9C-4-8.4-6-5-5.5 0Z') +
    P.HD(2.6, -13, { beard: 'hair_dark', band: 'rb_blue_sh' }, 26, 1.08) + P.AR([-2, -8.4, -1.6, -18.6, 5.4, -19.4], R.plum[0], R.plum[1], 2.8, 1.25, 0) + P.AR([2, -7, 9, -13, 6.4, -19.6], R.plum[1], R.plum[0], 2.6, 1.25, 0)
  const jesus2 = p('M-3.6-33C-7-33.4-10-31.6-13.4-32.6C-11.6-28-8.6-25.4-5.4-24Z', 'j_mantle') + p('M-5-28.6C-8-28.4-10-27.6-12-28.6C-10.4-26-8-24.8-5.4-24Z', 'j_mantle_sh') +
    F.J_NOFEET + p('M-7-1.5C-6.5-12-5.5-24-4-33L-3.1-32.8C-4.6-24-5.6-12-6-1.6Z', 'rb_cream', op(.6)) + P.HD(3.6, -43.6, { cover: 'jesus' }) + P.AR([2.4, -33, 10.4, -34.6, 18.4, -35.6], 'j_tunic', 'j_tunic_sh', 2.8, 1.3, 1)
  const boat2 = s('M-4-6L-2-57', 'te_hull_sh', 1.6) + at('translate(-8 -7) scale(-1 1)', s('M-16-41L14-47', 'te_hull_sh', 1.2) + p('M-15-40L13-46C17-38 15-30 8-23C2-26-8-27-16-26C-13-30-13-35-15-40Z', 'te_sail') + p('M13-46C17-38 15-30 8-23C6-24 4-24.6 2-25.2C6-31 8-38 7-44.6Z', 'te_sail_sh')) +
    put(-31, -9, 1, d3) + put(-14, -11.6, 1, d1) + put(2, -8, 1, d2) + put(20, -2.6, .92, jesus2) +
    p('M-40-12C-34-2-18 6 2 6C22 6 36-2 44-17C30-10 14-7 2-7C-14-7-30-8-40-12Z', 'te_hull') + p('M-34-5C-24 2-10 6 2 6C18 6 30 1 38-8C26-1 14 2 2 2C-12 2-24 0-34-5Z', 'te_hull_sh')
  const foam = (tops) => s(tops.map(([x, y]) => `M${x - 12} ${y + 6}C${x - 6} ${y + 1} ${x - 2} ${y - 1} ${x} ${y}C${x + 3} ${y + 1} ${x + 7} ${y + 4} ${x + 10} ${y + 8}`).join(''), 'te_foam', 1.3, op(.85))
  return L.still() +
    fade(0, .4, L.sky('linear(-40 0 200 0 te_sky_l te_sky_r)') + c(152, 112, 70, 'radial(152 112 70 te_sun/.7 te_sun/0)')) +
    fade(0, .3, c(152, 112, 20.4, 'te_sun')) +
    fade(.2, .5, p('M146 130L158 130L196 250L120 250Z', 'linear(152 130 152 250 te_sun/.5 te_sun/.05)')) +
    anim('o:0 x:30', 0, .45, loop('x:0:-8 4 0',
      p('M-240 -30H150C146 0 128 14 132 40C112 52 116 84 92 92C84 112 56 108 44 128C20 122 4 146 -20 138C-44 156 -80 140 -104 156C-150 146 -190 164 -240 152Z', 'te_cloud2') +
      p('M-240 -30H110C112 -6 92 6 96 28C76 34 80 62 58 66C48 84 22 78 10 96C-12 90 -28 110 -52 104C-80 120 -110 106 -136 120C-170 112 -200 126 -240 118Z', 'te_cloud') +
      s('M52 112L42 150M30 122L18 168M8 132L-2 170M70 100L62 132M-30 144L-42 194M-60 150L-72 200M-90 152L-100 190M-130 150L-142 200M-170 160L-180 200M-200 160L-212 204', 'te_foam', .8, op(.45)))) +
    fade(0, .35, L.hill('linear(0 205 0 262 te_shore te_shore_sh)')) +
    anim('o:0 y:10', 0, .35, band(sea1, 'te_sea1') + loop('x:-9:9 .9 .3', L.ground('te_sea1', 254, { seed: 16, y1: 292, water: 1, fore: 0 })) + L.ripple('M150 258H176M140 264H180M156 270H178M200 262H260M190 272H240', 'te_calm', 1, op(.7))) +
    anim('o:0 y:12', .05, .35, loop('y:-1:5 .8 0', loop('x:-10:10 1.2 0', band(sea2, 'te_sea2') + foam([[-204, 272], [-132, 270], [-62, 270], [-6, 268]])))) +
    anim('o:0 x:-16', .05, .4, loop('y:-1:5 .8 .3', loop('r:-6:5 .95 0', put(86, 318, 1.3, boat2, true), '86 318'))) +
    anim('o:0 y:12', .1, .35, loop('y:2:-4 .8 .5', loop('x:12:-12 1.2 0', band(sea3, 'te_sea3') + L.ground('te_sea3', 340, { seed: 17, water: 1, fore: 0 }) + foam([[-200, 322], [-118, 320], [-44, 322], [14, 318]]))))
}
