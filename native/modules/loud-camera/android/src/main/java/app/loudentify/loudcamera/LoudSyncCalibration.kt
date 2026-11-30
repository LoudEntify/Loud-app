package app.loudentify.loudcamera

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The headphone delay check, on the phone.
 *
 * ── WHAT IS MEASURED ──────────────────────────────────────────
 * Not a codec's advertised latency. The artist's real monitoring round
 * trip: a click leaves for their ears, they answer it out loud, and
 * their voice comes back through the microphone. That whole loop is what
 * makes a performer sing behind the track, and one measurement covers
 * every kind of gear — wired comes back near zero, Bluetooth comes back
 * as the real delay, with no separate path guessing at the device.
 *
 * ── WHAT THIS CLASS DOES NOT DECIDE ───────────────────────────
 * Anything. Every threshold, every gate and the verdict itself come from
 * lib/audio/sync.js, which is also what the web's measurement uses. This
 * runs the click train and the per-frame loop; JavaScript collects the
 * offsets and calls summariseCalibration on them. Same split as
 * LoudVocalChain, for the same reason: the rejection rules are the whole
 * safety of the feature and they are provable, so they are proved —
 * tests/audio-sync.test.mjs pushes synthetic frames through the same
 * state machine this file transcribes.
 *
 * ── WHY TWO BAND-PASSES AND NOT AN FFT ────────────────────────
 * The detector has to tell a sung "bah" from the click bleeding back
 * into a shared earbud microphone. The web asks an AnalyserNode for a
 * spectrum and sums two ranges of bins. There is no AnalyserNode here,
 * and an FFT per frame inside an audio callback that is also encoding
 * video is not affordable. The question is coarse — is there more energy
 * where vowels live than where the click lives — so two biquads answer
 * it for four multiply-accumulates per sample each. Their coefficients
 * come from bandpassCoefficients() in lib/audio/dsp.js.
 *
 * ── THE CLOCK, AND WHY IT CHANGED (30 Nov) ────────────────────
 * This used to time a click as "play() was called, so click three is
 * 1.5 seconds after that", and time the answer by counting captured
 * frames since the run began. Two clocks, started at two moments,
 * assumed to be the same moment. The measurement therefore included
 * however long this phone takes to begin playing a sound — a different
 * number on every phone and nothing to do with the earphones.
 *
 * It also measured something nothing used. The result was shown on a
 * screen ("Corrected 86 ms of delay") and read by no code at all.
 *
 * Both are fixed by one decision: the clicks leave through LoudPlayout,
 * the same class the backing track leaves through, and time is that
 * playout's own playhead, followed by the same arithmetic the broadcast
 * mix uses to follow the track (followStep, lib/audio/tracks.js). So an
 * answer is timed as "the playhead was HERE when this frame arrived",
 * which is exactly the question the mixer asks every 10 ms, and the
 * number measured here is exactly the number to subtract there.
 */
class LoudSyncCalibration {

  data class Config(
    val sampleRate: Int = 48000,
    val repCount: Int = 12,
    val clickIntervalMs: Float = 600f,
    val clickDurationMs: Float = 5f,
    val clickFrequencyHz: Float = 4000f,
    val leadInMs: Float = 300f,
    // Band-pass coefficients, normalised by a0, from lib/audio/dsp.js.
    val lowB0: Float = 0f, val lowB1: Float = 0f, val lowB2: Float = 0f,
    val lowA1: Float = 0f, val lowA2: Float = 0f,
    val highB0: Float = 0f, val highB1: Float = 0f, val highB2: Float = 0f,
    val highA1: Float = 0f, val highA2: Float = 0f,
    val ratioMin: Float = 1.5f,
    val sustainMs: Float = 40f,
    val blankingMs: Float = 18f,
    val marginDb: Float = 14f,
    val minRms: Float = 0.02f,
    val floorAlpha: Float = 0.05f,
    // How the clock follows the playout's stepped playhead: MIX_FOLLOW
    // from lib/audio/tracks.js, the same two numbers the mixer is given.
    val followResyncMs: Float = 80f,
    val followLeak: Float = 0.0005f,
  )

  @Volatile private var cfg = Config()
  @Volatile private var running = false

  /** Per-rep onsets in milliseconds after that rep's click, NaN where nothing was heard. */
  private var offsets = FloatArray(0)
  @Volatile private var rep = -1

  /** When the current rep's click was scheduled, on the same clock the capture frames are counted on. */
  @Volatile private var repStartMs = 0.0

