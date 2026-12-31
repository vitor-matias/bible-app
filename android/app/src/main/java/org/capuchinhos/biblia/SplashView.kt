package org.capuchinhos.biblia

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.drawable.ColorDrawable
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import androidx.core.graphics.PathParser
import androidx.core.splashscreen.SplashScreen
import androidx.core.splashscreen.SplashScreenViewProvider
import org.capuchinhos.biblia.chrome.setBackgroundKeepingPadding
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

/**
 * Pixels per unit of a drawing: every screen shows its safe area, 180 by 300,
 * unless it is so long that the whole drawing, 660 by 450, would not fill it.
 */
internal fun splashScale(width: Float, height: Float) =
    max(min(width / 180f, height / 300f), max(width / 660f, height / 450f))

/** The scenes of a day's season, which half the launches pick from. */
internal fun scenesInSeason(seasons: String, day: String): List<String> {
    val all = JSONArray(seasons)
    return (0 until all.length()).map(all::getJSONArray)
        .filter { it.getString(0) <= day && day <= it.getString(1) }
        .flatMap { season -> season.getJSONArray(2).let { names -> List(names.length(), names::getString) } }
}

/**
 * The splash: an episode of the Bible, another each launch, around the app
 * icon's book. It takes over from the system's splash, which can only show an
 * icon on one colour, and stays until the web app says the page is ready
 * (NativeShellService). The scenes are native-splash/scenes, written by
 * scripts/build-splash-scenes.mjs.
 */
@SuppressLint("ViewConstructor")
class SplashView private constructor(context: Context, scene: JSONObject) : View(context) {
    private val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
        Configuration.UI_MODE_NIGHT_YES
    private val moves = ValueAnimator.areAnimatorsEnabled()
    private val scene = Group(JSONObject().put("k", scene.getJSONArray("k")))
    private var start = 0L

    /** The system's splash, while it is still there. */
    private var system: SplashScreenViewProvider? = null

    private fun removeSystem() {
        system?.remove()
        system = null
        start = 0L
        invalidate()
    }

    /**
     * Until the system hands its splash over, what that shows: it takes it down
     * a moment before, and what is drawn here is seen between the two.
     */
    private val logo = context.getDrawable(R.drawable.splash_logo)
    private var handedOver = false
    private var waiting = false

    private fun drawLogo(canvas: Canvas) {
        val half = (ICON_DP * resources.displayMetrics.density / 2).toInt()
        canvas.drawColor(context.getColor(R.color.splash_background))
        logo?.setBounds(width / 2 - half, height / 2 - half, width / 2 + half, height / 2 + half)
        logo?.draw(canvas)
        // Android starts some launches without its splash, and then never hands one over.
        if (!waiting) postDelayed(::handOver, HAND_OVER_MS)
        waiting = true
    }

    private fun handOver() {
        handedOver = true
        invalidate()
    }

    /** The part of the opening picture shown so far, and where its book is, while the logo opens out into it. */
    private class Opening(val frame: Path, val bookX: Float, val bookY: Float, val scale: Float)

    private var opening: Opening? = null

