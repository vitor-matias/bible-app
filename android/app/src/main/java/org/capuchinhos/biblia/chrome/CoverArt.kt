package org.capuchinhos.biblia.chrome

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.util.LruCache
import org.capuchinhos.biblia.R
import kotlin.math.roundToInt

/** A card at 1000 x 1000 for the session's metadata, and a smaller copy for the notification (which crosses binder). */
class CoverBitmaps(val full: Bitmap, val small: Bitmap)

/** The cards to draw now: those of the part at [current] and the next, distinct (the rest as they come near). */
internal fun artAhead(arts: List<CoverArtSpec?>, current: Int, count: Int = 2): List<CoverArtSpec> =
    arts.drop(current.coerceAtLeast(0)).filterNotNull().distinct().take(count)

/** Whether a card drawn for [rendered] still belongs on the session, now that [playing] is its card. */
internal fun artStillCurrent(playing: CoverArtSpec?, rendered: CoverArtSpec): Boolean = playing == rendered

/**
 * Draws the system's artwork for what plays (cover-art/SPEC.md §2.1 and §3.1)
 * from what the web sends. A card is drawn once and kept; a day's are drawn
 * ahead ([prepare]), so the session switches to the next part's at once.
 */
object CoverArt {
    private const val SIDE = 1000
    /** The notification's large icon: 256 px, ~256 KiB, as 512 (1 MiB) crossed binder's limit to the service (review). */
    private const val SMALL = 256
    // A +365 day's parts (intro, readings, reflection, Magnificat) all kept.
    private val cache = LruCache<CoverArtSpec, CoverBitmaps>(12)
    private val drawing = java.util.concurrent.Executors.newSingleThreadExecutor()

    /** Draws [specs] off the main thread, ahead of the parts they're for. */
    fun prepare(context: Context, specs: List<CoverArtSpec>) {
        val app = context.applicationContext
        for (spec in specs.distinct()) drawing.execute { bitmaps(app, spec) }
    }

    /** The cards already drawn for [spec], never drawing nor waiting on a drawing: safe on the main thread. */
    fun cached(spec: CoverArtSpec): CoverBitmaps? = cache[spec]

    /**
     * Draws [spec] off the main thread if it isn't cached; [done] runs on the drawing thread with the
     * result (null if drawing failed). A cache hit isn't re-drawn.
     */
    fun render(context: Context, spec: CoverArtSpec, done: (CoverBitmaps?) -> Unit) {
        val app = context.applicationContext
        drawing.execute { done(bitmaps(app, spec)) }
    }

    private var faces: Map<Face, Typeface>? = null
    private var podcastFaces: Map<Face, Typeface>? = null

    // Only on the single [drawing] thread, so no lock: one held across a render blocked cached() on the
    // main thread (review); LruCache is thread-safe for the lookups.
    private fun bitmaps(context: Context, spec: CoverArtSpec): CoverBitmaps? = cache[spec] ?: try {
        val full = render(context.applicationContext, spec)
        CoverBitmaps(full, Bitmap.createScaledBitmap(full, SMALL, SMALL, true)).also { cache.put(spec, it) }
    } catch (_: Exception) {
        null // Artwork is a nicety: the session carries on without it.
    }

