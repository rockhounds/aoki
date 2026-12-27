package expo.modules.aokismoothcorners

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.sign
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SmoothCurveTest {
  private class Joint(val x: Double, val y: Double, val direction: Double, val curvature: Double)

  /** Each piece of the outline by its two ends. */
  private class Drawn : Pen {
    val pieces = ArrayList<Pair<Joint, Joint>>()
    val points = ArrayList<Pair<Double, Double>>()
    private var x = 0.0
    private var y = 0.0
    private var startX = 0.0
    private var startY = 0.0

    override fun moveTo(x: Float, y: Float) {
      this.x = x.toDouble()
      this.y = y.toDouble()
      startX = this.x
      startY = this.y
    }

    override fun lineTo(x: Float, y: Float) = line(x.toDouble(), y.toDouble())

    private fun line(toX: Double, toY: Double) {
      if (hypot(toX - x, toY - y) > 1e-3) {
        val direction = atan2(toY - y, toX - x)
        pieces += Joint(x, y, direction, 0.0) to Joint(toX, toY, direction, 0.0)
      }
      x = toX
      y = toY
    }

    override fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float) {
      val xs = doubleArrayOf(x, x1.toDouble(), x2.toDouble(), x3.toDouble())
      val ys = doubleArrayOf(y, y1.toDouble(), y2.toDouble(), y3.toDouble())
      fun at(t: Double): Joint {
        val s = 1 - t
        fun value(p: DoubleArray) = s * s * s * p[0] + 3 * s * s * t * p[1] + 3 * s * t * t * p[2] + t * t * t * p[3]
        fun speed(p: DoubleArray) =
          3 * (s * s * (p[1] - p[0]) + 2 * s * t * (p[2] - p[1]) + t * t * (p[3] - p[2]))
        fun change(p: DoubleArray) = 6 * (s * (p[2] - 2 * p[1] + p[0]) + t * (p[3] - 2 * p[2] + p[1]))
        val (dx, dy) = speed(xs) to speed(ys)
        return Joint(
          value(xs),
          value(ys),
          atan2(dy, dx),
          (dx * change(ys) - dy * change(xs)) / Math.pow(hypot(dx, dy), 3.0)
        )
      }
      pieces += at(0.0) to at(1.0)
      for (i in 0..20) at(i / 20.0).let { points += it.x to it.y }
      x = xs[3]
      y = ys[3]
    }

    override fun close() = line(startX, startY)
  }

  private fun draw(width: Float, height: Float, radii: FloatArray, clockwise: Boolean = true): Drawn? {
    val drawn = Drawn()
    return drawn.takeIf { SmoothCurve.draw(it, 0f, 0f, width, height, radii, clockwise) }
  }

  private fun all(radius: Float) = FloatArray(8) { radius }

  private fun turned(from: Double, to: Double): Double {
    val turn = abs(from - to) % (2 * PI)
    return minOf(turn, 2 * PI - turn)
  }

  @Test
  fun neitherDirectionNorCurvatureJumps() {
    val shapes = listOf(
      Triple(400f, 300f, all(50f)),
      Triple(400f, 130f, all(50f)),
      Triple(400f, 300f, floatArrayOf(60f, 60f, 20f, 20f, 90f, 90f, 40f, 40f))
    )
    for ((width, height, radii) in shapes) for (clockwise in listOf(true, false)) {
      val pieces = draw(width, height, radii, clockwise)!!.pieces
      pieces.forEachIndexed { index, (_, end) ->
        val next = pieces[(index + 1) % pieces.size].first
        assertEquals(end.x, next.x, 1e-3)
        assertEquals(end.y, next.y, 1e-3)
        assertEquals("direction at ${end.x}, ${end.y}", 0.0, turned(end.direction, next.direction), 1e-3)
        assertEquals("curvature at ${end.x}, ${end.y}", end.curvature, next.curvature, 1e-3)
      }
      val sign = if (clockwise) 1 else -1
      assertTrue(pieces.all { it.first.curvature * sign > -1e-4 })
    }
  }

  /** Its points as Skia has them when it asks whether a path is convex: every turn has to go one way. */
  private class Turns : Pen {
    private val points = ArrayList<Pair<Float, Float>>()

    override fun moveTo(x: Float, y: Float) = lineTo(x, y)
    override fun lineTo(x: Float, y: Float) {
      if (points.lastOrNull() != x to y) points += x to y
    }
    override fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float) {
      lineTo(x1, y1)
      lineTo(x2, y2)
      lineTo(x3, y3)
    }
    override fun close() = lineTo(points[0].first, points[0].second)

    fun signs(): Set<Float> {
      val steps = points.zipWithNext { (ax, ay), (bx, by) -> bx - ax to by - ay }
      return (steps + steps.first()).zipWithNext { (ax, ay), (bx, by) -> sign(ax * by - ay * bx) }.toSet() - 0f
    }
  }

  @Test
  fun skiaSeesAConvexShape() {
    for (clockwise in listOf(true, false)) for (i in 0..400) {
      val radius = 6f + i * 0.37f
      val at = i * 5.3f
      val shapes = listOf(all(radius), floatArrayOf(radius, radius, radius, radius, 0f, 0f, 0f, 0f))
      for (radii in shapes) for (height in listOf(2 * radius, 2.3f * radius, 1500f)) {
        val turns = Turns()
        SmoothCurve.draw(turns, at, at, at + 900f, at + height, radii, clockwise)
        assertEquals("$radius, $height, ${radii.toList()}", setOf(if (clockwise) 1f else -1f), turns.signs())
      }
    }
  }

  @Test
  fun aPillHasRoundEndsThatEaseIntoItsLongSidesOnly() {
    val drawn = draw(400f, 100f, all(50f))!!
    val radii = drawn.points.map { (x, y) ->
      if (x < 200) hypot(x - 50, y - 50) else hypot(x - 350, y - 50)
    }.zip(drawn.points)
    // The outermost point of each end is where Android's is.
    assertEquals(0.0, drawn.points.minOf { it.first }, 0.01)
    assertEquals(400.0, drawn.points.maxOf { it.first }, 0.01)
    assertTrue(radii.filter { (_, point) -> point.first < 25 }.all { (radius, _) -> abs(radius - 50) < 0.1 })
  }

  @Test
  fun whatHasNoRoomIsLeftToAndroid() {
    assertFalse(draw(100f, 100f, all(50f)) != null)
    assertFalse("shrunk to a circle", draw(100f, 100f, all(999f)) != null)
    assertFalse(draw(100f, 100f, all(0f)) != null)
    assertFalse(draw(0f, 100f, all(10f)) != null)
  }

  @Test
  fun theCurveStaysInTheRectangleAndNearTheCircle() {
    val drawn = draw(400f, 300f, all(50f))!!
    assertTrue(drawn.points.all { (x, y) -> x in -1e-3..400.001 && y in -1e-3..300.001 })
    val inner = drawn.points.filter { (x, y) -> x < 50 && y < 50 }
    // The middle of the corner is the circle's.
    assertEquals(50.0, inner.minOf { (x, y) -> hypot(x - 50, y - 50) }.coerceAtLeast(49.99), 0.02)
  }

  /** How far inside a rounded rectangle a point is, near its edge. */
  private fun Ellipses.depth(x: Double, y: Double): Double {
    val dx = minOf(x - left, right - x)
    val dy = minOf(y - top, bottom - y)
    if (dx >= rx || dy >= ry) return minOf(dx, dy)
    val u = (rx - dx) / rx
    val v = (ry - dy) / ry
    return (1 - (u * u + v * v)) / (2 * hypot(u / rx, v / ry))
  }

  @Test
  fun aClipOfRoundedRectanglesFollowsTheCurve() {
    val r = 70f
    val shapes = listOf(
      Triple(900f, 1500f, all(r)),
      Triple(900f, 170f, all(r)),
      Triple(900f, 140f, all(r)),
      Triple(900f, 1500f, floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)),
      Triple(900f, 80f, floatArrayOf(0f, 0f, 0f, 0f, r, r, r, r)),
      Triple(900f, 1500f, floatArrayOf(r, r, 0f, 0f, 0f, 0f, r, r)),
      Triple(900f, 1500f, floatArrayOf(0f, 0f, r, r, 0f, 0f, 0f, 0f))
    )
    for ((width, height, radii) in shapes) {
      val what = "$width x $height, ${radii.toList()}"
      val around = SmoothCurve.around(0f, 0f, width, height, radii)!!
      assertTrue(what, around.isNotEmpty())
      for ((x, y) in draw(width, height, radii)!!.points) {
        // Android's shape: each round corner on its own, in a rectangle without the others.
        val android = (0..3).filter { radii[2 * it] > 0 }.minOf {
          val left = if (it == 0 || it == 3) 0f else -width
          val top = if (it < 2) 0f else -height
          Ellipses(left, top, left + 2 * width, top + 2 * height, r, r).depth(x, y)
        }
        val depth = minOf(android, around.minOf { it.depth(x, y) })
        assertEquals("$what at $x, $y", 0.0, depth, 0.004 * r)
      }
    }
    assertEquals(null, SmoothCurve.around(0f, 0f, 900f, 900f, floatArrayOf(r, r, 0f, 0f, r, r, 0f, 0f)))
    assertEquals(null, SmoothCurve.around(0f, 0f, 900f, 900f, floatArrayOf(r, r, 20f, 20f, r, r, r, r)))
  }
}
