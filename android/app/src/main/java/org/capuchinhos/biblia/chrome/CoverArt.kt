package org.capuchinhos.biblia.chrome

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.LruCache
import org.capuchinhos.biblia.R

/** A card at 1000 x 1000 for the session's metadata, and a smaller copy for the notification (which crosses binder). */
class CoverBitmaps(val full: Bitmap, val small: Bitmap)

/** The cards to draw now: those of the part at [current] and the next, distinct (the rest as they come near). */
internal fun artAhead(arts: List<CoverArtSpec?>, current: Int, count: Int = 2): List<CoverArtSpec> =
    arts.drop(current.coerceAtLeast(0)).filterNotNull().distinct().take(count)

/** Whether a card drawn for [rendered] still belongs on the session, now that [playing] is its card. */
internal fun artStillCurrent(playing: CoverArtSpec?, rendered: CoverArtSpec): Boolean = playing == rendered

/**
 * Draws the system's artwork for what plays from what the
 * web sends, as cover-art-canvas.ts draws it there. A card is drawn once and kept; a day's are drawn
 * ahead ([prepare]), so the session switches to the next part's at once.
 */
object CoverArt {
    private const val SIDE = 1000
    /** The podcast website's cream: the ink of every card. */
    private const val CREAM = 0xFFFFF4D4.toInt()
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

    // Only on the single [drawing] thread, so no lock: one held across a render blocked cached() on the
    // main thread (review); LruCache is thread-safe for the lookups.
    private fun bitmaps(context: Context, spec: CoverArtSpec): CoverBitmaps? = cache[spec] ?: try {
        val full = render(context.applicationContext, spec)
        CoverBitmaps(full, Bitmap.createScaledBitmap(full, SMALL, SMALL, true)).also { cache.put(spec, it) }
    } catch (_: Exception) {
        null // Artwork is a nicety: the session carries on without it.
    }

    /** Satoshi, as the podcast's website (owner), with PT Serif for the italic, and where Satoshi wasn't fetched. */
    private fun faces(context: Context): Map<Face, Typeface> = faces ?: run {
        fun face(name: String) = Typeface.createFromAsset(context.assets, "fonts/ptserif_$name.ttf")
        fun satoshi(name: String, fallback: String) =
            runCatching { Typeface.createFromAsset(context.assets, "public/fonts/satoshi/Satoshi-$name.ttf") }
                .getOrElse { face(fallback) }
        val regular = satoshi("Regular", "regular")
        val bold = satoshi("Bold", "bold")
        mapOf(
            Face.Bold to bold,
            Face.Regular to regular,
            Face.Italic to face("italic"),
            Face.Figures to face("regular"),
        ).also { faces = it }
    }

    private fun render(context: Context, spec: CoverArtSpec): Bitmap {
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
        val res = context.resources
        val runs: List<TextRun>
        when (spec) {
            is CoverArtSpec.Chapter -> {
                background(canvas, PALETTES.getValue(spec.colourway))
                halo(canvas)
                val cream = Paint().apply { color = CREAM }
                for (r in BOOK) canvas.drawRect(r, cream)
                runs = chapterRuns(spec, measurer)
            }
            is CoverArtSpec.Plan -> {
                // The cover's gradient: a 48 px image stretched, filtered.
                val bg = BitmapFactory.decodeResource(res, R.drawable.bg48, noScale())
                canvas.drawBitmap(
                    bg, null, RectF(0f, 0f, SIDE.toFloat(), SIDE.toFloat()),
                    Paint(Paint.FILTER_BITMAP_FLAG),
                )
                halo(canvas)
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
            text.color = CREAM
            canvas.drawText(r.text, r.x, r.baseline, text)
        }
        return bitmap
    }

    private fun noScale() = BitmapFactory.Options().apply { inScaled = false }

    /** Flat, with the light at the foot's right. */
    private fun background(canvas: Canvas, p: Colours) {
        canvas.drawColor(p.base)
        val rgb = p.light and 0x00FFFFFF
        val glow = Paint().apply {
            shader = RadialGradient(
                1000f, 1130f, 560f, intArrayOf(rgb or (0xE6 shl 24), rgb or (0x40 shl 24), rgb),
                floatArrayOf(0f, .5f, 1f), Shader.TileMode.CLAMP,
            )
        }
        canvas.drawRect(0f, 0f, SIDE.toFloat(), SIDE.toFloat(), glow)
    }

    /** The website's glow round the mark. */
    private fun halo(canvas: Canvas) {
        val halo = Paint().apply {
            shader = RadialGradient(
                MARK_X, MARK_Y, 190f, intArrayOf(0x73FFF4D4, 0x29FFF4D4, 0x00FFF4D4),
                floatArrayOf(0f, .45f, 1f), Shader.TileMode.CLAMP,
            )
        }
        canvas.drawCircle(MARK_X, MARK_Y, 190f, halo)
    }

    /**
     * The app icon's book where the +365 has its star: two pages, the cross between them, a ribbon.
     * Each page is cut by its half of the cross.
     */
    private val BOOK = listOf(
        RectF(70f, 493f, 134f, 519f), RectF(70f, 519f, 114f, 535f), RectF(70f, 535f, 134f, 620f),
        RectF(147f, 493f, 211f, 519f), RectF(167f, 519f, 211f, 535f), RectF(147f, 535f, 211f, 620f),
        RectF(110f, 620f, 119f, 640f),
    )
}
