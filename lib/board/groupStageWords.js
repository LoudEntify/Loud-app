// lib/board/groupStageWords.js — what the screens of a group show say.
// Pure, so the host's board, a guest's screen and the phone say the same
// thing, and so the words can be tested. docs/GROUP_SHOW.md.
import { seatOnStage } from '../pipeline/groupShow.js';

const nameOf = (seat) => seat?.name || (seat?.username ? `@${seat.username}` : 'An artist');

/** The line over the picture: who viewers are seeing. */
export function onAirLine(stage) {
  const on = seatOnStage(stage?.view);
  if (!on) return 'ON AIR · EVERYONE TALKING';
  const seat = (stage?.seats || []).find((s) => s.slot === on);
  return `ON AIR · ${nameOf(seat).toUpperCase()} PERFORMING`;
}

/**
 * One artist's line in the list: where they are.
 * `inRoom` is the seats whose camera is arriving.
 * @returns {{ name, tags: string[], state: 'on_stage'|'ready'|'away'|'invited', canPerform: boolean }}
 */
export function seatLine(seat, { inRoom = [], live = false } = {}) {
  const tags = [];
  if (seat.host) tags.push('Host');
  if (seat.me) tags.push('You');
  let state = 'ready';
  if (!seat.accepted) { state = 'invited'; tags.push('Has not accepted yet'); }
  else if (seat.onStage) { state = 'on_stage'; tags.push('On stage'); }
  else if (live && !inRoom.includes(seat.slot)) { state = 'away'; tags.push('Not in the show yet'); }
  return { name: nameOf(seat), tags, state, canPerform: seat.accepted && !seat.onStage };
}

/** Under the host's sound switch, and on a guest's screen: who is being heard. */
export function soundLine(stage) {
  const on = seatOnStage(stage?.view);
  if (!on) return 'Everybody is heard while you talk.';
  const seat = (stage?.seats || []).find((s) => s.slot === on);
  if (stage?.sound === 'everyone') return `Everybody is heard during ${nameOf(seat)}'s performance.`;
  return `Only ${nameOf(seat)} is heard. Everybody else is silent to viewers and to each other.`;
}

/** What a guest is told about their own place. */
export function guestLine(stage) {
  if (!stage) return '';
  const on = seatOnStage(stage.view);
  const open = stage.sound === 'everyone';
  if (on && on === stage.mySeat) return open ? 'You are on the main stage. The host has let everybody be heard.' : 'You are on the main stage. Only you are heard.';
  if (on) return open ? 'Somebody else is performing. The host has let everybody be heard, so your microphone is live.' : 'Somebody else is performing. Your microphone is not heard until the host calls everybody back.';
  return 'You are all talking. The host chooses who performs next.';
}
