package app.loudentify.loudcamera

import android.content.Context
import android.graphics.SurfaceTexture
import android.util.Base64
import android.view.TextureView
import android.view.View
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.ReactContext
import com.oney.WebRTCModule.EglUtils
import com.oney.WebRTCModule.WebRTCModule
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import livekit.org.webrtc.EglBase
import livekit.org.webrtc.GlRectDrawer
import livekit.org.webrtc.LoudLookDrawer
import livekit.org.webrtc.RendererCommon
import livekit.org.webrtc.SurfaceEglRenderer
import livekit.org.webrtc.VideoTrack

/**
 * One camera's picture, as an ordinary Android view.
 *
 * Korey, 2 Dec: "There is that problematic microsecond blackness during
 * camera cuts... cuts between camera feeds should be seamless." and
 * "Changing looks for camera feeds did not work."
 *
 * ── WHY THE APP HAS ITS OWN ──────────────────────────────────
 * The video view that comes with LiveKit draws on a SurfaceView. Three
 * things follow from that, and each was a fault on Korey's phone:
 *
 *   1. Given a different camera, it tears its drawing surface down and
 *      builds it again, and paints black until the new camera's first
 *      frame arrives. That is the black frame on every cut.
 *   2. A SurfaceView sits behind the app's window, not in it, so two
 *      of them cannot be stacked in a known order, faded, or moved.
 *      One camera cannot be laid over another and cross-faded.
 *   3. Its picture is drawn by a fixed shader. There is nowhere to put
 *      a look.
 *
 * This view draws on a TextureView, which IS in the window: it stacks,
 * fades, moves and clips like any other view. So the app gives every
 * camera its own, leaves each attached to its camera for as long as the
 * camera is there, and a cut is a change of which view is on top
 * (native/src/player/ProgramStage.js). A fade is the top view's opacity
 * going from nought to one. A look is this view's own drawer
 * (LoudLookDrawer).
 *
 * It never changes camera once it has one that is drawing; the screen
 * makes a new view for a new camera. `track` may be set once the view
 * exists, and set again only to the same camera.
 */
class LoudVideoView(context: Context, appContext: AppContext) : ExpoView(context, appContext), TextureView.SurfaceTextureListener {
  val onFirstFrame by EventDispatcher<Map<String, Any>>()
  val onVideoSize by EventDispatcher<Map<String, Any>>()
  val onFailure by EventDispatcher<Map<String, Any>>()

  private val texture = TextureView(context)
  // The drawer that can apply a look. If it cannot be built on this
  // phone the picture is drawn by WebRTC's plain drawer, with no look.
  private val drawer: LoudLookDrawer? = try {
    LoudLookDrawer { why -> post { report("look", why) } }
  } catch (e: Throwable) {
    null
  }
  private var renderer: SurfaceEglRenderer? = null
  private var track: VideoTrack? = null

  private var wantPc = Int.MIN_VALUE
  private var wantTrackId: String? = null
  private var attachSerial = 0

  private var fit = "cover"
  private var frameW = 0
  private var frameH = 0
  private var surfaceUp = false
  private var gone = false

  private val events = object : RendererCommon.RendererEvents {
    override fun onFirstFrameRendered() {
      post { if (!gone) onFirstFrame(mapOf("width" to frameW, "height" to frameH)) }
    }

    override fun onFrameResolutionChanged(videoWidth: Int, videoHeight: Int, rotation: Int) {
      val upright = rotation % 180 == 0
      val w = if (upright) videoWidth else videoHeight
      val h = if (upright) videoHeight else videoWidth
      post {
        if (gone) return@post
        frameW = w
        frameH = h
        placeTexture()
        onVideoSize(mapOf("width" to w, "height" to h))
      }
    }
  }

  init {
    texture.surfaceTextureListener = this
    addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    try {
      val r = SurfaceEglRenderer("LoudVideo")
      r.init(EglUtils.getRootEglBaseContext(), events, EglBase.CONFIG_PLAIN, drawer ?: GlRectDrawer())
      renderer = r
      if (drawer == null) post { report("look", "the look drawer could not be built") }
    } catch (e: Throwable) {
      renderer = null
      post { report("renderer", e.message ?: e.javaClass.simpleName) }
    }
  }

  private fun report(what: String, why: String) {
    if (gone) return
    try { onFailure(mapOf("what" to what, "reason" to why.take(160))) } catch (_: Throwable) { }
  }

  // ── which camera ────────────────────────────────────────────
  /**
   * `pc` is the peer connection the track came over (-1 for this
   * phone's own camera) and `trackId` its id: the two things
   * WebRTCModule.getTrack needs. A null id takes the picture away.
   */
  fun setTrack(pc: Int, trackId: String?) {
    if (pc == wantPc && trackId == wantTrackId) return
    wantPc = pc
    wantTrackId = trackId
    attach()
  }

