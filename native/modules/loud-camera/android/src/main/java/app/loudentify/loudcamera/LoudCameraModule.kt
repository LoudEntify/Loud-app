package app.loudentify.loudcamera

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.ReactContext
import com.livekit.reactnative.LiveKitReactNative
import com.oney.WebRTCModule.WebRTCModule
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.zip.GZIPOutputStream

/**
 * JS surface of the spike's camera (native/modules/loud-camera/index.js).
 *
 *   survey()                      B2 capability profile, no camera opened
 *   start({facing,width,height,fps,fpsRange,frameSource,mirrorOutput}) → {streamId, trackId, tracks}
 *   stop()
 *   move(kind, mode, steps, requested) → move result (resolves when the last step has been applied)
 *   setPro(control, value) → pro-mode result; proRead() → current exposure/colour
 *   cancelMove(), resetFraming()
 *   getState()                    → camera state (B4)
 *   cost()                        → CostMeter sample
 *   writeGzip(path, text), uploadFile(path, url, contentType, headers)
 *   event "onState" every 500 ms while capturing
 */
class LoudCameraModule : Module() {
  private var capturer: LoudCameraXCapturer? = null
  private var vocalChain: LoudVocalChain? = null
  private var syncCalibration: LoudSyncCalibration? = null
  private var backingTrack: LoudBackingTrack? = null
  // The standalone microphone capture, for the screens where nothing is
  // broadcasting. Only one of this and the chain may hold the microphone
  // at a time; MicOwner is that rule.
  private var inputMeter: LoudInputMeter? = null
  // The artist's own voice in their earphones, outside a show
  // (LoudMonitor.kt). `monitorChain` is the copy of the vocal chain that
  // processes it, and `lastChainConfig` is what keeps that copy on the
  // same settings as the one a show uses.
  private var monitor: LoudMonitor? = null
  private var monitorChain: LoudVocalChain? = null
  private var lastChainConfig: LoudVocalChain.Config? = null
  private var controller: LoudCaptureController? = null
  private val main = Handler(Looper.getMainLooper())
  // Decoding a backing track is blocking and a five-minute song takes a
  // moment. It never runs on the main thread and never on the audio
  // thread: a decode on either is a stutter in a live show.
  private val io: java.util.concurrent.ExecutorService =
    java.util.concurrent.Executors.newSingleThreadExecutor()
  private var ticking = false
  private val tick = object : Runnable {
    override fun run() {
      val c = capturer
      if (c != null && ticking) {
        sendEvent("onState", c.state() + mapOf("tMs" to SystemClock.elapsedRealtime()))
        main.postDelayed(this, 500)
      }
    }
  }

  /**
   * Turn the artist's monitor on or off. A method rather than a lambda
   * so every refusal is a plain early return with its reason.
   *
   * The reasons are codes, not sentences: lib/audio/monitor.js has the
   * sentences, so the phone and anything else that grows a monitor say
   * the same thing.
   */
  private fun voiceMonitor(on: Boolean, earphonesConfirmed: Boolean): Map<String, Any?> {
    val mon = monitor ?: LoudMonitor().also { monitor = it }
    if (!on) {
      mon.stop(null)
      inputMeter?.setMonitor(null, null, null)
      return mapOf("ok" to true, "on" to false)
    }

    // A show has the microphone, and the monitor is fed by the capture
    // that a show takes it from.
    if (MicOwner.broadcastHasMic()) return mapOf("ok" to false, "reason" to "live")
    val meter = inputMeter
    if (meter == null || !meter.isRunning()) return mapOf("ok" to false, "reason" to "closed")

    val route = outputRoute(appContext.reactContext)
    val headphones = route == "wired" || route == "bluetooth"
    // Through the speaker the microphone hears the monitor, which is the
    // howl everyone knows. Refused unless the artist says otherwise.
    if (!headphones && !earphonesConfirmed) return mapOf("ok" to false, "reason" to "speaker", "route" to route)

    val chain = monitorChain ?: LoudVocalChain(broadcast = false).also {
      it.initializeAudioProcessing(LoudInputMeter.SAMPLE_RATE, 1)
      monitorChain = it
    }
    lastChainConfig?.let { chain.setConfig(it) }

    val started = mon.start(LoudInputMeter.SAMPLE_RATE, headphones)
    if (started["ok"] != true) return mapOf("ok" to false, "reason" to "output", "error" to started["error"], "route" to route)

    meter.setMonitor(mon, chain) { outputRoute(appContext.reactContext) }
    return mapOf("ok" to true, "on" to true, "route" to route)
  }

