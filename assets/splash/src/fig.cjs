// People, animals and plants shared by the scenes. Local coordinates: feet at 0 0, up is
// negative, a standing adult is about 48 tall. Faces are quiet profiles: a nose, a chin, a
// closed eye; never a caricature. Light falls from the front of each figure, shade on the back.
const L = require('./lib.cjs'), { T, p, c, e, r, s, op, at, leaves, num } = L
T('skin', '#c48a5c', '#96694a'); T('skin_sh', '#a26a3c', '#6e4c36'); T('sandal', '#4a2c18', '#1c120c')
T('clay', '#b9603a', '#7e4229'); T('shadow', '#5b2f12', '#05070a'); T('gold', '#f2b33c', '#d39a34')
T('hair_dark', '#3c2416', '#22150e'); T('hair_brown', '#7a4a22', '#5e3a1c'); T('hair_grey', '#b4aa9c', '#857d72')
// Jesus wears the same clothes everywhere: a cream tunic and a rust mantle over the left shoulder.
T('j_tunic', '#fff4df', '#d5c6aa'); T('j_tunic_sh', '#e6cc9e', '#a39174'); T('j_mantle', '#c9562b', '#a8492a'); T('j_mantle_sh', '#9c3c1c', '#7a331d'); T('j_hair', '#4a2c1a', '#2a1a11')
const robes = {
  blue: [T('rb_blue', '#55798f', '#3d5f76'), T('rb_blue_sh', '#3e5c70', '#2a4558')],
  plum: [T('rb_plum', '#84506a', '#673e56'), T('rb_plum_sh', '#663a52', '#4a2b3f')],
  olive: [T('rb_olive', '#7b7a3c', '#5a5b2e'), T('rb_olive_sh', '#5d5c2a', '#3f4120')],
  ochre: [T('rb_ochre', '#d18a2c', '#a36a22'), T('rb_ochre_sh', '#aa6a1c', '#774c18')],
  brown: [T('rb_brown', '#8a5a3a', '#6b452d'), T('rb_brown_sh', '#6a4028', '#4a2f1f')],
  cream: [T('rb_cream', '#f3e2c2', '#bfae8e'), T('rb_cream_sh', '#d3b88a', '#8f7f66')],
  mary: [T('rb_mary', '#3f6f96', '#33597c'), T('rb_mary_sh', '#2d5576', '#22405c')],
}
T('mary_dress', '#c9705a', '#96503f')

// ---- heads: drawn about 3.6 -43.6, facing right, with the neck ----
const HEAD = 'M1.2-40.2C.4-42 .4-45 1.6-46.4C2.8-47.8 5.2-47.8 6.2-46.2C6.6-45.4 6.6-44.6 6.5-44L7.5-42.6L6.6-42.2L6.7-41.2C6.7-40.2 6-39.6 5-39.6L3.9-39.8L3.7-37.2L1-37.2Z'
const BEARD = 'M2.6-42.8C3.6-41.2 5.4-40.8 6.7-41.4C6.9-39.6 6.2-38 4.6-37.8C3.2-37.8 2.2-39.6 2.2-41.6Z'
const face = (beard, eye = 'hair_dark') => p(HEAD, 'skin') + p('M1.2-40.2C.4-42 .4-45 1.6-46.4C1.8-44 2.2-41.6 3.3-39.9L3.7-37.2L1-37.2Z', 'skin_sh') + s('M5-44.1L6.2-44', eye, .5) + (beard ? p(BEARD, beard) : '')
/** A man's head-cloth: wrapped over the head, a fall on the shoulder, a band round the brow. */
const kef = (cloth, band = 'sandal') => p('M6.4-45.6C5.6-48.9-.2-49.5-1-45.2C-1.4-42.6-1.6-40-3-37.6C-4-36-5.4-34.8-6.8-34.2C-3.6-33 .4-33.6 2-35.6C2.8-37 2.2-39.6 2.4-42C2.6-44.4 4.4-45.6 6.4-45.6Z', cloth) +
  p('M-1-45.2C-1.4-42.6-1.6-40-3-37.6C-4-36-5.4-34.8-6.8-34.2C-4.8-33.6-2.6-33.6-1-34.4C-.2-37.6 0-41.4-1-45.2Z', cloth + '_sh') + s('M-.9-46.1C1.5-47.4 4.4-47.3 6.3-46.2', band, .9)
/** A woman's veil: over the head, under the chin and down the shoulder. */
const veil = (cloth) => p('M6.5-45.4C5.6-49.1-.4-49.7-1.2-45C-1.8-41-2.6-37-5.2-32.6C-2-31.4 1.8-32.2 3.2-34.4C2.6-36.6 2.4-39 2.6-42C2.8-44.4 4.6-45.4 6.5-45.4Z', cloth) +
  p('M-1.2-45C-1.8-41-2.6-37-5.2-32.6C-3.4-32-1.4-32-.2-32.6C.2-36.6 0-41-1.2-45Z', cloth + '_sh') + p('M3.7-39.7L5-39.6C5.8-38 5.8-36 5-34.2L2.8-34.4C3.4-36 3.6-37.8 3.7-39.7Z', cloth)
const JHAIR = p('M6.4-45.5C5.2-48.8.8-48.8-.4-46C-1.2-44-.6-42-1.2-40C-1.8-38-3.2-36.6-4.8-35.6C-2-35 .8-35.8 2-38C2.6-39.6 2-42 2.6-43.8C3.4-45.4 5-45.8 6.4-45.5Z', 'j_hair')
const head = ({ cover = 'kef', cloth = 'rb_cream', band, beard, hair = 'hair_dark', back } = {}) => {
  const h = cover === 'jesus' ? face('j_hair', 'j_hair') + JHAIR
    : cover === 'veil' ? face() + veil(cloth)
    : cover === 'hair' ? face(beard) + p('M6.3-45.8C5.4-48.8.4-49-.4-45.6C-.8-43.4.2-41.4 1.4-40.2C1.6-42.4 2.2-44.4 3.6-45.2C4.6-45.6 5.6-45.6 6.3-45.8Z', hair)
    : cover === 'long' ? face() + p('M6.4-45.5C5.2-48.8.8-48.8-.4-46C-1.2-44-.6-42-1.2-40C-1.6-38.4-2.6-37.2-3.8-36.4C-1.6-36 .6-36.6 1.8-38.4C2.4-39.8 2-42 2.6-43.8C3.4-45.4 5-45.8 6.4-45.5Z', hair) + (band === 'none' ? '' : s('M-.3-46C1.6-47.2 4.4-47.2 6.2-46.2', 'gold', .8))
    : face(beard) + kef(cloth, band)
  return back ? at('translate(7.2 0) scale(-1 1)', h) : h
}
const headAt = (x, y, o, rot = 0) => at(`translate(${num(x - 3.6)} ${num(y + 43.6)})${rot ? ` rotate(${rot} 3.6 -43.6)` : ''}`, head(o))

