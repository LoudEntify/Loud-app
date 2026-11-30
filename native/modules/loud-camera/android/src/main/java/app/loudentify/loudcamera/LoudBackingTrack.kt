package app.loudentify.loudcamera

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The artist's backing track, decoded and ready to be mixed into what
 * goes out.
 *
 * ── WHY IT IS DECODED HERE RATHER THAN PLAYED ─────────────────
 * The track has to reach the BROADCAST, not just the artist's ears. On
 * the web the pilot joins a `backingTrack` source to `outputBus` and Web
 * Audio mixes it; a phone has no such graph, and the only place captured
 * audio passes through code we configure is LoudVocalChain's capture
 * post-processor.
 *
 * A system media player would play the file to the speaker or the
 * headphones and give us no access to its samples, so the track would be
 * audible to the artist and absent from the stream — or, worse, present
 * in the stream only as whatever the microphone picked up of it.
 *
 * So the file is decoded to PCM here, and the chain reads samples from
 * it per frame. That also makes the track sample-accurate against the
 * published audio, which is what a cue sheet needs: cues are times, and
 * they are only right if the track and the stream share a clock.
 *
 * ── THE RESAMPLER ─────────────────────────────────────────────
 * Capture runs at 48 kHz and a downloaded track is usually 44.1 kHz, so
 * something has to resample, and linear interpolation is what this does.
 * It is not the best resampler — it adds a little high-frequency
 * softness — and it is the right one here: the alternative is a windowed
 * sinc per sample inside an audio callback that is also running a vocal
 * chain and encoding video.
 *
 * What matters far more than the interpolation quality is the RATIO,
 * which comes from lib/audio/tracks.js and is tested there. Treating a
 * 44.1k file as 48k runs it 8.8% fast: four bars sound fine, and a
 * five-minute song finishes 24 seconds early with every cue wrong.
 *
 * ── THE ARTIST HAS TO HEAR IT TOO (30 Nov) ────────────────────
 * Everything above is about the broadcast, and for three weeks that was
 * all this class did: the track went out to viewers and to nobody else.
 * An artist pressed play and heard silence. Outside a show nothing even
 * advanced, because the only clock was the capture callback.
 *
 * So the same decoded samples now have two consumers:
 *
 *   · [playout], which plays them to the artist's headphones and is the
 *     MASTER clock, because the artist performs to what they hear;
 *   · [mixInto], the broadcast, which follows the monitor at a fixed
 *     distance behind it.
 *
 * That distance is the headphone delay the artist measured. Their voice
 * arrives in a captured frame some milliseconds after the beat they
 * sang to was played, so the track is mixed from where the monitor WAS
 * that long ago. That is what applying the delay check means, and
 * before today the measured number was shown on a screen and read by
 * nothing.
 *
 * How the mix follows a playhead that is only reported in steps is
 * followStep in lib/audio/tracks.js. The arithmetic in [mixInto] is a
 * transcription of it, and tests/audio-tracks.test.mjs proves that
 * function against a stepped playhead with mismatched clocks.
 *
 * ── WHAT THIS CLASS DOES NOT DECIDE ───────────────────────────
 * Whether it may play (headphones — lib/audio/tracks.js), what the
 * transport is doing, either gain, or the delay. It is handed numbers
 * and reads samples.
 */
class LoudBackingTrack {

  data class Config(
    val ratio: Float = 1f,        // track samples per captured sample
    val trackGain: Float = 0.8f,  // into the broadcast
    val monitorGain: Float = 1f,  // into the artist's ears
    val playing: Boolean = false,
    val delayMs: Float = 0f,      // how far behind the monitor the broadcast mix sits
    val resyncMs: Float = 80f,
    val leak: Float = 0.0005f,
  )

  @Volatile private var cfg = Config()
  @Volatile private var loaded = false

  /**
   * The whole decoded track, mono, 16-bit. A five-minute song is about
   * 26 MB at 44.1k, which is affordable and removes every seek from the
   * audio thread. (This comment used to say 13 MB and the array used to
   * be floats, which made it 53: the arithmetic was done for bytes and
   * the array held four of them per sample.)
   */
  @Volatile private var pcm = ShortArray(0)
  /** How many samples of [pcm] are the track. The array can be longer: it is sized from the container's duration and not trimmed. */
  @Volatile private var frames = 0
  @Volatile private var sourceRate = 44100
  private var sourceChannels = 1

