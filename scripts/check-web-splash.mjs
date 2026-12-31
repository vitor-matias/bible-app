// Fails when the website's list of splash scenes (web-splash-scene.ts) is not
// native-splash/scenes: a browser cannot list a directory.
import { readdirSync, readFileSync } from "node:fs"

const source = readFileSync("src/app/utils/web-splash-scene.ts", "utf8")
const listed = source
  .match(/SCENES = \[([^\]]*)\]/)[1]
  .match(/[\w-]+/g)
  .sort()
const drawn = readdirSync("native-splash/scenes")
  .map((file) => file.replace(".json", ""))
  .sort()
if (listed.join() !== drawn.join()) {
  console.error(`SCENES lists ${listed}, native-splash/scenes has ${drawn}`)
  process.exit(1)
}
console.log(`web splash: all ${drawn.length} scenes listed`)
