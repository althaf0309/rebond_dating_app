package expo.modules.callguard

import android.os.SystemClock
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessor
import org.webrtc.JavaI420Buffer
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoFrame

/**
 * The "callGuard" video effect on a camera track (react-native-webrtc's ProcessorProvider). Every
 * frame passes through here before it is shown or sent: it is handed on as it is while the Guard
 * allows it, and replaced by a black frame of the same size while it doesn't.
 */
class GuardProcessor : VideoFrameProcessor {
  private var lastSample = 0L
  private var black: JavaI420Buffer? = null

  init { Guard.reset() }

  override fun process(frame: VideoFrame, textureHelper: SurfaceTextureHelper?): VideoFrame {
    val now = SystemClock.elapsedRealtime()
    if (now - lastSample >= Guard.INTERVAL_MS) { lastSample = now; Guard.sample(frame) }
    if (!Guard.blocked) {
      // The caller releases both the frame it passed in and the one returned: keep one for each.
      frame.retain()
      return frame
    }
    val w = frame.buffer.width
    val h = frame.buffer.height
    val b = black?.takeIf { it.width == w && it.height == h } ?: blackBuffer(w, h).also { black?.release(); black = it }
    b.retain() // released with the returned frame; the cached reference stays ours
    return VideoFrame(b, frame.rotation, frame.timestampNs)
  }

  override fun release() {
    black?.release()
    black = null
  }

  private fun blackBuffer(w: Int, h: Int): JavaI420Buffer {
    val b = JavaI420Buffer.allocate(w, h)
    fill(b.dataY, 16)
    fill(b.dataU, 128)
    fill(b.dataV, 128)
    return b
  }

  private fun fill(plane: java.nio.ByteBuffer, value: Int) {
    val p = plane.duplicate()
    p.clear()
    val bytes = ByteArray(p.remaining()) { value.toByte() }
    p.put(bytes)
  }
}
