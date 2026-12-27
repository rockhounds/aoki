package expo.modules.aokismoothcorners

import com.android.build.api.instrumentation.AsmClassVisitorFactory
import com.android.build.api.instrumentation.ClassContext
import com.android.build.api.instrumentation.ClassData
import com.android.build.api.instrumentation.FramesComputationMode
import com.android.build.api.instrumentation.InstrumentationParameters
import com.android.build.api.instrumentation.InstrumentationScope
import com.android.build.api.variant.AndroidComponentsExtension
import org.gradle.api.GradleException
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.objectweb.asm.ClassVisitor
import org.objectweb.asm.MethodVisitor
import org.objectweb.asm.Opcodes

private const val STAND_IN = "expo/modules/aokismoothcorners/SmoothCorners"
private const val OUTLINE_STAND_IN = "expo/modules/aokismoothcorners/SmoothOutline"
private const val OUTLINE = "androidx/compose/ui/graphics/Outline"
private const val TRANSFORM = "androidx/compose/ui/graphics/drawscope/DrawTransform"
private const val COMPOSE_BORDER = "androidx.compose.foundation.BorderModifierNode"
private const val COMPOSE_SHAPE = "androidx.compose.foundation.shape.RoundedCornerShape"
private const val REACT_NATIVE = "com.facebook.react.uimanager"

/** Classes that draw the app's shapes: a build in which one has no such call is a mistake. */
private val shapes = setOf(
  COMPOSE_SHAPE,
  COMPOSE_BORDER,
  "$REACT_NATIVE.BackgroundStyleApplicator",
  "$REACT_NATIVE.drawable.BackgroundDrawable",
  "$REACT_NATIVE.drawable.BackgroundImageDrawable",
  "$REACT_NATIVE.drawable.BorderDrawable",
  "$REACT_NATIVE.drawable.InsetBoxShadowDrawable",
  "$REACT_NATIVE.drawable.OutlineDrawable",
  "$REACT_NATIVE.drawable.OutsetBoxShadowDrawable"
)

/** Those of them that clip with a rounded path. */
private val clips = setOf(
  "$REACT_NATIVE.BackgroundStyleApplicator",
  "$REACT_NATIVE.drawable.BackgroundImageDrawable",
  "$REACT_NATIVE.drawable.BorderDrawable",
  "$REACT_NATIVE.drawable.InsetBoxShadowDrawable"
)

private val packages = listOf("expo.modules.aoki", "com.swmansion.enriched.markdown.", "words.editor.")

/** Points calls that draw rounded rectangles at `SmoothCorners`, in the classes named above. */
class SmoothCornersPlugin : Plugin<Project> {
  override fun apply(project: Project) {
    val components = project.extensions.getByType(AndroidComponentsExtension::class.java)
    components.onVariants(components.selector().all()) { variant ->
      variant.instrumentation.transformClassesWith(
        SmoothCornersVisitorFactory::class.java,
        InstrumentationScope.ALL
      ) {}
      variant.instrumentation.setAsmFramesComputationMode(FramesComputationMode.COPY_FRAMES)
    }
  }
}

abstract class SmoothCornersVisitorFactory : AsmClassVisitorFactory<InstrumentationParameters.None> {
  override fun isInstrumentable(classData: ClassData): Boolean = classData.className.let { name ->
    name in shapes ||
      packages.any(name::startsWith) && !name.startsWith("expo.modules.aokismoothcorners.")
  }

  override fun createClassVisitor(classContext: ClassContext, nextClassVisitor: ClassVisitor): ClassVisitor =
    SmoothCornersVisitor(
      instrumentationContext.apiVersion.get(),
      nextClassVisitor,
      classContext.currentClassData.className
    )
}

private class SmoothCornersVisitor(api: Int, next: ClassVisitor, private val className: String) :
  ClassVisitor(api, next) {
  private var found = 0
  private var clipped = 0

  override fun visitMethod(
    access: Int,
    name: String,
    descriptor: String,
    signature: String?,
    exceptions: Array<out String>?
  ): MethodVisitor {
    val next = super.visitMethod(access, name, descriptor, signature, exceptions)
    val isOutline = className == COMPOSE_SHAPE && descriptor.endsWith(")L$OUTLINE;") &&
      access and Opcodes.ACC_ABSTRACT == 0
    return when {
      isOutline -> Outlines(next)
      className == COMPOSE_BORDER -> Borders(next)
      else -> Calls(next)
    }
  }

  override fun visitEnd() {
    if (className in shapes && found == 0 || className in clips && clipped == 0) {
      throw GradleException(
        "aoki-smooth-corners: $className no longer draws its rounded corners the way " +
          "SmoothCornersPlugin.kt expects. See what it calls now, and change the plugin."
      )
    }
    super.visitEnd()
  }

  private inner class Outlines(next: MethodVisitor) : MethodVisitor(api, next) {
    override fun visitInsn(opcode: Int) {
      if (opcode == Opcodes.ARETURN) {
        found += 1
        super.visitMethodInsn(Opcodes.INVOKESTATIC, OUTLINE_STAND_IN, "of", "(L$OUTLINE;)L$OUTLINE;", false)
      }
      super.visitInsn(opcode)
    }
  }

  private inner class Borders(next: MethodVisitor) : MethodVisitor(api, next) {
    override fun visitMethodInsn(
      opcode: Int,
      owner: String,
      name: String,
      descriptor: String,
      isInterface: Boolean
    ) {
      if (owner != TRANSFORM || !name.startsWith("scale-")) {
        return super.visitMethodInsn(opcode, owner, name, descriptor, isInterface)
      }
      found += 1
      super.visitMethodInsn(
        Opcodes.INVOKESTATIC,
        OUTLINE_STAND_IN,
        "keepScale",
        descriptor.replaceFirst("(", "(L$owner;"),
        false
      )
    }
  }

  private inner class Calls(next: MethodVisitor) : MethodVisitor(api, next) {
    override fun visitMethodInsn(
      opcode: Int,
      owner: String,
      name: String,
      descriptor: String,
      isInterface: Boolean
    ) {
      if (className in clips && owner == "android/graphics/Canvas" && name == "clipPath" && descriptor == CLIP) {
        clipped += 1
        return super.visitMethodInsn(Opcodes.INVOKESTATIC, STAND_IN, name, "(L$owner;$PATH)Z", false)
      }
      val stands = opcode == Opcodes.INVOKEVIRTUAL &&
        (owner == "android/graphics/Canvas" && name == "drawRoundRect" ||
          owner == "android/graphics/Path" && name == "addRoundRect" && descriptor in pathCalls)
      if (!stands) return super.visitMethodInsn(opcode, owner, name, descriptor, isInterface)
      found += 1
      super.visitMethodInsn(
        Opcodes.INVOKESTATIC,
        STAND_IN,
        if (className in clips && descriptor == RADII) "addRoundRectToClip" else name,
        descriptor.replaceFirst("(", "(L$owner;"),
        false
      )
    }
  }

  private companion object {
    private const val RECT = "Landroid/graphics/RectF;"
    private const val DIRECTION = "Landroid/graphics/Path\$Direction;"
    private const val PATH = "Landroid/graphics/Path;"
    const val CLIP = "($PATH)Z"
    const val RADII = "($RECT[F$DIRECTION)V"
    val pathCalls = setOf(RADII, "(${RECT}FF$DIRECTION)V")
  }
}
