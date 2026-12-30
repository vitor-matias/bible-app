// The native apps' icons, from assets/icon.png.
// @capacitor/assets also writes splash screens, which the apps no longer have,
// and drops the single-colour icons; and it exits with 0 when it fails.
import { spawnSync } from "node:child_process"
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"

const RES = "android/app/src/main/res"
const CATALOG = "ios/App/App/Assets.xcassets"
const SPLASH = `${CATALOG}/Splash.imageset`

const kept = [
  `${RES}/mipmap-anydpi-v26/ic_launcher.xml`,
  `${RES}/mipmap-anydpi-v26/ic_launcher_round.xml`,
  `${CATALOG}/AppIcon.appiconset/AppIcon-tinted-512@2x.png`,
  `${CATALOG}/AppIcon.appiconset/Contents.json`,
].map((file) => [file, readFileSync(file)])

let output = ""
// It writes here, and stops when there is nowhere to. Outside the try: one that
// is there already is not ours to clear.
mkdirSync(SPLASH)
try {
  writeFileSync(`${SPLASH}/Contents.json`, '{"images":[]}')
  const run = spawnSync(
    "npx",
    [
      ..."@capacitor/assets generate --assetPath assets --android --ios".split(" "),
      ...["--iconBackgroundColor", "#ffffff"],
      ...["--iconBackgroundColorDark", "#121212"],
    ],
    { encoding: "utf8" },
  )
  output = `${run.stdout}${run.stderr}${run.error ?? ""}`
} finally {
  rmSync(SPLASH, { recursive: true, force: true })
  for (const name of readdirSync(RES)) {
    if (!name.startsWith("drawable")) continue
    rmSync(`${RES}/${name}/splash.png`, { force: true })
    if (!readdirSync(`${RES}/${name}`).length) rmdirSync(`${RES}/${name}`)
  }
  for (const [file, content] of kept) writeFileSync(file, content)
}
console.log(output)
// Its last lines, only when everything was written.
if (!output.includes("Totals:")) process.exit(1)
