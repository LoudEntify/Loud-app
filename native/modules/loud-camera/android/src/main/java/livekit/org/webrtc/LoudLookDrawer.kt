// THIS FILE IS IN WEBRTC'S PACKAGE ON PURPOSE.
//
// WebRTC's GlGenericDrawer is the one class that draws a frame through a
// fragment shader of the caller's choosing, in all three forms a frame
// arrives in, and in this build of WebRTC it is not public: only code in
// the package livekit.org.webrtc may use it (the first build of this
// file, in the app's own package, did not compile for that reason). A
// class in the same package may. Nothing else of the app's lives here.
//
// If a future WebRTC makes that impossible at run time rather than at
// compile time, building this class throws, LoudVideoView catches it,
// and the picture is drawn by WebRTC's plain public drawer with no look.
package livekit.org.webrtc

import android.opengl.GLES20
import java.nio.ByteBuffer

/**
 * Draws a camera's picture through its look.
 *
 * A look is a 3D colour table (lib/pipeline/lut.js), handed over packed
 * as a strip of tiles exactly as the website's GPU pass packs it
 * (lib/pipeline/lutGl.js packLutTexture): `size` tiles side by side,
 * each `size` square, red across, green down, one tile per step of
 * blue. The sum in the shader is that file's `lutSample`, line for
 * line, so a show looks the same on a phone as on the website and in
 * the recording.
 *
 * ── IT MUST NEVER COST THE PICTURE ───────────────────────────
 * This runs on the thread that draws every frame of a live show. If
 * the look's shader will not build on some phone's graphics chip, or
 * anything in it throws, the look is dropped for good, the reason is
 * reported once, and from the next frame the picture is drawn plainly
 * by WebRTC's own drawer, which is what every phone was doing before
 * this file existed. A wrong colour is a fault. No picture is a show
 * that has stopped.
 */
class LoudLookDrawer(private val onFailure: (String) -> Unit) : RendererCommon.GlDrawer {
  // Set from the main thread, read on the drawing thread.
  @Volatile private var pending: ByteArray? = null
  @Volatile private var pendingSize = 0
  @Volatile private var strength = 0f
  @Volatile private var wanted = false

  // Touched only on the drawing thread.
  private var lutTexture = 0
  private var lutSize = 0
  private var failed = false
  private var uLut = -1
  private var uSize = -1
  private var uStrength = -1
  private var uOn = -1

  private val plain = GlRectDrawer()

