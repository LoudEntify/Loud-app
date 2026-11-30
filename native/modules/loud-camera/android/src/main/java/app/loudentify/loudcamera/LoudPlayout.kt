package app.loudentify.loudcamera

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.max
import kotlin.math.min

/**
 * Sound to the artist's ears: a decoded buffer, played, with a playhead
 * that can be read from another thread.
 *
 * ── WHY THIS EXISTS ───────────────────────────────────────────
 * Until 30 November a backing track on the phone was mixed into the
 * broadcast and played to nobody. An artist pressed play and heard
 * nothing, which is not a backing track; and outside a show nothing
 * advanced at all, because the only clock was the capture callback.
 *
 * This is the missing half. It is deliberately one small class used for
 * BOTH things a phone plays to an artist:
 *
 *   · the backing track (LoudBackingTrack), and
 *   · the clicks of the headphone delay check (LoudSyncCalibration).
 *
 * One class, so that both leave the phone by exactly the same route:
 * the same AudioAttributes, the same transfer mode, the same buffer
 * sizing. The delay check measures how late the artist's voice is
 * against what this class plays, and that number is then applied to
 * what this class plays. If the clicks went out through a different
 * kind of AudioTrack from the track, the phone could route them
 * differently (Android picks an output path per stream) and the
 * measurement would be of the wrong path.
 *
 * ── THE PLAYHEAD ──────────────────────────────────────────────
 * [headSample] is where in the buffer the audio system has got to. It
 * is reported in steps, a buffer at a time, and it is never ahead of
 * the truth. lib/audio/tracks.js followStep turns that staircase into a
 * steady position, and both callers use it, so this class reports the
 * raw number and does no smoothing of its own.
 *
 * A fresh AudioTrack is built for every start. Reusing one across a
 * pause would save a few milliseconds and cost a playhead that keeps
 * counting from wherever it was, which is the kind of saving that turns
 * into a seek landing in the wrong place.
 */
class LoudPlayout {

  @Volatile private var track: AudioTrack? = null
  @Volatile private var thread: Thread? = null
  @Volatile private var running = false
  @Volatile private var finished = false
  @Volatile private var baseSample = 0L
  @Volatile private var totalSamples = 0L
  @Volatile private var lastError: String? = null
  /** Where the playhead was when the output failed under it, or -1. */
  @Volatile private var failedAt = -1L

  fun isRunning(): Boolean = running

  /** True once a buffer has been played right to its end, until it is stopped or started again. */
  fun hasFinished(): Boolean = finished

  /** Where a playout that failed had got to, or -1 if it did not fail. Cleared by [stop]. */
  fun failedSample(): Long = failedAt

  fun error(): String? = lastError

  /**
   * Where the audio system has got to, in samples of the buffer that
   * was handed to [start]. Negative when nothing is playing.
   *
   * Safe to call from the capture thread: it is one read of the
   * AudioTrack's own counter and two volatile reads.
   */
  fun headSample(): Double {
    if (!running) return -1.0
    val t = track ?: return -1.0
    return try {
      // The counter is an unsigned 32-bit number in a signed Int.
      val played = t.playbackHeadPosition.toLong() and 0xFFFFFFFFL
      min(totalSamples.toDouble(), (baseSample + played).toDouble())
    } catch (e: Throwable) {
      -1.0
    }
  }

  /**
   * Play the first `length` samples of `pcm` (mono, 16-bit) starting at
   * `fromSample`. Returns at once; the writing happens on a thread of
   * its own.
   *
   * 16-bit rather than float because the buffer is a whole song held in
   * memory: five minutes is 26 MB as shorts and 53 MB as floats, and a
   * phone's heap is not somewhere to be careless.
   *
   * Returns a map rather than throwing, like everything else in this
   * module: sound that will not start is a thing to say on screen, and
   * it must never stop a show.
   */
  @Synchronized
  fun start(pcm: ShortArray, length: Int, sampleRate: Int, fromSample: Long, gain: Float): Map<String, Any?> {
    stopLocked()
    lastError = null
    finished = false
    failedAt = -1L
    val total = max(0, min(length, pcm.size))
    val from = max(0L, min(fromSample, total.toLong()))
    if (total == 0 || from >= total) {
      finished = total > 0
      return mapOf("ok" to false, "error" to "nothing left to play")
    }

    val minBytes = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBytes <= 0) {
      lastError = "this phone will not play audio at $sampleRate Hz"
      return mapOf("ok" to false, "error" to lastError)
    }
    // A tenth of a second, or the system's minimum if that is larger.
    // Latency is not what this buffer is tuned for: the playhead says
    // where the system has got to whatever its size. It is sized so a
    // busy phone does not starve it and click.
    val bufferBytes = max(minBytes, (sampleRate / 10) * 2)