  override fun definition() = ModuleDefinition {
    Name("LoudCamera")
    Events("onState")

    AsyncFunction("survey") { -> CameraSurvey.profile(appContext.reactContext!!) }

    AsyncFunction("start") { opts: Map<String, Any?>, promise: Promise ->
      if (capturer != null) { promise.reject(CodedException("ERR_BUSY", "capture already running", null)); return@AsyncFunction }
      // appContext.reactContext is typed as a plain android Context; the
      // native-module registry lives on ReactContext.
      val react = appContext.reactContext as? ReactContext
        ?: run { promise.reject(CodedException("ERR_NO_CONTEXT", "no React context", null)); return@AsyncFunction }
      val webrtc = react.getNativeModule(WebRTCModule::class.java)
        ?: run { promise.reject(CodedException("ERR_NO_WEBRTC", "WebRTCModule is not loaded: is @livekit/react-native-webrtc in this build?", null)); return@AsyncFunction }
      val facing = (opts["facing"] as? String) ?: "back"
      val width = (opts["width"] as? Number)?.toInt() ?: 1080
      val height = (opts["height"] as? Number)?.toInt() ?: 1920
      val fps = ((opts["fps"] as? Number)?.toInt() ?: 30).coerceIn(1, 240)
      // [lo, hi] from frameRate.js (an advertised range the rate sits inside); a fixed rate when absent.
      val fpsRange = (opts["fpsRange"] as? List<*>)?.let { r ->
        val lo = (r.getOrNull(0) as? Number)?.toInt(); val hi = (r.getOrNull(1) as? Number)?.toInt()
        if (lo != null && hi != null && lo in 1..hi && fps in lo..hi) android.util.Range(lo, hi) else null
      } ?: android.util.Range(fps, fps)
      val frameSource = ((opts["frameSource"] as? String) ?: "auto").let { if (it in LoudCameraXCapturer.FRAME_SOURCES) it else "auto" }
      // facing.js mirrorRule: the broadcast is un-mirrored on both facings by default; the caller may ask otherwise.
      val mirrorOutput = (opts["mirrorOutput"] as? Boolean) ?: false
      val cap = LoudCameraXCapturer(react, facing, fps, frameSource, fpsRange, mirrorOutput)
      val ctl = LoudCaptureController(width, height, fps, cap)
      // WebRTCModule keeps its track table and PeerConnectionFactory on one
      // private single-thread executor (its ThreadUtils is package-private,
      // and GetUserMediaImpl, whose BiConsumer createStream() takes, is
      // too). enumerateDevices() is the one public method that runs a
      // caller-supplied callback on that executor, so it is how this code
      // gets onto it without touching anything non-public. The device
      // listing it does first is a cheap camera-id query, no camera opens.
      webrtc.enumerateDevices(Callback { _ ->
        try {
          val track = webrtc.createVideoTrack(ctl)
          if (track == null) { promise.reject(CodedException("ERR_TRACK", "createVideoTrack returned null", null)); return@Callback }
          val trackId = track.id()
          // The same two calls the JS MediaStream constructor makes for a
          // local stream. Both queue onto the executor behind this callback,
          // so they run in order once it returns.
          val streamId = UUID.randomUUID().toString()
          webrtc.mediaStreamCreate(streamId)
          webrtc.mediaStreamAddTrack(streamId, -1, trackId)
          // What JS's MediaStreamTrack(info) reads: id, kind, enabled,
          // readyState, remote, settings (createStream() builds the same map).
          val trackInfo = mapOf(
            "id" to trackId,
            "kind" to track.kind(),
            "enabled" to track.enabled(),
            "readyState" to "live",
            "remote" to false,
            "settings" to ctl.settings.toHashMap(),
          )
          capturer = cap; controller = ctl
          ticking = true; main.post(tick)
          promise.resolve(mapOf("streamId" to streamId, "trackId" to trackId, "tracks" to listOf(trackInfo), "frameSourceWanted" to frameSource))
        } catch (e: Exception) {
          promise.reject(CodedException("ERR_START", e.message ?: "start failed", e))
        }
      })
    }

    AsyncFunction("stop") { ->
      ticking = false
      capturer?.cancelMove("stopped")
      // The track itself is released from JS (track.stop()), which makes
      // WebRTCModule stop and dispose the capturer; here we only drop refs.
      capturer = null; controller = null
      null
    }

    // One move for zooms and pans alike. steps: [{atMs, deviceZoom|null,
    // crop:[x,y,w,h]|null}] from zoomPlan.js (zoomSchedule / panPlan): a step
    // carries the device zoom and/or the crop window for THAT frame; null
    // leaves the value where it is. kind 'zoom' | 'pan'; mode 'device' |
    // 'digital' | 'device+crop' | 'crop'; requested is what the result's
    // `achieved` is compared with.
    AsyncFunction("move") { kind: String, mode: String, steps: List<Map<String, Any?>>, requested: Double, promise: Promise ->
      val cap = capturer ?: run { promise.reject(CodedException("ERR_NOT_RUNNING", "start() first", null)); return@AsyncFunction }
      val plan = LoudCameraXCapturer.Plan(kind, mode, steps.map { s ->
        @Suppress("UNCHECKED_CAST")
        val c = s["crop"] as? List<Number>
        LoudCameraXCapturer.Step(
          (s["atMs"] as Number).toLong(),
          (s["deviceZoom"] as? Number)?.toDouble(),
          if (c != null && c.size == 4) floatArrayOf(c[0].toFloat(), c[1].toFloat(), c[2].toFloat(), c[3].toFloat()) else null,
          (s["region"] as? List<Number>)?.takeIf { it.size == 4 }?.let { r -> IntArray(4) { r[it].toInt() } }
        )
      }, requested) { r -> promise.resolve(r) }
      if (!cap.startMove(plan)) promise.reject(CodedException("ERR_MOVING", "a move is already in progress", null))
    }

    // Pro mode (docs/SPIKE_PRO_MODE_PLAN.md): one manual-control change,
    // answered with the value the HAL applied. Nothing runs per frame
    // until the first call; "disable" clears everything.
    AsyncFunction("setPro") { control: String, value: Any?, promise: Promise ->
      val cap = capturer ?: run { promise.reject(CodedException("ERR_NOT_RUNNING", "start() first", null)); return@AsyncFunction }
      main.post { cap.setPro(control, value) { r -> promise.resolve(r) } }
    }
    AsyncFunction("proRead") { -> capturer?.proRead() }

    // ── The vocal chain ──────────────────────────────────────────
    // LiveKit's capture post-processor is the one point on a phone
    // where processed audio can enter the broadcast: every 10ms of
    // microphone passes through it between the hardware and the
    // encoder. React Native has no Web Audio and the mic is published
    // natively, which is why this could not be written in JavaScript.
    //
    // Every coefficient comes from lib/audio/dsp.js, which derives them
    // from lib/audio/chain.js, the one definition shared with the web.
    // Nothing here computes a number.
    AsyncFunction("setVocalChain") { config: Map<String, Any?>, promise: Promise ->
      try {
        val chain = vocalChain ?: LoudVocalChain().also {
          vocalChain = it
          LiveKitReactNative.audioProcessingController.capturePostProcessor = it
          // A track cued BEFORE the chain existed — which is the normal
          // order: an artist cues in the studio, then starts the show —
          // was never handed to it, so it played to nobody. Loading only
          // attached the track to a chain that was already there.
          backingTrack?.let { t -> if (t.isLoaded()) it.setBackingTrack(t) }
        }
        // No separate enable flag. The effects switch IS the crossfade
        // inside the config (processedGain / bypassGain, one of them
        // zero), so the loop runs whenever a config exists and the
        // meter can report the input level with effects off.
        val next = vocalChainConfig(config)
        chain.setConfig(next)
        // The monitor's copy follows every change, which is what makes a
        // control audible the moment it is moved.
        lastChainConfig = next
        monitorChain?.setConfig(next)
        promise.resolve(mapOf("ok" to true, "configured" to chain.isEnabled()))
      } catch (e: Throwable) {
        // A chain that will not start must never stop a show. The
        // artist goes out dry, which is how the pilot's own default
        // ships anyway (effectsOn false).
        promise.resolve(mapOf("ok" to false, "error" to (e.message ?: e.toString())))
      }
    }

    // The meter: input level and compressor action since the last read.
    // Cheap enough to poll — it reads four floats and clears two.
    // ── The backing track ──────────────────────────────────────
    // Decoded here and mixed into the published audio inside the chain,
    // because the track has to reach the broadcast and a media player
    // would only reach the artist's ears (lib/audio/tracks.js).
    AsyncFunction("loadBackingTrack") { path: String, maxSeconds: Double, promise: Promise ->
      // Decoding is blocking and a five-minute song takes a moment, so
      // it runs off the main thread. The audio thread never decodes.
      io.execute {
        try {
          val t = backingTrack ?: LoudBackingTrack().also { backingTrack = it }
          val r = t.load(path, if (maxSeconds > 0) maxSeconds else 720.0)
          if (r["ok"] == true) vocalChain?.setBackingTrack(t)
          promise.resolve(r)
        } catch (e: Throwable) {
          promise.resolve(mapOf("ok" to false, "error" to (e.message ?: e.toString())))
        }
      }
    }

    AsyncFunction("setBackingTrack") { config: Map<String, Any?>, promise: Promise ->
      val t = backingTrack
      if (t == null) { promise.resolve(mapOf("ok" to false, "error" to "no track loaded")); return@AsyncFunction }
      fun f(key: String, fallback: Float): Float = (config[key] as? Number)?.toFloat() ?: fallback
      val d = LoudBackingTrack.Config()
      // A seek is applied BEFORE the transport, so "play from the top"
      // sent as one message starts at the top rather than starting where
      // it was and then jumping.
      (config["seekSeconds"] as? Number)?.let { t.seekSeconds(it.toDouble()) }
      t.setConfig(
        LoudBackingTrack.Config(
          ratio = f("ratio", d.ratio),
          trackGain = f("trackGain", d.trackGain),
          monitorGain = f("monitorGain", d.monitorGain),
          playing = config["playing"] as? Boolean ?: false,
          delayMs = f("delayMs", d.delayMs),
          resyncMs = f("resyncMs", d.resyncMs),
          leak = f("leak", d.leak),
        )
      )
      promise.resolve(mapOf("ok" to true, "positionSeconds" to t.positionSeconds(), "monitorError" to t.monitorError()))
    }

    AsyncFunction("backingTrackState") { ->
      val t = backingTrack
      if (t == null) mapOf("loaded" to false, "positionSeconds" to 0.0, "durationSeconds" to 0.0)
      else mapOf(
        "loaded" to t.isLoaded(),
        "positionSeconds" to t.positionSeconds(),
        "durationSeconds" to t.durationSeconds(),
        // Whether the artist can hear it, and whether viewers can. They
        // are different facts: a track auditioned before a show is the
        // first and not the second.
        "playing" to t.isPlaying(),
        "ended" to t.hasEnded(),
        "reachingBroadcast" to t.isReachingBroadcast(),
        "monitorError" to t.monitorError(),
      )
    }

    AsyncFunction("unloadBackingTrack") { ->
      vocalChain?.setBackingTrack(null)
      backingTrack?.unload()
      backingTrack = null
      mapOf("ok" to true)
    }

    // ── The headphone delay check ──────────────────────────────
    // Every threshold and the verdict itself live in lib/audio/sync.js,
    // which the web's measurement also uses. These three just run it.
    AsyncFunction("startSyncCalibration") { config: Map<String, Any?>, promise: Promise ->
      try {
        // Whichever path holds the microphone feeds the detector.
        //
        // This used to refuse with "the audio chain is not running yet"
        // whenever no broadcast was up — which is every time an artist
        // runs the check, since they run it in Settings and in Kit
        // Check. The message was also a statement about the build, and
        // docs/ONE_JOURNEY.md §6 says a row ends in a result or an
        // action, never in one of those.
        val cal = syncCalibration ?: LoudSyncCalibration().also { syncCalibration = it }
        cal.setConfig(syncConfig(config))
        val chain = vocalChain
        if (MicOwner.broadcastHasMic() && chain != null) {
          // A show is running: measure in the real path, which is also
          // the one whose delay the artist is actually hearing.
          inputMeter?.setCalibration(null)
          chain.setCalibration(cal)
        } else {
          val meter = inputMeter ?: LoudInputMeter().also { inputMeter = it }
          val started = if (meter.isRunning()) mapOf("ok" to true) else meter.start()
          if (started["ok"] != true) {
            promise.resolve(mapOf("ok" to false, "error" to (started["reason"] ?: "the microphone is not available")))
            return@AsyncFunction
          }
          vocalChain?.setCalibration(null)
          meter.setCalibration(cal)
        }
        promise.resolve(cal.start())
      } catch (e: Throwable) {
        promise.resolve(mapOf("ok" to false, "error" to (e.message ?: e.toString())))
      }
    }

    AsyncFunction("syncCalibrationState") { ->
      val cal = syncCalibration
      if (cal == null) mapOf("running" to false, "rep" to -1, "results" to emptyList<Double?>())
      else cal.state() + mapOf("results" to cal.results())
    }

    AsyncFunction("cancelSyncCalibration") { ->
      syncCalibration?.cancel()
      vocalChain?.setCalibration(null)
      inputMeter?.setCalibration(null)
      mapOf("ok" to true)
    }

    AsyncFunction("vocalChainState") { ->
      val chain = vocalChain
      // `installed` says the post-processor is attached, which it stays
      // for the life of the process once one show has run. Whether
      // frames are ARRIVING is a different fact, and it is the one a
      // meter needs: without it the meter read "installed" and showed
      // silence for the rest of the session.
      if (chain == null) mapOf("installed" to false, "configured" to false, "capturing" to false)
      else mapOf("installed" to true, "capturing" to MicOwner.broadcastHasMic()) + chain.meter()
    }

    // ── A file's identity, without holding the file ────────────
    // A backing track's SHA-256 is what makes an uploaded track the same
    // track as the one a cue sheet was written against, so it is
    // computed on upload and again on every cue. JavaScript could only
    // do that by reading the whole file into a string and then into a
    // byte array, which for a 30 MB track is a long freeze and a real
    // chance of running out of memory. Here it is a 64 KB buffer and a
    // loop.
    AsyncFunction("sha256OfFile") { uri: String, promise: Promise ->
      io.execute {
        try {
          val input: java.io.InputStream = when {
            uri.startsWith("content://") ->
              appContext.reactContext?.contentResolver?.openInputStream(android.net.Uri.parse(uri))
                ?: throw IllegalStateException("that file could not be opened")
            uri.startsWith("file://") ->
              java.io.FileInputStream(android.net.Uri.parse(uri).path ?: uri.removePrefix("file://"))
            else -> java.io.FileInputStream(uri)
          }
          val digest = java.security.MessageDigest.getInstance("SHA-256")
          var total = 0L
          input.use { stream ->
            val buffer = ByteArray(1 shl 16)
            while (true) {
              val n = stream.read(buffer)
              if (n < 0) break
              digest.update(buffer, 0, n)
              total += n
            }
          }
          val hex = digest.digest().joinToString("") { b -> "%02x".format(b) }
          promise.resolve(mapOf("ok" to true, "sha256" to hex, "bytes" to total))
        } catch (e: Throwable) {
          promise.resolve(mapOf("ok" to false, "error" to (e.message ?: e.toString())))
        }
      }
    }

    // ── Everything about sound on this phone, in one read ──────
    // For the diagnostics readout in Settings → Audio. One call, so a
    // single screenshot answers "is the microphone allowed, is it open,
    // are frames arriving, is the track loaded, can I hear it, is it
    // reaching viewers" without anyone having to guess which of six
    // things is the one that is wrong. Reads only; clears nothing.
    AsyncFunction("audioDiagnostics") { ->
      val ctx = appContext.reactContext
      val granted = ctx != null &&
        ctx.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
      val t = backingTrack
      mapOf(
        "micPermission" to granted,
        "output" to outputRoute(ctx),
        "broadcastHasMic" to MicOwner.broadcastHasMic(),
        "chainInstalled" to (vocalChain != null),
        "chainConfigured" to (vocalChain?.isEnabled() ?: false),
        "meter" to (inputMeter?.peek() ?: mapOf("running" to false, "frames" to 0L, "source" to "none")),
        "track" to if (t == null) mapOf("loaded" to false) else mapOf(
          "loaded" to t.isLoaded(),
          "sampleRate" to t.sampleRate(),
          "durationSeconds" to t.durationSeconds(),
          "positionSeconds" to t.positionSeconds(),
          "playing" to t.isPlaying(),
          "ended" to t.hasEnded(),
          "reachingBroadcast" to t.isReachingBroadcast(),
          "monitorError" to t.monitorError(),
        ),
        "calibration" to (syncCalibration?.state() ?: mapOf("running" to false)),
        "monitor" to (monitor?.state() ?: mapOf("on" to false)),
      )
    }

    // ── The microphone when nothing is broadcasting ────────────
    // Settings → Audio and Kit Check, where an artist checks their
    // microphone and no show is running. LoudInputMeter's header has the
    // whole reason; MicOwner is the rule that keeps the two capture
    // paths off each other.
    AsyncFunction("startInputMeter") { ->
      val meter = inputMeter ?: LoudInputMeter().also { inputMeter = it }
      meter.start()
    }

    AsyncFunction("stopInputMeter") { ->
      inputMeter?.stop() ?: mapOf("ok" to true)
    }

    AsyncFunction("inputMeterState") { ->
      // The monitor's state rides along, so the screen that draws the
      // switch learns it was turned off (earphones pulled out, a show
      // starting) on the same read that moves its meter.
      (inputMeter?.meter() ?: mapOf("running" to false, "peak" to 0f, "rms" to 0f, "source" to "none")) +
        mapOf("monitor" to (monitor?.state() ?: mapOf("on" to false)))
    }

    // ── Hearing yourself ───────────────────────────────────────
    // `earphonesConfirmed` is the artist saying their earphones are in
    // when the phone cannot see any. The same rule, and for the same
    // reason, as cueing a track (lib/audio/tracks.js): an emulator and a
    // phone with an adapter it does not recognise both report "speaker".
    AsyncFunction("setVoiceMonitor") { on: Boolean, earphonesConfirmed: Boolean ->
      voiceMonitor(on, earphonesConfirmed)
    }

    // Orientation (docs/DECISIONS.md 2026-10-14): portrait | landscape,
    // fixed for the show; the JS side refuses it while live.
    // The JS side computes the plan (orientation.js orientationPlan) and passes the content rotation; the capturer applies that number.
    AsyncFunction("setOrientation") { orientation: String, desiredRotation: Int, promise: Promise ->
      val cap = capturer ?: run { promise.reject(CodedException("ERR_NOT_RUNNING", "start() first", null)); return@AsyncFunction }
      main.post { promise.resolve(cap.setOrientation(orientation, desiredRotation)) }
    }
    // One gravity reading for the setup mismatch warning (blocks up to 700 ms off the main thread).
    AsyncFunction("gravityCheck") { ->
      capturer?.gravityCheck() ?: mapOf("available" to false, "reason" to "camera not running")
    }

    AsyncFunction("cancelMove") { -> capturer?.cancelMove("cancelled"); null }
    AsyncFunction("resetFraming") { -> capturer?.resetCrop(); null }
    Function("getState") { -> capturer?.state() }
    Function("cost") { -> CostMeter.sample(appContext.reactContext!!) }

    AsyncFunction("writeGzip") { path: String, text: String ->
      val f = File(path.removePrefix("file://"))
      f.parentFile?.mkdirs()
      GZIPOutputStream(FileOutputStream(f)).use { it.write(text.toByteArray(Charsets.UTF_8)) }
      mapOf("path" to f.absolutePath, "bytes" to f.length())
    }

    AsyncFunction("uploadFile") { path: String, url: String, contentType: String, headers: Map<String, String> ->
      val f = File(path.removePrefix("file://"))
      val conn = URL(url).openConnection() as HttpURLConnection
      conn.requestMethod = "PUT"
      conn.doOutput = true
      conn.connectTimeout = 15000; conn.readTimeout = 60000
      conn.setRequestProperty("Content-Type", contentType)
      for ((k, v) in headers) conn.setRequestProperty(k, v)
      conn.setFixedLengthStreamingMode(f.length())
      FileInputStream(f).use { input -> conn.outputStream.use { out -> input.copyTo(out, 64 * 1024) } }
      val status = conn.responseCode
      val body = try { (if (status >= 400) conn.errorStream else conn.inputStream)?.bufferedReader()?.readText()?.take(500) } catch (e: Exception) { null }
      conn.disconnect()
      mapOf("status" to status, "bytes" to f.length(), "body" to body)
    }
  }
}

