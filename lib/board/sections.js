// lib/board/sections.js — the studio board: what is on it, in what order,
// and what it says about this device's part in the show.
//
// Korey, 8 Dec 2026: "when the user finishes Kit check and moves into the
// studio, the board they see is the controller board with all the set up
// and functionality that allows them to choose shots, transitions,
// techniques, colour grades, sound setting, prompts, other
// functionalities that the controller can view and adjust from one
// dashboard. Separated by functions, e.g. video feeds one section of the
// screen, techniques, audio etc, different sections as it is deemed
// logical to have and aid ease of use and flow."
//
// The order follows a controller's attention during a show: the picture
// first (it is what viewers see), then how it is cut, how it looks, how
// it sounds, what the audience is asked, the devices sending it, and the
// audience itself. On a wide screen the picture has its own column and
// the rest sit beside it; on a narrow one they are one column in this
// order, with a row of buttons that jump to each.
//
// Pure: tested without a browser (tests/studio-board.test.mjs).

export const BOARD_SECTIONS = Object.freeze([
  { key: 'picture', title: 'Picture', hint: 'What viewers see, the camera you are lining up, and every camera sending' },
  { key: 'stage', title: 'Stage', hint: 'Talking together, or one of you performing', versusOnly: true },
  { key: 'direction', title: 'Direction', hint: 'Who is cutting, how fast, which moves, and how one shot gives way to the next' },
  { key: 'techniques', title: 'Techniques', hint: 'Shot sizes and moves on a phone camera: zoom, pan, bop and dolly' },
  { key: 'colour', title: 'Colour', hint: 'The look on each camera' },
  { key: 'sound', title: 'Sound', hint: 'Your voice, the backing track and its cues' },
  { key: 'prompts', title: 'Prompts', hint: 'Questions and votes for the audience' },
  { key: 'devices', title: 'Devices', hint: 'Every paired camera, and its controls' },
  { key: 'audience', title: 'Audience', hint: 'Who is watching and what they are saying' },
]);
export const BOARD_KEYS = BOARD_SECTIONS.map((s) => s.key);
/** The sections one show has: Stage is for a Versus only. */
export const sectionsFor = ({ versus = false } = {}) => BOARD_SECTIONS.filter((s) => versus || !s.versusOnly);

/** Wide enough for the picture to have its own column. */
export const BOARD_WIDE_PX = 1100;
/** Wide enough for the two picture windows side by side inside the picture section. */
export const BOARD_TWO_WINDOWS_PX = 560;

/** The layout for a window this wide: 'wide' (two columns) or 'stacked' (one, with jump buttons). */
export const boardLayout = (widthPx) => (Number(widthPx) >= BOARD_WIDE_PX ? 'wide' : 'stacked');

/**
 * This device's part in the show, in one line and one word.
 *
 * `publish` is the publishing hook's state (lib/artistPublish.js):
 * { phase, elsewhere }. `publishing` is lib/publishing.js isPublishing(phase).
 *
 *   controller  the show is performed from another device (a phone);
 *               this screen sends nothing and controls everything
 *   performer   this computer is sending the main camera and the sound,
 *               and is the controller as well
 *   waiting     the show has not started, so nothing is being sent yet
 *   joining     the show has started and this computer is on its way in
 */
export function boardPart({ live = false, publishing = false, elsewhere = false } = {}) {
  if (elsewhere) return { part: 'controller', line: 'Your show is being performed on another device. This computer is the controller: it sends no picture and no sound.' };
  if (!live) return { part: 'waiting', line: 'Nothing is being sent yet. Your camera and sound go out when the show starts.' };
  if (publishing) return { part: 'performer', line: 'This computer is sending your main camera and your sound, and is the controller.' };
  return { part: 'joining', line: 'Joining your show from this computer.' };
}

/** Who is cutting, as the board's big switch says it. */
export function directorLine(program, { cued = false } = {}) {
  if (program?.mode === 'manual') return 'You are cutting. Press Auto to hand it back.';
  return cued ? 'The director is following your cue sheet. Take a camera and it hands over to you.' : 'The director is cutting. Take a camera and it hands over to you.';
}

/** Minutes and seconds, for the clock: 0:00, 12:07, 1:02:30. */
export function clock(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
