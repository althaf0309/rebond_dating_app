package expo.modules.callguard

import com.oney.WebRTCModule.videoEffects.ProcessorProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Registers the "callGuard" video effect and reports what the face check sees to JavaScript, so
 * the call screen can say why the video is black. The blocking itself happens here, in native
 * code, so it holds even if the screen doesn't.
 */
class CallGuardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallGuard")
    Events("onChange")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { Guard.init(it) }
      ProcessorProvider.addProcessor(EFFECT) { GuardProcessor() }
      Guard.listener = { reason -> sendEvent("onChange", mapOf("reason" to reason)) }
    }

    OnDestroy { Guard.listener = null }

    /** Null when the video may be sent; otherwise why it is black. */
    Function("reason") { Guard.reason }
  }

  companion object {
    const val EFFECT = "callGuard"
  }
}