/**
 * The config map from JS into the chain's own shape.
 *
 * Every value is already in the units the loop uses: dB converted to
 * linear gain, filter coefficients rather than a frequency, delay
 * lengths in samples. lib/audio/dsp.js did all of it, and
 * tests/audio-dsp.test.mjs proved it by pushing real signals through
 * the same difference equation this chain runs.
 *
 * Missing values fall back to the data class defaults, which are the
 * pilot's preset at 48kHz, so a malformed map gives a working chain
 * rather than silence.
 */
/**
 * nativeSyncConfig() from lib/audio/sync.js, mapped. Computes nothing:
 * every threshold and both sets of band-pass coefficients are derived
 * there and proved in tests/audio-sync.test.mjs.
 */
private fun syncConfig(m: Map<String, Any?>): LoudSyncCalibration.Config {
  fun f(key: String, fallback: Float): Float = (m[key] as? Number)?.toFloat() ?: fallback
  fun i(key: String, fallback: Int): Int = (m[key] as? Number)?.toInt() ?: fallback
  fun band(key: String): Map<*, *>? = m[key] as? Map<*, *>
  fun bf(group: Map<*, *>?, key: String): Float = (group?.get(key) as? Number)?.toFloat() ?: 0f

  val low = band("lowBand")
  val high = band("highBand")
  val d = LoudSyncCalibration.Config()
  return LoudSyncCalibration.Config(
    sampleRate = i("sampleRate", d.sampleRate),
    repCount = i("repCount", d.repCount),
    clickIntervalMs = f("clickIntervalMs", d.clickIntervalMs),
    clickDurationMs = f("clickDurationMs", d.clickDurationMs),
    clickFrequencyHz = f("clickFrequencyHz", d.clickFrequencyHz),
    leadInMs = f("leadInMs", d.leadInMs),
    lowB0 = bf(low, "b0"), lowB1 = bf(low, "b1"), lowB2 = bf(low, "b2"),
    lowA1 = bf(low, "a1"), lowA2 = bf(low, "a2"),
    highB0 = bf(high, "b0"), highB1 = bf(high, "b1"), highB2 = bf(high, "b2"),
    highA1 = bf(high, "a1"), highA2 = bf(high, "a2"),
    ratioMin = f("ratioMin", d.ratioMin),
    sustainMs = f("sustainMs", d.sustainMs),
    blankingMs = f("blankingMs", d.blankingMs),
    marginDb = f("marginDb", d.marginDb),
    minRms = f("minRms", d.minRms),
    floorAlpha = f("floorAlpha", d.floorAlpha),
    followResyncMs = f("followResyncMs", d.followResyncMs),
    followLeak = f("followLeak", d.followLeak),
  )
}

