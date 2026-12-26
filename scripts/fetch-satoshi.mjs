// The +365 covers' headings are set in Satoshi, the podcast website's face.
// Its licence (ITF FFL) lets the built apps and site carry it but not this
// repository, so it is fetched into public/ (git-ignored) after `npm ci`.
// Without it the covers fall back to PT Serif.
import { access, mkdir, writeFile } from "node:fs/promises"

const CDN = "https://cdn.fontshare.com/wf"
const FILES = {
  "Satoshi-Regular.ttf": `${CDN}/TTX2Z3BF3P6Y5BQT3IV2VNOK6FL22KUT/7QYRJOI3JIMYHGY6CH7SOIFRQLZOLNJ6/KFIAZD4RUMEZIYV6FQ3T3GP5PDBDB6JY.ttf`,
  "Satoshi-Bold.ttf": `${CDN}/LAFFD4SDUCDVQEXFPDC7C53EQ4ZELWQI/PXCT3G6LO6ICM5I3NTYENYPWJAECAWDD/GHM6WVH6MILNYOOCXHXB5GTSGNTMGXZR.ttf`,
}
const dir = new URL("../public/fonts/satoshi/", import.meta.url)

await mkdir(dir, { recursive: true })
for (const [name, url] of Object.entries(FILES)) {
  const file = new URL(name, dir)
  if (await access(file).then(() => true, () => false)) continue
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    await writeFile(file, Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.warn(`${name} not fetched (${error.message}): covers use PT Serif`)
  }
}
