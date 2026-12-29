// Stronger poses: a head and hands a little larger than the shared figures', so that a gesture reads at phone size.
const L = require('./lib.cjs'), F = require('./fig.cjs'), { p, at, num } = L
/** A head centred at x y, turned by rot degrees, k times the usual size; `extra` is drawn under it in the head's own coordinates. */
const HD = (x, y, o, rot = 0, k = 1.12, extra = '') => at(`translate(${num(x - 3.6)} ${num(y + 43.6)}) rotate(${rot} 3.6 -43.6) translate(3.6 -43.6) scale(${k}) translate(-3.6 43.6)`, extra + F.head(o))
const AR = F.reach
module.exports = { HD, AR }