  // ── Detector state, transcribed from onsetStep in lib/audio/sync.js ──
  private var phase = 0            // 0 idle, 1 pending, 2 confirmed
  private var floorRms = 0.02f
  private var candidateMs = 0f

  // Band-pass histories.
  private var lx1 = 0f; private var lx2 = 0f; private var ly1 = 0f; private var ly2 = 0f
  private var hx1 = 0f; private var hx2 = 0f; private var hy1 = 0f; private var hy2 = 0f

  // The clock: the click playout's own playhead, in samples of the
  // click buffer, followed the way the mixer follows the track.
  private val playout = LoudPlayout()
  private var clicks = ShortArray(0)
  private var followEst = 0.0
  private var followSynced = false

  @Volatile private var startedAt = 0L
  @Volatile private var failure: String? = null

  fun setConfig(next: Config) { cfg = next }

  fun isRunning(): Boolean = running

  /**
   * Start a run. Returns immediately; JavaScript polls [state] and reads
   * [results] when the run has finished.
   */
  fun start(): Map<String, Any?> {
    if (running) return mapOf("ok" to false, "error" to "already running")
    val c = cfg
    offsets = FloatArray(c.repCount) { Float.NaN }
    rep = -1
    floorRms = c.minRms
    followEst = 0.0
    followSynced = false
    failure = null
    resetDetector()

    return try {
      clicks = buildClicks(c)
      val started = playout.start(clicks, clicks.size, c.sampleRate, 0L, 1f)
      if (started["ok"] != true) {
        // A calibration that will not start must never stop a show, and
        // must never look like a measurement of zero.
        return mapOf("ok" to false, "error" to (started["error"] ?: "the clicks could not be played"))
      }
      startedAt = System.currentTimeMillis()
      running = true
      mapOf("ok" to true, "repCount" to c.repCount)
    } catch (e: Throwable) {
      running = false
      playout.stop()
      mapOf("ok" to false, "error" to (e.message ?: e.toString()))
    }
  }

  fun cancel() {
    running = false
    playout.stop()
  }

  fun state(): Map<String, Any?> = mapOf(
    "running" to running,
    "rep" to rep,
    "repCount" to cfg.repCount,
    // Why a run ended without measuring, when it did. A run that could
    // not play its clicks is not the artist failing to answer them, and
    // the screen should not say that it was.
    "error" to failure,
  )

  /**
   * The offsets, in rep order, with nulls where no answer was heard.
   *
   * JavaScript hands this straight to summariseCalibration, which drops
   * the lead-in reps, applies the rejection gates and decides. Nothing
   * here judges the run.
   */
  fun results(): List<Double?> = offsets.map { if (it.isNaN()) null else it.toDouble() }

  private fun resetDetector() {
    phase = 0
    candidateMs = 0f
    lx1 = 0f; lx2 = 0f; ly1 = 0f; ly2 = 0f
    hx1 = 0f; hx2 = 0f; hy1 = 0f; hy2 = 0f
  }

  /**
   * The click train, written once into a buffer and played from it.
   *
   * Written rather than scheduled per click because a click's position
   * in the buffer IS its time, to the sample, on the playhead's clock.
   * That is what makes the measurement worth anything: a click played
   * "about now" would put its own jitter into every reading.
   */
  private fun buildClicks(c: Config): ShortArray {
    val rate = c.sampleRate
    val totalMs = c.leadInMs + c.repCount * c.clickIntervalMs
    val total = ((totalMs / 1000f) * rate).toInt()
    val pcm = ShortArray(total)

    val clickSamples = ((c.clickDurationMs / 1000f) * rate).toInt().coerceAtLeast(1)
    for (i in 0 until c.repCount) {
      val startMs = c.leadInMs + i * c.clickIntervalMs
      val start = ((startMs / 1000f) * rate).toInt()
      for (n in 0 until clickSamples) {
        val at = start + n
        if (at >= total) break
        // A short burst with a smooth envelope: a hard edge would ring
        // the band-passes and read as energy in both bands at once.
        val envelope = sin(PI * n / clickSamples).toFloat()
        val v = sin(2.0 * PI * c.clickFrequencyHz * n / rate).toFloat() * envelope * 0.8f
        pcm[at] = (v * 32767f).toInt().toShort()
      }
    }
    return pcm
  }

