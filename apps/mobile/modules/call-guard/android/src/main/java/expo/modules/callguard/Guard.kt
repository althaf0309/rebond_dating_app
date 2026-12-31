package expo.modules.callguard

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.util.Log
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facedetector.FaceDetector
import com.google.mediapipe.tasks.vision.objectdetector.ObjectDetector
import org.webrtc.VideoFrame
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max

/**
 * The face check for video calls, shared by every camera track. A few times a second it looks at a
 * small copy of the camera picture and decides whether the video may be sent:
 *  - exactly one face, close enough to fill a good part of the picture;
 *  - no phone held up to the camera (it could be filming the call, or showing something else);
 *  - not more than one face (a second person, or a face in a mirror).
 * Anything else blacks the video out at the source, before it reaches the call (see GuardProcessor).
 * It starts blocked and stays blocked if the models can't load, so it never fails open.
 */
object Guard {
  private const val TAG = "CallGuard"
  /** How often a frame is checked. */
  const val INTERVAL_MS = 250L
  /** The longest side of the copy that is checked; the detectors work at this size or smaller. */
  private const val SAMPLE_SIZE = 320
  /** The face must be at least this tall a share of the picture, so the body stays out of view. */
  private const val MIN_FACE_SHARE = 0.25f
  /** Checks in a row that must pass before video comes back, so it doesn't flicker on and off. */
  private const val CLEAR_AFTER = 2

  @Volatile var reason: String? = "STARTING"
    private set
  val blocked get() = reason != null
  @Volatile var listener: ((String?) -> Unit)? = null

  val busy = AtomicBoolean(false)
  private val executor = Executors.newSingleThreadExecutor()
  private var faces: FaceDetector? = null
  private var objects: ObjectDetector? = null
  @Volatile private var passes = 0
  @Volatile var ready = false
    private set
  @Volatile private var failed = false

  private val started = AtomicBoolean(false)

  /** Loads the two models once, off the main thread. */
  fun init(context: Context) {
    if (!started.compareAndSet(false, true)) return
    executor.execute {
      try {
        faces = FaceDetector.createFromOptions(context, FaceDetector.FaceDetectorOptions.builder()
          .setBaseOptions(BaseOptions.builder().setModelAssetPath("face.tflite").build())
          .setRunningMode(RunningMode.IMAGE).setMinDetectionConfidence(0.6f).build())
        objects = ObjectDetector.createFromOptions(context, ObjectDetector.ObjectDetectorOptions.builder()
          .setBaseOptions(BaseOptions.builder().setModelAssetPath("objects.tflite").build())
          .setRunningMode(RunningMode.IMAGE).setScoreThreshold(0.45f).setMaxResults(3)
          .setCategoryAllowlist(listOf("cell phone")).build())
        ready = true
      } catch (t: Throwable) {
        Log.e(TAG, "Could not load the face check; video stays blocked", t)
        failed = true
        set("UNAVAILABLE")
      }
    }
  }

  /** A new call starts blocked until its first frames pass. */
  fun reset() {
    passes = 0
    set(if (failed) "UNAVAILABLE" else "STARTING")
  }

  private fun set(next: String?) {
    if (next == reason) return
    reason = next
    listener?.invoke(next)
  }

  /**
   * Called on the capture thread (where texture frames can be read). Copies a small picture and
   * checks it on the guard's own thread, so capture never waits for the detectors.
   */
  fun sample(frame: VideoFrame) {
    if (!ready || !busy.compareAndSet(false, true)) return
    try {
      val src = frame.buffer
      val scale = SAMPLE_SIZE.toFloat() / max(src.width, src.height)
      val w = ((src.width * scale).toInt() / 2) * 2
      val h = ((src.height * scale).toInt() / 2) * 2
      if (w < 16 || h < 16) { busy.set(false); return }
      val scaled = src.cropAndScale(0, 0, src.width, src.height, w, h)
      val i420 = scaled.toI420()
      scaled.release()
      if (i420 == null) { busy.set(false); return }
      val y = copy(i420.dataY, i420.strideY, w, h)
      val u = copy(i420.dataU, i420.strideU, (w + 1) / 2, (h + 1) / 2)
      val v = copy(i420.dataV, i420.strideV, (w + 1) / 2, (h + 1) / 2)
      i420.release()
      val rotation = frame.rotation
      executor.execute {
        try { check(toBitmap(y, u, v, w, h, rotation)) } catch (t: Throwable) { Log.w(TAG, "Check failed", t) } finally { busy.set(false) }
      }
    } catch (t: Throwable) {
      busy.set(false)
      Log.w(TAG, "Could not sample a frame", t)
    }
  }

  private fun check(bitmap: Bitmap) {
    val image = BitmapImageBuilder(bitmap).build()
    val found = faces!!.detect(image).detections()
    val phone = objects!!.detect(image).detections().isNotEmpty()
    val tallest = found.maxOfOrNull { it.boundingBox().height() / bitmap.height } ?: 0f
    val problem = when {
      phone -> "DEVICE"
      found.size > 1 -> "MANY_FACES"
      found.isEmpty() -> "NO_FACE"
      tallest < MIN_FACE_SHARE -> "TOO_FAR"
      else -> null
    }
    bitmap.recycle()
    if (problem != null) { passes = 0; set(problem); return }
    if (++passes >= CLEAR_AFTER) set(null)
  }

  private fun copy(plane: ByteBuffer, stride: Int, w: Int, h: Int): ByteArray {
    val out = ByteArray(w * h)
    val p = plane.duplicate()
    for (row in 0 until h) { p.position(row * stride); p.get(out, row * w, w) }
    return out
  }

  /** BT.601 YUV to an upright ARGB picture. */
  private fun toBitmap(y: ByteArray, u: ByteArray, v: ByteArray, w: Int, h: Int, rotation: Int): Bitmap {
    val px = IntArray(w * h)
    val cw = (w + 1) / 2
    for (j in 0 until h) for (i in 0 until w) {
      val yy = (y[j * w + i].toInt() and 0xff) - 16
      val uu = (u[(j / 2) * cw + i / 2].toInt() and 0xff) - 128
      val vv = (v[(j / 2) * cw + i / 2].toInt() and 0xff) - 128
      val c = 1192 * max(yy, 0)
      val r = ((c + 1634 * vv) shr 10).coerceIn(0, 255)
      val g = ((c - 833 * vv - 400 * uu) shr 10).coerceIn(0, 255)
      val b = ((c + 2066 * uu) shr 10).coerceIn(0, 255)
      px[j * w + i] = (0xff shl 24) or (r shl 16) or (g shl 8) or b
    }
    val raw = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
    if (rotation == 0) return raw
    val turned = Bitmap.createBitmap(raw, 0, 0, w, h, Matrix().apply { postRotate(rotation.toFloat()) }, false)
    raw.recycle()
    return turned
  }
}