    /** The logo's frame grows into the whole screen, and its picture into the opening one. */
    private fun openFrom(icon: View) {
        val density = resources.displayMetrics.density
        val closed = LOGO_BOOK * LOGO_DP * density / (BOOK_WIDTH * unit())
        val right = LOGO_RIGHT * unit()
        val half = LOGO_DP * density / 2
        val at = IntArray(2).also(icon::getLocationInWindow)
        val iconX = at[0] + icon.width / 2f
        val iconY = at[1] + icon.height / 2f
        val endY = height / 2f - BOOK_ABOVE * unit()
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = OPEN_MS
            interpolator = EASE_OUT
            addUpdateListener {
                val part = it.animatedFraction
                val between = { from: Float, to: Float -> from + (to - from) * part }
                val scale = between(closed, 1f)
                val bookX = between(iconX - right * closed, width / 2f)
                val bookY = between(iconY, endY)
                val corner = between(half * LOGO_CORNER, 0f)
                val frame = Path().apply {
                    addRoundRect(
                        between(iconX - half, 0f), between(iconY - half, 0f),
                        between(iconX + half, width.toFloat()), between(iconY + half, height.toFloat()),
                        corner, corner, Path.Direction.CW,
                    )
                }
                opening = Opening(frame, bookX, bookY, scale)
                icon.scaleX = scale / closed
                icon.scaleY = scale / closed
                icon.translationX = bookX + right * scale - iconX
                icon.translationY = bookY - iconY
                alpha = min(1f, part / LOGO_GONE)
                invalidate()
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    opening = null
                    alpha = 1f
                    removeSystem()
                }
            })
            start()
        }
    }

    private var leaving = false
    private var fading = false
    private val gone = mutableListOf<() -> Unit>()

    /** For how long the scene is seen at least. */
    private var seen = SEEN_MS

    /** Once the scene has come in and been seen for long enough. */
    private fun leave() {
        val left = start + seen - SystemClock.uptimeMillis()
        if (start == 0L || system != null || left > 0) {
            postDelayed(::leave, left.coerceAtLeast(16))
            return
        }
        fading = true
        uncover()
        animate().alpha(0f).setDuration(FADE_MS)
            .withEndAction {
                (parent as? ViewGroup)?.removeView(this)
                gone.forEach { it() }
            }
    }

    /** Puts the window's own background back. */
    private var uncover = {}

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        // The page under it isn't there to be touched yet.
        isClickable = true
    }

    /** Over the whole window: with an older WebView, Capacitor pads it by the system bars. */
    override fun layout(left: Int, top: Int, right: Int, bottom: Int) {
        val window = parent as View
        super.layout(0, 0, window.width, window.height)
    }

    private fun unit() = splashScale(width.toFloat(), height.toFloat())

    override fun onDraw(canvas: Canvas) {
        if (!handedOver) return drawLogo(canvas)
        // The clock starts with the opening picture on the whole screen.
        if (start == 0L || system != null) start = drawingTime + BOOK_MS
        val early = start - drawingTime
        val seconds = when {
            early > 0 -> 0f
            moves -> -early / 1000f
            else -> Float.POSITIVE_INFINITY
        }
        opening?.let {
            canvas.clipPath(it.frame)
            canvas.translate(it.bookX, it.bookY)
            canvas.scale(it.scale, it.scale)
            canvas.translate(-width / 2f, BOOK_ABOVE * unit() - height / 2f)
        }
        canvas.translate(width / 2f, height / 2f)
        canvas.scale(unit(), unit())
        canvas.translate(-MIDDLE_X, -MIDDLE_Y)
        scene.draw(canvas, seconds, 1f)
        if (moves) postInvalidateOnAnimation() else if (early > 0) postInvalidateDelayed(early)
    }

    private abstract inner class Node(json: JSONObject) {
        protected val opacity = json.optDouble("o", 1.0).toFloat()
        private val time = json.optJSONArray("t")?.floats()

        /** How far its entrance has got, eased. */
        protected fun progress(seconds: Float): Float {
            val (at, length) = time ?: return 1f
            return EASE_OUT.getInterpolation(((seconds - at) / length).coerceIn(0f, 1f))
        }

        abstract fun draw(canvas: Canvas, seconds: Float, alpha: Float)
    }

    private inner class Group(json: JSONObject) : Node(json) {
        private val children = json.getJSONArray("k").objects().map { if (it.has("k")) Group(it) else Shape(it) }
        private val matrix = json.optJSONArray("m")?.floats()?.let { (a, b, c, d, e) ->
            Matrix().apply { setValues(floatArrayOf(a, c, e, b, d, json.getJSONArray("m").getDouble(5).toFloat(), 0f, 0f, 1f)) }
        }
        private val pivot = json.optJSONArray("v")?.floats() ?: floatArrayOf(0f, 0f)
        private val from = json.optJSONObject("e")
        private val loop = json.optJSONObject("l")
        private val fromX = start("x", 0f)
        private val fromY = start("y", 0f)
        private val fromTurn = start("r", 0f)
        private val fromScaleX = start("sx", 1f)
        private val fromScaleY = start("sy", 1f)
        private val fromOpacity = start("o", 1f)
        private val loopKey = loop?.getString("p")
        private val loopLow = loop?.getDouble("a")?.toFloat() ?: 0f
        private val loopHigh = loop?.getDouble("b")?.toFloat() ?: 0f
        private val loopLength = loop?.getDouble("d")?.toFloat() ?: 1f
        private val loopPhase = loop?.getDouble("h")?.toFloat() ?: 0f

        private fun start(key: String, rest: Float) = from?.optDouble(key, rest.toDouble())?.toFloat() ?: rest

        override fun draw(canvas: Canvas, seconds: Float, alpha: Float) {
            val left = 1 - progress(seconds)
            var visible = alpha * opacity * (1 + (fromOpacity - 1) * left)
            val saved = canvas.save()
            matrix?.let(canvas::concat)
            if (left > 0) {
                move(
                    canvas, fromX * left, fromY * left, fromTurn * left,
                    1 + (fromScaleX - 1) * left, 1 + (fromScaleY - 1) * left,
                )
            }
            if (loopKey != null && seconds.isFinite()) {
                // There and back.
                val turn = abs(((seconds + loopPhase) / loopLength + 1).mod(2f) - 1)
                val value = loopLow + (loopHigh - loopLow) * EASE_BOTH.getInterpolation(turn)
                when (loopKey) {
                    "x" -> canvas.translate(value, 0f)
                    "y" -> canvas.translate(0f, value)
                    "r" -> canvas.rotate(value, pivot[0], pivot[1])
                    "s" -> canvas.scale(value, value, pivot[0], pivot[1])
                    "o" -> visible *= value
                }
            }
            if (visible > 0) for (child in children) child.draw(canvas, seconds, visible)
            canvas.restoreToCount(saved)
        }

        private fun move(canvas: Canvas, x: Float, y: Float, turn: Float, scaleX: Float, scaleY: Float) {
            canvas.translate(x, y)
            canvas.rotate(turn, pivot[0], pivot[1])
            canvas.scale(scaleX, scaleY, pivot[0], pivot[1])
        }
    }

    private inner class Shape(json: JSONObject) : Node(json) {
        private val path: Path = PathParser.createPathFromPathData(json.getString("d"))
        private val fill = json.optJSONObject("f")?.let(::paint)
        private val stroke = json.optJSONObject("s")?.let(::paint)?.apply {
            style = Paint.Style.STROKE
            strokeWidth = json.getDouble("w").toFloat()
            if (json.has("c")) strokeCap = Paint.Cap.ROUND
            if (json.has("j")) strokeJoin = Paint.Join.ROUND
        }
        private val fillAlpha = fill?.alpha ?: 0
        private val strokeAlpha = stroke?.alpha ?: 0

        /** Only of a line that draws itself. */
        private val measure = if (json.has("t")) PathMeasure(path, false) else null
        private val drawn = Path()

        override fun draw(canvas: Canvas, seconds: Float, alpha: Float) {
            fill?.let {
                it.alpha = (fillAlpha * alpha * opacity).toInt()
                canvas.drawPath(path, it)
            }
            stroke?.let {
                it.alpha = (strokeAlpha * alpha * opacity).toInt()
                val progress = progress(seconds)
                if (measure == null || progress == 1f) {
                    canvas.drawPath(path, it)
                } else if (progress > 0) {
                    drawn.rewind()
                    measure.getSegment(0f, measure.length * progress, drawn, true)
                    canvas.drawPath(drawn, it)
                }
            }
        }

        private fun paint(json: JSONObject): Paint {
            val colors = json.getJSONArray("c")
            val color = { stop: Int -> colors.getInt(stop * 2 + if (dark) 1 else 0) }
            val ends = json.optJSONArray("g")?.floats()
            return Paint(Paint.ANTI_ALIAS_FLAG).apply {
                if (ends == null) {
                    this.color = color(0)
                } else {
                    shader = if (ends.size == 3) {
                        RadialGradient(ends[0], ends[1], ends[2], color(0), color(1), Shader.TileMode.CLAMP)
                    } else {
                        LinearGradient(ends[0], ends[1], ends[2], ends[3], color(0), color(1), Shader.TileMode.CLAMP)
                    }
                }
            }
        }
    }

    companion object {
        /** The middle of a drawing. */
        private const val MIDDLE_X = 90f
        private const val MIDDLE_Y = 195f

        /** The book the drawings open on: its width, and its middle above the screen's. */
        private const val BOOK_WIDTH = 108f
        private const val BOOK_ABOVE = 2.55f

        /** The logo in the system's splash (drawable/splash_logo.xml), and its book's share of its width. */
        private const val LOGO_DP = 148f
        private const val LOGO_BOOK = 370 / 512f

        /** The logo's middle, right of its book's, and its corners' share of half its width. */
        private const val LOGO_RIGHT = 1.17f
        private const val LOGO_CORNER = 0.38f

        /** How far it has opened when only the opening picture is left. */
        private const val LOGO_GONE = 0.4f

        /** What the system draws an icon in. */
        private const val ICON_DP = 288
        private const val HAND_OVER_MS = 500L
        private const val OPEN_MS = 250L
        private const val FADE_MS = 200L
        private const val BOOK_MS = 750L
        private const val SEEN_MS = 2500L
        private const val FOLDER = "scenes"
        private const val SHOWN = "splashShown"

        private val EASE_OUT = PathInterpolator(0f, 0f, 0.58f, 1f)
        private val EASE_BOTH = PathInterpolator(0.42f, 0f, 0.58f, 1f)

        /** Over the activity's page and bars; the system's splash turns into it. */
        @JvmStatic
        fun show(activity: Activity, system: SplashScreen) {
            val files = activity.assets.list(FOLDER).orEmpty()
            // `--es splashScene natal` on the launch intent picks one, for checking it.
            val wanted = activity.intent?.getStringExtra("splashScene")
            val read = { path: String -> activity.assets.open(path).bufferedReader().use { it.readText() } }
            val season = scenesInSeason(read("seasons.json"), LocalDate.now().toString())
            val likelier = files.filter { it.removeSuffix(".json") in season }
            val file = files.find { it == "$wanted.json" }
                ?: likelier.takeIf { Random.nextBoolean() }?.randomOrNull() ?: files.randomOrNull() ?: return
            // The first start of all shows the opening picture alone; an episode comes with the next.
            val shown = activity.getPreferences(Context.MODE_PRIVATE)
            val isFirst = wanted == null && !shown.getBoolean(SHOWN, false)
            if (isFirst) shown.edit().putBoolean(SHOWN, true).apply()
            val json = read(if (isFirst) "still.json" else "$FOLDER/$file")
            val splash = SplashView(activity, JSONObject(json))
            if (isFirst) splash.seen = 0L
            splash.id = R.id.splash
            val window = activity.window.decorView as ViewGroup
            window.clipToPadding = false
            splash.uncover = { window.clipToPadding = true }
            window.addView(
                splash,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
            system.setOnExitAnimationListener { provider ->
                // Too late: the splash is on its way out, or gone.
                if (splash.fading) return@setOnExitAnimationListener provider.remove()
                splash.alpha = 0f
                splash.system = provider
                splash.handOver()
                // Around the system's splash, which that padding insets too.
                val before = window.background
                val plain = ColorDrawable(activity.getColor(R.color.splash_background))
                window.setBackgroundKeepingPadding(plain)
                splash.uncover = {
                    window.clipToPadding = true
                    // Unless Capacitor has given it the page's colour since, or ChromeController its strips.
                    val untouched = window.background === plain &&
                        plain.color == activity.getColor(R.color.splash_background)
                    if (untouched) window.setBackgroundKeepingPadding(before)
                }
                splash.bringToFront()
                // Android leaves the icon out of some launches, and then this throws.
                val icon = runCatching { provider.iconView }.getOrNull()
                if (icon == null || splash.width == 0) {
                    splash.animate().alpha(1f).setDuration(FADE_MS).withEndAction(splash::removeSystem)
                } else {
                    splash.openFrom(icon)
                }
            }
        }

        /** For what would open over it: a sheet would cover the scene. */
        fun whenGone(activity: Activity, action: () -> Unit) {
            activity.findViewById<SplashView>(R.id.splash)?.gone?.add(action) ?: action()
        }

        fun hide(activity: Activity) {
            val splash = activity.findViewById<SplashView>(R.id.splash) ?: return
            if (splash.leaving) return
            splash.leaving = true
            splash.leave()
        }

        private fun JSONArray.floats() = FloatArray(length()) { getDouble(it).toFloat() }
        private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
    }
}
