package expo.modules.aokismoothcorners

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.tan

/** What draws the curve: a `Path`, or a test. */
internal interface Pen {
  fun moveTo(x: Float, y: Float)
  fun lineTo(x: Float, y: Float)
  fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float)
  fun close()
}

/** A rounded rectangle, each corner of which is a quarter of an ellipse. */
internal class Ellipses(
  val left: Float,
  val top: Float,
  val right: Float,
  val bottom: Float,
  val rx: Float,
  val ry: Float
)

/**
 * A rounded rectangle whose edges ease into their corners. Between a side and the arc of the
 * corner is a cubic that starts without curvature and ends with the arc's, so nowhere does the
 * direction or the curvature jump. The cubic turns by an angle that is larger where the side
 * has more room: at most it reaches 1.53 radii along the side, as iOS's corners do.
 */
internal object SmoothCurve {
  private const val REACH = 1.528665
  private const val STEPS = 5
  /**
   * Pixels by which the ends of the arc stand out. Skia draws a convex path on the GPU, others
   * often on the CPU, and a turn the wrong way in the last digit makes a path not convex to it.
   */
  private const val OUT = 0.004
  // Fitted, for `around`: how much longer than the radius the long half of an ellipse is, for the
  // reach beyond it, and the short half.
  private const val LONG = 0.34
  private const val SHORT = 0.66

  /**
   * `radii` are Android's: x and y of the top left, top right, bottom right and bottom left.
   * False if nothing would differ from Android's own shape. Then nothing was drawn.
   */
  fun draw(
    pen: Pen,
    left: Float,
    top: Float,
    right: Float,
    bottom: Float,
    radii: FloatArray,
    clockwise: Boolean
  ): Boolean {
    val width = (right - left).toDouble()
    val height = (bottom - top).toDouble()
    if (!(width > 0 && height > 0)) return false
    val r = fitted(width, height, radii)
    val above = turn(width, r[0] + r[2])
    val after = turn(height, r[3] + r[5])
    val below = turn(width, r[4] + r[6])
    val before = turn(height, r[7] + r[1])
    if (above == 0.0 && after == 0.0 && below == 0.0 && before == 0.0) return false

    val l = left.toDouble()
    val t = top.toDouble()
    val corners = arrayOf(
      Corner(l + width, t, -r[2], 0.0, 0.0, r[3], above, after),
      Corner(l + width, t + height, 0.0, -r[5], -r[4], 0.0, after, below),
      Corner(l, t + height, r[6], 0.0, 0.0, -r[7], below, before),
      Corner(l, t, 0.0, r[1], r[0], 0.0, before, above)
    )
    if (clockwise) {
      corners.forEachIndexed { index, corner -> corner.draw(pen, index == 0) }
    } else {
      for (index in corners.indices.reversed()) corners[index].reversed().draw(pen, index == corners.lastIndex)
    }
    pen.close()
    return true
  }

  /** Too large for their sides, all radii shrink alike, as Android has it. */
  private fun fitted(width: Double, height: Double, radii: FloatArray): DoubleArray {
    val r = DoubleArray(8) { max(0.0, radii[it].toDouble()) }
    for (corner in 0..6 step 2) {
      if (r[corner] == 0.0 || r[corner + 1] == 0.0) {
        r[corner] = 0.0
        r[corner + 1] = 0.0
      }
    }
    val shrink = minOf(
      min(1.0, width / max(r[0] + r[2], width)),
      min(1.0, width / max(r[4] + r[6], width)),
      min(1.0, height / max(r[3] + r[5], height)),
      min(1.0, height / max(r[7] + r[1], height))
    )
    for (i in r.indices) r[i] *= shrink
    return r
  }

