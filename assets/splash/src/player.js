// Reference player for assets/splash/*.svg. One function, used by the preview page, the
// screenshots and the still check. Rules (the native players must match these):
// - fill/stroke: none | token(name) | linear(x1 y1 x2 y2 a b) | radial(cx cy r a b); a, b are
//   `name` or `name/opacity`; gradient coordinates are the element's own user space.
// - data-from on <g>: x y (offset), r (degrees), s sx sy (scale factors), o (absolute start
//   opacity). The group holds that state until data-at, then eases out (1-(1-p)^3) over
//   data-for to its written state (no offset, scale 1, its own `opacity`).
// - data-loop="prop:from:to seconds phase": value = from+(to-from)*(0.5-0.5*cos(pi*(t+phase)/seconds)),
//   running from t=0. x y r are offsets, s and o are factors. Reduced motion: no offset, factor 1.
// - matrix = own transform * translate(x y) * translate(pivot) * rotate(r) * scale(s*sx, s*sy) * translate(-pivot)
// - data-draw on a stroked <path>: hidden until data-at, then the stroke grows from its start.
(function (root) {
  const NS = 'http://www.w3.org/2000/svg'
  let uid = 0
  const kv = (s) => Object.fromEntries((s || '').trim().split(/\s+/).filter(Boolean).map((p) => p.split(':')).map(([k, v]) => [k, +v]))
  function mount(svgText, palette, mode) {
    const svg = document.importNode(new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement, true)
    const mi = mode === 'dark' ? 1 : 0
    const defs = document.createElementNS(NS, 'defs')
    svg.insertBefore(defs, svg.firstChild)
    const col = (n) => { if (!palette[n]) throw Error('unknown token ' + n); return palette[n][mi] }
    const paint = (v) => {
      let m = /^token\((.+)\)$/.exec(v)
      if (m) return col(m[1])
      m = /^(linear|radial)\((.+)\)$/.exec(v)
      if (!m) return v
      const a = m[2].trim().split(/\s+/), lin = m[1] === 'linear', n = lin ? 4 : 3
      const el = document.createElementNS(NS, lin ? 'linearGradient' : 'radialGradient')
      el.id = 'sg' + ++uid
      el.setAttribute('gradientUnits', 'userSpaceOnUse')
      ;(lin ? ['x1', 'y1', 'x2', 'y2'] : ['cx', 'cy', 'r']).forEach((k, i) => el.setAttribute(k, a[i]))
      a.slice(n).forEach((spec, i) => {
        const [name, op] = spec.split('/'), s = document.createElementNS(NS, 'stop')
        s.setAttribute('offset', i); s.setAttribute('stop-color', col(name)); if (op != null) s.setAttribute('stop-opacity', op)
        el.appendChild(s)
      })
      defs.appendChild(el)
      return `url(#${el.id})`
    }
    const anims = [], draws = []
    svg.querySelectorAll('*').forEach((el) => {
      for (const k of ['fill', 'stroke']) if (el.hasAttribute(k)) el.setAttribute(k, paint(el.getAttribute(k)))
      if (el.hasAttribute('data-from') || el.hasAttribute('data-loop')) {
        const lp = el.getAttribute('data-loop'), [spec, sec, ph] = lp ? lp.trim().split(/\s+/) : []
        const [prop, a, b] = spec ? spec.split(':') : []
        anims.push({ el, base: el.getAttribute('transform') || '', op: +(el.getAttribute('opacity') ?? 1), from: el.hasAttribute('data-from') ? kv(el.getAttribute('data-from')) : null,
          at: +(el.getAttribute('data-at') || 0), dur: +(el.getAttribute('data-for') || 0.4), pv: (el.getAttribute('data-pivot') || '0 0').trim().split(/\s+/).map(Number),
          loop: lp ? { prop, a: +a, b: +b, sec: +sec, ph: +(ph || 0) } : null })
      }
      if (el.hasAttribute('data-draw')) draws.push({ el, at: +(el.getAttribute('data-at') || 0), dur: +(el.getAttribute('data-for') || 0.4) })
    })
    const ease = (t, at, dur) => 1 - (1 - Math.min(1, Math.max(0, (t - at) / dur))) ** 3
    function setTime(t, reduced) {
      if (reduced) t = 1e6
      for (const A of anims) {
        let x = 0, y = 0, r = 0, sx = 1, sy = 1, o = A.op
        if (A.from) {
          const k = 1 - ease(t, A.at, A.dur), f = A.from
          x = (f.x || 0) * k; y = (f.y || 0) * k; r = (f.r || 0) * k
          sx = (1 + ((f.s ?? 1) - 1) * k) * (1 + ((f.sx ?? 1) - 1) * k); sy = (1 + ((f.s ?? 1) - 1) * k) * (1 + ((f.sy ?? 1) - 1) * k)
          if (f.o != null) o = A.op + (f.o - A.op) * k
        }
        if (A.loop && !reduced) {
          const L = A.loop, v = L.a + (L.b - L.a) * (0.5 - 0.5 * Math.cos((Math.PI * (t + L.ph)) / L.sec))
          if (L.prop === 'x') x += v; else if (L.prop === 'y') y += v; else if (L.prop === 'r') r += v
          else if (L.prop === 's') { sx *= v; sy *= v } else if (L.prop === 'o') o *= v
        }
        const [px, py] = A.pv
        A.el.setAttribute('transform', `${A.base} translate(${x} ${y}) translate(${px} ${py}) rotate(${r}) scale(${sx} ${sy}) translate(${-px} ${-py})`)
        A.el.setAttribute('opacity', o)
      }
      for (const D of draws) {
        const p = ease(t, D.at, D.dur), len = D.el.getTotalLength()
        D.el.style.display = p <= 0 ? 'none' : ''
        D.el.setAttribute('stroke-dasharray', len); D.el.setAttribute('stroke-dashoffset', len * (1 - p))
      }
    }
    return { svg, setTime }
  }
  root.splashMount = mount
})(typeof window !== 'undefined' ? window : globalThis)
