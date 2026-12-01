package expo.modules.aokinativecontrols

import io.github.rockhounds.media.beginBackgroundDownload
import io.github.rockhounds.media.endBackgroundDownload
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Keeps the app's network while a download runs in the app. See BackgroundDownloadJob. */
class AokiBackgroundDownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AokiBackgroundDownloads")

    // Before the download starts: Android only accepts the job while the app is on screen.
    AsyncFunction("begin") { name: String ->
      beginBackgroundDownload(appContext.reactContext ?: error("The app is not active."), name)
    }

    AsyncFunction("end") { id: Int ->
      appContext.reactContext?.let { endBackgroundDownload(it, id) }
      Unit
    }
  }
}