    /** Literata from the bundled variable fonts; below API 26 (no variation settings) the default weight, bold faked. */
    private fun faces(context: Context): Map<Face, Typeface> = faces ?: run {
        val assets = context.assets
        fun variable(path: String, wght: Int, fake: Int): Typeface {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Typeface.Builder(assets, path).setFontVariationSettings("'wght' $wght").build()?.let { return it }
            }
            return Typeface.create(Typeface.createFromAsset(assets, path), fake)
        }
        mapOf(
            Face.Bold to variable("fonts/literata_normal.ttf", 700, Typeface.BOLD),
            // The speakers, in Satoshi as on the +365 cards.
            Face.Medium to podcastFaces(context).getValue(Face.Medium),
            Face.Regular to variable("fonts/literata_normal.ttf", 400, Typeface.NORMAL),
            Face.Italic to variable("fonts/literata_italic.ttf", 400, Typeface.NORMAL),
        ).also { faces = it }
    }

    /** Satoshi, as the podcast's website (owner), with PT Serif for the italic, and where Satoshi wasn't fetched. */
    private fun podcastFaces(context: Context): Map<Face, Typeface> = podcastFaces ?: run {
        fun face(name: String) = Typeface.createFromAsset(context.assets, "fonts/ptserif_$name.ttf")
        fun satoshi(name: String, fallback: String) =
            runCatching { Typeface.createFromAsset(context.assets, "public/fonts/satoshi/Satoshi-$name.ttf") }
                .getOrElse { face(fallback) }
        val regular = satoshi("Regular", "regular")
        val bold = satoshi("Bold", "bold")
        mapOf(
            Face.Bold to bold,
            Face.Medium to regular,
            Face.Regular to regular,
            Face.Italic to face("italic"),
        ).also { podcastFaces = it }
    }

    private fun render(context: Context, spec: CoverArtSpec): Bitmap {
        val faces = if (spec is CoverArtSpec.Plan) podcastFaces(context) else faces(context)
        val bitmap = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { fontFeatureSettings = "lnum" }
        val measurer = Measurer { s, face, size ->
            text.typeface = faces.getValue(face)
            text.textSize = size
            text.letterSpacing = 0f
            text.measureText(s)
        }
        val res = context.resources
        val ink: Int
        val runs: List<TextRun>
        when (spec) {
            is CoverArtSpec.Chapter -> {
                val p = PALETTES.getValue(spec.colourway)
                ink = p.text
                background(canvas, p)
                watermark(canvas, p)
                topRow(canvas, context, p, text)
                runs = chapterRuns(spec, measurer)
            }
            is CoverArtSpec.Plan -> {
                ink = CREAM
                // The cover's gradient: a 48 px image stretched, filtered.
                val bg = BitmapFactory.decodeResource(res, R.drawable.bg48, noScale())
                canvas.drawBitmap(
                    bg, null, RectF(0f, 0f, SIDE.toFloat(), SIDE.toFloat()),
                    Paint(Paint.FILTER_BITMAP_FLAG),
                )
                // The website's glow round the logo's star.
                val halo = Paint().apply {
                    shader = RadialGradient(
                        140.5f, 556.6f, 190f, intArrayOf(0x73FFF4D4, 0x29FFF4D4, 0x00FFF4D4),
                        floatArrayOf(0f, .45f, 1f), Shader.TileMode.CLAMP,
                    )
                }
                canvas.drawCircle(140.5f, 556.6f, 190f, halo)
                val logo = BitmapFactory.decodeResource(res, R.drawable.logo, noScale())
                canvas.drawBitmap(
                    logo, null, RectF(71.7f, 371.7f, 71.7f + 857.3f, 371.7f + 354f),
                    Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG),
                )
                runs = planRuns(spec, measurer)
            }
        }
        for (r in runs) {
            text.typeface = faces.getValue(r.face)
            text.textSize = r.size
            text.letterSpacing = r.spacing
            text.color = ink
            text.alpha = (r.alpha * 255).toInt()
            canvas.drawText(r.text, r.x, r.baseline, text)
        }
        return bitmap
    }

    private fun noScale() = BitmapFactory.Options().apply { inScaled = false }

    private fun background(canvas: Canvas, p: Colours) {
        val glow = Paint().apply {
            shader = RadialGradient(900f, 1000f, 1250f, p.stops, floatArrayOf(0f, p.mid, 1f), Shader.TileMode.CLAMP)
        }
        canvas.drawRect(0f, 0f, SIDE.toFloat(), SIDE.toFloat(), glow)
        // At the foot, shining through the watermark; on the dark cards smaller, as the cream numeral needs
        // 4.5:1 beside it.
        light(canvas, 1000f, 1080f, if (p.light) 700f else 540f, p.foot, if (p.light) .95f else .7f, .45f, .35f)
        DOTS.forEachIndexed { i, (x, y, r, a) ->
            if (i == STAR) light(canvas, x, y, r * 17, p.dots, if (p.light) .634f else .396f, .45f, .36f)
            light(canvas, x, y, r, p.dots, a * 1.4f, .4f, .8f)
        }
    }

    /** A soft round light: [alpha] at its centre, [midAlpha] of it at [mid], none at [r]. */
    private fun light(canvas: Canvas, x: Float, y: Float, r: Float, colour: Int, alpha: Float, mid: Float, midAlpha: Float) {
        fun at(a: Float) = (colour and 0x00FFFFFF) or ((a * 255).roundToInt() shl 24)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                x, y, r, intArrayOf(at(alpha), at(alpha * midAlpha), at(0f)), floatArrayOf(0f, mid, 1f), Shader.TileMode.CLAMP,
            )
        }
        canvas.drawCircle(x, y, r, paint)
    }

    /** The icon's book, its pages with the cross cut out, large and faint, tilted off the bottom-right corner. */
    private fun watermark(canvas: Canvas, p: Colours) {
        val fill = Paint().apply {
            color = if (p.light) p.dots else p.text
            alpha = (if (p.light) .3f else .1f).times(255).roundToInt()
        }
        val cut = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR) }
        canvas.save()
        canvas.translate(330f, 470f)
        canvas.rotate(-6f)
        canvas.scale(SIDE.toFloat(), SIDE.toFloat())
        // A layer, so the cross is cut from the pages only and the background shows through.
        val layer = canvas.saveLayer(null, null)
        for (r in WATERMARK_PAGES) canvas.drawRect(r, fill)
        for (r in WATERMARK_CROSS) canvas.drawRect(r, cut)
        canvas.restoreToCount(layer)
        canvas.restore()
    }

    private val WATERMARK_PAGES = listOf(
        RectF(0.149f, 0.195f, 0.149f + 0.320f, 0.195f + 0.617f),
        RectF(0.492f, 0.195f, 0.492f + 0.344f, 0.195f + 0.617f),
        RectF(0.368f, 0.812f, 0.368f + 0.038f, 0.812f + 0.090f),
    )
    private val WATERMARK_CROSS = listOf(
        RectF(0.492f, 0.195f, 0.492f + 0.072f, 0.195f + 0.617f),
        RectF(0.368f, 0.313f, 0.368f + 0.320f, 0.313f + 0.074f),
    )

    /** The app icon upright, rounded 25 with a 2-wide outline, then the small tracked label. */
    private fun topRow(canvas: Canvas, context: Context, p: Colours, text: Paint) {
        val icon = BitmapFactory.decodeResource(context.resources, R.drawable.cover_icon, noScale())
        val box = RectF(90f, 84f, 202f, 196f)
        val clip = Path().apply { addRoundRect(box, 25f, 25f, Path.Direction.CW) }
        canvas.save()
        canvas.clipPath(clip)
        canvas.drawBitmap(icon, null, box, Paint(Paint.FILTER_BITMAP_FLAG))
        canvas.restore()
        canvas.drawRoundRect(
            box, 25f, 25f,
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 2f
                color = p.dots
                alpha = if (p.light) 217 else 102
            },
        )
        text.typeface = podcastFaces(context).getValue(Face.Bold)
        text.textSize = 31f
        text.letterSpacing = 4.2f / 31f
        text.color = p.text
        text.alpha = 255
        canvas.drawText("BÍBLIA SAGRADA", 232f, 151f, text)
    }
}
