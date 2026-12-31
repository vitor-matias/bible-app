// Luke 2,1-20: the Nativity. Night over Bethlehem, the star standing over the book, the light coming from the child.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, hillY } = L
  T('na_sky_t', '#2f5584', '#080e1a'); T('na_sky_h', '#86abcc', '#1f3348'); T('na_star', '#fff8dc', '#ffeec2'); T('na_stars', '#eef4ff', '#aebccd')
  T('na_hill', '#6d8f9c', '#1c2a33'); T('na_hill_sh', '#557885', '#15212a'); T('na_f1', '#4f7381', '#121c24'); T('na_f2', '#3d5f6e', '#0d151c')
  T('na_wall', '#a9c0c9', '#33464f'); T('na_wall_sh', '#7c9aa6', '#223039'); T('na_win', '#ffd88a', '#ffc76a')
  T('na_in', '#5e351e', '#24140c'); T('na_glow', '#ffe9a6', '#ffcf7a'); T('na_thatch', '#c79a52', '#6d5226'); T('na_thatch_sh', '#8a6230', '#3d2c14'); T('na_post', '#7a4a26', '#3a2212')
  T('na_wood', '#a36a36', '#6e4522'); T('na_straw', '#ffd46a', '#e6b24e'); T('na_swaddle', '#fffaf0', '#fff2d6')
  const house = (x, y, w, h) => r(x, y, w, h, 'na_wall') + r(x, y, w * .36, h, 'na_wall_sh') + r(x + w * .56, y + 4, 2.6, 3.6, 'na_win')
  const town = (x) => { const y = (k) => hillY(x + k)
    return house(x, y(6) - 10, 12, 18) + house(x + 20, y(26) - 9, 12, 18) + house(x + 9, y(16) - 20, 13, 28) + p(`M${x + 9} ${y(16) - 20}C${x + 9} ${y(16) - 28} ${x + 22} ${y(16) - 28} ${x + 22} ${y(16) - 20}Z`, 'na_wall') }
  const star = (x, y, k) => `M${x} ${y - k}L${x + k * .22} ${y - k * .22}L${x + k} ${y}L${x + k * .22} ${y + k * .22}L${x} ${y + k}L${x - k * .22} ${y + k * .22}L${x - k} ${y}L${x - k * .22} ${y - k * .22}Z`
  const rnd = L.rng(7), stars = Array.from({ length: 46 }, () => [Math.round(-240 + rnd() * 660), Math.round(-20 + rnd() * 215), .7 + rnd() * 1.5]).filter(([x, y]) => Math.hypot(x - 90, y - 96) > 34).map(([x, y, k]) => star(x, y, k)).join('')
  const f1 = [[-240, 258], [-140, 250], [-40, 260], [40, 252], [140, 256], [240, 250], [340, 260], [420, 252]]
  const f2 = [[-240, 318], [-120, 310], [-10, 322], [40, 318], [140, 318], [200, 322], [300, 310], [420, 318]]
  // straw in clusters in front of the stable
  const rn = L.rng(23), straw = [[], []]
  for (const [cx, cy, n, w] of [[40, 346, 7, 14], [138, 348, 7, 14], [92, 356, 6, 18], [168, 352, 5, 12], [12, 350, 5, 12], [-60, 344, 6, 16], [230, 344, 6, 16]]) for (let k = 0; k < n; k++) { const x = cx + (rn() - .5) * w, y = cy + (rn() - .5) * 6, a = (rn() - .5) * 1.6, len = 3 + rn() * 3
    straw[k % 2].push(`M${L.num(x)} ${L.num(y)}L${L.num(x + Math.cos(a) * len)} ${L.num(y + Math.sin(a) * len * .5)}`) }
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 na_sky_t na_sky_h)')) +
    fade(.15, .5, p(stars, 'na_stars')) +
    fade(.25, .35, c(90, 96, 46, 'radial(90 96 46 na_star/.75 na_star/0)')) +
    anim('o:0 s:.3', .3, .35, loop('s:.9:1.08 1.4 0', p(star(90, 96, 21) + star(90, 96, 11.5), 'na_star'), '90 96'), '90 96') +
    fade(.1, .35, town(0) + town(146) + town(-170) + town(310)) +
    fade(0, .35, L.hill('linear(0 205 0 262 na_hill na_hill_sh)')) +
    anim('o:0 y:10', 0, .35, band(f1, 'na_f1')) + anim('o:0 y:14', .05, .35, band(f2, 'na_f2') + L.ground('na_f2', 320, { seed: 24, calm: [[8, 300, 172, 372]], stones: 1 }) + at('translate(90 342) scale(1 .3)', c(0, 0, 74, 'radial(0 0 74 na_glow/.42 na_glow/0)')) + s(straw[0].join(''), 'na_straw', 1, op(.85)) + s(straw[1].join(''), 'na_thatch', 1, op(.8))) +
    at('translate(90 333) scale(1.25) translate(-90 -337)', anim('o:0 y:9', 0, .4,
      p('M40 288L90 268L140 288V337H40Z', 'na_in') +
      fade(.1, .4, loop('o:.82:1 1.7 0', c(90, 320, 52, 'radial(90 320 52 na_glow/.95 na_glow/0)'))) +
      at('translate(90 338) scale(1 0.17)', c(0, 0, 78, 'radial(0 0 78 na_glow/.7 na_glow/0)')) +
      r(41, 280, 4, 57, 'na_post') + r(135, 280, 4, 57, 'na_post') +
      p('M28 285L90 259L152 285L149 291L90 267L31 291Z', 'na_thatch') + p('M31 291L90 267L149 291L147 293L90 270.400L33 293Z', 'na_thatch_sh')) +
    anim('o:0', .08, .35,
      s('M82 333L98 322M98 333L82 322', 'na_post', 1.6) + p('M79 321H101L98.500 329H81.500Z', 'na_wood') +
      p('M78 322L80.500 317L83 320.500L86 316.500L89 320L92.500 316L95 320.500L98.500 316.500L102 322Z', 'na_straw') +
      c(90, 318, 11, 'radial(90 318 11 na_swaddle/.9 na_swaddle/0)') + e(91, 319, 5.6, 2.5, 'na_swaddle') + s('M89 317L90 321M92.4 316.8L93.4 321.2', 'rb_cream_sh', .6) + c(85.4, 318.4, 2.1, 'skin') + p('M83.4 318.4C83.4 316.4 85.6 315.6 87 316.8C85.6 316.8 84.4 317.4 83.4 318.4Z', 'na_swaddle')) +
    anim('o:0 x:-8', .05, .4, put(62, 336, 1.12, F.cast(-16, 6, 8, .3) + F.maryKneel())) +
    anim('o:0 x:8', .05, .4, put(121, 337, 1.08, at('rotate(-3)', L.front(F.cast(-16, 5, 7, .3) + F.walker('brown', { arm: 'staff', stand: 1, beard: 'hair_dark', mantle: 'olive' }))), true)))
}
