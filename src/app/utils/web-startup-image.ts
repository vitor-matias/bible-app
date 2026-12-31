/**
 * Gives the page the picture iOS shows from the tap on a web app's icon until
 * the page paints, where it otherwise shows white: the splash's opening
 * picture, drawn as the installed page will. iOS keeps the one it finds when
 * the site is added to the home screen, whatever the theme is later, so it is
 * always the light one.
 */
export function addStartupImage(splash: Element): void {
  const ratio = devicePixelRatio
  const width = Math.min(screen.width, screen.height)
  const height = Math.max(screen.width, screen.height)
  const canvas = document.createElement("canvas")
  canvas.width = width * ratio
  canvas.height = height * ratio
  const context = canvas.getContext("2d")
  if (!context) return

  splash.classList.add("light")
  context.fillStyle = getComputedStyle(splash).backgroundColor
  context.fillRect(0, 0, canvas.width, canvas.height)
  // The page starts below the clock, and centres the picture in what is left.
  const clock = height / width > 2 ? 62 : 24
  const page = height - clock
  // --u in index.html.
  const unit = Math.max(
    Math.min(width / 180, page / 300),
    width / 660,
    page / 450,
  )
  context.scale(ratio, ratio)
  context.translate(width / 2, clock + page / 2)
  context.scale(unit, unit)
  context.translate(-90, -195)
  for (const path of splash.querySelectorAll("path")) {
    context.save()
    const group = (path.parentNode as SVGGraphicsElement).transform.baseVal
    if (group.numberOfItems) {
      const { a, b, c, d, e, f } = group.getItem(0).matrix
      context.transform(a, b, c, d, e, f)
    }
    context.fillStyle = getComputedStyle(path).fill
    context.fill(new Path2D(path.getAttribute("d") ?? ""))
    context.restore()
  }

  // iOS ignores the picture without this, and one for another screen's size.
  const meta = document.createElement("meta")
  meta.name = "apple-mobile-web-app-capable"
  meta.content = "yes"
  const link = document.createElement("link")
  link.rel = "apple-touch-startup-image"
  link.media = `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`
  link.href = canvas.toDataURL()
  document.head.append(meta, link)
}
