// Matthew 2,1-12: the Magi. Night in the desert, three riders on a dune following the star toward the book.
const F = require('../fig.cjs')
module.exports = (L) => {
  const { T, p, c, e, r, s, at, put, anim, fade, loop, op, smooth, band, hillY, grass } = L
  T('ma_sky_t', '#1d3d5c', '#060c16'); T('ma_sky_h', '#6795a4', '#1c3140'); T('ma_star', '#fff8dc', '#ffeec2'); T('ma_stars', '#e6f2f6', '#a4b8c4')
  T('ma_far', '#8a8f94', '#2a2c34'); T('ma_far_sh', '#70767e', '#20222a'); T('ma_d1', '#a08c7c', '#3a3430'); T('ma_d1_sh', '#7c6c68', '#2a2526'); T('ma_d2', '#b89a74', '#4a4034'); T('ma_d2_sh', '#6c5c5c', '#1f1b1e'); T('ma_d3', '#4c4250', '#121016')
  T('ma_wall', '#a9b8bc', '#33424a'); T('ma_wall_sh', '#7e9298', '#222e36'); T('ma_win', '#ffd88a', '#ffc76a'); T('ma_rug', '#b9453a', '#8a342c'); T('ma_rug2', '#e0a03a', '#a87628')
  const st = (x, y, k, q = .22) => `M${x} ${y - k}L${x + k * q} ${y - k * q}L${x + k} ${y}L${x + k * q} ${y + k * q}L${x} ${y + k}L${x - k * q} ${y + k * q}L${x - k} ${y}L${x - k * q} ${y - k * q}Z`
  const rnd = L.rng(23), stars = Array.from({ length: 46 }, () => [Math.round(-240 + rnd() * 660), Math.round(-20 + rnd() * 215), .7 + rnd() * 1.5]).filter(([x, y]) => Math.hypot(x - 150, y - 84) > 34).map((k) => st(...k)).join('')
  const house = (x, y, w, h) => r(x, y, w, h, 'ma_wall') + r(x, y, w * .36, h, 'ma_wall_sh') + r(x + w * .56, y + 4, 2.6, 3.6, 'ma_win')
  const town = (x) => { const y = (k) => hillY(x + k)
    return house(x, y(6) - 10, 12, 18) + house(x + 20, y(26) - 9, 12, 18) + house(x + 9, y(16) - 20, 13, 28) + p(`M${x + 9} ${y(16) - 20}C${x + 9} ${y(16) - 28} ${x + 22} ${y(16) - 28} ${x + 22} ${y(16) - 20}Z`, 'ma_wall') }
  const d1 = [[-240, 262], [-150, 250], [-60, 264], [20, 252], [90, 262], [170, 250], [260, 264], [340, 252], [420, 262]]
  const d2 = [[-240, 322], [-110, 326], [0, 320], [90, 308], [180, 306], [290, 306], [420, 300]]
  const d3 = [[-240, 350], [-120, 358], [0, 346], [100, 352], [200, 342], [320, 352], [420, 344]]
  const rider = (x, y, robe, cloth, rug, o, k = 1.16) => put(x, y, k, at('translate(-6 1) scale(1 0.3)', e(-8, 0, 20, 6, 'shadow', op(.3))) + F.camel(robe, cloth, rug, o))
  return L.still() +
    fade(0, .4, L.sky('linear(0 -30 0 240 ma_sky_t ma_sky_h)')) + fade(.15, .5, p(stars, 'ma_stars')) +
    fade(.25, .35, c(150, 84, 48, 'radial(150 84 48 ma_star/.7 ma_star/0)')) +
    anim('o:0 s:.3', .3, .35, loop('s:.9:1.08 1.4 0', p(st(150, 84, 15) + `M150 76L152 84L150 132L148 84Z` + st(150, 84, 8, .4), 'ma_star'), '150 84'), '150 84') +
    fade(.1, .35, town(148) + town(-190) + town(330)) +
    fade(0, .35, L.hill('linear(0 205 0 262 ma_far ma_far_sh)')) +
    anim('o:0 y:10', 0, .35, band(d1, 'linear(0 250 0 320 ma_d1 ma_d1_sh)')) +
    anim('o:0 y:14', .05, .35, band(d2, 'linear(0 300 0 350 ma_d2 ma_d2_sh)') + L.ground('ma_d2', 312, { seed: 7, y1: 352, fore: 0, stones: 2 })) +
    anim('o:0 x:-22', .05, .4, loop('y:0:-1 .7 0', rider(30, 319, 'plum', 'rb_cream', 'ma_rug2', { beard: 'hair_grey' }, 1.1)) + loop('y:0:-1 .7 .3', rider(82, 310, 'olive', 'rb_cream', 'ma_rug', { beard: 'hair_dark', gift: 'gold' })) + loop('y:0:-1 .7 .5', rider(136, 309, 'mary', 'rb_cream', 'ma_rug2', { cover: 'hair', hair: 'hair_dark', gift: 'rb_plum', arm: 'up' }, 1.2))) +
    anim('o:0 y:14', .1, .35, band(d3, 'ma_d3'))
}