/**
 * Where sound is leaving the phone: wired, bluetooth or speaker.
 *
 * Read-only, and for the diagnostics readout. It is NOT what decides
 * whether a track may be cued — that is still the artist's own answer
 * (lib/audio/tracks.js trackPlaybackAllowed), because an emulator and a
 * phone on a desk both report "speaker" and an artist testing there has
 * to be able to carry on.
 */
private fun outputRoute(ctx: android.content.Context?): String {
  val am = ctx?.getSystemService(android.content.Context.AUDIO_SERVICE) as? android.media.AudioManager ?: return "unknown"
  return try {
    val types = am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS).map { it.type }
    when {
      types.any {
        it == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET ||
          it == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
          it == android.media.AudioDeviceInfo.TYPE_USB_HEADSET
      } -> "wired"
      types.any {
        it == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
          it == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
          it == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET
      } -> "bluetooth"
      else -> "speaker"
    }
  } catch (e: Throwable) {
    "unknown"
  }
}

private fun vocalChainConfig(m: Map<String, Any?>): LoudVocalChain.Config {
  fun f(key: String, fallback: Float): Float = (m[key] as? Number)?.toFloat() ?: fallback
  fun nested(key: String): Map<*, *>? = m[key] as? Map<*, *>
  fun nf(group: Map<*, *>?, key: String, fallback: Float): Float =
    (group?.get(key) as? Number)?.toFloat() ?: fallback

  val hp = nested("highpass")
  val comp = nested("compressor")
  val rev = nested("reverb")
  val combs = (rev?.get("combs") as? List<*>)?.mapNotNull { it as? Map<*, *> } ?: emptyList()
  val allpasses = (rev?.get("allpasses") as? List<*>)?.mapNotNull { it as? Map<*, *> } ?: emptyList()
  val d = LoudVocalChain.Config()

  return LoudVocalChain.Config(
    inputGain = f("inputGain", d.inputGain),
    b0 = nf(hp, "b0", d.b0), b1 = nf(hp, "b1", d.b1), b2 = nf(hp, "b2", d.b2),
    a1 = nf(hp, "a1", d.a1), a2 = nf(hp, "a2", d.a2),
    thresholdDb = nf(comp, "thresholdDb", d.thresholdDb),
    slope = nf(comp, "slope", d.slope),
    kneeDb = nf(comp, "kneeDb", d.kneeDb),
    attack = nf(comp, "attack", d.attack),
    release = nf(comp, "release", d.release),
    makeupGain = f("makeupGain", d.makeupGain),
    dryGain = f("dryGain", d.dryGain),
    wetGain = f("wetGain", d.wetGain),
    processedGain = f("processedGain", d.processedGain),
    bypassGain = f("bypassGain", d.bypassGain),
    outputGain = f("outputGain", d.outputGain),
    combDelays = if (combs.isEmpty()) d.combDelays else combs.map { (it["delay"] as? Number)?.toInt() ?: 1 }.toIntArray(),
    combFeedback = if (combs.isEmpty()) d.combFeedback else combs.map { (it["feedback"] as? Number)?.toFloat() ?: 0f }.toFloatArray(),
    allpassDelays = if (allpasses.isEmpty()) d.allpassDelays else allpasses.map { (it["delay"] as? Number)?.toInt() ?: 1 }.toIntArray(),
    allpassFeedback = if (allpasses.isEmpty()) d.allpassFeedback else allpasses.map { (it["feedback"] as? Number)?.toFloat() ?: 0.5f }.toFloatArray(),
  )
}
