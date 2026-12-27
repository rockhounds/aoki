package expo.modules.aokismoothcorners

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.Build
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.drawscope.DrawTransform
import java.util.Collections
import java.util.WeakHashMap
import kotlin.math.abs

private const val CORNERS = 8

/** Below this many pixels nobody can see the curve, and Android's own shape is faster. */
private const val LEAST_RADIUS = 6f

/** As large, but for rounding. */
private const val SAME = 0.05f

private class PathPen(private val path: Path) : Pen {
  override fun moveTo(x: Float, y: Float) = path.moveTo(x, y)
  override fun lineTo(x: Float, y: Float) = path.lineTo(x, y)
  override fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float) =
    path.cubicTo(x1, y1, x2, y2, x3, y3)
  override fun close() = path.close()
}

private fun add(path: Path, left: Float, top: Float, right: Float, bottom: Float, radii: FloatArray, clockwise: Boolean) =
  radii.any { it >= LEAST_RADIUS } &&
    SmoothCurve.draw(PathPen(path), left, top, right, bottom, radii, clockwise)

/** What a path was made of that is only there to clip. */
private class Rounded(val rect: RectF, val radii: FloatArray)

/** Stands in for Android's calls of the same names, which the Gradle plugin points here. */
object SmoothCorners {
  private val clips = Collections.synchronizedMap(WeakHashMap<Path, Rounded>())

  @JvmStatic
  fun drawRoundRect(canvas: Canvas, rect: RectF, rx: Float, ry: Float, paint: Paint) =
    drawRoundRect(canvas, rect.left, rect.top, rect.right, rect.bottom, rx, ry, paint)

  @JvmStatic
  @Suppress("LongParameterList") // Those of Canvas.
  fun drawRoundRect(
    canvas: Canvas,
    left: Float,
    top: Float,
    right: Float,
    bottom: Float,
    rx: Float,
    ry: Float,
    paint: Paint
  ) {
    val path = Path()
    if (add(path, left, top, right, bottom, floatArrayOf(rx, ry, rx, ry, rx, ry, rx, ry), true)) {
      canvas.drawPath(path, paint)
    } else {
      canvas.drawRoundRect(left, top, right, bottom, rx, ry, paint)
    }
  }

  @JvmStatic
  fun addRoundRect(path: Path, rect: RectF, radii: FloatArray, direction: Path.Direction) {
    val drawn = radii.size >= CORNERS &&
      add(path, rect.left, rect.top, rect.right, rect.bottom, radii, direction == Path.Direction.CW)
    if (!drawn) path.addRoundRect(rect, radii, direction)
  }

  /** The same, in the classes that clip with the path: `clipPath` then knows its shape. */
  @JvmStatic
  fun addRoundRectToClip(path: Path, rect: RectF, radii: FloatArray, direction: Path.Direction) {
    val isAlone = path.isEmpty
    addRoundRect(path, rect, radii, direction)
    if (isAlone && radii.size >= CORNERS && radii.any { it >= LEAST_RADIUS }) {
      clips[path] = Rounded(RectF(rect), radii.copyOf())
    } else {
      clips.remove(path)
    }
  }

  /**
   * Android clips to a rounded rectangle in the shader, and only what touches a corner. Any other
   * path it draws into a mask on the CPU, in every frame and for all that is inside. So this
   * clips to a few rounded rectangles that have the smooth shape in common.
   */
  @JvmStatic
  fun clipPath(canvas: Canvas, path: Path): Boolean {
    val made = clips[path] ?: return canvas.clipPath(path)
    val now = RectF()
    path.computeBounds(now, true)
    val rect = made.rect
    val isMoved = abs(now.width() - rect.width()) < SAME && abs(now.height() - rect.height()) < SAME
    val around = if (isMoved) SmoothCurve.around(now.left, now.top, now.right, now.bottom, made.radii) else null
    if (around == null) return canvas.clipPath(path)
    var shows = canvas.clipPath(Path().apply { addRoundRect(now, made.radii, Path.Direction.CW) })
    for (it in around) {
      shows = canvas.clipPath(
        Path().apply { addRoundRect(it.left, it.top, it.right, it.bottom, it.rx, it.ry, Path.Direction.CW) }
      )
    }
    return shows
  }

  @JvmStatic
  fun addRoundRect(path: Path, rect: RectF, rx: Float, ry: Float, direction: Path.Direction) =
    addRoundRect(path, rect, floatArrayOf(rx, ry, rx, ry, rx, ry, rx, ry), direction)
}

/** What Jetpack Compose's `RoundedCornerShape` returns, with smooth corners. */
object SmoothOutline {
  /**
   * Compose cuts the border of a shape that is a path half a pixel outside the shape. That
   * swells a toggle, and its bounds then cut the ends flat. Without the scale the cut is exact.
   */
  @JvmStatic
  @Suppress("UnusedParameter", "UNUSED_PARAMETER") // Those of DrawTransform.scale.
  fun keepScale(transform: DrawTransform, x: Float, y: Float, pivot: Long) = Unit

  @JvmStatic
  fun of(outline: Outline): Outline {
    // Before Android 13 an outline that is a path cannot clip.
    if (outline !is Outline.Rounded || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return outline
    val shape = outline.roundRect
    val radii = floatArrayOf(
      shape.topLeftCornerRadius.x, shape.topLeftCornerRadius.y,
      shape.topRightCornerRadius.x, shape.topRightCornerRadius.y,
      shape.bottomRightCornerRadius.x, shape.bottomRightCornerRadius.y,
      shape.bottomLeftCornerRadius.x, shape.bottomLeftCornerRadius.y
    )
    val path = Path()
    return if (add(path, shape.left, shape.top, shape.right, shape.bottom, radii, true)) {
      Outline.Generic(path.asComposePath())
    } else {
      outline
    }
  }
}