  /** What the artist hears. The master clock while it runs. */
  private val playout = LoudPlayout()

  /** Where a paused track will resume from, in SOURCE samples. */
  @Volatile private var pausedAt = 0L

  // ── The broadcast mix's own state (capture thread only) ──────
  // The estimate of the monitor's playhead and whether it has locked on:
  // followStep's `est` and `synced`.
  private var followEst = 0.0
  private var followSynced = false

  /**
   * The monitor has played to its end and the broadcast, which runs one
   * headphone delay behind it, has not. While this is set the mix
   * carries on from its own estimate to the last sample, so viewers get
   * the end of the song the artist has just heard the end of.
   */
  @Volatile private var tailOpen = false

  /** When the capture thread last mixed a frame of track, for diagnostics. */
  @Volatile private var mixedAt = 0L

  fun isLoaded(): Boolean = loaded
  fun sampleRate(): Int = sourceRate
  fun durationSeconds(): Double = if (sourceRate > 0) frames.toDouble() / sourceRate else 0.0
  fun isPlaying(): Boolean = playout.isRunning()
  fun hasEnded(): Boolean = playout.hasFinished() || (loaded && pausedAt >= frames - 1)
  fun monitorError(): String? = playout.error()
  fun isReachingBroadcast(): Boolean = mixedAt != 0L && System.currentTimeMillis() - mixedAt < 500L

  /**
   * Where the track is, as the artist hears it. While playing this is
   * the monitor's playhead; paused, it is where it will resume from.
   */
  fun positionSeconds(): Double {
    if (sourceRate <= 0) return 0.0
    // Played to its end and not yet told to stop: it is at the end, not
    // back wherever it last resumed from.
    if (playout.hasFinished()) return durationSeconds()
    val head = playout.headSample()
    val failed = playout.failedSample()
    val at = if (head >= 0) head else if (failed >= 0) failed.toDouble() else pausedAt.toDouble()
    return at / sourceRate
  }

  /**
   * Apply the transport. Called from JavaScript whenever anything about
   * the transport changes AND on a timer while playing, so it has to be
   * safe to call with the same values again: it starts the monitor only
   * if it is not running and stops it only if it is.
   */
  @Synchronized
  fun setConfig(next: Config) {
    val wasPlaying = cfg.playing
    cfg = next
    if (!loaded) return
    reapFinished()
    if (next.playing) {
      if (playout.isRunning()) {
        playout.setGain(next.monitorGain)
      } else if (pausedAt < frames - 1 && (!wasPlaying || playout.error() == null)) {
        // Started on a press of play, or restarted when nothing went
        // wrong. NOT restarted after a failure just because the same
        // "playing" arrived again on the timer: that would be opening an
        // audio output four times a second on a phone that has just
        // refused one. The screen is told (monitorError) and the artist
        // presses play again.
        tailOpen = false
        playout.start(pcm, frames, sourceRate, pausedAt, next.monitorGain)
      }
    } else {
      val wasRunning = playout.isRunning()
      // Also collects where a playout that failed had got to, so a pause
      // after a failure resumes from what was last heard.
      val at = playout.stop()
      if (at >= 0) pausedAt = at
      // A pause stops the broadcast's copy with the monitor. The end of
      // a song does not: that is what tailOpen is for, and it is left
      // alone here because "not playing" is also what the screen sends
      // once it has seen the track finish.
      if (wasRunning) tailOpen = false
    }
  }

  @Synchronized
  fun seekSeconds(seconds: Double) {
    val at = (max(0.0, min(seconds, durationSeconds())) * sourceRate).toLong()
    val wasPlaying = playout.isRunning()
    playout.stop()
    tailOpen = false
    pausedAt = at
    if (wasPlaying && cfg.playing && at < frames - 1) {
      playout.start(pcm, frames, sourceRate, at, cfg.monitorGain)
    }
  }

  /** A track that played to its end is parked at its end, not left "running" with nothing to say. */
  private fun reapFinished() {
    if (playout.hasFinished()) {
      // Before the stop, which clears `finished`: the capture thread
      // must never see neither.
      tailOpen = true
      playout.stop()
      pausedAt = frames.toLong()
    }
  }

