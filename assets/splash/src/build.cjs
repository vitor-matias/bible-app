// Every scene opens with the still and covers it. Builds into the system's temporary folder, runs the checker there and only then copies to ../ : writes ../<id>.svg, ../palette.json and ../preview.html, then runs the checker.
// Run: node assets/splash/src/build.cjs
const fs = require('fs'), path = require('path'), L = require('./lib.cjs'), dest = path.join(__dirname, '..'), out = path.join(require('os').tmpdir(), 'splash-out')
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out)
const ORDER = ['emaus', 'natal', 'anunciacao', 'getsemani', 'pascoa', 'tempestade', 'semeador', 'magos', 'ovelha', 'margem', 'montanha', 'calvario', 'paulo', 'rute', 'noe', 'mar', 'templo', 'tobias', 'elias', 'eden']
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-240 -30 660 450">${body}</svg>\n`
const scenes = {}
for (const id of ORDER) {
  const f = path.join(__dirname, 'scenes', id + '.cjs')
  if (!fs.existsSync(f)) continue
  L.light(1)
  scenes[id] = wrap(L.handOver(L.settle(require(f)(L))))
  fs.writeFileSync(path.join(out, id + '.svg'), scenes[id])
}
const still = wrap(L.still())
fs.writeFileSync(path.join(out, 'still.svg'), still) // the opening picture alone, shown on the very first start; not a scene
fs.writeFileSync(path.join(out, 'palette.json'), JSON.stringify(L.pal, null, 1) + '\n')
const data = `<script>${fs.readFileSync(path.join(__dirname, 'player.js'), 'utf8')}\nconst SCENES=${JSON.stringify(scenes)},PALETTE=${JSON.stringify(L.pal)},STILL=${JSON.stringify(still)}</script>`
fs.writeFileSync(path.join(out, 'preview.html'), fs.readFileSync(path.join(__dirname, 'preview.tpl.html'), 'utf8').replace('<!--DATA-->', () => data))
fs.writeFileSync(path.join(require('os').tmpdir(), 'splash-shots.html'), `<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#777;width:max-content">${data}`)
process.env.SPLASH_DIR = out
require('./check.cjs') // exits on failure, before anything is copied
if (!process.env.NO_COPY) for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(dest, f))
