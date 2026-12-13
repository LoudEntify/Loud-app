// native/src/cameraSession.js — a paired phone becomes a camera in a real
// show: it joins the room with the token the pairing gave it and publishes
// the picture from the capturer the spike proved out (loud-camera).
//
// What this is, and what it is not. It is the publishing half of the spike's
// SpikeSession (native/src/spike/runtime.js) with everything the spike
// needed and a show does not: no data channel (a camfeed token has
// canPublishData false by design), no controller, no training capture, no
// zoom or pan commands yet. Those arrive with the director; this is the
// piece without which none of them matter, because a camera that does not
// publish is a viewfinder.
//
// What it does carry over, because the device tests paid for it:
//   - the chosen camera's own capability, not the back camera's
//     (facing.js: a front camera that really does advertise zoom and
//     manual control gets them, a plain one gets the basic set);
//   - the frame rate held to what that lens advertises (frameRate.js);
//   - the mirror rule, so a front camera's broadcast reads correctly
//     (facing.js mirrorRule, settled on a phone on 25 Oct);
//   - the orientation plan from the mount reading (orientation.js), so the
//     picture is upright for the show's chosen orientation;
//   - every option named on the way to native, since a destructured
//     signature is a silent filter (the wrapper's own lesson, 25 Oct).
//
// PRD rows 15, 127. S&I: Real-time media.
// livekit-client, not @livekit/react-native: the spike publishes through exactly these
// (native/src/spike/runtime.js) on the same registerGlobals setup, and a second client
// in one app is two WebRTC worlds that disagree about the same track.
import { Room, RoomEvent, Track, LocalVideoTrack } from 'livekit-client';
import * as LoudCamera from '../modules/loud-camera';
import { applyVocalChain } from './vocalChain';
import { normaliseProfile } from '@loud/lib/camera/survey.js';
import { facingCapability, describeFacing, mirrorRule, FACINGS } from '@loud/lib/camera/facing.js';
import { resolveFrameRate, frameRateWarnings, smoothChoices, steadyFps, FRAME_RATE_DEFAULT } from '@loud/lib/camera/frameRate.js';
import { orientationPlan, normaliseOrientation, physicalOrientation, orientationMismatch } from '@loud/lib/camera/orientation.js';
import { capsFor, zoomPlan, panPlan, bopPlan, chooseZoomMode, SHOT_HOME, MIN_PAN_ZOOM, EASINGS } from '@loud/lib/camera/zoomPlan.js';
import { dollyRange } from '@loud/lib/techniques.js';
import { wantsTrack } from '@loud/lib/roomSubscriptions.js';

const APP_VERSION = '0.1.0';


/** The profile for this phone, normalised (the same shape the spike reports). */
export async function readProfile() {
  const raw = await LoudCamera.survey();
  const profile = normaliseProfile(raw, { appVersion: APP_VERSION });
  profile.raw = raw;
  return profile;
}

/**
 * One camera in one show.
 *
 *   const cam = new CameraSession({ token, url, room, facing, frameRate, orientation, onEvent });
 *   await cam.start();   // joins, publishes, keeps reporting state
 *   await cam.stop();
 *
 * `onEvent(kind, payload)` feeds the screen: 'profile', 'capability',
 * 'frameRate', 'published', 'state', 'warning', 'error', 'link'.
 */
