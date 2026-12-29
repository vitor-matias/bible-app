// Fails on anything outside the splash file format or over budget. Run: node check.cjs
const fs = require('fs'), path = require('path'), dir = process.env.SPLASH_DIR || path.join(__dirname, '..')
const pal = JSON.parse(fs.readFileSync(dir + '/palette.json', 'utf8'))
const errs = [], NUM = String.raw`-?\d*\.?\d+`
for (const [k, v] of Object.entries(pal)) if (!/^[a-z0-9_]+$/.test(k) || !Array.isArray(v) || v.length !== 2 || !v.every((c) => /^#[0-9a-f]{6}$/.test(c))) errs.push(`palette: bad entry ${k}`)
const shape = { path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'] }
const common = ['transform', 'opacity'], paintA = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']
const anim = ['data-from', 'data-at', 'data-for', 'data-pivot', 'data-loop']
const tokRe = /^[a-z0-9_]+$/, stopRe = /^([a-z0-9_]+)(\/(0|1|0?\.\d+))?$/
const tfRe = new RegExp(String.raw`^((translate|scale)\(${NUM}( ${NUM})?\)|rotate\(${NUM}( ${NUM} ${NUM})?\)| )+$`)
const used = new Set()
function paint(v, where) {
  if (v === 'none') return
  let m = /^token\((.+)\)$/.exec(v)
  if (m) { if (!pal[m[1]]) errs.push(`${where}: unknown token ${m[1]}`); used.add(m[1]); return }
  m = /^(linear|radial)\((.+)\)$/.exec(v)
  if (!m) return errs.push(`${where}: bad paint ${v}`)
  const a = m[2].split(' '), n = m[1] === 'linear' ? 4 : 3
  if (a.length !== n + 2 || !a.slice(0, n).every((x) => new RegExp(`^${NUM}$`).test(x))) return errs.push(`${where}: bad gradient ${v}`)
  for (const s of a.slice(n)) { const t = stopRe.exec(s); if (!t || !pal[t[1]]) errs.push(`${where}: bad gradient stop ${s}`); else used.add(t[1]) }
}
const stillHead = fs.readFileSync(dir + '/still.svg', 'utf8').replace(/<\/svg>\s*$/, '')
const report = []
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort()) {
  const src = fs.readFileSync(path.join(dir, file), 'utf8'), E = (m) => errs.push(`${file}: ${m}`)
  let drawn = 0, animated = 0, depth = 0
  if (!/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="-240 -30 660 450">/.test(src)) E('root must be <svg xmlns viewBox="-240 -30 660 450">')
  const rest = src.replace(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z-]+="[^"]*")*)\s*(\/?)>/g, (all, close, tag, attrs, self) => {
    if (tag === 'svg') return ''
    if (!(tag in shape) && tag !== 'g') { E(`element <${tag}>`); return '' }
    if (close) { depth--; return '' }
    if (tag === 'g' && !self) depth++
    const A = Object.fromEntries([...attrs.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))
    const ok = tag === 'g' ? [...common, ...anim] : [...shape[tag], ...common, ...paintA, 'data-draw', ...(A['data-draw'] ? ['data-at', 'data-for'] : [])]
    for (const k of Object.keys(A)) if (!ok.includes(k)) E(`<${tag}> attribute ${k}`)
    if (A.transform && !tfRe.test(A.transform)) E(`transform ${A.transform}`)
    if (A.opacity && !(+A.opacity >= 0 && +A.opacity <= 1)) E(`opacity ${A.opacity}`)
    if (tag !== 'g') {
      drawn++
      if (!A.fill) E(`<${tag}> without fill`)
      for (const k of ['fill', 'stroke']) if (A[k]) paint(A[k], file)
      if (tag === 'path' && !/^([MLHVCZ](-?\d+(\.\d+)?( -?\d+(\.\d+)?)*)?)+$/.test(A.d || '')) E('bad path data')
      else for (const m of (A.d || '').matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) { const n = m[2] ? m[2].split(' ').length : 0, per = { M: 2, L: 2, H: 1, V: 1, C: 6, Z: 0 }[m[1]]; if (per ? !n || n % per : n) { E(`path ${m[1]} with ${n} numbers`); break } }
      if (A['data-draw']) { animated++; if (A['data-draw'] !== '1' || tag !== 'path' || !A.stroke || A.stroke === 'none') E('data-draw needs a stroked path') }
    } else {
      if (A['data-from'] || A['data-loop']) animated++
      if (A['data-from'] && !/^((x|y|r|s|sx|sy|o):-?\d*\.?\d+ ?)+$/.test(A['data-from'])) E(`data-from ${A['data-from']}`)
      if (A['data-loop'] && !new RegExp(`^(x|y|r|s|o):${NUM}:${NUM} ${NUM}( ${NUM})?$`).test(A['data-loop'])) E(`data-loop ${A['data-loop']}`)
      if ((A['data-at'] || A['data-for']) && !A['data-from']) E('data-at/for without data-from')
      if (A['data-pivot'] && !new RegExp(`^${NUM} ${NUM}$`).test(A['data-pivot'])) E(`data-pivot ${A['data-pivot']}`)
      if (A['data-from'] && (A['data-loop'] || A.transform)) E('keep data-from apart from data-loop and transform (nest groups)')
    }
    return ''
  })
  if (rest.trim()) E(`unexpected content: ${rest.trim().slice(0, 60)}`)
  if (!src.startsWith(stillHead)) E('must open with the still (sky, disc, hill, full-size book), unchanged') // that the book is covered in the finished picture is checked in pixels by shots.cjs --still
  if (depth) E('unbalanced groups')
  if (drawn > 260) E(`${drawn} drawn elements (max 260)`)
  if (animated > 25) E(`${animated} animated groups (max 25)`)
  if (src.length > 60000) E(`${src.length} bytes (max 60000)`)
  report.push(`${file.padEnd(16)} ${String(drawn).padStart(3)} drawn  ${String(animated).padStart(2)} animated  ${(src.length / 1000).toFixed(1)} KB`)
}
console.log(report.join('\n'))
const unused = Object.keys(pal).filter((k) => !used.has(k))
if (unused.length) console.log('unused tokens: ' + unused.join(' '))
if (errs.length) { console.error('FAIL\n' + errs.join('\n')); process.exit(1) }
console.log('OK')
