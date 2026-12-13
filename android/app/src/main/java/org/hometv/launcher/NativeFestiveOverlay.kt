package org.hometv.launcher

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.SystemClock
import android.view.View
import kotlin.math.sin
import kotlin.random.Random

/**
 * Falling snow and a twinkling light garland above the home surface. A separate
 * view, so its ~30 fps redraw never re-records the dashboard underneath.
 */
class NativeFestiveOverlay(context: Context) : View(context) {
    private class Flake(val x: Float, val y: Float, val speed: Float, val size: Float, val drift: Float, val phase: Float, val alpha: Int)

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val wire = Path()
    private val flakes = Random(24).let { r -> List(64) { Flake(r.nextFloat() * WIDTH, r.nextFloat() * HEIGHT, 14f + r.nextFloat() * 22f, 1.2f + r.nextFloat() * 2.4f, 6f + r.nextFloat() * 14f, r.nextFloat() * 6.3f, 110 + r.nextInt(110)) } }
    private val bulbColors = intArrayOf(Color.rgb(236, 72, 72), Color.rgb(246, 196, 84), Color.rgb(78, 196, 120), Color.rgb(96, 160, 246))
    private var running = false
    var dark = true

    init { isFocusable = false; isClickable = false; importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

    fun setRunning(value: Boolean) {
        if (running == value) return
        running = value
        visibility = if (value) VISIBLE else GONE
        if (value) invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if (!running || width <= 0 || height <= 0) return
        val scale = NativeRenderPolicy.geometry(width, height).scale
        val saved = canvas.save()
        canvas.translate((width - WIDTH * scale) / 2f, (height - HEIGHT * scale) / 2f); canvas.scale(scale, scale)
        val t = SystemClock.uptimeMillis() / 1000f
        drawGarland(canvas, t)
        drawSnow(canvas, t)
        canvas.restoreToCount(saved)
        postInvalidateDelayed(33)
    }

    private fun drawSnow(c: Canvas, t: Float) {
        for (f in flakes) {
            val y = (f.y + t * f.speed) % (HEIGHT + 20f) - 10f
            val x = f.x + sin(t * .6f + f.phase) * f.drift
            if (!dark) { paint.color = Color.argb(f.alpha / 3, 70, 92, 126); c.drawCircle(x, y, f.size + .8f, paint) }
            paint.color = Color.argb(f.alpha, 255, 255, 255); c.drawCircle(x, y, f.size, paint)
        }
    }

    /** Wire sags between hooks; bulbs hang along the sag and pulse out of phase. */
    private fun drawGarland(c: Canvas, t: Float) {
        val span = 180f; val sag = 14f
        wire.reset(); wire.moveTo(0f, 2f)
        var x = 0f
        while (x < WIDTH) { wire.quadTo(x + span / 2f, 2f + sag * 2f, x + span, 2f); x += span }
        paint.style = Paint.Style.STROKE; paint.strokeWidth = 1.4f; paint.color = if (dark) Color.argb(150, 40, 52, 44) else Color.argb(170, 52, 74, 60)
        c.drawPath(wire, paint); paint.style = Paint.Style.FILL
        var index = 0; var bx = span / 10f
        while (bx < WIDTH) {
            val u = (bx % span) / span
            val by = 2f + sag * 4f * u * (1f - u) // the quad curve's height at u
            val color = bulbColors[index % bulbColors.size]
            val glow = .55f + .45f * sin(t * 1.4f + index * 1.7f)
            paint.color = Color.argb((70 * glow).toInt(), Color.red(color), Color.green(color), Color.blue(color)); c.drawCircle(bx, by + 8f, 11f, paint)
            paint.color = Color.argb((150 + 105 * glow).toInt(), Color.red(color), Color.green(color), Color.blue(color)); c.drawRoundRect(bx - 3.2f, by + 2f, bx + 3.2f, by + 13f, 3.2f, 3.2f, paint)
            bx += span / 5f; index++
        }
    }

    private companion object { const val WIDTH = 1440f; const val HEIGHT = 810f }
}