  private fun attach() {
    val serial = ++attachSerial
    val pc = wantPc
    val id = wantTrackId
    val r = renderer ?: return
    val react = appContext.reactContext as? ReactContext
    val webrtc = react?.getNativeModule(WebRTCModule::class.java)
    if (webrtc == null) { report("track", "WebRTC is not loaded"); return }
    // WebRTCModule keeps its tracks on one private thread, and
    // enumerateDevices is its one public method that runs a callback
    // there (LoudCameraModule.start uses it for the same reason).
    try {
      webrtc.enumerateDevices(Callback { _ ->
        try {
          if (serial != attachSerial || gone) return@Callback
          val next = if (id != null) webrtc.getTrack(pc, id) as? VideoTrack else null
          val was = track
          if (was != null && was !== next) { try { was.removeSink(r) } catch (_: Throwable) { } }
          track = next
          if (next != null && was !== next) next.addSink(r)
          if (id != null && next == null) post { report("track", "no such track") }
        } catch (e: Throwable) {
          post { report("track", e.message ?: e.javaClass.simpleName) }
        }
      })
    } catch (e: Throwable) {
      report("track", e.message ?: e.javaClass.simpleName)
    }
  }

  // ── how it sits in its space ────────────────────────────────
  fun setFit(value: String?) {
    val next = if (value == "contain") "contain" else "cover"
    if (next == fit) return
    fit = next
    placeTexture()
  }

  fun setMirror(mirror: Boolean) {
    try { renderer?.setMirror(mirror) } catch (_: Throwable) { }
  }

  /**
   * The look: { table: base64 of the packed strip, size, strength }, or
   * null for the camera as it is.
   */
  fun setLook(look: Map<String, Any?>?) {
    val encoded = look?.get("table") as? String
    val size = (look?.get("size") as? Number)?.toInt() ?: 0
    val strength = (look?.get("strength") as? Number)?.toFloat() ?: 1f
    val d = drawer ?: return
    if (encoded.isNullOrEmpty() || size < 2) { d.setLook(null, 0, 0f); return }
    val bytes = try { Base64.decode(encoded, Base64.DEFAULT) } catch (_: Throwable) { null }
    d.setLook(bytes, size, strength)
  }

  /**
   * 'cover' fills the view and crops: the texture is the size of the
   * view and the renderer is told the view's shape, which makes it crop
   * the frame to match. 'contain' shows all of the picture: the texture
   * is made the picture's own shape, centred, and nothing is cropped.
   */
  private fun placeTexture() {
    val w = width
    val h = height
    if (w <= 0 || h <= 0) return
    var tw = w
    var th = h
    if (fit == "contain" && frameW > 0 && frameH > 0) {
      val frame = frameW.toFloat() / frameH.toFloat()
      val view = w.toFloat() / h.toFloat()
      if (frame > view) th = (w / frame).roundToInt().coerceIn(1, h) else tw = (h * frame).roundToInt().coerceIn(1, w)
    }
    val left = (w - tw) / 2
    val top = (h - th) / 2
    texture.measure(
      View.MeasureSpec.makeMeasureSpec(tw, View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(th, View.MeasureSpec.EXACTLY),
    )
    texture.layout(left, top, left + tw, top + th)
    try { renderer?.setLayoutAspectRatio(tw.toFloat() / th.toFloat()) } catch (_: Throwable) { }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    placeTexture()
  }

  // ── the drawing surface ─────────────────────────────────────
  override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
    if (gone) return
    try {
      renderer?.createEglSurface(surface)
      surfaceUp = true
    } catch (e: Throwable) {
      report("surface", e.message ?: e.javaClass.simpleName)
    }
  }

  override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) { }

  override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
    val r = renderer
    if (r != null && surfaceUp) {
      surfaceUp = false
      // The renderer has to let go of the surface before Android takes
      // it away. Waited for, but never for long: a hang here would
      // freeze the whole app on leaving a show.
      val done = CountDownLatch(1)
      try {
        r.releaseEglSurface { done.countDown() }
        done.await(400, TimeUnit.MILLISECONDS)
      } catch (_: Throwable) { }
    }
    return true
  }

  override fun onSurfaceTextureUpdated(surface: SurfaceTexture) { }

  /** The view is being thrown away: let go of the camera and the graphics chip. */
  fun dispose() {
    if (gone) return
    gone = true
    attachSerial += 1
    val r = renderer
    val t = track
    renderer = null
    track = null
    if (r != null) {
      if (t != null) { try { t.removeSink(r) } catch (_: Throwable) { } }
      try { r.release() } catch (_: Throwable) { }
    }
  }
}