  /**
   * Rounded rectangles that, with Android's own, have the smooth shape in common, to 0.4 percent
   * of the radius. Null if the corners differ in a way that no such rectangles have.
   */
  fun around(left: Float, top: Float, right: Float, bottom: Float, radii: FloatArray): List<Ellipses>? {
    val width = (right - left).toDouble()
    val height = (bottom - top).toDouble()
    if (!(width > 0 && height > 0)) return null
    val r = fitted(width, height, radii)
    val radius = r.max()
    if (radius == 0.0 || r.any { it != 0.0 && abs(it - radius) > 1e-3 }) return null
    val (topLeft, topRight, bottomRight, bottomLeft) = List(4) { r[2 * it] != 0.0 }
    val rounded = listOf(topLeft, topRight, bottomRight, bottomLeft).count { it }
    if (rounded == 3 || rounded == 2 && topLeft == bottomRight) return null
    // Beyond a square corner the rectangle goes on, so that its own corner there is out of the way.
    val more = (2 * radius).toFloat()
    val l = if (topLeft || bottomLeft) left else left - more
    val t = if (topLeft || topRight) top else top - more
    val end = if (topRight || bottomRight) right else right + more
    val b = if (bottomLeft || bottomRight) bottom else bottom + more
    fun long(length: Double, corners: Int) = radius * (1 + LONG * (min(REACH, length / (corners * radius)) - 1))
    val along = long(width, if (topLeft && topRight || bottomLeft && bottomRight) 2 else 1)
    val down = long(height, if (topLeft && bottomLeft || topRight && bottomRight) 2 else 1)
    val short = (SHORT * radius).toFloat()
    return listOfNotNull(
      Ellipses(l, t, end, b, along.toFloat(), short).takeIf { along > radius * 1.001 },
      Ellipses(l, t, end, b, short, down.toFloat()).takeIf { down > radius * 1.001 }
    )
  }

  /** The tangent of half the angle that the cubics of a side turn by, 0 where there is no room. */
  private fun turn(length: Double, radii: Double): Double {
    if (radii <= 0) return 0.0
    val more = min(REACH, length / radii) - 1
    if (more < 1e-3) return 0.0
    // Newton on 1.25 h + 2.25 h³ = more, from above.
    var h = more / 1.25
    repeat(STEPS) { h -= (1.25 * h + 2.25 * h * h * h - more) / (1.25 + 6.75 * h * h) }
    return h
  }

  /**
   * At (`x`, `y`), between the side that comes in, along (`ax`, `ay`) from here, and the one
   * that goes out, along (`bx`, `by`). Both are one radius long.
   */
  private class Corner(
    private val x: Double,
    private val y: Double,
    private val ax: Double,
    private val ay: Double,
    private val bx: Double,
    private val by: Double,
    private val incoming: Double,
    private val outgoing: Double
  ) {
    fun reversed() = Corner(x, y, bx, by, ax, ay, outgoing, incoming)

    private fun px(u: Double, v: Double) = (x + u * ax + v * bx).toFloat()
    private fun py(u: Double, v: Double) = (y + u * ay + v * by).toFloat()

    fun draw(pen: Pen, isFirst: Boolean) {
      if (ax == 0.0 && ay == 0.0) {
        if (isFirst) pen.moveTo(px(0.0, 0.0), py(0.0, 0.0)) else pen.lineTo(px(0.0, 0.0), py(0.0, 0.0))
        return
      }
      val out = OUT / max(hypot(ax, ay), hypot(bx, by))
      val a = Ramp(incoming, out)
      val b = Ramp(outgoing, out)
      if (isFirst) pen.moveTo(px(a.start, 0.0), py(a.start, 0.0)) else pen.lineTo(px(a.start, 0.0), py(a.start, 0.0))
      if (incoming > 0) cubic(pen, a.first, 0.0, a.second, 0.0, a.along, a.across)
      val handle = 4.0 / 3 * tan((PI / 2 - a.angle - b.angle) / 4)
      cubic(
        pen,
        a.along - handle * cos(a.angle),
        a.across + handle * sin(a.angle),
        b.across + handle * sin(b.angle),
        b.along - handle * cos(b.angle),
        b.across,
        b.along
      )
      if (outgoing > 0) cubic(pen, 0.0, b.second, 0.0, b.first, 0.0, b.start)
    }

    private fun cubic(pen: Pen, u1: Double, v1: Double, u2: Double, v2: Double, u3: Double, v3: Double) =
      pen.cubicTo(px(u1, v1), py(u1, v1), px(u2, v2), py(u2, v2), px(u3, v3), py(u3, v3))
  }

  /** The cubic from a side to the arc, for a radius of 1: its points on the side, and its end. */
  private class Ramp(h: Double, out: Double) {
    val angle = 2 * atan(h)
    val second = 1 - h
    private val gap = 0.75 * h * (1 + h * h)
    val first = second + gap
    val start = first + 2 * gap
    private val end = if (h > 0) 1 + out else 1.0
    val along = 1 - end * sin(angle)
    val across = 1 - end * cos(angle)
  }
}