  @Synchronized
  fun unload() {
    playout.stop()
    tailOpen = false
    // A new track never inherits "playing" from the one before it.
    cfg = cfg.copy(playing = false)
    loaded = false
    frames = 0
    pcm = ShortArray(0)
    pausedAt = 0L
    mixedAt = 0L
  }

  /**
   * Decode a file to PCM. Blocking, so it is called off the audio thread
   * — the module runs it on its own executor and resolves when done.
   *
   * Returns what was decoded rather than just success, because the JS
   * side needs the duration and the file's own sample rate to compute
   * the ratio (lib/audio/tracks.js resampleRatio).
   *
   * `maxSeconds` comes from lib/audio/tracks.js. A whole track is held
   * in memory, so there has to be a longest one, and finding that limit
   * by running out of memory mid-show is the wrong way to learn it.
   */
  fun load(path: String, maxSeconds: Double): Map<String, Any?> {
    unload()
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      // Opened here and handed over as a descriptor, rather than giving
      // the extractor a path: the file is in this app's private cache,
      // and a descriptor is the one form every Android version will read
      // from there. `file://` is what the JavaScript side holds.
      val clean = if (path.startsWith("file://")) (android.net.Uri.parse(path).path ?: path.removePrefix("file://")) else path
      java.io.FileInputStream(clean).use { stream -> extractor.setDataSource(stream.fd) }

      var trackIndex = -1
      var format: MediaFormat? = null
      for (i in 0 until extractor.trackCount) {
        val f = extractor.getTrackFormat(i)
        if (f.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
          trackIndex = i; format = f; break
        }
      }
      if (trackIndex < 0 || format == null) {
        return mapOf("ok" to false, "error" to "that file has no audio in it")
      }

      extractor.selectTrack(trackIndex)
      var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var channels = max(1, format.getInteger(MediaFormat.KEY_CHANNEL_COUNT))

      val containerSeconds = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) / 1_000_000.0 else 0.0
      if (containerSeconds > maxSeconds) {
        return mapOf("ok" to false, "error" to tooLong(maxSeconds), "tooLong" to true)
      }

      codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
      codec.configure(format, null, null, 0)
      codec.start()

      // Sized from the container when it says how long it is, so a song
      // is decoded into one array rather than a chain of doublings that
      // briefly holds the track twice. The container can be wrong, so
      // the array still grows if the decoder gives more.
      val guess = if (containerSeconds > 0) ((containerSeconds + 1.0) * rate).toInt() else rate * 60
      var out = ShortArray(max(rate, guess))
      var written = 0
      val limit = (maxSeconds * 48000.0 * 1.1).toLong()
      val info = MediaCodec.BufferInfo()
      var sawInputEnd = false
      var idleAfterEnd = 0