export class CameraSession {
  constructor({ token, url, room, facing = 'back', frameRate = FRAME_RATE_DEFAULT, flip = 'auto', orientation = 'portrait', frameSource = 'auto', withAudio = false, audioSettings = null, zoom = 1, turned = false, see = false, hear = 'nobody', steadyRate = false, onEvent }) {
    this.token = token; this.url = url; this.roomName = room;
    this.facing = FACINGS.includes(facing) ? facing : 'back';
    this.frameRateWanted = Number.isFinite(Number(frameRate)) && Number(frameRate) > 0 ? Number(frameRate) : FRAME_RATE_DEFAULT;
    this.steadyRate = Boolean(steadyRate);
    this.flip = flip; this.orientation = normaliseOrientation(orientation); this.frameSource = frameSource;
    // Off by default: a paired camera on a stand across the room adds
    // room noise and echo to a mix that already has the performer in
    // it. The phone the artist performs to turns it on.
    this.withAudio = Boolean(withAudio);
    // What to take from the room (see `wants`). Nothing, unless asked.
    this.see = Boolean(see);
    this.hear = hear === 'others' ? 'others' : 'nobody';
    // The artist's saved vocal chain, or null for "whatever is already
    // set, else the preset". Only read when withAudio is on.
    this.audioSettings = audioSettings && typeof audioSettings === 'object' ? audioSettings : null;
    this.onEvent = onEvent || (() => {});
    this.mirror = mirrorRule(this.facing, this.flip);
    this.room = null; this.track = null; this.publication = null; this.stream = null; this.profile = null; this.capability = null;
    this.stateSub = null; this.lastState = null; this.fps = FRAME_RATE_DEFAULT;
    // How the artist set this camera in kit check (src/cameraPrefs.js):
    // a zoom to start on, and whether the picture is turned over. Both
    // are applied once the camera is publishing, and neither can stop it.
    this.startZoom = Number.isFinite(Number(zoom)) && Number(zoom) > 1 ? Number(zoom) : 1;
    this.turned = Boolean(turned);
    // Where the framing is now. A zoom is planned FROM here, so it has
    // to be remembered between zooms.
    this.shot = SHOT_HOME;
    this.zooming = null;
  }

