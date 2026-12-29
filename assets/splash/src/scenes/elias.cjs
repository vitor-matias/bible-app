// 1 Kings 17,1-6: in the drought Elijah sits by the brook Cherith in a dry ravine, and the ravens bring him bread and meat.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, band, ribbon } = L
  T('el_sky_t', '#9cc0d0', '#1a1830'); T('el_sky_h', '#f8e4b8', '#b0683c'); T('el_sun', '#fffbe6', '#f0c890'); T('el_far', '#e0b890', '#5a3a3c')
  T('el_hill', '#e6bc80', '#5a3e30'); T('el_hill_sh', '#cf9c62', '#463026'); T('el_rock', '#d9a474', '#4e3430'); T('el_rock_sh', '#b47e54', '#362424'); T('el_rock_l', '#f0c898', '#6a4a40')
  T('el_ground', '#ecca94', '#553c2e'); T('el_ground_sh', '#c99a64', '#2e2018'); T('el_water', '#4fb4c4', '#2a8298'); T('el_glint', '#eafcf8', '#a8dce0'); T('el_twig', '#7a5a3a', '#201612')
  T('el_raven', '#2a2220', '#08070a'); T('el_rim', '#6a5c58', '#7a6a78'); T('el_bread', '#f6e2b0', '#f0d8a0'); T('el_meat', '#b8503a', '#b8503a')
  const raven = (carry, phase) => loop(`r:-34:22 .32 ${phase}`, at('rotate(-18)', F.birdWing('el_rim')) + F.birdWing('el_raven'), '0 0') + F.bird('el_raven', carry) + s('M-5-1.6C-1-2.6 3-2.6 6-2.2', 'el_rim', .5)
  const fly = (x, y, k, carry, i) => anim(`o:0 x:${30 + i * 8} y:${-14 - i * 4}`, .08 + i * .06, .45, loop(`y:-1.6:1.6 ${.8 + i * .15} ${i * .3}`, put(x, y, k, raven(carry, i * .1), true)))
  const twig = (x, y, k) => put(x, y, k, s('M0 0C0-5-1-9 1-14M0-6L-5-11M0-8L5-13M1-11L-3-16M-5-11L-8-12M5-13L7-17', 'el_twig', .8))
  const P = require('../pose.cjs')
  // old and thin, bent forward on the rock, the head lifted, one long arm reaching up for the bread
  const elijah2 = s('M10.8 5L11.2 10.6M13.6 5.2L14 10.6', 'skin', 1.4) + p('M10 10.4L9.8 12L16.6 12.2L15.6 10.6Z', 'skin') + s('M9.8 12.1H16.6', 'sandal', .6) +
    p('M-6 0C-7.6-5-7-11-4.4-15.6C-2.6-18.6 1-20.4 3.8-19.4C5.8-18.6 6.6-16.6 6.4-14L6-10.6C8.6-11.8 12-11.6 13.8-9.6C15-8 15.4-2 15.6 5.6C13 6.6 10.6 6.4 8.6 5.6C8.8 3 8.6 1 8 0C3 1-2 1-6 0Z', 'camel') +
    p('M-6 0C-7.6-5-7-11-4.4-15.6C-2.6-18.6 1-20.4 2.4-19.8L0-13L1-6L.6 .7C-2 .7-4 .5-6 0Z', 'camel_sh') + p('M7-10L9 5L6.8 .2ZM11.4-10.6L13.4 5.6L11.4 5.4Z', 'shadow', op(.22)) +
    p('M13.8-9.6C15-8 15.4-2 15.6 5.6L14.8 5.7C14.6-2 14.2-7.4 13.2-9Z', 'rb_cream', op(.45)) + s('M-3-13L-2.4-10.6M3.6-3.6L4-1.6M10-7.6L10.4-5M-3.4-4L-3-2M12.6-3L13 -.6', 'camel_sh', .6) +
    p('M-5.6-7.6C-2-6.4 2-6.2 6.2-7.2L6.3-5.6C2-4.6-2-4.8-5.9-6Z', 'sandal') + s('M4.2-18.6L7-23', 'skin', 2.2) +
    P.AR([2.6, -16, 6, -9.8, 11.4, -9.6], 'camel_sh', 'camel', 2.2, 1.2, 0) +
    P.HD(8.6, -26.6, { cover: 'hair', hair: 'hair_grey', beard: 'hair_grey' }, -24, 1.12, p('M-.4-45.6C-1.6-42-2-38-4-35C-1.6-34.6.8-35.6 1.6-37.6Z', 'hair_grey')) +
    at('translate(5 17) rotate(-24 3.6 -43.6)', p('M2.2-41.4C2.6-37 3.8-33 5.6-31C6.8-34 7.2-38.4 6.9-41.4C5.4-40.8 3.6-40.8 2.2-41.4Z', 'hair_grey')) +
    P.AR([4, -17.6, 10, -21.6, 16.4, -28], 'camel', 'camel_sh', 2.2, 1.4, 1)
  const rockFig = p('M12 344L16 326L30 320L56 322L66 334L68 344Z', 'el_rock') + p('M12 344L16 326L30 320L34 344Z', 'el_rock_sh') + s('M16 326L30 320L56 322', 'el_rock_l', 1.2) + put(38, 327, 1.5, F.cast(16, 5, 9, .2) + elijah2)
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 el_sky_t el_sky_h)')) +
    fade(0, .3, c(150, 84, 15.4, 'el_sun')) +
    anim('o:0 y:8', .05, .4, p('M-240 420V196H-200L-190 184H-130L-120 198H-60L-50 190H-10L0 202H60L70 188H120L130 200H200L210 180H280L290 196H340L350 186H420V420Z', 'el_far')) +
    fade(0, .35, L.hill('linear(0 205 0 262 el_hill el_hill_sh)')) +
    anim('o:0 x:-10', .05, .4, p('M-240 420V96L-180 92L-170 120L-120 124L-110 150L-40 154L-30 190L10 194L18 226L30 232V420Z', 'el_rock') + p('M-170 120L-120 124L-110 150L-124 420H-176ZM-30 190L10 194L18 226L8 420H-36Z', 'el_rock_sh') + s('M-240 96L-180 92M-110 150L-40 154', 'el_rock_l', 1.4)) +
    anim('o:0 x:10', .05, .4, p('M420 420V120L360 116L350 150L290 154L280 186L200 190L190 222L160 228L152 240V420Z', 'el_rock') + p('M350 150L290 154L280 186L290 420H346ZM190 222L160 228L152 240V420H196Z', 'el_rock_sh') + s('M420 120L360 116M280 186L200 190', 'el_rock_l', 1.4)) +
    anim('o:0 y:10', 0, .35, band([[-240, 264], [-120, 260], [0, 264], [120, 260], [240, 264], [420, 260]], 'linear(0 260 0 420 el_ground el_ground_sh)') + L.ground('el_ground', 266, { seed: 5, calm: [[6, 290, 72, 348]] }) +
      ribbon([[150, 262], [140, 276], [150, 292], [128, 310], [112, 330], [108, 350], [112, 420]], [[154, 262], [146, 276], [157, 292], [137, 311], [122, 331], [120, 350], [126, 420]], 'el_water') +
      loop('o:.15:1 .6 0', loop('y:-4:4 .6 0', s('M144 270H152M138 306H149M112 344H121M114 384H122', 'el_glint', 1, op(.9)))) + loop('o:1:.15 .6 0', loop('y:4:-4 .6 0', s('M148 288H156M121 326H130M110 364H119M116 402H124', 'el_glint', 1, op(.9)))) +
      p('M166 300L176 286L190 290L198 304ZM-60 300L-46 284L-30 290L-22 304ZM230 320L244 300L262 306L270 322Z', 'el_rock_sh') + twig(168, 322, 1.3) + twig(6, 300, 1) + twig(-80, 310, 1.4) + twig(250, 300, 1.2) +
      s('M60 290H84M-10 330H20M150 340H176M40 350H70M200 336H240', 'el_ground_sh', .8, op(.6))) +
    anim('o:0 y:11', .05, .4, rockFig) +
    fly(84, 281, 1.35, 'el_bread', 0) + fly(152, 258, .95, 'el_meat', 1) + fly(166, 190, .7, 'el_bread', 2) + fade(.3, .4, put(260, 150, .6, raven('el_bread', .2), true))
}