      while (true) {
        if (!sawInputEnd) {
          val inIndex = codec.dequeueInputBuffer(10_000)
          if (inIndex >= 0) {
            val buf = codec.getInputBuffer(inIndex)!!
            val size = extractor.readSampleData(buf, 0)
            if (size < 0) {
              codec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              sawInputEnd = true
            } else {
              codec.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }

        val outIndex = codec.dequeueOutputBuffer(info, 10_000)
        if (outIndex >= 0) {
          idleAfterEnd = 0
          val buf = codec.getOutputBuffer(outIndex)!!
          buf.order(ByteOrder.nativeOrder())
          // The decoder says where in the buffer its samples are. They
          // are usually at the start; "usually" is not a contract.
          buf.position(info.offset)
          buf.limit(info.offset + info.size)
          val shorts = buf.asShortBuffer()
          val got = shorts.remaining() / channels

          if (written + got > out.size) {
            out = out.copyOf(max(out.size + out.size / 2, written + got))
          }
          // Mixed to mono on the way in: a phone's published audio is
          // mono, and averaging here costs nothing while doing it per
          // frame in the audio callback would cost on every frame.
          if (channels == 1) {
            shorts.get(out, written, got)
          } else {
            for (f in 0 until got) {
              var sum = 0
              for (ch in 0 until channels) sum += shorts.get(f * channels + ch)
              out[written + f] = (sum / channels).toShort()
            }
          }
          written += got
          codec.releaseOutputBuffer(outIndex, false)
          if (written > limit) {
            return mapOf("ok" to false, "error" to tooLong(maxSeconds), "tooLong" to true)
          }
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        } else if (outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          // The decoder's real output rate, which can differ from the
          // container's. Taking the decoder's is the whole point: it is
          // what the samples actually are.
          val f = codec.outputFormat
          rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = max(1, f.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
        } else if (outIndex == MediaCodec.INFO_TRY_AGAIN_LATER && sawInputEnd) {
          // Nothing came this time. After the input has ended a decoder
          // may still be finishing the last frames, so this waits half a
          // second of nothing before believing it. Leaving at the first
          // empty poll cut the tail off a track on a slow decoder.
          idleAfterEnd += 1
          if (idleAfterEnd > 50) break
        }
      }

      if (written < 2) {
        return mapOf("ok" to false, "error" to "nothing could be decoded from that file")
      }
      synchronized(this) {
        sourceRate = rate
        sourceChannels = channels
        pcm = out
        frames = written
        pausedAt = 0L
        loaded = true
      }
      return mapOf(
        "ok" to true,
        "error" to null,
        "sampleRate" to rate,
        "durationSeconds" to durationSeconds(),
        "samples" to written,
      )
    } catch (e: OutOfMemoryError) {
      unload()
      return mapOf("ok" to false, "error" to "that track is too large for this phone to hold in memory")
    } catch (e: Throwable) {
      unload()
      return mapOf("ok" to false, "error" to (e.message ?: e.toString()))
    } finally {
      try { codec?.stop(); codec?.release() } catch (_: Throwable) { }
      try { extractor.release() } catch (_: Throwable) { }
    }
  }

  private fun tooLong(maxSeconds: Double): String =
    "that track is longer than ${(maxSeconds / 60).toInt()} minutes, which is more than a phone can hold ready to play"

  /**
   * Add `count` samples of track into `into`, from where the monitor was
   * one headphone delay ago. Returns true while the track is playing.
   *
   * Called from the audio thread inside LoudVocalChain, so it is
   * arithmetic, one read of the monitor's playhead and a few volatile
   * reads. The arithmetic is followStep from lib/audio/tracks.js, line
   * for line; change one and change the other.
   */
  fun mixInto(into: FloatArray, count: Int, captureRate: Int): Boolean {
    val c = cfg
    val p = pcm
    val n = frames
    if (!loaded || n < 2 || p.size < n) { followSynced = false; return false }

    var head = playout.headSample()
    if (head < 0) {
      // The monitor is not running. If that is because it reached the
      // end, the broadcast still owes viewers the last headphone-delay
      // of the song: carry on from the estimate, with nothing to correct
      // it against and nothing needing to for a fraction of a second.
      // Any other reason (paused, failed, never started) is silence.
      if (followSynced && (tailOpen || playout.hasFinished())) head = followEst
      else { followSynced = false; return false }
    }

    val rate = sourceRate
    val resync = (c.resyncMs / 1000f) * rate
    var est = followEst
    if (!followSynced || abs(head - est) > resync) est = head
    else if (head > est) est = head
    followSynced = true

    // Track samples per captured sample: resampleRatio in
    // lib/audio/tracks.js, from the two rates as they actually are. The
    // configured ratio is the fallback for a callback that does not know
    // its own rate.
    val ratio = if (captureRate > 0) rate.toDouble() / captureRate else c.ratio.toDouble()
    val step = ratio * (1.0 - c.leak)
    var pos = est - (c.delayMs / 1000.0) * rate
    followEst = est + step * count

    val last = n - 1
    // 16-bit samples to the -1..1 scale the chain mixes on, folded into
    // the gain so it is one multiply per sample rather than two.
    val gain = c.trackGain / 32768f
    for (i in 0 until count) {
      // Before the start of the track: the artist has heard the first
      // beat and their voice answering it has not arrived yet. Nothing
      // to add, and the position still advances.
      if (pos >= 0.0) {
        if (pos >= last) { followSynced = false; break }
        // Linear interpolation between the two neighbouring source
        // samples. See the header: the ratio matters far more than this.
        val idx = pos.toInt()
        val frac = (pos - idx).toFloat()
        into[i] += (p[idx] * (1f - frac) + p[idx + 1] * frac) * gain
      }
      pos += step
    }
    mixedAt = System.currentTimeMillis()
    return true
  }
}