  async start() {
    if (!LoudCamera.available) throw new Error('This build has no camera module. Install the app build, not Expo Go.');
    this.profile = await readProfile();
    this.onEvent('profile', this.profile);

    // The capability of the camera that will run. A failure here must never
    // stop the camera: the show is the point, the capability is a convenience
    // (docs/ARCHITECTURE.md, and the 25 Oct bug that proved it).
    try {
      this.capability = facingCapability(this.profile, this.facing);
      this.onEvent('capability', { facing: this.facing, capability: this.capability, line: describeFacing(this.capability), mirror: this.mirror });
    } catch (e) {
      this.capability = null;
      this.onEvent('warning', `Could not read what this camera can do, carrying on: ${String(e?.message || e)}`);
    }

    const ranges = this.capability?.pro?.fpsRanges ?? this.profile?.pro?.fpsRanges;
    // An artist's choice of 30 or 60 is held to what this lens can keep
    // up (steadyFps). Anything else that asks for a rate by number (the
    // camera test screens) gets the nearest the lens advertises, as before.
    const fr = resolveFrameRate(this.steadyRate ? steadyFps(this.frameRateWanted, ranges) : this.frameRateWanted, ranges);
    this.fps = fr.fps;
    this.onEvent('frameRate', { ...fr, warnings: frameRateWarnings(fr.fps, { frameSource: this.frameSource, exact: fr.exact }) });

    this.room = new Room();
    this.room.on(RoomEvent.ConnectionStateChanged, (s) => this.onEvent('link', { state: String(s) }));
    this.room.on(RoomEvent.Disconnected, (r) => this.onEvent('link', { state: 'disconnected', detail: r != null ? String(r) : null }));
    // The server changes this camera's own note in the room when the
    // controller has asked something of it (lib/cameraNudge.js). That is
    // the whole message: check in now. What was asked comes from the
    // check-in, as it always has.
    this.room.on(RoomEvent.ParticipantMetadataChanged, (_was, participant) => {
      const me = this.room?.localParticipant;
      if (!participant || participant === me || participant?.identity === me?.identity) this.onEvent('nudge', null);
    });
    // Nothing is taken from the room unless this session asks for it
    // (see `wants`, below). The old default took everything, sound
    // included.
    this.room.on(RoomEvent.TrackPublished, (pub, participant) => this.subscribeTo(pub, participant));

    // ── THE CAMERA AND THE ROOM START TOGETHER ──────────────────
    // They used to start one after the other: join the room, and only
    // then open the camera. Korey, 1 Dec, on a real device: "some delay
    // in camera connecting at kit check." The artist does not need the
    // room to see their own picture, so the camera opens while the room
    // is being joined, and the screen is given the picture the moment
    // there is one ('preview'), a second or so before it is going out.
    const joining = this.room.connect(this.url, this.token, { autoSubscribe: false });
    // Waited on below. Marked handled here so a room that fails while
    // the camera is still opening is not reported as an unhandled error.
    joining.catch(() => {});

    const { stream, info } = await LoudCamera.start({
      facing: this.facing, width: 1080, height: 1920,
      fps: fr.fps, fpsRange: fr.range, frameSource: this.frameSource,
      mirrorOutput: this.mirror.flipBroadcast,
    });
    this.stream = stream;
    const mediaTrack = stream.getVideoTracks()[0];
    const track = new LocalVideoTrack(mediaTrack, undefined, true);
    this.track = track;
    this.onEvent('preview', { track });

    await joining;
    this.onEvent('link', { state: 'connected', room: this.room.name ?? this.roomName, identity: this.room.localParticipant?.identity ?? null });
    // Whoever was in the room before this device arrived.
    this.room.remoteParticipants?.forEach?.((p) => p.trackPublications?.forEach?.((pub) => this.subscribeTo(pub, p)));

    const pub = await this.room.localParticipant.publishTrack(track, {
      source: Track.Source.Camera, simulcast: false,
      videoEncoding: { maxBitrate: fr.fps > 30 ? 4_500_000 : 3_000_000, maxFramerate: fr.fps },
    });
    this.publication = pub;
    this.onEvent('published', { trackSid: pub.trackSid, facing: this.facing, flip: this.mirror.flipBroadcast, sent: info?.sent ?? null, room: this.room.name ?? this.roomName, identity: this.room.localParticipant?.identity ?? null });

    // ── SOUND ──────────────────────────────────────────────────
    // The capturer is video only and nothing ever enabled the
    // microphone, so a show would have gone out silent: a music
    // platform broadcasting a picture of someone playing and no
    // playing. LiveKit's own microphone track is used rather than
    // anything in loud-camera, because the capturer owns the camera and
    // the room already owns audio.
    //
    // A failure here never stops the camera. A show with a picture and
    // no sound is a bad show; a show with neither is no show, and the
    // degrade order (ARCHITECTURE §1) puts the stream above its parts.
    if (this.withAudio) {
      // "Hear yourself" is for setting a sound up, not for a show. The
      // phone already turns it off when a show takes the microphone;
      // this asks as well, so a monitor left on in kit check can never
      // be what an artist hears once they are live.
      try { await LoudCamera.setVoiceMonitor(false, false); } catch { /* an older app has no monitor to turn off */ }
      // The vocal chain goes in HERE, before the microphone opens.
      //
      // Until 30 November it was installed in exactly one place, the
      // Settings → Audio screen. An artist who had not opened that
      // screen since launching the app went out with no chain at all:
      // none of their saved sound, no level for the console's meter, and
      // no backing track in the broadcast, because the track is mixed
      // inside the chain. Whether a show had its backing track depended
      // on which screens had been visited first.
      //
      // Saved settings when we have them. Without them, a chain that is
      // already configured is left exactly as it is (the artist set it
      // in Settings a minute ago and the read failed just now), and only
      // a phone with nothing gets the preset. A chain that will not
      // install never stops the microphone: the artist goes out dry.
      try {
        const have = this.audioSettings ? null : await LoudCamera.vocalChainState().catch(() => null);
        if (this.audioSettings || !have?.configured) {
          const r = await applyVocalChain(this.audioSettings);
          if (r?.ok === false) this.onEvent('warning', `Your sound settings were not applied: ${r.error || 'the audio chain would not start'}`);
        }
      } catch (e) {
        this.onEvent('warning', `Your sound settings were not applied: ${String(e?.message || e)}`);
      }
      try {
        await this.room.localParticipant.setMicrophoneEnabled(true);
        this.onEvent('audio', { on: true });
      } catch (e) {
        this.onEvent('warning', `Your microphone is not going out: ${String(e?.message || e)}`);
        this.onEvent('audio', { on: false, error: String(e?.message || e) });
      }
    }

    await this.applyOrientation().catch((e) => this.onEvent('warning', `Orientation: ${String(e?.message || e)}`));
    this.stateSub = LoudCamera.addStateListener((s) => { this.lastState = s; this.onEvent('state', s); });
    // The zoom the artist left this camera on. After the picture is
    // going out, and inside its own guard: a zoom that will not apply
    // leaves a wide shot, which is still a show.
    if (this.startZoom > 1) {
      await this.setZoom(this.startZoom).catch((e) => this.onEvent('warning', `Zoom: ${String(e?.message || e)}`));
    }
    return { trackSid: pub.trackSid };
  }