    val t = try {
      AudioTrack.Builder()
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
        .build()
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
      t.setVolume(max(0f, min(1f, gain)))
      t.play()
    } catch (e: Throwable) {
      t.release()
      lastError = e.message ?: "the audio output would not start"
      return mapOf("ok" to false, "error" to lastError)
    }

    baseSample = from
    totalSamples = total.toLong()
    track = t
    running = true
    thread = Thread({ feed(t, pcm, total, from, sampleRate) }, "loud-playout").also {
      it.priority = Thread.MAX_PRIORITY
      it.start()
    }
    return mapOf("ok" to true, "sampleRate" to sampleRate, "fromSample" to from)
  }

  /** Change the level of what is playing. Safe at any time. */
  fun setGain(gain: Float) {
    try { track?.setVolume(max(0f, min(1f, gain))) } catch (e: Throwable) { /* nothing playing */ }
  }

  /**
   * Stop, and say where it had got to, so a pause can resume from the
   * sample the artist last heard rather than from the last one written.
   */
  @Synchronized
  fun stop(): Long = stopLocked()

  private fun stopLocked(): Long {
    val at = if (running) headSample().toLong() else if (finished) totalSamples else failedAt
    running = false
    // Both are answers to "what happened to the last playout", and this
    // call is the caller collecting that answer. Left set, `finished`
    // made a track that had played to its end report its end for ever:
    // it could be seeked back to the top and would still say it was over.
    finished = false
    failedAt = -1L
    val t = track
    val th = thread
    track = null
    thread = null
    // Pausing and flushing is what releases a write that is blocked
    // waiting for room in the buffer.
    try { t?.pause(); t?.flush() } catch (e: Throwable) { /* already stopped */ }
    try { th?.join(400) } catch (e: InterruptedException) { Thread.currentThread().interrupt() }
    try { t?.release() } catch (e: Throwable) { /* already released */ }
    return at
  }

  private fun feed(t: AudioTrack, pcm: ShortArray, total: Int, from: Long, sampleRate: Int) {
    // 20 ms at a time: small enough that a stop is heard at once, large
    // enough not to spend the thread on call overhead.
    val chunk = max(256, sampleRate / 50)
    var pos = from.toInt()
    try {
      while (running && pos < total) {
        val n = min(chunk, total - pos)
        val wrote = t.write(pcm, pos, n, AudioTrack.WRITE_BLOCKING)
        if (wrote < 0) {
          // The output went away under us (a route change the system
          // could not follow, usually). Say where it had got to and stop
          // being "running": a playout that claims to run with a frozen
          // playhead would have the broadcast mix snapping back to the
          // same moment of the song over and over.
          failedAt = headSample().toLong()
          lastError = "the audio output stopped taking sound (code $wrote)"
          running = false
          break
        }
        if (wrote == 0 && !running) break
        pos += wrote
      }
      if (running && pos >= total) {
        // Everything is written; wait for the last of it to be played
        // before calling it finished, or the end of a song would be
        // announced a buffer early.
        val written = (total - from)
        var waited = 0
        while (running && waited < 3000) {
          val played = t.playbackHeadPosition.toLong() and 0xFFFFFFFFL
          if (played >= written) break
          Thread.sleep(10)
          waited += 10
        }
        if (running) { finished = true; running = false }
      }
    } catch (e: Throwable) {
      // A track released under a blocked write lands here on a stop.
      // Only an error while still meant to be playing is worth keeping.
      if (running) {
        failedAt = headSample().toLong()
        lastError = e.message ?: e.toString()
        running = false
      }
    }
  }
}
