// Genesis 8-9: the ark aground on the mountain as the waters go down, the dove coming back with an olive leaf, the bow in the clouds.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band } = L
  T('no_sky_t', '#7fb1d8', '#0c1628'); T('no_sky_h', '#e2f1ee', '#3a4a62'); T('no_cloud', '#8fa2b8', '#1a2436'); T('no_far', '#9db6c4', '#1c2a38')
  T('no_hill', '#a9b56a', '#2c3a26'); T('no_hill_sh', '#8a9c5a', '#22301f'); T('no_water', '#6aa5c4', '#1d3a50'); T('no_water2', '#4c88ac', '#152c40'); T('no_glint', '#e6f6fa', '#7fa2b8')
  T('no_rock', '#c9b49a', '#544a44'); T('no_rock_sh', '#9a8470', '#383030')
  T('no_wood', '#a9683a', '#75482a'); T('no_wood_sh', '#7a4626', '#4c2e1a'); T('no_wood_l', '#d09456', '#946238'); T('no_win', '#3d2416', '#ffc76a')
  T('no_dove', '#fffdf6', '#efe8d6'); T('no_dove_sh', '#d6dce6', '#a9a898'); T('no_leaf', '#5f8a34', '#4f7430')
  const bow = [['#d9603f', '#8f4532'], ['#f4a253', '#a9713c'], ['#fbd46a', '#a8904a'], ['#8fb56a', '#5f7a4a'], ['#5f93bf', '#3f6484']].map(([l, d], i) => { const R = 130 - i * 6, k = R * .5523
    return s(`M${90 - R} 238C${90 - R} ${238 - k} ${90 - k} ${238 - R} 90 ${238 - R}C${90 + k} ${238 - R} ${90 + R} ${238 - k} ${90 + R} 238`, T('no_bow' + i, l, d), 6.3, `opacity="0.9" data-draw="1" data-at="${.18 + i * .04}" data-for="0.45"`).replace('stroke-linecap="round" ', '') }).join('')
  const water = [[-240, 262], [-120, 260], [0, 263], [120, 260], [240, 263], [420, 260]]
  const ark = p('M-30-16V-31L0-41L30-31V-16Z', 'no_wood_l') + p('M-34-30L0-42L34-30L31-27L0-38L-31-27Z', 'no_wood_sh') + r(-30, -24, 60, 2, 'no_wood') +
    r(-20, -23, 5, 5, 'no_win') + r(-8, -23, 5, 5, 'no_win') + r(4, -23, 5, 5, 'no_win') + r(16, -23, 5, 5, 'no_win') +
    p('M-44-16H44C42-6 36 2 26 6H-28C-36 2-42-6-44-16Z', 'no_wood') + p('M-40-6C-36 0-32 4-28 6H26C32 3 37-2 40-6Z', 'no_wood_sh') + s('M-43-11H43', 'no_wood_sh', 1) + r(-46, -18, 92, 3, 'no_wood_l')
  const dove = p('M-3-2C-5-7-3-11.5 0-14C.5-9.5-.5-5-1.5-2Z', 'no_dove_sh') + p('M-9 0C-7-2.6-2-3.2 2-2L10-4L6.5-.5C4 2.2 0 3-4 2.5C-6 2-8 1.2-9 0Z', 'no_dove') + p('M-2-2C-1-8 3-12.5 9-14C8-9.5 5.5-5 2-1.5Z', 'no_dove') + c(-7.6, -1.2, 2.3, 'no_dove') +
    s('M-10-1C-12-1-13.5-2-14.5-3.5', 'no_leaf', .8) + p(L.leaves([[-12, -1.4, 250, 4.6, 1.5], [-13.5, -2.4, 150, 4.6, 1.5]]), 'no_leaf')
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 no_sky_t no_sky_h)')) +
    anim('o:0 x:20', .1, .5, loop('x:0:-6 4 0', p(L.cloud(-40, 96, 96) + L.cloud(-200, 120, 120) + L.cloud(-110, 66, 80) + L.cloud(300, 80, 90), 'no_cloud', op(.75)))) +
    bow +
    anim('o:0 y:8', .05, .4, band([[-240, 204], [-170, 176], [-120, 204], [-60, 190], [0, 210], [100, 214], [180, 204], [240, 178], [300, 204], [360, 188], [420, 206]], 'no_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 no_hill no_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(water, 'linear(0 260 0 420 no_water no_water2)') + loop('x:-8:8 1.1 .3', L.ground('no_water', 262, { seed: 11, water: 1, fore: 0, calm: [[8, 270, 122, 332]] })) +
      p('M196 264L214 244L226 256L236 248L254 264ZM-150 264L-128 240L-112 254L-100 246L-84 264Z', 'no_rock_sh') +
      L.ripple('M150 272H176M134 284H168M152 300H180M140 318H172M200 276H250M210 296H270M-70 280H-30M-200 276H-150', 'no_glint', 1, op(.7))) +
    anim('o:0 y:13', .05, .4,
      p('M-240 420V296C-200 286-150 296-110 292C-70 288-30 300 0 306C40 314 80 318 112 318C128 320 138 328 146 342C156 360 166 388 172 420Z', 'no_rock_sh') +
      p('M-240 296C-200 286-150 296-110 292C-70 288-30 300 0 306C40 314 80 318 112 318C100 322 84 322 70 326C40 322 10 322-20 314C-60 304-120 304-160 306C-190 306-220 302-240 304Z', 'no_rock') + L.ground('no_rock_sh', 326, { seed: 31, stones: 2, fore: 0, calm: [[100, 250, 420, 420]] }) +
      p('M112 318C128 320 138 328 146 342C156 360 166 388 172 420H158C153 392 145 366 136 349C129 336 121 329 100 325Z', L.tone('no_rock_sh', 'd', -.1, -.2)) + loop('x:0:4 .9 0', s('M112 318C128 320 138 328 146 342C156 360 166 388 172 420', 'no_glint', 1.2, op(.6))) +
      put(62, 312, 1.06, at('rotate(-4)', ark)) +
      put(128, 326, .92, at('scale(1.2 1)', F.walker('brown', { stand: 1, beard: 'hair_grey', hd: [3.6, -43.4, -14], arms: [[[2.4, -33, 3.6, -40, 7, -48], 1], [[2.4, -33, 8, -39, 12.6, -46], 1]] })))) +
    anim('o:0 x:40 y:-14', .1, .45, loop('y:-1.5:1.5 .9 0', put(160, 268, 1.25, dove)))
}