  /** The profile as the running camera sees it: its own zoom range and lens, the rest unchanged (as the spike does it). */
  facingProfile() {
    if (!this.capability?.available) return this.profile;
    return { ...this.profile, deviceZoom: this.capability.deviceZoom, qualityCeiling: this.capability.qualityCeiling, primaryCameraId: this.capability.lensId ?? this.profile?.primaryCameraId };
  }

  /**
   * How far this camera can zoom, as { min, max, digital }. The top is
   * the same one a zoom is clamped to (lib/camera/zoomPlan.js): the
   * lens's own range, held under the point where the picture would
   * drop below full quality, or the 1.2x digital cap when the lens has
   * no zoom of its own.
   */
  /**
   * The frame rates this lens offers the artist: [30], or [30, 60] where
   * it can hold 60 (lib/camera/frameRate.js smoothChoices), with what it
   * is running at now. Read after start().
   */
  frameRates() {
    const ranges = this.capability?.pro?.fpsRanges ?? this.profile?.pro?.fpsRanges;
    return { ...smoothChoices(ranges), now: this.fps };
  }

  zoomLimits() {
    const profile = this.facingProfile();
    if (!profile) return { min: 1, max: 1, digital: false };
    const caps = capsFor(profile, this.lastState || LoudCamera.getState() || {});
    const top = chooseZoomMode(profile, 99, caps);
    return { min: 1, max: Math.max(1, top.target), digital: top.mode === 'digital' };
  }

  /**
   * Zoom to `target` (1 is the whole frame), quickly, and remember where
   * the framing landed. The plan and the native call are the ones the
   * device tests proved (src/spike/runtime.js runMove); nothing here
   * invents a second way to move a lens.
   *
   * Resolves { ok, zoom, clamped, reason }. One zoom at a time: a second
   * press while the lens is moving waits for the first, so two plans
   * never start from the same shot.
   */
  async setZoom(target, durationMs = 220, easing = 'ease-out') {
    const want = Number(target);
    if (!Number.isFinite(want) || want < 1) return { ok: false, zoom: this.shot.zoom, clamped: false, reason: 'that is not a zoom' };
    if (!this.track) return { ok: false, zoom: this.shot.zoom, clamped: false, reason: 'the camera is not running yet' };
    const run = async () => {
      const profile = this.facingProfile();
      const caps = capsFor(profile, this.lastState || LoudCamera.getState() || {});
      const plan = zoomPlan({ profile, caps, shot: this.shot, target: want, durationMs, easing: EASINGS.includes(easing) ? easing : 'ease-out', stepMs: 1000 / (this.fps || FRAME_RATE_DEFAULT) });
      const r = await LoudCamera.move('zoom', plan.mode, plan.steps, want);
      const applied = Number.isFinite(r?.stepsApplied) ? r.stepsApplied : plan.steps.length;
      this.shot = r?.cancelled && applied < plan.steps.length ? (plan.shots[Math.max(0, applied - 1)] || this.shot) : plan.to;
      return { ok: true, zoom: this.shot.zoom, clamped: Boolean(r?.clamped || plan.clamped), reason: r?.reason || plan.reason || null };
    };
    const after = (this.zooming || Promise.resolve()).then(run, run);
    this.zooming = after.catch(() => {});
    return after;
  }

