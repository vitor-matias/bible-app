package org.capuchinhos.biblia

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.drawable.ColorDrawable
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import androidx.core.graphics.PathParser
import androidx.core.splashscreen.SplashScreen
import androidx.core.splashscreen.SplashScreenViewProvider
import org.capuchinhos.biblia.chrome.setBackgroundKeepingPadding
import kotlin.math.max
import kotlin.math.min

/**
 * Pixels per unit of the picture: every screen shows its safe area, 180 by 300,
 * unless it is so long that the whole picture, 660 by 450, would not fill it.
 */
internal fun splashScale(width: Float, height: Float) =
    max(min(width / 180f, height / 300f), max(width / 660f, height / 450f))

/**
 * The splash: the app icon's landscape and book. It takes over from the
 * system's splash, which can only show an icon on one colour, and stays until
 * the web app says the page is ready (NativeShellService).
 */
@SuppressLint("ViewConstructor")
class SplashView private constructor(context: Context) : View(context) {
    private val picture = PICTURE.map { (path, color) ->
        PathParser.createPathFromPathData(path) to
            Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = context.getColor(color) }
    }
    private var drawn = false

    /** The system's splash, while it is still there. */
    private var system: SplashScreenViewProvider? = null

    private fun removeSystem() {
        system?.remove()
        system = null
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

    /** Once the picture is on the whole screen. */
    private fun leave() {
        if (!drawn || !handedOver || system != null) {
            postDelayed(::leave, 16)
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
        drawn = true
        if (!handedOver) return drawLogo(canvas)
        opening?.let {
            canvas.clipPath(it.frame)
            canvas.translate(it.bookX, it.bookY)
            canvas.scale(it.scale, it.scale)
            canvas.translate(-width / 2f, BOOK_ABOVE * unit() - height / 2f)
        }
        canvas.translate(width / 2f, height / 2f)
        canvas.scale(unit(), unit())
        canvas.translate(-MIDDLE_X, -MIDDLE_Y)
        for ((path, paint) in picture) canvas.drawPath(path, paint)
    }

    companion object {
        /** The middle of the picture. */
        private const val MIDDLE_X = 90f
        private const val MIDDLE_Y = 195f

        /** The book: its width, and its middle above the screen's. */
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

        private val EASE_OUT = PathInterpolator(0f, 0f, 0.58f, 1f)

        /** The launch screen's picture on iOS, and #web-splash in index.html. */
        private val PICTURE = listOf(
            "M-240 -30H420V420H-240Z" to R.color.splash_sky,
            "M96 159a54 54 0 1 1 108 0a54 54 0 1 1 -108 0Z" to R.color.splash_disc,
            "M-240 228C-200 205 -160 250 -120 236C-80 222 -20 251 0 232C34 200 72 214 100 232C128 250 150 206 180 222C210 238 250 200 300 222C340 240 380 210 420 224V420H-240Z"
                to R.color.splash_hills,
            // The book, its cross and the ribbon.
            "M36 143.99H86.21V240.9H36ZM90 143.99H144V240.9H90Z" to R.color.splash_book,
            "M70.44 162.67H86.21V174.05H70.44ZM90 143.99H101.38V162.67H120.65V174.05H101.38V240.9H90Z" to R.color.splash_cross,
            "M70.44 240.9H76.57V255.2H70.44Z" to R.color.splash_ribbon,
        )

        /** Over the activity's page and bars; the system's splash turns into it. */
        @JvmStatic
        fun show(activity: Activity, system: SplashScreen) {
            val splash = SplashView(activity)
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

        /** For what would open over it, such as a sheet. */
        fun whenGone(activity: Activity, action: () -> Unit) {
            activity.findViewById<SplashView>(R.id.splash)?.gone?.add(action) ?: action()
        }

        fun hide(activity: Activity) {
            val splash = activity.findViewById<SplashView>(R.id.splash) ?: return
            if (splash.leaving) return
            splash.leaving = true
            splash.leave()
        }
    }
}