// ---- arms and hands ----
const hand = (x, y, ang, tok = 'skin') => p(leaves([[x - Math.cos((ang * Math.PI) / 180) * .6, y - Math.sin((ang * Math.PI) / 180) * .6, ang, 3.3, 1.25], [x, y, ang - 62, 1.9, .6]]), tok)
/** Shoulder, elbow, wrist: a sleeve with its opening at the wrist, and a hand that carries on from the forearm. */
const arm = ([x0, y0, x1, y1, x2, y2], sleeve, cuff, w = 2.8, noHand) => {
  const cx = x1 + (x2 - x1) * .72, cy = y1 + (y2 - y1) * .72
  return s(`M${x0} ${y0}L${x1} ${y1}L${x2} ${y2}`, sleeve, w) + s(`M${num(cx)} ${num(cy)}L${x2} ${y2}`, cuff, w + .5).replace('stroke-linecap="round" ', '') + (noHand ? '' : hand(x2, y2, (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI))
}

// ---- robes ----
// One light per scene. A figure carries both versions of its shading: `front` for light from the side it faces, `back` for light from behind it.
// lib's put() keeps the one that fits the scene's light (L.light) and the figure's flip; L.front() and L.back() choose by hand./** An arm that reads from far: the same sleeve with a hand k times larger; `open` adds one spread finger. */
const reach = (pts, sleeve, cuff, w = 2.8, k = 1.3, open = 1) => { const [, , x1, y1, x2, y2] = pts, ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  return arm(pts, sleeve, cuff, w, 1) + at(`translate(${x2} ${y2}) scale(${k}) translate(${-x2} ${-y2})`, hand(x2, y2, ang) + (open ? p(leaves([[x2, y2, ang + 20, 3.1, .6]]), 'skin') : '')) }
/** A head moved to x y, turned by rot and k times its size. */
const big = ([x = 3.6, y = -43.6, rot = 0, k = 1.12], h) => at(`translate(${num(x - 3.6)} ${num(y + 43.6)}) rotate(${rot} 3.6 -43.6) translate(3.6 -43.6) scale(${k}) translate(-3.6 43.6)`, h)

const lit = (front, back) => `<!F>${front}<!/><!B>${back}<!/>`
// Cloth: one angular shadow plane away from the light (in the robe's shade tone), a few big fold wedges, one thin lit rim.
const fab = (folds, rim) => p(folds, 'shadow', op(.22)) + p(rim, 'rb_cream', op(.45))
const ROBE_P = 'M-7-1.5C-6.5-12-5.5-24-4-33C-3-37 0-38.6 2.6-38.2C5.6-37.8 7-35 7.2-31C7.6-22 10-12 12.5-3C9-1.5 6-1.2 3.5-2.6C0-.6-4-.5-7-1.5Z'
const ROBE_S = 'M-6 0C-6.4-12-5.6-24-4-33C-3-37 0-38.6 2.6-38.2C5.6-37.8 7-35 7.2-31C7.6-22 8.4-10 8 0C4 1-2 1-6 0Z'
// index 0 walking, 1 standing
const PLANE = { F: ['M-7-1.5C-6.5-12-5.5-24-4-33C-3-37 0-38.6 1.4-38.4L-.8-30L1.4-21.6L-1.2-11L1.8-2.2C-1-.7-4.4-.7-7-1.5Z', 'M-6 0C-6.4-12-5.6-24-4-33C-3-37 0-38.6 1.4-38.4L-.8-30L1.4-21.6L-1-11L.6 .7C-2 .7-4.2 .5-6 0Z'],
  B: ['M2.6-38.2C5.6-37.8 7-35 7.2-31C7.6-22 10-12 12.5-3C9-1.5 6-1.2 3.5-2.6L5.8-11L3.4-21.6L5.6-30Z', 'M2.6-38.2C5.6-37.8 7-35 7.2-31C7.6-22 8.4-10 8 0C6 .5 4.4 .7 2.8 .7L4.6-11L2.8-21.6L5-30Z'] }
const FOLD = { F: ['M2.8-21.4L5.6-3.2L2.6-2.6ZM5.6-21L10.2-4L7.6-3ZM3.2-37L4.6-25.2L2.4-25.2Z', 'M2.4-21.4L4.2-.4L1.4-.5ZM5.2-21L7.2-.3L5.2-.4ZM3.2-37L4.6-25.2L2.4-25.2Z'],
  B: ['M-2.4-21.4L-1.6-1.2L-4.8-1.5ZM.6-21.6L2.4-2.2L-.2-1.6ZM-1.6-37L-.6-25.2L-2.8-25.4Z', 'M-2.4-21.4L-1.4-.3L-4.2-.4ZM.6-21.6L2-.4L-.2-.4ZM-1.6-37L-.6-25.2L-2.8-25.4Z'] }
const RIM = { F: ['M7.2-31C7.6-22 10-12 12.5-3L11.4-2.6C9-12 6.8-22 6.4-31Z', 'M7.2-31C7.6-22 8.4-10 8 0L7 .1C7.4-10 6.8-22 6.4-31Z'],
  B: ['M-7-1.5C-6.5-12-5.5-24-4-33L-3.1-32.8C-4.6-24-5.6-12-6-1.4Z', 'M-6 0C-6.4-12-5.6-24-4-33L-3.1-32.8C-4.7-24-5.5-12-5.1 .1Z'] }
const FEET_P = p('M-6.4-1.8L-8.6 1.2L-4.8 2.2L-3.4-1.6Z', 'skin_sh') + s('M-7.6-.2L-4.6 .6', 'sandal', .6) + p('M8.6-3L9.6 .6L15 .9L14.2-.7L11.4-2.8Z', 'skin') + s('M9.4 .9H15M11-2.4L11.6 .6M13-1.6L13.4 .6', 'sandal', .6)
const FEET_S = p('M4.6-.8L5.2 1L10.6 1.2L9.8-.5Z', 'skin') + s('M5 1.2H10.6M7-.6L7.4 1M8.6-.5L8.8 1', 'sandal', .6)
/** A long robe with its folds, sash and hem; `stand` for feet together, otherwise mid-stride. `mantle`: a cloak (robe name) down the back. `coarse`: wool. `hem`: the token of a woven border. */
const dress = (c0, c1, { stand, sash = 'rb_cream', trim = c1, mantle, coarse, hem } = {}, k = stand ? 1 : 0) =>
  (stand ? FEET_S + p(ROBE_S, c0) : FEET_P + p(ROBE_P, c0)) + lit(p(PLANE.F[k], c1), p(PLANE.B[k], c1)) +
  (stand ? s('M-6-1C-2 .1 4 .1 8-1', trim, 1) : s('M-6.9-2.5C-4-1.5 0-1.6 3.5-3.6C6-2.3 9-2.5 12.2-4', trim, 1)) +
  (sash ? p('M-5.3-24.8C-1-23.6 3-23.4 7.4-24.4L7.6-22.4C3-21.4-1-21.6-5.5-22.8Z', sash) + p('M-.8-22L.9-21.9L.5-14.6L-1.3-14.8Z', sash) : '') +
  s('M.8-37.9L3.3-35.3L5.7-37.5', trim, .7) +
  (mantle ? p('M-4.6-31.5C-3.6-36.6-.4-38.8 2-38.3C1-33 .2-27-.4-21C-1.2-14-3.4-9-7.6-6.6C-7.2-15-6.2-24-4.6-31.5Z', robes[mantle][0]) + p('M-3.4-30L-2.4-30L-5.4-9.4L-6.8-9Z', robes[mantle][1]) + p('M2-38.3C4.4-38.3 6.4-36.8 7-34.2L4.2-32.8C3.6-34.8 2.8-36.8 2-38.3Z', robes[mantle][0]) : '') +
  lit(fab(FOLD.F[k], RIM.F[k]), fab(FOLD.B[k], RIM.B[k])) +
  (coarse ? s('M-3-30L-2.6-28.4M4.6-28L5-26.4M-4-17L-3.6-15.4M6-15L6.4-13.4M-3.6-9L-3.2-7.4M7-8L7.4-6.4M-1-12L-.6-10.4M3-6L3.4-4.4M-2-34L-1.6-32.4', 'shadow', .5, op(.3)) : '') +
  (hem ? (stand ? s('M-6.1-3.6C-2-2.5 4-2.5 8.1-3.6', hem, .7) : s('M-6.7-5.4C-4-4.4 0-4.5 3.5-6.5C6-5.2 9-5.4 11.8-6.9', hem, .7)) : '')
/** A walker in profile, facing right. arm: 'talk' | 'staff' | 'down' | 'jar' | 'cast'; back: head turned to look behind; stand: feet together. */
const walker = (robe, { arm: a = 'down', cloth = 'rb_cream', back, stand, cover, beard, band, mantle, sash, hair, hem, arms, hd } = {}) => {
  const [c0, c1] = robes[robe]
  return dress(c0, c1, { stand, mantle, sash: sash === undefined ? (robe === 'cream' ? 'rb_brown' : 'rb_cream') : sash, coarse: robe === 'brown' || mantle === 'brown', hem }) + (hd ? big(hd, head({ cover, cloth, back, beard, band, hair })) : head({ cover, cloth, back, beard, band, hair })) +
    (arms ? arms.map(([pts, open]) => reach(pts, c0, c1, 2.8, 1.3, open)).join('') : a === 'talk' ? arm([2.4, -33, 7, -25.6, 12, -30.4], c0, c1)
      : a === 'staff' ? s('M14 2L15.4-46', 'sandal', 1.1) + arm([2.4, -33, 7, -26, 14, -27.4], c0, c1, 2.8, 1) + p('M13.4-28.8L16-28.6L16.2-26.2L13.6-26Z', 'skin')
      : a === 'cast' ? s('M3-36L-2-22', 'rb_brown_sh', 1) + p('M-5-24C-2-20.6 3-20 7-22L6.4-14.6C3-12.6-2-13.4-5-16.6Z', 'rb_brown') + s('M-4.4-20.6C-1.6-18.4 3-18 6.6-19.6', 'rb_brown_sh', .6) + arm([2.4, -33, 10, -30.6, 17, -35], c0, c1)
      : a === 'jar' ? arm([2.4, -33, 6.6, -26, 9.4, -27.6], c0, c1, 2.8, 1) + p('M8.6-25C7.4-26.8 7.6-29.6 9-31L8.8-32.6H11.6L11.4-31C12.8-29.6 13-26.8 11.8-25Z', 'clay') + s('M8.2-28.2H12.4', 'gold', .6) + hand(8.6, -26.6, -20)
      : arm([2, -33, 1.4, -24, 3.4, -17], c0, c1))
}
// ---- Jesus ----
// The same clothes in every scene: cream tunic, rust mantle over the left shoulder with a thin gold border.
const J_BODY = FEET_P + p(ROBE_P, 'j_tunic') + lit(p(PLANE.F[0], 'j_tunic_sh'), p('M12.5-3C9-1.5 6-1.2 3.5-2.6L5.4-8L4.2-12.6L11.5-9C11.9-7 12.2-5 12.5-3Z', 'j_tunic_sh')) + s('M-6.9-2.5C-4-1.5 0-1.6 3.5-3.6C6-2.3 9-2.5 12.2-4', 'j_tunic_sh', 1) +
  p('M-4.2-32C-3-37 0-38.6 2.6-38.2L9-22C10-17 11-13 11.6-9L-6-18C-5.6-23-5-28-4.2-32Z', 'j_mantle') +
  lit(p('M-6-18L-1.4-15.6C-2.4-10-3-6-3.2-2L-7-1.5C-6.8-7-6.4-13-6-18Z', 'j_mantle_sh') + fab('M-1.8-35L8.8-13.4L4.8-15.4ZM-4.2-28L2.6-16.6L-1-18.4ZM3.4-12.4L5.6-3.3L2.6-2.7ZM7.4-11L10.6-4.4L8.2-3.5Z', 'M2.6-38.2L9-22C10-17 11-13 11.6-9L10.6-9.4C10-13 9-17 8-21.6L1.6-37.6Z'),
    p('M-6-18L-1.4-15.6C-2.4-10-3-6-3.2-2L-7-1.5C-6.8-7-6.4-13-6-18Z', 'j_mantle') + p('M2.6-38.2L9-22C10-17 11-13 11.6-9L6.5-11.6L7-20L3.6-29L4.4-34Z', 'j_mantle_sh') + fab('M-1.8-35L4-23L.4-25ZM-4.2-28L1-19L-2.4-20.4ZM-2.6-15.4L-2-1.8L-5.2-1.6Z', 'M-7-1.5C-6.8-7-6.4-13-6-18C-5.6-23-5-28-4.2-32L-3.3-31.8C-4.1-28-4.7-23-5.1-18C-5.5-13-5.9-7-6.1-1.4Z')) +
  s('M-5.8-18.2L11.4-9.4', 'j_tunic_sh', .7) + s('M-5.6-19.6L11.2-10.9', 'gold', .5) + s('M4.6-37.6L6.6-35.4', 'j_tunic_sh', .7)
/** Jesus walking in profile, facing right, the forward hand open in speech. */
const jesus = (pts) => J_BODY + (pts ? big([], head({ cover: 'jesus' })) + reach(pts, 'j_tunic', 'j_tunic_sh') : head({ cover: 'jesus' }) + arm([2.4, -33, 7.4, -25.4, 13, -30.4], 'j_tunic', 'j_tunic_sh'))
/** Jesus as the shepherd, walking right, the lost sheep across his shoulders with its legs held in both hands. */
const shepherd = () =>
  J_BODY + s('M-6.5-37.5L-7.6-30.6M-5-37L-6-30.4', 'sheep_face', 1.1) + arm([-1.5, -33.5, -4.4, -27.6, -6.4, -31], 'j_mantle_sh', 'j_mantle', 2.6) +
  p('M-8-37C-9.5-41-7-45-3-45.5C0-47.5 5-47.5 8-45C10.5-44.5 11.5-42 10.5-40C9.5-38 7-37.5 5-38L-4-36C-6-35.5-7.6-36-8-37Z', 'wool') + p('M-8-37C-4-36.5 2-37.5 6-39.5L5-38L-4-36C-6-35.5-7.6-36-8-37Z', 'wool_sh') +
  p('M9.4-44.2C11-46 14.4-45.8 16-43.4C16.6-42 16-40.6 14.4-40.6C12.6-40.8 10.6-41.8 9.4-43Z', 'sheep_face') + p(leaves([[10.6, -45, 230, 3, .9]]), 'sheep_face') +
  head({ cover: 'jesus' }) + s('M8.6-38.5L9-31.5M7-38L7.8-31.5', 'sheep_face', 1.1) + arm([2.4, -33, 5.2, -26.5, 8.4, -30.6], 'j_tunic', 'j_tunic_sh')
/** Jesus kneeling in prayer, facing right, head lifted, hands joined in front; about 42 tall. */
const jesusKneel = (pts) =>
  p('M-12 0C-11-6-9-10-5-13C-5-19-4.4-25-3-29C-2-32.6 1-34 3.6-33.6C6.4-33.2 7.6-30.6 7.4-27C7.2-20 8-12 9.6-6C10.4-3 10.6-1 10.4 0C3 1.2-5 1.2-12 0Z', 'j_tunic') +
  lit(p('M-12 0C-11-6-9-10-5-13C-5-19-4.4-25-3-29C-2-32.6 1-34 2.4-33.8L.6-24L2.2-14L.4-7L1.6 .9C-3 .9-8 .6-12 0Z', 'j_tunic_sh'), p('M10.4 0C10.6-1 10.4-3 9.6-6L8.8-9.4L4.4-11.6L5.6-6L3.8 .9C6 .8 8.4 .5 10.4 0Z', 'j_tunic_sh')) +
  p('M-3-29C-2-32.6 1-34 3.6-33.6L8-19C8.4-15 8.8-11 9.6-7L-5.2-14C-5-19-4.4-25-3-29Z', 'j_mantle') +
  lit(p('M-5.2-14L-.6-11.8C-3-7-6-3-9.4 .3L-12 0C-11-6-9-10-5.2-14Z', 'j_mantle_sh') + fab('M-.4-31L7.8-12.4L4-14ZM-2.8-25L3.2-14.6L0-16ZM4.8-9L6-.6L3.4-.5Z', 'M7.4-27C7.2-20 8-12 9.6-6L8.8-5.6C7.2-12 6.4-20 6.6-27Z'),
    p('M-5.2-14L-.6-11.8C-3-7-6-3-9.4 .3L-12 0C-11-6-9-10-5.2-14Z', 'j_mantle') + p('M3.6-33.6L8-19C8.4-15 8.8-11 9.6-7L5-9.2L5.8-17L2.8-25L3.8-30Z', 'j_mantle_sh') + fab('M-.4-31L4-21L.6-22.6ZM-6-10L-8 .2L-10.6 0Z', 'M-12 0C-11-6-9-10-5-13L-4.2-12.4C-8-9.6-10-6-11.1 .1Z')) +
  s('M-5-15.2L9.4-8.4', 'gold', .5) +
  headAt(4.6, -38.8, { cover: 'jesus' }, pts ? -6 : -14) + (pts ? reach(pts, 'j_tunic', 'j_tunic_sh') : arm([3, -29, 8.4, -22.6, 13, -26.4], 'j_tunic', 'j_tunic_sh') + hand(13.4, -27.4, -70))
/** Mary kneeling, facing right; pose 'accept' brings her hand to her breast, otherwise her hands reach out. About 32 tall. */
const maryKneel = (pose) =>
  p('M-10 0C-10-8-7-18-3-25C-1.5-29.5 1-31.6 4-31.4C7-31.2 8.6-28.6 8-25.6C7.4-22 6-20 6.6-16C7.4-11 10-5 11 0C4 1.2-4 1.2-10 0Z', 'rb_mary') +
  lit(p('M-10 0C-10-8-7-18-3-25C-1.5-29.5 1-31.6 2.6-31.5L-.6-22L.4-12L-2 .8C-5 .8-8 .5-10 0Z', 'rb_mary_sh'), '') +
  p('M5.4-22C6.6-16 9-8 11 0L5.6 .8C4.4-6 4-14 4.4-21.4Z', 'mary_dress') +
  lit(fab('M-.4-22L-2.4-1.8L-5.8-2.2ZM2.6-19L3.6-.6L.4-.5ZM6.6-15L9.2-1.2L7-1Z', 'M8-25.6C7.4-22 6-20 6.6-16C7.4-11 10-5 11 0L10 .2C9-5 6.6-11 5.8-16C5.2-20 6.6-22 7.2-25.4Z'),
    p('M4-31.4C7-31.2 8.6-28.6 8-25.6C7.4-22 6-20 6.6-16C7.4-11 10-5 11 0L7.6 .5L5.8-10L4-20L5-27Z', 'rb_mary_sh') + fab('M-3-20L-4-1.6L-7-1.8ZM0-18L1-.5L-1.8-.6Z', 'M-10 0C-10-8-7-18-3-25L-2.2-24.6C-6-18-9-8-9 .2Z')) +
  s('M-9.6-2.9C-4-1.8 4-1.7 10.5-2.9', 'gold', .5) + s('M-9.8-.6C-4 .5 4 .6 10.8-.6', 'rb_cream', .9) +
  headAt(5.4, -27.4, { cover: 'veil', cloth: 'rb_mary' }, 8) +
  (pose === 'heart' ? reach([2.8, -21, 8, -14.6, 12.4, -13.4], 'rb_mary_sh', 'rb_mary', 2.6, 1.3) + reach([3.6, -21.6, 7.6, -15.4, 5.8, -20.4], 'rb_mary', 'rb_mary_sh', 2.6, 1.3, 0) : pose === 'accept' ? arm([3.6, -21.6, 6.2, -14.8, 8, -19], 'rb_mary', 'rb_mary_sh', 2.6) : arm([3.6, -21.6, 8, -15.6, 12.6, -17.8], 'rb_mary', 'rb_mary_sh', 2.6))
/** Someone asleep, lying on one side with the head pillowed on an arm; head to the left, about 30 long. */
const sleeper = (robe, hair = 'hair_dark', beard) => { const [c0, c1] = robes[robe]
  return p('M-12 0C-12-4-10-7.4-6-8.4C-1-9.6 4-9 8-6.6C11-8.6 14-7.6 15-4.6C15.6-2.6 16.4-1 17.4 0Z', c0) + p('M-12 0C-12-4-10-7.4-6-8.4C-4-6-3-3-3 0Z', c1) + fab('M2-8.4L3.4-.2L.8-.2ZM8-6.6L9.2-.2L7-.2Z', 'M-6-8.4C-1-9.6 4-9 8-6.6L7.6-5.8C4-8-1-8.6-5.8-7.6Z') + s('M-12 .1H17.4', c1, .8) +
    at('translate(-7.8 -4.4) rotate(-80) scale(.92) translate(-3.6 40)', head({ cover: 'hair', hair, beard })) + arm([-6, -7, -2.4, -2.6, -10.6, -1.6], c0, c1, 2.4) }
/** Head and shoulders of someone seated (in a boat, on a camel), facing right; base at 0 0. arm: 'up' | 'grip' | none. */
const bust = (robe, cloth = 'rb_cream', { arm: a, beard, cover, hair, band } = {}) => { const [c0, c1] = robes[robe]
  return p('M-5.5 0C-5.5-5-4-7.6-1.6-7.6L2.6-7.4C4.6-7 5.5-4.6 5.5 0Z', c0) + lit(p('M-5.5 0C-5.5-5-4-7.6-1.6-7.6L-2.8-4L-2 0Z', c1) + p('M2.6-7.4C4.6-7 5.5-4.6 5.5 0L4.7 0C4.7-4 4-6.2 2.4-6.6Z', 'rb_cream', op(.45)), p('M5.5 0C5.5-4.6 4.6-7 2.6-7.4L1.4-7.5L2.8-4L2 0Z', c1) + p('M-5.5 0C-5.5-5-4-7.6-1.6-7.6L-1.8-6.8C-3.6-6.8-4.7-4.6-4.7 0Z', 'rb_cream', op(.45))) + headAt(.4, -13.2, { cloth, beard, cover, hair, band }) +
    (a === 'up' ? arm([1.6, -6, 5.6, -9.6, 6.6, -16], c0, c1, 2.4) : a === 'grip' ? arm([1.6, -6, 4.6, -2.6, 8.6, -3], c0, c1, 2.4) : '') }
// ---- angels ----
T('an_robe', '#fffaf0', '#f3e8cf'); T('an_robe_sh', '#e6d0a8', '#c9b48c'); T('an_wing', '#f3ae3e', '#d8963a'); T('an_wing2', '#ffdf9c', '#f2c877'); T('an_wing_sh', '#d98a2c', '#b0702a')
/** The angel's raised far wing (draw it first and let it move), shoulder at 0 -35. */
const angelWing = () =>
  p('M0-35C-5-52-12-74-22-96C-22-82-20-72-17-63C-21-68-25-74-28-82C-27-70-24-60-19-51C-23-54-27-58-30-64C-28-53-23-45-17-40C-20-40-24-41.6-27-44C-23-37-16-32-9-31C-5-31-2-33 0-35Z', 'an_wing') +
  p('M0-35C-4-48-9-62-16-76C-16-64-13-52-8-42C-6-39-3-36.6 0-35Z', 'an_wing2') +
  s('M-9.4-45.6C-12-52-15-59-17.4-66M-12-42.4C-15-47-18.6-52-22-56.4M-13-38.6C-16.4-40.6-20-42-23-43', 'an_wing_sh', .7) + s('M-3.2-41C-5.6-48-8.6-56-12.4-64', 'an_wing', .6)
/** The angel, facing right, a hand raised in greeting; about 48 tall before scaling (scale it up: angels are tall). */
const angel = (pts) =>
  p('M-1-36C-9-41-17-35-18-25C-19-13-18-4-15 4C-12-5-9-14-3-21Z', 'an_wing_sh') + p('M-1-36C-7-38-12-34-13-27C-13-21-12-16-10-12C-8-18-5-23-2-27Z', 'an_wing') +
  s('M-12.4-27C-11-23-9-19.6-6.6-17M-16-22C-15.6-16-14.6-10-13.4-5.6M-14.4-27C-13.4-21-11.6-15.6-9.6-11.6', 'an_wing2', .7) +
  dress('an_robe', 'an_robe_sh', { stand: 1, sash: 'an_wing', trim: 'an_wing' }) + p('M3-23L5.2-22.6C5.6-16 6.4-9 7-2L4.6-2C4.2-9 3.6-16 3-23Z', 'an_wing') +
  head({ cover: 'long', hair: 'hair_brown' }) + (pts ? reach(pts, 'an_robe', 'an_wing') : arm([2.4, -33, 8.4, -28.4, 11.4, -36], 'an_robe', 'an_wing'))
// ---- animals ----
T('wool', '#fff6e2', '#cfc3a8'); T('wool_sh', '#dcc9a2', '#948a74'); T('sheep_face', '#4a3426', '#241a14')
const SHEEP_HEAD = p('M7-11C8.5-12.8 11.4-12.6 12.8-10.4C13.4-9.2 12.8-7.8 11.4-7.8C9.6-7.8 8-8.6 7-10Z', 'sheep_face') + p(leaves([[8, -11.6, 215, 3, .9]]), 'sheep_face')
/** A sheep facing right, about 20 long; `graze` lowers the head to the grass. */
const sheep = (graze) =>
  s('M-5.5-3V0M-3-2.8V0M3.5-2.8V0M5.8-3V0', 'sheep_face', 1.1) +
  p('M-8-4C-9.5-8-7-11.5-3-11.5C-1-12.6 2-12.6 4-11.5C7-11.5 8.5-9 8-6.5C8.5-4 6.5-2.6 4-3C1-2-3-2-5.5-3C-7-2.8-8-3.2-8-4Z', 'wool') +
  p('M-8-4C-4-3.5 4-3.8 8-6.5C8.5-4 6.5-2.6 4-3C1-2-3-2-5.5-3C-7-2.8-8-3.2-8-4Z', 'wool_sh') + p('M-8.4-5.4C-9.6-5.6-10-4.4-9.4-3.4L-8-4Z', 'wool') +
  (graze ? at('rotate(62 7 -8)', SHEEP_HEAD) : SHEEP_HEAD)
T('camel', '#c79a62', '#8f6e46'); T('camel_sh', '#9c7446', '#5e4830')
/** A dromedary walking right with a robed rider who holds the rein and carries a gift; about 50 tall with the rider. */
const camel = (robe, cloth, rug, o = {}) => { const [c0, c1] = robes[robe]
  return s('M-9-17L-11-8L-9.5 0M10-17L8-8L9 0', 'camel_sh', 1.7) + s('M-12.5-21C-14.5-19-15-16-14.5-12', 'camel_sh', 1.2) +
    p('M-13-18C-14-23-11-26-7-26.6C-5-33 2-35.6 5-27.6C9.5-27.4 13.5-25 14.5-21C15.5-17 12-14 8-14C2-13-7-13-13-18Z', 'camel') + p('M-13-18C-7-14.6 2-14.6 8-15.6C11-16 13.6-17.6 14.6-20C15.2-17 12-14 8-14C2-13-7-13-13-18Z', 'camel_sh') +
    s('M12.5-21C17.5-22 18.5-28 19.5-35', 'camel', 3.4) + p('M17.6-37.6C19-39.4 22-39 25.4-36.6C26.4-35.8 26-34.2 24.4-34.2C22.4-34.2 20.4-33.8 18.6-34.6Z', 'camel') + p('M18-38L17-40.8L19.6-39Z', 'camel_sh') +
    s('M22.6-38.4L22-34.4M24.6-35.2C19-31 12-31.6 6.6-35.6', rug, .7) +
    s('M-6-16L-4.5-8L-6.5 0M6-16L7.5-8L5.5 0', 'camel', 1.7) +
    p('M-8-27.6C-5-33.6 2-35 6-28L8-18.6C2-16.6-4.6-16.6-9.4-18.6Z', rug) + s('M-9.2-19C-4.6-17.2 2-17.2 7.8-19', 'gold', 1) + s('M-7-17.6V-15.4M-3-16.8V-14.6M1-16.8V-14.6M5-17.4V-15.2', 'gold', .7) +
    p('M-4.6-32C-5.6-27-5.4-22-3.4-18.4L3.6-18.4C5.4-22 5.6-27 4.8-32Z', c0) + lit(p('M-4.6-32C-5.6-27-5.4-22-3.4-18.4L-.8-18.4L-1.8-25L-1-32Z', c1) + p('M1.6-31L2.8-19L.8-19Z', 'shadow', op(.22)), p('M4.8-32C5.6-27 5.4-22 3.6-18.4L1-18.4L2-25L1.2-32Z', c1) + p('M-1.6-31L-.8-19L-2.8-19Z', 'shadow', op(.22))) + p('M-.6-18.6L.2-16.4L4.4-16.2L3.6-18.4Z', 'sandal') +
    at('translate(.4 -31.6)', bust(robe, cloth, o) + arm([1.6, -6.4, 5, -3.4, 7.4, -4.6], c0, c1, 2.4) + p('M6.6-8.6H10V-5.4H6.6Z', 'gold') + p('M6.2-9.6H10.4V-8.4H6.2ZM7.8-10.6H8.8V-9.6H7.8Z', o.gift || 'clay') +
      p('M-2.6-17.2L-2.2-19.8L-.6-18.2L.6-20.2L1.8-18.2L3.4-19.8L3.6-17Z', 'gold')) }
// ---- plants, wheat, shadows ----
/** A wheat ear as path data: base at x y, pointing `ang` degrees off vertical, `len` long. */
const ear = (x, y, ang, len = 15, w = 2.6) => {
  const k = (ang * Math.PI) / 180, ux = Math.sin(k), uy = -Math.cos(k), nx = Math.cos(k), ny = Math.sin(k), n = 4, R = [], Lf = []
  const P = (t, d) => `${num(x + ux * len * t + nx * d)} ${num(y + uy * len * t + ny * d)}`
  for (let i = 0; i < n; i++) { const a = (i + .15) / n, b = (i + .85) / n, wa = w * (1 - .45 * a); R.push(P(a, wa), P(b, wa * .4)); Lf.unshift(P(b, -wa * .4), P(a, -wa)) }
  return `M${P(0, 0)}L${R.join('L')}L${P(1.45, 0)}L${Lf.join('L')}Z`
}
/** Ruth stooping to glean, facing right: one hand reaches for an ear, the other arm holds what she has gathered. About 31 tall as she bends. */
const ruth = (earTok) =>
  e(-3.5, .3, 2.3, 1, 'sandal') + p('M4.6-.8L5.2 1L10.6 1.2L9.8-.5Z', 'skin') + s('M5 1.2H10.6M7-.6L7.4 1', 'sandal', .6) +
  p('M-7 0C-8-8-8-16-6-22C-4-28 2-31 8-30.5C12-30 15-28 16-25C13-23 10-21.5 7-20C6-14 7-6 8.5 0C3 1.2-3 1.2-7 0Z', 'rb_blue') +
  p('M-7 0C-8-8-8-16-6-22C-4-28 2-31 8-30.5C4-27 0-22-1-16C-2-10-1.5-4-1 .8C-3 .8-5 .5-7 0Z', 'rb_blue_sh') +
  fab('M3.4-18L4.6-.8L1.8-.7ZM6.2-14L7.8-.9L5.8-.8Z', 'M-6-22C-4-28 2-31 8-30.5L8-29.6C2.4-30-3.2-27.4-5.2-21.8Z') + s('M-6.8-.8C-3 .3 3 .4 8.3-.8', 'rb_cream', .9) + s('M-7.2-3.2C-3-2 3-2 8-3.2', 'gold', .5) + p('M-4.6-21.6C-1-18.6 3-17.6 7.2-19L7-17C3-15.6-1.6-16.6-5.6-19.6Z', 'rb_cream') +
  p('M2-17.6L3.4-18.8L-5-25.6L-6.6-24.2Z', earTok) + p(ear(-5.6, -24.6, -52, 10, 2.3) + ear(-5.2, -25.4, -34, 10, 2.3) + ear(-6.2, -24, -70, 9, 2.3), earTok) +
  arm([9, -27, 4, -20.6, -1.6, -17.4], 'rb_blue', 'rb_blue_sh', 2.6) +
  headAt(17.6, -23.4, { cover: 'veil', cloth: 'rb_cream' }, 58) +
  arm([12, -25.5, 15.5, -17, 18.4, -10], 'rb_blue_sh', 'rb_blue', 2.6) + p(ear(19.4, -7.4, 24, 9, 2.2), earTok)
const ROBE_B = 'M-8 0C-8.6-14-7.6-26-6.6-33C-6-36.6-3-38 0-38C3-38 6-36.6 6.6-33C7.6-26 9.2-14 8.6 0C5 1.4-4 1.4-8 0Z'
/** Someone seen from behind, walking away. veil: a woman's long veil; staff: a staff in the right hand; plain: no small detail (for distant figures). */
const backFig = (robe, { cloth = 'rb_cream', veil, staff, plain, up } = {}) => { const [c0, c1] = robes[robe]
  return e(-3.4, .2, 2.2, 1, 'skin_sh') + e(4, -.3, 2.2, 1, 'skin_sh') + p(ROBE_B, c0) + lit(p('M-8 0C-8.6-14-7.6-26-6.6-33C-6-36.6-3-38-.4-38L-2.6-28L-.6-18L-3-8L-2 1C-4.4 .9-6.4 .6-8 0Z', c1), p('M8.6 0C9.2-14 7.6-26 6.6-33C6-36.6 3-38 .4-38L2.6-28L.6-18L3-8L2 1.1C4.4 1 6.8 .7 8.6 0Z', c1)) +
    (plain ? '' : lit(fab('M2-22L3.4-1L.6-.9ZM5-22L6.8-1.2L4.6-1Z', 'M6.6-33C7.6-26 9.2-14 8.6 0L7.7 .2C8.3-14 6.8-26 5.8-33Z'), fab('M-2-22L-.6-.9L-3.4-1ZM-5-22L-4.6-1L-6.8-1.2Z', 'M-6.6-33C-7.6-26-8.6-14-8 0L-7.1 .2C-7.7-14-6.8-26-5.8-33Z')) + s('M-7.8-.8C-4 .5 5 .5 8.4-.8', c1, 1) + p('M-7.4-24.6C-2-23.2 3-23.2 7.8-24.6L8-22.6C3-21.2-2-21.2-7.6-22.6Z', 'rb_cream')) +
    (staff ? s('M11 1L12.4-46', 'sandal', 1.1) + arm([6, -33.5, 9.6, -26.6, 11.6, -24], c0, c1, 2.8, 1) : arm([6, -33.5, 9, -25, 8.4, -18], c0, c1)) + (up ? reach([-6.2, -33, -11, -38, -13, -46], c1, c0) : arm([-6.2, -33, -9, -24, -8.2, -17], c1, c0)) +
    e(0, -43.2, 3.7, 4.2, cloth) + (veil ? p('M-3.7-43.6C-4.4-37-6.6-30-8.6-23C-3-21 3-21 8.6-23C6.6-30 4.4-37 3.7-43.6Z', cloth) + p('M-3.7-43.6C-4.4-37-6.6-30-8.6-23C-5.6-22-2.6-21.6 0-21.6C-.6-29-1-36-1.4-43Z', cloth + '_sh')
      : p('M-3.7-43.6C-4.2-39.6-5.6-36.6-7-33.6C-2.4-32 2.4-32 7-33.6C5.6-36.6 4.2-39.6 3.7-43.6Z', cloth) + p('M-3.7-43.6C-4.2-39.6-5.6-36.6-7-33.6C-4.6-32.8-2.2-32.4 0-32.4C-.4-36-.8-40-1.2-43.4Z', cloth + '_sh') + s('M-3.5-45C-1-44 1-44 3.5-45', 'sandal', .9)) }
/** A cast shadow falling from the feet toward (dx, dy). */
const cast = (dx, dy, w = 8, o = .28) => p(`M${-w} 0C${-w} 2 ${w} 2 ${w} 0L${dx + w * .7} ${dy}C${dx} ${dy + 2} ${dx - w} ${dy + 1} ${dx - w * .8} ${dy - 1}Z`, 'shadow', op(o))
/** A round olive-like tree, trunk base at 0 0, about 20 tall. */
const tree = (leaf, leaf2, trunk) => p('M-1.2 0C-1-4-2.4-6-3-8.6L3-8.6C2.2-6 1.2-4 1.4 0Z', trunk) + e(0, -13, 8.6, 6.6, leaf) + e(-4.6, -9.6, 4.6, 3.4, leaf) + e(2.6, -15.4, 5, 3.4, leaf2) + e(-3.4, -16, 3, 2, leaf2)
const cypress = (leaf, leaf2) => p('M0 0C-4.6-10-3.6-30 0-42C3.6-30 4.6-10 0 0Z', leaf) + p('M0 0C2.4-8 2.6-28 0-42C3.6-30 4.6-10 0 0Z', leaf2)

// ---- seated figures ----
/** Someone sitting on the ground or a rock, facing right; seat at 0 0, about 31 tall. Robe tokens c0 (lit) and c1 (shade). arm: 'teach' | 'up' | 'rest' | 'lap'. `over` is drawn over the robe, under the head and arm (a mantle). */
const sit = (c0, c1, headOpts, a = 'rest', { sash = 'rb_cream', over = '', hk = 1 } = {}) =>
  p('M13.4-1.4L13.8 .7L19 .9L18.2-.8Z', 'skin') + s('M13.6 .9H19M15.4-.9L15.8 .8M16.8-.8L17 .8', 'sandal', .6) +
  p('M-7 0C-7-6-5.6-11-4-15C-3-19 0-20.6 2.6-20.2C5.6-19.8 7-17 7.2-13.4L7.4-10.6C10-11.4 13-11 14.4-9C15.6-6.4 15.8-3 15.6-.6C8 1 0 1-7 0Z', c0) +
  lit(p('M-7 0C-7-6-5.6-11-4-15C-3-19 0-20.6 1.4-20.4L-.4-13L1.4-7L1 .7C-2 .7-5 .5-7 0Z', c1) + fab('M7.6-10.4L9-1L6.4-.8ZM11.6-9.6L13.6-1L11.4-.8ZM3-19L4.2-9L2.2-9Z', 'M7.4-10.6C10-11.4 13-11 14.4-9C15.6-6.4 15.8-3 15.6-.6L14.8-.5C15-3 14.8-6 13.8-8.4C12.6-10.2 10-10.4 7.6-9.8Z'),
    p('M7.4-10.6C10-11.4 13-11 14.4-9C15.6-6.4 15.8-3 15.6-.6C12 .2 9 .6 6 .7L7.4-5L5.6-10L6.6-17C7-15 7.2-14 7.2-13.4Z', c1) + fab('M-1-19L0-8L-2.4-8.4ZM2-8L3-.4L.4-.5Z', 'M-7 0C-7-6-5.6-11-4-15L-3.2-14.6C-4.8-11-6.1-6-6.1 .1Z')) + s('M-6.8-.8C0 .4 8 .4 15.4-1', c1, 1) +
  (sash ? p('M-5-7.8C-1-6.6 3-6.4 7.4-7.4L7.5-5.6C3-4.6-1-4.8-5.4-6Z', sash) : '') + s('M.8-19.9L3.3-17.3L5.7-19.5', c1, .7) + over + big([3.6, -25.6, 0, hk], head(headOpts)) +
  (Array.isArray(a) ? reach(a, c0, c1) : a === 'teach' ? arm([2.4, -15, 7.4, -8, 12.6, -13.4], c0, c1) : a === 'up' ? arm([2.4, -15, 8.4, -18, 12, -26], c0, c1) : a === 'lap' ? arm([2.4, -15, 4.4, -8.6, 9, -7.4], c0, c1) : arm([2.4, -15, 6, -9.6, 11.6, -11], c0, c1))
/** Someone sitting on the ground seen from behind; about 33 tall. */
const sitBack = (robe, { cloth = 'rb_cream', veil } = {}) => { const [c0, c1] = robes[robe]
  return p('M-9 0C-9.6-8-8-16-6.6-19C-6-22.6-3-24 0-24C3-24 6-22.6 6.6-19C8-16 9.6-8 9 0C5 1.4-5 1.4-9 0Z', c0) + lit(p('M-9 0C-9.6-8-8-16-6.6-19C-6-22.6-3-24-.4-24L-2.4-16L-.8-8L-2 1C-5 .9-7.4 .6-9 0Z', c1) + fab('M2.4-16L4-1L1.2-.8ZM5.4-14L7.2-1.2L5-1Z', 'M6.6-19C8-16 9.6-8 9 0L8.1 .2C8.7-8 7.2-15.6 5.8-18.6Z'), p('M9 0C9.6-8 8-16 6.6-19C6-22.6 3-24 .4-24L2.4-16L.8-8L2 1C5 .9 7.4 .6 9 0Z', c1) + fab('M-2.4-16L-1.2-.8L-4-1ZM-5.4-14L-5-1L-7.2-1.2Z', 'M-6.6-19C-8-16-9.6-8-9 0L-8.1 .2C-8.7-8-7.2-15.6-5.8-18.6Z')) + s('M-8.8-.8C-4 .6 5 .6 9-.8', c1, .7) +
    at('translate(0 14)', e(0, -43.2, 3.7, 4.2, cloth) + (veil ? p('M-3.7-43.6C-4.4-37-6.6-30-8.6-23C-3-21 3-21 8.6-23C6.6-30 4.4-37 3.7-43.6Z', cloth) + p('M-3.7-43.6C-4.4-37-6.6-30-8.6-23C-5.6-22-2.6-21.6 0-21.6C-.6-29-1-36-1.4-43Z', cloth + '_sh')
      : p('M-3.7-43.6C-4.2-39.6-5.6-36.6-7-33.6C-2.4-32 2.4-32 7-33.6C5.6-36.6 4.2-39.6 3.7-43.6Z', cloth) + p('M-3.7-43.6C-4.2-39.6-5.6-36.6-7-33.6C-4.6-32.8-2.2-32.4 0-32.4C-.4-36-.8-40-1.2-43.4Z', cloth + '_sh') + s('M-3.5-45C-1-44 1-44 3.5-45', 'sandal', .9))) }
// ---- more animals ----
T('dog', '#9a6a3c', '#6a4a2c'); T('dog_sh', '#6e4826', '#46301c'); T('fish', '#e6efec', '#a9bcc0'); T('fish_sh', '#7f9ca8', '#566e7a')
T('deer', '#c98e52', '#8f663c'); T('deer_sh', '#9a6a3a', '#64482c'); T('lion', '#e0aa54', '#a07838'); T('lion_mane', '#a8662a', '#6e441e')
/** A dog trotting right, about 20 long, without its tail (see dogTail, pivot -7 -6.6). */
const dog = () => s('M-5.4-4L-7 0M4-3.6L2.6 0', 'dog_sh', 1.2) + p('M-7-7C-4-8.4 3-8.4 6-7.4C7.4-6 7-3.6 5.6-3.2C2-2.6-3-2.6-6-3.4C-7.6-4.4-7.8-6-7-7Z', 'dog') + s('M-3.6-3.6L-2.4 0M5.6-4L7.6-.2', 'dog', 1.2) +
  p('M5-7.6C6-10 8-11.6 10-11.4L13.6-9.6C14.2-9 14-8.2 13.2-8L10.6-7.6C9.4-6 7.4-5.6 6-6.4Z', 'dog') + p('M8.4-11.6L7.2-8.2L9.6-9.4Z', 'dog_sh') + c(13.6, -9.2, .5, 'sandal')
const dogTail = () => s('M-7-6.6C-9-8-10-10-9.6-12', 'dog', 1.2)
/** A fish about 24 long, centred on 0 0, head to the right. */
const fish = () => p('M-8 0L-14-4.6L-12.4 0L-14 4.6Z', 'fish_sh') + p(leaves([[-10, 0, 0, 21, 4.6]]), 'fish') + p('M-10 0C-4 3.4 5 3.4 11 0C5 1.2-4 1.2-10 0Z', 'fish_sh') + p('M-1-3.2L2-6L4-3Z', 'fish_sh') + c(7.6, -.8, .6, 'sandal') + s('M5-2.2C4.2-.8 4.2 .6 5 2', 'fish_sh', .5)
/** A bird in flight seen from the side, about 20 long, without its wings (see birdWing, pivot 0 0); `carry` puts a morsel in the beak. */
const bird = (tok, carry) => p('M-6 0L-11.6-2L-10.6 1.6Z', tok) + p(leaves([[-7, 0, 0, 14, 2.8]]), tok) + c(6.4, -.8, 2.1, tok) + p('M8-1.6L11.6-.6L8 .2Z', tok) + (carry ? e(12.4, -.4, 1.9, 1.3, carry) : '')
const birdWing = (tok) => p('M-2.6-.4C-4-6-2.4-11.6 2-15C3-10 2.6-5 2-.2Z', tok)
/** A deer standing, facing right, about 28 tall with its antlers. */
const deer = () => s('M-6.6-9L-7.4 0M5-8.6L4.2 0', 'deer_sh', 1.1) + p('M-9-13C-6-15.6 4-15.6 8-14C10-12 9.6-9 7.6-8C3-7-4-7-8-8.4C-10-9.6-10.2-11.6-9-13Z', 'deer') + p('M-8-8.4C-4-7 3-7 7.6-8C4-8.8-4-9-8-8.4Z', 'wool') +
  s('M-4.6-8.6L-3.8 0M6.8-9L7.8 0', 'deer', 1.1) + s('M6.6-12.6C8.6-15.6 9.4-18.6 9.6-21', 'deer', 3) + p('M8-23C9.4-24.8 11.6-24.4 13.6-22.6C14.4-22 14-21 13-21L9.4-20.4C8.4-21 7.8-22 8-23Z', 'deer') + p(leaves([[8.6, -23.6, 215, 3.2, .9]]), 'deer_sh') +
  s('M9.6-24.4L8.8-28M9.4-25.6L11.6-28M9.2-26.6L7.2-27.8', 'deer_sh', .6) + p('M-9.4-13L-10.8-12L-9.6-10.6Z', 'wool') + c(12, -22.8, .4, 'sandal')
/** A lion lying down at rest, facing right, about 30 long. */
const lion = () => s('M-12-2C-15.4-2-16.4-5.4-14.6-7.4', 'lion', 1.1) + c(-14.4, -7.8, 1.2, 'lion_mane') + p('M-12 0C-13-4-11-8-6-8.6C0-9.6 6-9 9-7L12-2L14 0Z', 'lion') + p('M-12 0C-12.6-2-12-4-10.6-5.6C-6-3-1-1.6 4 0Z', 'lion_mane', op(.35)) +
  p('M8-2.8H16.4C17.6-2.8 17.6-.2 16.4 0H8Z', 'lion') + s('M14.6-2V-.4M15.8-2V-.4', 'lion_mane', .4) + e(8.6, -10, 5.8, 6.4, 'lion_mane') + e(10.6, -9.8, 3.5, 3.8, 'lion') + p('M12.6-10.8L15.6-9.6L15.2-7.6L12.4-7Z', 'lion') + c(15.3, -9.3, .6, 'sandal') + s('M11.2-10.8L12.2-10.6', 'sandal', .5) + c(7.4, -14.6, 1.3, 'lion')
T('horse', '#7a3e20', '#a8623a'); T('horse_sh', '#562a14', '#74401f'); T('horse_mane', '#2a1a12', '#1c1210')
/** A saddled, riderless horse startled, facing left, a foreleg raised, ear back and mane flying (rear it by rotating about the hind hooves); hooves at 0 0, about 44 to the withers. Returns the parts so the head, mane and tail can move: head pivot -14 -38, mane pivot -20 -66, tail pivot 23.6 -38. */
const horse = (cloth = 'rb_blue') => ({
  tail: p('M23-39C28.6-37 31-28 28.6-14C26-19 25-27 22-32Z', 'horse_mane'),
  body: p('M16.6-27L19.6-14L17.4-2.4H21L23.2-14L22.6-27Z', 'horse_sh') + p('M-8.6-26L-8-13L-9-2.4H-5.6L-4.4-13L-3.4-25Z', 'horse_sh') + r(17, -2.6, 4.4, 2.6, 'horse_mane') + r(-9.4, -2.6, 4.4, 2.6, 'horse_mane') +
    p('M-16-40C-10-45 4-45 14-44C21-43 25-38 24-30C23.6-26 20-24 14-24.5C6-23-6-22.6-12-25C-17-27-19-33-16-40Z', 'horse') + p('M-15-30C-8-26 6-25.6 14-26.6C19-27 22.6-29 24-32C24-27 20-24 14-24.5C6-23-6-22.6-12-25C-13.6-26.4-14.6-28-15-30Z', 'horse_sh') +
    p('M11.6-26L15.2-14L12.6-2.4H16.2L19-14L18.6-26Z', 'horse') + r(12.2, -2.6, 4.4, 2.6, 'horse_mane') + p('M-13-27L-12.6-13L-13.6-2.4H-10.2L-9-13L-7.6-25Z', 'horse') + r(-14, -2.6, 4.4, 2.6, 'horse_mane') +
    p('M-15.6-29L-25-24.6L-23.6-15L-20.6-15.6L-21-21.6L-11-25.6Z', 'horse') + p('M-23.8-15.6L-20.4-16.2L-19.8-13L-23.2-12.4Z', 'horse_mane') +
    p('M-4.4-44.8C2-45.4 8-45.2 11.4-44.4L12-34C6-32.8-1-32.8-4.8-34Z', cloth) + s('M-4.6-36.6C1-35.4 7-35.4 11.8-36.6', 'gold', .8) + s('M3-33.4V-24.6', 'sandal', 1),
  neck: p('M-17-34C-20-44-22-54-23-62L-16-63C-14-55-11-48-6-43.6C-9-39-13-36-17-34Z', 'horse'),
  mane: p('M-21-67.6C-13-66-6-61-1-53L-8-56L-2-46L-9-49L-7-43.6L-10.6-43C-13.6-52-17-60-22.6-66Z', 'horse_mane') + p('M-21-67.6L-25.6-63.4L-23-66Z', 'horse_mane'),
  head: p('M-16.4-62C-17-65.6-19.4-67.8-23-67.6L-34-63C-35.8-62-36-59.6-34.4-58.4L-31-57.8C-27-57.4-22-58-18-59.6Z', 'horse') + p('M-21-67.6L-15-70.6L-17.4-66Z', 'horse') + c(-25.4, -64.2, .7, 'horse_mane') + c(-34, -60.6, .5, 'horse_mane') +
    s('M-30.4-64.4L-29.4-58M-22-67L-20.6-60.4L-29.4-61', 'sandal', .6),
})
module.exports = { reach, big, J_NOFEET: J_BODY.slice(FEET_P.length), J_BODY, horse, sit, sitBack, dog, dogTail, fish, bird, birdWing, deer, lion, backFig, robes, head, headAt, arm, hand, dress, walker, jesus, shepherd, jesusKneel, maryKneel, sleeper, bust, angel, angelWing, sheep, camel, ear, ruth, cast, tree, cypress }
