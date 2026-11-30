// The sound readout: what the phone says about its own audio, in words.
//
// ── WHY THIS EXISTS ───────────────────────────────────────────
// Korey, 30 Nov: "ensure I do not have to test frequent times."
//
// Sound on a phone fails silently and in six different places: the
// microphone is not allowed, it is allowed but did not open, it opened
// and nothing is arriving, the track did not load, it loaded and cannot
// be heard, it can be heard and is not reaching viewers. From the
// outside all six look like "no sound", and each one used to cost a
// round trip: try it, report it, wait for a guess, try again.
//
// So the phone reports all of it in one read (audioDiagnostics in the
// native module) and this turns that into rows a person can read. One
// screenshot of the card says which of the six it is.
//
// Pure: it takes the readings and returns rows, so every sentence here
// is tested in Node (tests/audio-diagnostics.test.mjs). It decides
// nothing about audio. It is a description.
import { formatClock } from './tracks.js';
import { usableDelayMs } from './sync.js';
import { levelDb, DEAD_DB } from './meter.js';

const ROUTES = {
  wired: 'Wired earphones',
  bluetooth: 'Bluetooth earphones',
  speaker: 'This phone\'s speaker',
};

/**
 * Rows for the readout.
 *
 * @param now   the latest audioDiagnostics() read
 * @param prev  the read before it, so "is anything arriving" can be
 *              answered from the frame counter having moved
 * @param delay the stored headphone delay record, or null
 *
 * Each row is { key, label, value, ok } where `ok` is true (fine),
 * false (this is the problem) or null (nothing to judge: a track that
 * is not loaded is not a fault).
 */
export function describeAudioDiagnostics(now, prev = null, delay = null) {
  if (!now || now.available === false) {
    return [{ key: 'available', label: 'Sound readout', value: 'Not available on this phone yet.', ok: null }];
  }
  const rows = [];
  const meter = now.meter || {};
  const track = now.track || {};

  rows.push({
    key: 'permission',
    label: 'Microphone permission',
    value: now.micPermission ? 'Allowed' : 'Not allowed',
    ok: Boolean(now.micPermission),
  });

  if (now.broadcastHasMic) {
    rows.push({ key: 'microphone', label: 'Microphone', value: 'Your show has it', ok: true });
  } else if (meter.running) {
    const frames = Number(meter.frames) || 0;
    const before = Number(prev?.meter?.frames);
    const arriving = Number.isFinite(before) ? frames > before : frames > 0;
    // Frames arriving is not sound arriving. A muted microphone, and an
    // emulator whose host microphone is switched off, both deliver a
    // steady stream of frames with nothing in them. A live microphone in
    // a silent room never reads that low: its own noise is far above it.
    const rms = Number(meter.rms);
    const silent = arriving && Number.isFinite(rms) && !(levelDb(rms) > DEAD_DB);
    rows.push({
      key: 'microphone',
      label: 'Microphone',
      value: !arriving ? 'Open, but nothing is arriving'
        : silent ? 'Open, but completely silent (muted, or an emulator with its microphone off)'
          : `Open, hearing sound (${meter.source || 'unknown'} input)`,
      ok: arriving && !silent,
    });
  } else {
    rows.push({
      key: 'microphone',
      label: 'Microphone',
      value: meter.stoppedBecause ? `Closed: ${meter.stoppedBecause}` : 'Not open on this screen',
      ok: meter.stoppedBecause ? false : null,
    });
  }

  rows.push({
    key: 'output',
    label: 'Sound leaves by',
    value: ROUTES[now.output] || 'Unknown',
    // The speaker is not a fault in itself. It is why a track will not
    // cue, and the cue screen says that where it matters.
    ok: now.output === 'wired' || now.output === 'bluetooth' ? true : null,
  });

  rows.push({
    key: 'chain',
    label: 'Vocal chain',
    value: now.chainConfigured ? 'Set' : now.chainInstalled ? 'In place, not set yet' : 'Goes in when your show starts',
    ok: now.chainConfigured ? true : null,
  });

  if (!track.loaded) {
    rows.push({ key: 'track', label: 'Backing track', value: 'None loaded', ok: null });
  } else {
    const at = `${formatClock(track.positionSeconds)} / ${formatClock(track.durationSeconds)}`;
    const state = track.playing ? 'Playing' : track.ended ? 'Finished' : 'Ready';
    rows.push({
      key: 'track',
      label: 'Backing track',
      value: `${state}, ${at}, ${Math.round(Number(track.sampleRate) || 0)} Hz`,
      ok: track.monitorError ? false : true,
    });
    if (track.monitorError) {
      rows.push({ key: 'monitor', label: 'Track in your ears', value: `Stopped: ${track.monitorError}`, ok: false });
    } else {
      rows.push({
        key: 'monitor',
        label: 'Track in your ears',
        value: track.playing ? 'Playing now' : 'When you press play',
        ok: track.playing ? true : null,
      });
    }
    rows.push({
      key: 'broadcast',
      label: 'Track to viewers',
      value: track.reachingBroadcast
        ? 'Going out in your show now'
        : now.broadcastHasMic
          ? (track.playing ? 'Not going out' : 'When you press play')
          : 'Only while you are live',
      // Playing, live, and not being mixed is the one combination that
      // is a fault. Everything else is just not happening yet.
      ok: track.reachingBroadcast ? true : (now.broadcastHasMic && track.playing ? false : null),
    });
  }

  if (now.monitor) {
    rows.push({
      key: 'hear',
      label: 'Hearing yourself',
      value: now.monitor.on ? 'On'
        : now.monitor.error ? `Stopped: ${now.monitor.error}`
          : now.monitor.stoppedBecause ? `Off: ${now.monitor.stoppedBecause}` : 'Off',
      ok: now.monitor.on ? true : now.monitor.error ? false : null,
    });
  }

  const ms = usableDelayMs(delay);
  rows.push({
    key: 'delay',
    label: 'Headphone delay',
    value: delay && Number.isFinite(Number(delay.ms)) ? `${ms} ms, applied to your track` : 'Not measured',
    ok: delay && Number.isFinite(Number(delay.ms)) ? true : null,
  });

  if (now.calibration?.error) {
    rows.push({ key: 'check', label: 'Last delay check', value: `Could not play its clicks: ${now.calibration.error}`, ok: false });
  }

  return rows;
}

/** The whole readout as plain lines, for reading aloud or pasting. */
export const diagnosticsText = (rows) => (rows || []).map((r) => `${r.label}: ${r.value}`).join('\n');
