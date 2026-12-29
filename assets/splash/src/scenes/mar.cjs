// Exodus 14,21-22: the sea divided. A wall of water on each side, dry ground between, the people walking through toward the book.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band } = L
  T('mr_sky_t', '#8fb2d4', '#0b1424'); T('mr_sky_h', '#ffdcb8', '#4a3a58'); T('mr_sun', '#fff1c0', '#f2a04e'); T('mr_shore', '#d3a87c', '#3a2f36'); T('mr_shore_sh', '#b98c64', '#2c242c')
  T('mr_sea', '#5fa8b4', '#173846'); T('mr_wall_t', '#56b0b4', '#1d5360'); T('mr_wall_b', '#1f6680', '#0a2434'); T('mr_wall_l', '#9fe0d8', '#3f8a90'); T('mr_foam', '#f4fcfa', '#a9cfd0')
  T('mr_sand', '#f4ddb0', '#6e5c4a'); T('mr_sand_sh', '#d9b684', '#4a3d34'); T('mr_wet', '#c9a070', '#372d28')
  const wall = p('M-240 420V118C-160 108-70 124-20 140C10 150 30 176 44 204C58 230 74 244 86 250L40 300C20 330 0 370-12 420Z', 'linear(0 120 0 420 mr_wall_t mr_wall_b)') +
    p('M-240 118C-160 108-70 124-20 140C10 150 30 176 44 204C58 230 74 244 86 250C70 248 54 238 40 220C24 198 6 170-24 160C-80 144-160 132-240 140Z', 'mr_wall_l', op(.55)) +
    s('M-240 118C-160 108-70 124-20 140C10 150 30 176 44 204C58 230 74 244 86 250', 'mr_foam', 2.4) +
    s('M-20 140C-26 146-34 146-40 142M10 153C4 160-4 160-10 156M30 178C26 186 18 186 14 182M-90 122C-96 130-106 130-112 124M-170 114C-176 122-186 122-192 116', 'mr_foam', 1.6) +
    loop('y:-9:9 .8 0', s('M-30 168C-34 240-40 330-50 420M0 180C0 250-8 340-20 420M24 206C26 260 22 300 6 360M44 236C46 262 44 280 34 306M-80 150C-84 240-90 330-100 420M-150 140C-154 240-160 330-170 420', 'mr_wall_l', 1.2, op(.45)))
  const folk = (x, y, k, robe, o) => put(x, y, k, F.cast(-5, 9, 8, .22) + F.backFig(robe, o))
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 mr_sky_t mr_sky_h)') + at('translate(90 170) scale(1 1.7)', c(0, 0, 70, 'radial(0 0 70 mr_sun/.85 mr_sun/0)'))) +
    fade(0, .3, c(90, 196, 36.4, 'mr_sun')) +
    fade(.2, .5, loop('x:-4:4 4 0', p(L.cloud(10, 88, 70) + L.cloud(-160, 70, 100) + L.cloud(260, 60, 110), 'mr_foam', op(.6)))) +
    fade(0, .35, L.hill('linear(0 205 0 262 mr_shore mr_shore_sh)')) +
    anim('o:0 y:10', 0, .35, band([[-240, 246], [-120, 244], [0, 246], [120, 244], [240, 246], [420, 244]], 'mr_sea') +
      p('M89 246H91L196 420H-16Z', 'linear(0 250 0 420 mr_sand mr_sand_sh)') + p('M89 246L40 300C20 330 0 370-12 420H-16ZM91 246L140 300C160 330 180 370 192 420H196Z', 'mr_wet', op(.5)) + p(L.patches([[92, 304, 12, 3], [70, 356, 26, 6], [112, 380, 30, 7], [84, 404, 44, 8]], 21), L.tone('mr_sand', 'd', -.1, -.2)) + p(L.patches([[100, 330, 16, 3], [60, 388, 24, 5]], 23), L.tone('mr_sand', 'l', .14, .09))) +
    anim('o:0 x:-30 sy:.6', 0, .45, loop('y:1:-6 .9 0', wall), '0 420') +
    anim('o:0 x:30 sy:.6', 0, .45, loop('y:-6:1 .9 0', at('translate(180 0) scale(-1 1)', wall)), '180 420') +
    anim('o:0 y:11', .05, .4,
      folk(86, 262, .3, 'brown', { plain: 1 }) + folk(93, 263, .3, 'blue', { plain: 1 }) + folk(90, 268, .36, 'plum', { plain: 1 }) + folk(82, 272, .4, 'olive', { plain: 1 }) + folk(97, 274, .42, 'cream', { plain: 1, cloth: 'rb_ochre' }) +
      folk(78, 290, .62, 'blue', { staff: 1 }) + folk(94, 294, .66, 'plum', { veil: 1 }) + folk(108, 291, .62, 'ochre', {})) +
    anim('o:0 y:16', .1, .4,
      folk(54, 331, 1.1, 'olive', { up: 1 }) + folk(80, 337, 1.12, 'mary', { veil: 1, cloth: 'rb_cream' }) + put(80, 337, 1.12, p('M3-36C3-40 9-40 9.6-36L10-28.6C8-27.4 5-27.4 3-28.6Z', 'rb_ochre') + c(6.6, -41, 2.6, 'skin') + p('M4-41.6C4-45 9.2-45 9.2-41.6C7.6-43 5.6-43 4-41.6Z', 'hair_dark') + F.arm([6.6, -33.5, 10, -30, 5, -29], 'rb_mary', 'rb_mary_sh', 2.6)) + folk(95, 338, .62, 'ochre', { plain: 1 }) + put(128, 335, 1.14, F.cast(5, 9, 8, .22) + s('M10.6-18L14.6-66', 'sandal', 1.2) + F.walker('brown', { beard: 'hair_grey', mantle: 'plum', hd: [3.6, -43.4, -6], arms: [[[2.4, -33, 8.6, -39, 12, -47], 0], [[2.4, -32, 7.6, -27, 12.6, -25.6], 1]] }), true))
}