  /**
   * A move, done once: a moving zoom to a target, a pan, or a bop
   * (lib/cameraRemote.js cleanMove). The plans and the native call are
   * the ones the device tests proved (src/spike/runtime.js runMove);
   * this is that function for a camera in a show. It waits its turn
   * behind any zoom already moving, for the reason setZoom gives.
   *
   * Resolves { ok, zoom, refused, reason }. A pan with no room to move
   * is refused by its plan and nothing is sent to the lens.
   *
   * Since 13 Dec a move carries its options (lib/techniques.js): how far
   * a pan goes, how hard a bop hits, the easing of a zoom, and
   * `prepare`, which moves a camera that is wider than 1.5x in to 1.5x
   * first, because below that a pan or a bop is refused for having no
   * room. A dolly is a zoom set beforehand that runs while the person
   * holding the phone walks; `onPhase` tells the screen when to say so.
   */
  async move(m, onPhase = () => {}) {
    if (!this.track) return { ok: false, zoom: this.shot.zoom, refused: true, reason: 'the camera is not running yet' };
    if (m?.type === 'zoom') { const r = await this.setZoom(m.to, m.durationMs, m.easing); return { ...r, refused: !r.ok }; }
    if (m?.type === 'dolly') return this.dolly(m, onPhase);
    let madeRoom = null;
    if (m?.prepare && this.shot.zoom < MIN_PAN_ZOOM - 1e-6) {
      const lim = this.zoomLimits();
      if (lim.digital || lim.max < MIN_PAN_ZOOM - 1e-6) return { ok: false, zoom: this.shot.zoom, refused: true, reason: `A ${m.type} needs ${MIN_PAN_ZOOM}x and this lens stops at ${lim.max.toFixed(1)}x.` };
      const z = await this.setZoom(MIN_PAN_ZOOM, 500);
      if (!z.ok || z.zoom < MIN_PAN_ZOOM - 0.01) return { ok: false, zoom: this.shot.zoom, refused: true, reason: `A ${m.type} needs ${MIN_PAN_ZOOM}x and this camera reached ${this.shot.zoom.toFixed(1)}x.` };
      madeRoom = `Moved in to ${MIN_PAN_ZOOM}x first, to have room for the ${m.type}.`;
    }
    const run = async () => {
      const profile = this.facingProfile();
      const caps = capsFor(profile, this.lastState || LoudCamera.getState() || {});
      const stepMs = 1000 / (this.fps || FRAME_RATE_DEFAULT);
      const plan = m?.type === 'bop'
        ? bopPlan({ direction: m.direction, bpm: m.bpm, durationMs: m.durationMs, strength: m.strength, shot: this.shot, caps, stepMs })
        : panPlan({ direction: m.direction, degree: m.degree, durationMs: m.durationMs, shot: this.shot, caps, stepMs });
      if (plan.refused) return { ok: false, zoom: this.shot.zoom, refused: true, reason: plan.reason || null };
      const r = await LoudCamera.move(m.type, plan.mode, plan.steps, m.type === 'bop' ? plan.amplitudeRequested : plan.travelRequested);
      const applied = Number.isFinite(r?.stepsApplied) ? r.stepsApplied : plan.steps.length;
      this.shot = r?.cancelled && applied < plan.steps.length ? (plan.shots[Math.max(0, applied - 1)] || this.shot) : plan.to;
      return { ok: true, zoom: this.shot.zoom, refused: false, reason: r?.reason || plan.reason || madeRoom || null };
    };
    const after = (this.zooming || Promise.resolve()).then(run, run);
    this.zooming = after.catch(() => {});
    return after;
  }