  private val callbacks = object : GlGenericDrawer.ShaderCallbacks {
    override fun onNewShader(shader: GlShader) {
      uLut = shader.getUniformLocation("u_lut")
      uSize = shader.getUniformLocation("u_size")
      uStrength = shader.getUniformLocation("u_strength")
      uOn = shader.getUniformLocation("u_on")
    }

    override fun onPrepareShader(
      shader: GlShader,
      texMatrix: FloatArray,
      frameWidth: Int,
      frameHeight: Int,
      viewportWidth: Int,
      viewportHeight: Int,
    ) {
      upload()
      val on = wanted && lutTexture != 0 && lutSize > 1 && strength > 0f
      GLES20.glUniform1i(uOn, if (on) 1 else 0)
      GLES20.glUniform1f(uStrength, strength)
      GLES20.glUniform1f(uSize, if (lutSize > 1) lutSize.toFloat() else 2f)
      // The picture is on units 0 to 2 (one for a camera frame, three
      // for a frame that arrived as Y, U and V). The table goes on 3.
      GLES20.glActiveTexture(GLES20.GL_TEXTURE3)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTexture)
      GLES20.glUniform1i(uLut, 3)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    }
  }

  private val graded = GlGenericDrawer(FRAGMENT, callbacks)

  /**
   * The look to draw from the next frame. `table` is the packed strip
   * (RGBA, size*size wide, size high), or null for no look.
   */
  fun setLook(table: ByteArray?, size: Int, amount: Float) {
    if (table == null || size < 2 || table.size != size * size * size * 4) {
      wanted = false
      strength = 0f
      return
    }
    pendingSize = size
    pending = table
    strength = amount.coerceIn(0f, 1f)
    wanted = true
  }

  /** Put a newly chosen table on the graphics chip. Drawing thread only. */
  private fun upload() {
    val table = pending ?: return
    val size = pendingSize
    pending = null
    if (lutTexture == 0) {
      val ids = IntArray(1)
      GLES20.glGenTextures(1, ids, 0)
      lutTexture = ids[0]
    }
    GLES20.glActiveTexture(GLES20.GL_TEXTURE3)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTexture)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1)
    GLES20.glTexImage2D(
      GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, size * size, size, 0,
      GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(table),
    )
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    lutSize = size
  }

  /** Try the look's drawer; on any failure, drop it for good and draw plainly. */
  private inline fun draw(with: (RendererCommon.GlDrawer) -> Unit) {
    if (!failed) {
      try {
        with(graded)
        return
      } catch (e: Throwable) {
        failed = true
        // Leave nothing behind for the plain drawer to trip over.
        var guard = 0
        while (GLES20.glGetError() != GLES20.GL_NO_ERROR && guard < 16) guard += 1
        try { GLES20.glActiveTexture(GLES20.GL_TEXTURE0) } catch (_: Throwable) { }
        try { onFailure(e.message ?: e.javaClass.simpleName) } catch (_: Throwable) { }
      }
    }
    with(plain)
  }

  override fun drawOes(
    oesTextureId: Int, texMatrix: FloatArray, frameWidth: Int, frameHeight: Int,
    viewportX: Int, viewportY: Int, viewportWidth: Int, viewportHeight: Int,
  ) = draw { it.drawOes(oesTextureId, texMatrix, frameWidth, frameHeight, viewportX, viewportY, viewportWidth, viewportHeight) }

  override fun drawRgb(
    textureId: Int, texMatrix: FloatArray, frameWidth: Int, frameHeight: Int,
    viewportX: Int, viewportY: Int, viewportWidth: Int, viewportHeight: Int,
  ) = draw { it.drawRgb(textureId, texMatrix, frameWidth, frameHeight, viewportX, viewportY, viewportWidth, viewportHeight) }

  override fun drawYuv(
    yuvTextures: IntArray, texMatrix: FloatArray, frameWidth: Int, frameHeight: Int,
    viewportX: Int, viewportY: Int, viewportWidth: Int, viewportHeight: Int,
  ) = draw { it.drawYuv(yuvTextures, texMatrix, frameWidth, frameHeight, viewportX, viewportY, viewportWidth, viewportHeight) }

  override fun release() {
    try { graded.release() } catch (_: Throwable) { }
    try { plain.release() } catch (_: Throwable) { }
    if (lutTexture != 0) {
      try { GLES20.glDeleteTextures(1, intArrayOf(lutTexture), 0) } catch (_: Throwable) { }
      lutTexture = 0
    }
  }

  companion object {
    // WebRTC's generic drawer puts its own header in front of this (the
    // precision line, `varying vec2 tc`, and a `sample` function that
    // reads the picture whichever of three forms it arrived in). For two
    // of those forms it does that by replacing the text "sample(" with a
    // texture read, so NOTHING ELSE in here may contain "sample(": the
    // table read is called tableAt for that reason and no other.
    //
    // HP: the table is 289 texels wide and each tile is 17. Working out
    // which texel to read at medium precision is good to about a quarter
    // of a texel on some chips, which is inside the half-texel margin
    // but not by much. High precision is used wherever the chip has it.
    private const val FRAGMENT = """
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define HP highp
#else
#define HP mediump
#endif
uniform sampler2D u_lut;
uniform float u_size;
uniform float u_strength;
uniform int u_on;

vec3 tableAt(vec3 c) {
  HP float n = u_size;
  HP float blue = c.b * (n - 1.0);
  HP float b0 = floor(blue);
  HP float b1 = min(b0 + 1.0, n - 1.0);
  HP float fb = blue - b0;
  HP vec2 inner = (c.rg * (n - 1.0) + 0.5) / n;
  HP vec2 uv0 = vec2((b0 + inner.x) / n, inner.y);
  HP vec2 uv1 = vec2((b1 + inner.x) / n, inner.y);
  vec3 s0 = texture2D(u_lut, uv0).rgb;
  vec3 s1 = texture2D(u_lut, uv1).rgb;
  return mix(s0, s1, fb);
}

void main() {
  vec4 px = sample(tc);
  vec3 c = clamp(px.rgb, 0.0, 1.0);
  if (u_on == 1) {
    c = mix(c, tableAt(c), u_strength);
  }
  gl_FragColor = vec4(c, px.a);
}
"""
  }
}
