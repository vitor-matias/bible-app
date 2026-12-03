package org.capuchinhos.biblia.chrome

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.util.LruCache
import org.capuchinhos.biblia.R

/** A card at 1000 x 1000 for the session's metadata, and a smaller copy for the notification (which crosses binder). */
class CoverBitmaps(val full: Bitmap, val small: Bitmap)

/**
 * Draws the system's artwork for what plays from what the web sends: a chapter's
 * card (cover-art/SPEC.md §2.1), or for a +365 episode the podcast's own cover as is (owner). A card is drawn once and kept; a day's are drawn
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

    private var faces: Map<Face, Typeface>? = null

    /** Every +365 episode shares the one podcast cover, so they share its cache entry. */
    private val PODCAST = CoverArtSpec.Plan(null, "", "", null)

    @Synchronized
    fun bitmaps(context: Context, spec: CoverArtSpec): CoverBitmaps? {
        val key = if (spec is CoverArtSpec.Plan) PODCAST else spec
        return cache[key] ?: bitmapsFor(context, key)
    }

    private fun bitmapsFor(context: Context, spec: CoverArtSpec): CoverBitmaps? = try {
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
            Face.Regular to variable("fonts/literata_normal.ttf", 400, Typeface.NORMAL),
        ).also { faces = it }
    }

    private fun render(context: Context, spec: CoverArtSpec): Bitmap {
        if (spec is CoverArtSpec.Plan) {
            val cover = BitmapFactory.decodeResource(context.resources, R.drawable.podcast_cover, noScale())
            return Bitmap.createScaledBitmap(cover, SIDE, SIDE, true)
        }
        val faces = faces(context)
        val bitmap = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { fontFeatureSettings = "lnum" }
        val measurer = Measurer { s, face, size ->
            text.typeface = faces.getValue(face)
            text.textSize = size
            text.letterSpacing = 0f
            text.measureText(s)
        }
        val p = PALETTES.getValue((spec as CoverArtSpec.Chapter).colourway)
        background(canvas, p)
        topRow(canvas, context, p, text)
        val runs = chapterRuns(spec, measurer)
        for (r in runs) {
            text.typeface = faces.getValue(r.face)
            text.textSize = r.size
            text.letterSpacing = r.spacing
            text.color = p.text
            text.alpha = (r.alpha * 255).toInt()
            canvas.drawText(r.text, r.x, r.baseline, text)
        }
        return bitmap
    }

    private fun noScale() = BitmapFactory.Options().apply { inScaled = false }

    private fun background(canvas: Canvas, p: Colours) {
        val glow = Paint().apply {
            shader = RadialGradient(760f, 200f, 1050f, p.stops, floatArrayOf(0f, p.mid, 1f), Shader.TileMode.CLAMP)
        }
        canvas.drawRect(0f, 0f, SIDE.toFloat(), SIDE.toFloat(), glow)
        val dot = Paint(Paint.ANTI_ALIAS_FLAG)
        val clear = p.dots and 0x00FFFFFF
        for ((x, y, r, a) in DOTS.map { it.toList() }) {
            dot.shader = RadialGradient(
                x, y, r,
                intArrayOf(p.dots, clear or (0x99 shl 24), clear),
                floatArrayOf(0f, .35f, 1f), Shader.TileMode.CLAMP,
            )
            dot.alpha = (a * 255).toInt()
            canvas.drawCircle(x, y, r, dot)
        }
    }

    /** The app icon upright, rounded 25 with a 3-wide outline, then the small tracked label. */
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
                strokeWidth = 3f
                color = Color.argb(if (p.light) 217 else 89, 255, 255, 255)
            },
        )
        text.typeface = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            Typeface.create(Typeface.DEFAULT, 600, false)
        } else {
            Typeface.create("sans-serif-medium", Typeface.NORMAL)
        }
        text.textSize = 30f
        text.letterSpacing = 4.2f / 30f
        text.color = p.text
        text.alpha = 255
        canvas.drawText("BÍBLIA SAGRADA", 232f, 151f, text)
    }
}
