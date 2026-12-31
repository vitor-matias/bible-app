// Contact sheets and the opening-still check, rendered with Playwright from the built files.
//   node shots.cjs out.png <frame width px> <ids>:<modes>:<times>:<viewports> ...   (comma lists; a row per id/mode/viewport)
//   node shots.cjs --still        compares every scene's frame at 0 s with the still, per mode and viewport
const path = require('path'), R = path.join(__dirname, '../../..')
const { chromium } = require(require.resolve('playwright', { paths: [R] }))
const VP = { phone: [0, 0, 180, 390], ipad: [-22.5, 45, 225, 300], land: [-235, 45, 650, 300], fig: [0, 256, 180, 94] }
;(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }), errs = []
  pg.on('pageerror', (x) => errs.push(x.message))
  await pg.goto('file://' + path.join(require('os').tmpdir(), 'splash-shots.html'))
  const args = process.argv.slice(2)
  if (args[0] === '--still') {
    const res = await pg.evaluate(async (VP) => {
      const raster = async (src, mode, vp, t = 0, reduced = false) => {
        const m = splashMount(src, PALETTE, mode), [x, y, w, h] = VP[vp], W = Math.round(w * 2), H = Math.round(h * 2)
        document.body.append(m.svg); m.setTime(t, reduced); m.svg.remove()
        m.svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`); m.svg.setAttribute('width', W); m.svg.setAttribute('height', H)
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(m.svg)); await img.decode()
        const cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), cx = cv.getContext('2d'); cx.drawImage(img, 0, 0)
        return cx.getImageData(0, 0, W, H).data
      }
      const out = [], BOOK = /<g transform="translate\(90 240.9\)[^>]*>.*?<\/g>/.exec(STILL)[0]
      for (const mode of ['light', 'dark']) for (const vp of Object.keys(VP)) {
        const ref = await raster(STILL, mode, vp)
        for (const [id, src] of Object.entries(SCENES)) {
          const d = await raster(src, mode, vp); let n = 0, max = 0
          for (let i = 0; i < d.length; i++) { const k = Math.abs(d[i] - ref[i]); if (k) { n++; if (k > max) max = k } }
          if (n) out.push(`${id} ${mode} ${vp}: ${n} channel values differ, max ${max}/255`)
          if (vp === 'fig') continue
          if (!src.includes(BOOK)) { out.push(`${id}: the still's book is not in the file`); continue }
          for (const [t, red] of [[1.2, false], [0, true]]) { const a = await raster(src, mode, vp, t, red), b2 = await raster(src.replace(BOOK, ''), mode, vp, t, red); let k = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b2[i]) k++; if (k) out.push(`${id} ${mode} ${vp}: the book still shows ${red ? 'at rest' : 'at 1.2 s'} (${k} channel values)`) }
        }
      }
      return out
    }, VP)
    console.log(res.length ? 'STILL MISMATCH\n' + res.join('\n') : 'still: every scene, mode and viewport identical at 0 s, and the book fully covered at 1.2 s and at rest')
    await b.close(); process.exit(res.length || errs.length ? 1 : 0)
  }
  const [out, width, ...specs] = args
  if (process.env.ROW) await pg.evaluate(() => { document.body.style.display = 'flex' })
  await pg.evaluate(({ specs, width, VP }) => {
    for (const spec of specs) { const [ids, modes, times, vps] = spec.split(':').map((k) => k.split(','))
      for (const id of ids) for (const vp of vps) for (const mode of modes) { const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:4px;padding:2px' + (document.body.style.display === 'flex' ? ';flex-direction:column' : '')
        for (const t of times) { const m = splashMount(SCENES[id], PALETTE, mode), [x, y, w, h] = VP[vp], W = vp === 'land' ? width * 2.2 : vp === 'ipad' ? width * 1.25 : +width
          m.svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`); m.svg.setAttribute('width', W); m.svg.setAttribute('height', (W * h) / w); row.append(m.svg); m.setTime(t === 'r' ? 0 : +t, t === 'r') }
        document.body.append(row) } }
  }, { specs, width: +width, VP })
  await (await pg.$('body')).screenshot({ path: out })
  if (errs.length) console.log('page errors', errs)
  await b.close()
})()
