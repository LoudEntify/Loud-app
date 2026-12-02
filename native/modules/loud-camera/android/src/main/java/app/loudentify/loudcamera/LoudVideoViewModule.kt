package app.loudentify.loudcamera

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The app's own video view (LoudVideoView), as React sees it.
 *
 *   track   { pc, id }   the camera to draw: the peer connection it came over (-1 for this phone's own) and the track's id
 *   fit     'cover' | 'contain'
 *   mirror  true for a front camera shown to the person in front of it
 *   look    { table, size, strength } or null   (lib/pipeline/lutGl.js packLutTexture, base64)
 *
 *   onFirstFrame   the camera has a picture on screen
 *   onVideoSize    { width, height } of the picture, the right way up
 *   onFailure      { what, reason } and the picture carries on without whatever failed
 */
class LoudVideoViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LoudVideoView")

    View(LoudVideoView::class) {
      Events("onFirstFrame", "onVideoSize", "onFailure")

      Prop("track") { view: LoudVideoView, track: Map<String, Any?>? ->
        val pc = (track?.get("pc") as? Number)?.toInt() ?: -1
        val id = track?.get("id") as? String
        view.setTrack(pc, id)
      }

      Prop("fit") { view: LoudVideoView, fit: String? ->
        view.setFit(fit)
      }

      Prop("mirror") { view: LoudVideoView, mirror: Boolean? ->
        view.setMirror(mirror ?: false)
      }

      Prop("look") { view: LoudVideoView, look: Map<String, Any?>? ->
        view.setLook(look)
      }

      OnViewDestroys { view: LoudVideoView ->
        view.dispose()
      }
    }
  }
}
