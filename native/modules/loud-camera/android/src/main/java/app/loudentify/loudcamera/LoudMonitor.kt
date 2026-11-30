package app.loudentify.loudcamera

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import kotlin.math.max

/**
 * The artist's own voice, in their own ears.
 *
 * ── WHY ───────────────────────────────────────────────────────
 * Korey, 30 Nov: "when tuning the audio settings for the mic we need to
 * be able to hear the effect on our voice."
 *
 * Settings → Audio had seven controls for a sound nobody could hear.
 * The compressor, the low cut and the reverb could be set, saved and
 * taken to a venue, and the first time anyone heard what they did was
 * a viewer, during a show. The browser has had a Monitor switch for
 * this since the pilot (components/AudioDeckPanel.jsx). The phone had
 * the setting and nothing behind it.
 *
 * ── WHAT IT IS ────────────────────────────────────────────────
 * An audio output that the standalone microphone capture writes each
 * 10 ms frame into, after that frame has been through the vocal chain
 * (LoudInputMeter.kt does the writing). So what is heard is the voice
 * as the settings leave it, and moving a control changes what is heard
 * on the next frame.
 *
 * ── THE RULES IT KEEPS ────────────────────────────────────────
 *   1. It never reaches the broadcast. It is a second output on this
 *      phone and is not in the path LiveKit publishes from, which is
 *      rule 2 in lib/audio/chain.js: an artist monitoring themselves
 *      must never be able to feed back into the stream.
 *   2. It is off until asked for and off again whenever the capture
 *      that feeds it stops: leaving the screen, the app going to the
 *      background, a show taking the microphone. Nobody finds it on.
 *   3. It never makes the capture wait. Writes do not block, and a
 *      frame the output has no room for is dropped. A meter that
 *      stutters because the earphones are slow would be a worse fault
 *      than a click in the monitor.
 *
 * ── WHAT IT COSTS ─────────────────────────────────────────────
 * There is a delay between singing and hearing it: the capture's
 * buffer, the frame, and this output's buffer. On a wired headset that
 * is short enough to tune by. On Bluetooth the headset adds its own,
 * and the voice comes back as an echo; the screen says so rather than
 * refusing, because some sound is still better than none for setting a
 * level. The low-latency mode is asked for where Android has it.
 */
class LoudMonitor {

  @Volatile private var track: AudioTrack? = null
  @Volatile private var on = false
  @Volatile private var onHeadphones = false
  @Volatile private var lastError: String? = null
  @Volatile private var stoppedBecause: String? = null
  /** Samples the output had no room for. A few is normal; a climbing count is a phone that cannot keep up. */
  @Volatile private var dropped = 0L

  fun isOn(): Boolean = on

  /** True when it was started with earphones the phone could see, so losing them is a reason to stop. */
  fun startedOnHeadphones(): Boolean = onHeadphones

  fun state(): Map<String, Any?> = mapOf(
    "on" to on,
    "error" to lastError,
    "stoppedBecause" to stoppedBecause,
    "dropped" to dropped,
  )

  /**
   * Open the output. Returns a map rather than throwing, like the rest
   * of this module: a monitor that will not start is a sentence on the
   * screen and never a reason to stop anything else.
   */
  @Synchronized
  fun start(sampleRate: Int, headphones: Boolean): Map<String, Any?> {
    release()
    lastError = null
    stoppedBecause = null
    dropped = 0L

    val minBytes = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBytes <= 0) {
      lastError = "this phone will not play audio at $sampleRate Hz"
      return mapOf("ok" to false, "error" to lastError)
    }
    // As small as the phone allows, and never under two frames: every
    // millisecond in here is a millisecond between singing and hearing.
    val bufferBytes = max(minBytes, (sampleRate / 50) * 2)

    val t = try {
      val builder = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build()
        )
        .setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(bufferBytes)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
      }
      builder.build()
    } catch (e: Throwable) {
      lastError = e.message ?: "the audio output could not be opened"
      return mapOf("ok" to false, "error" to lastError)
    }
    if (t.state != AudioTrack.STATE_INITIALIZED) {
      t.release()
      lastError = "the audio output could not be opened"
      return mapOf("ok" to false, "error" to lastError)
    }
    try {
      t.play()
    } catch (e: Throwable) {
      t.release()
      lastError = e.message ?: "the audio output would not start"
      return mapOf("ok" to false, "error" to lastError)
    }

    track = t
    onHeadphones = headphones
    on = true
    return mapOf("ok" to true)
  }

  /**
   * One frame of the artist's voice. Called on the capture thread, so
   * it must not wait: what does not fit is dropped.
   */
  fun write(samples: ShortArray, count: Int) {
    if (!on) return
    val t = track ?: return
    try {
      val wrote = t.write(samples, 0, count, AudioTrack.WRITE_NON_BLOCKING)
      if (wrote < 0) {
        lastError = "the audio output stopped taking sound (code $wrote)"
        stoppedBecause = lastError
        on = false
      } else if (wrote < count) {
        dropped += (count - wrote)
      }
    } catch (e: Throwable) {
      // Released under us by a stop on another thread. Only worth
      // keeping if it was still meant to be on.
      if (on) {
        lastError = e.message ?: e.toString()
        stoppedBecause = lastError
        on = false
      }
    }
  }

  /** Stop. `because` is what the screen says if this was not the artist's own doing. */
  @Synchronized
  fun stop(because: String?) {
    if (on && because != null) stoppedBecause = because
    if (because == null) stoppedBecause = null
    release()
  }

  private fun release() {
    on = false
    val t = track
    track = null
    try { t?.pause(); t?.flush() } catch (e: Throwable) { /* already stopped */ }
    try { t?.release() } catch (e: Throwable) { /* already released */ }
  }
}