  /**
   * One frame of captured microphone audio, from the vocal chain's own
   * callback. Measures both bands and steps the detector.
   *
   * `samples` is the frame as floats on the -1..1 scale; it is not
   * modified. Called on the audio thread, so everything here is
   * arithmetic over the frame and two volatile writes.
   */
  fun offer(samples: FloatArray, count: Int) {
    if (!running) return
    val c = cfg

    // Where the click playout has got to as this frame arrives.
    val head = playout.headSample()
    if (head < 0) {
      // Not playing. Either the buffer has run out, which is the end of
      // the run, or the output never started, which is a failure to say
      // out loud rather than twelve answers nobody heard.
      if (!playout.hasFinished()) failure = playout.error() ?: "the clicks stopped playing"
      finish()
      return
    }
    if (head == 0.0 && System.currentTimeMillis() - startedAt > 1500L) {
      failure = "the clicks are not reaching the audio output"
      finish()
      return
    }

    // followStep from lib/audio/tracks.js with a ratio of one (the
    // clicks are generated at the rate the microphone is captured at)
    // and no delay: the same estimate of a stepped playhead the mixer
    // makes, so the two agree about what "now" is.
    val resync = (c.followResyncMs / 1000f) * c.sampleRate
    var est = followEst
    if (!followSynced || abs(head - est) > resync) est = head
    else if (head > est) est = head
    followSynced = true
    followEst = est + count * (1.0 - c.followLeak)

    val frameMs = (est / c.sampleRate) * 1000.0

    // Which rep this frame belongs to, and how far into it we are.
    val sinceLeadIn = frameMs - c.leadInMs
    if (sinceLeadIn < 0) { runBands(samples, count); return }
    val thisRep = (sinceLeadIn / c.clickIntervalMs).toInt()
    if (thisRep >= c.repCount) { finish(); return }

    if (thisRep != rep) {
      // A new click. Whatever the last rep heard is already recorded;
      // the detector starts clean so one long note cannot answer two
      // clicks.
      rep = thisRep
      repStartMs = c.leadInMs + thisRep * c.clickIntervalMs.toDouble()
      resetDetector()
    }

    val sinceClickMs = (frameMs - repStartMs).toFloat()
    val m = runBands(samples, count)

    if (phase == 2) return                       // already answered this rep
    if (sinceClickMs < c.blankingMs) return      // the click's own moment

    val threshold = max(c.minRms, floorRms * 10f.pow(c.marginDb / 20f))
    val loud = m.rms >= threshold
    val voice = m.low >= m.high * c.ratioMin

    if (phase == 0) {
      // The floor learns only from quiet frames: a candidate window
      // would teach it that the artist's voice is the room.
      if (!loud) { floorRms += (m.rms - floorRms) * c.floorAlpha; return }
      if (!voice) return
      phase = 1
      candidateMs = sinceClickMs
      return
    }

    // Pending: it has to hold. An impulse drops out here, which is what
    // the sustain gate is for.
    if (!loud || !voice) { phase = 0; return }
    if (sinceClickMs - candidateMs >= c.sustainMs) {
      phase = 2
      // The measurement is where the voice STARTED, not where it was
      // confirmed. Otherwise every reading would be one sustain gate too
      // long and the correction would overshoot by 40ms.
      offsets[rep] = candidateMs
    }
  }

  private fun finish() {
    running = false
    // Not stopped here: this runs on the audio thread, inside the
    // capture callback, and stopping a playout waits for its writer
    // thread. Waiting on the audio thread is a gap in the broadcast.
    Thread({ playout.stop() }, "loud-sync-stop").start()
  }

  private class Measured(val rms: Float, val low: Float, val high: Float)

  /** Both bands and the overall level for one frame. */
  private fun runBands(samples: FloatArray, count: Int): Measured {
    val c = cfg
    var sumSq = 0f
    var lowSq = 0f
    var highSq = 0f
    for (i in 0 until count) {
      val x = samples[i]
      sumSq += x * x

      val l = c.lowB0 * x + c.lowB1 * lx1 + c.lowB2 * lx2 - c.lowA1 * ly1 - c.lowA2 * ly2
      lx2 = lx1; lx1 = x; ly2 = ly1; ly1 = l
      lowSq += l * l

      val h = c.highB0 * x + c.highB1 * hx1 + c.highB2 * hx2 - c.highA1 * hy1 - c.highA2 * hy2
      hx2 = hx1; hx1 = x; hy2 = hy1; hy1 = h
      highSq += h * h
    }
    val n = max(1, count)
    return Measured(sqrt(sumSq / n), sqrt(lowSq / n), sqrt(highSq / n))
  }
}
