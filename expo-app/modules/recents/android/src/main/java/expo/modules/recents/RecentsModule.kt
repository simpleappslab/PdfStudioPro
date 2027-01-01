package expo.modules.recents

import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Hides the app's pages in the list of open apps. Before Android 13 that is only possible by blocking screenshots too. */
class RecentsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Recents")

    AsyncFunction<Unit, Boolean>("hide") { hidden: Boolean ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(!hidden)
      else if (hidden) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }.runOnQueue(Queues.MAIN)
  }
}