  /**
   * The dolly as agreed (15 and 21 Oct): the lens runs a zoom set
   * beforehand, at an even speed, while the person holding the phone
   * walks, so the artist stays the same size and the room behind them
   * moves. 'in' goes from the wide framing to 1.5x of it (walk away);
   * 'out' is its reverse (walk towards). The camera is put on the
   * starting framing, the screen counts down, then the lens moves.
   *
   * The simulated dolly, where the subject is cut out and held, is not
   * this: it needs a GPU budget the live show does not have yet.
   */
  async dolly(m, onPhase = () => {}) {
    const range = dollyRange(this.zoomLimits());
    if (!range.ok) return { ok: false, zoom: this.shot.zoom, refused: true, reason: range.reason };
    const [from, to] = m.direction === 'out' ? [range.tight, range.wide] : [range.wide, range.tight];
    const start = await this.setZoom(from, 300);
    if (!start.ok) return { ...start, refused: true };
    const lead = Math.max(0, Math.round((Number(m.leadMs) || 0) / 1000));
    for (let n = lead; n > 0; n -= 1) {
      onPhase('count', n);
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
    }
    onPhase('go', 0);
    const r = await this.setZoom(to, m.durationMs, 'linear');
    onPhase('done', 0);
    return { ...r, refused: !r.ok };
  }

  /**
   * Turn the picture over (half a turn), or back. For a device mounted
   * the other way up from how the gravity reading took it, which is the
   * one thing the automatic plan can get wrong. Applies at once.
   */
  async setTurned(turned) {
    this.turned = Boolean(turned);
    return this.applyOrientation();
  }

  /** Upright for the show's orientation, from one gravity reading of how the phone is held. */
  async applyOrientation() {
    const g = await LoudCamera.gravityCheck().catch(() => null);
    const physical = g ? physicalOrientation(g) : 'unknown';
    const st = LoudCamera.getState() || this.lastState || {};
    const plan = orientationPlan({ orientation: this.orientation, sensorOrientation: st.sensorOrientation ?? 90, physical });
    // mountOf tells the plan which way the phone sits; orientationMismatch is the
    // sentence a person can act on when it sits the wrong way for this show.
    const check = orientationMismatch(this.orientation, physical);
    if (check.warning) this.onEvent('warning', `${check.warning}${check.fix ? `. Fix: ${check.fix}` : ''}`);
    // `turned` is the artist's own half turn on top of the plan.
    await LoudCamera.setOrientation(plan.orientation, (plan.desiredRotation + (this.turned ? 180 : 0)) % 360);
    return plan;
  }

  /** What the status line shows: the measured rate, dropped frames, the camera and the flip. */
  status() {
    const s = this.lastState || LoudCamera.getState() || null;
    if (!s) return null;
    return {
      fps: s.fps, fpsTarget: s.fpsTarget ?? this.fps, dropped: s.droppedFrames ?? 0,
      facing: s.facing ?? this.facing, mirrored: Boolean(s.mirrorOutput),
      frameSource: s.frameSource ?? null, width: s.width, height: s.height,
      zoom: s.effectiveZoom ?? 1, lens: s.activePhysicalId ?? s.cameraId ?? null,
    };
  }

  /** What this device takes from the room: lib/roomSubscriptions.js has the rule and the reason. */
  wants(pub, participant) {
    return wantsTrack({
      kind: String(pub?.kind ?? ''),
      myIdentity: this.room?.localParticipant?.identity,
      theirIdentity: participant?.identity,
      see: this.see,
      hear: this.hear,
    });
  }

  subscribeTo(pub, participant) {
    try { pub?.setSubscribed?.(this.wants(pub, participant)); } catch { /* a track that has gone is nothing to take */ }
  }

  async stop() {
    try { this.stateSub?.remove?.(); } catch { /* closing */ }
    try { if (this.withAudio) await this.room?.localParticipant?.setMicrophoneEnabled(false); } catch { /* closing */ }
    // Each on its own: the track may never have been published (the room
    // failed while the camera was open), and it must still be stopped or
    // the camera stays held.
    try { if (this.track && this.publication) await this.room?.localParticipant?.unpublishTrack(this.track); } catch { /* closing */ }
    try { this.track?.stop?.(); } catch { /* closing */ }
    try { await LoudCamera.stop(); } catch { /* closing */ }
    try { await this.room?.disconnect(); } catch { /* closing */ }
    this.room = null; this.track = null; this.publication = null; this.stream = null;
  }
}
