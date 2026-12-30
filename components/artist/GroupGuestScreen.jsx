'use client';
// components/artist/GroupGuestScreen.jsx — an invited artist's screen for
// a group show (docs/GROUP_SHOW.md).
//
// A guest has no studio board: going live, ending the show, the look
// and the recording are the host's. This screen does four things.
//   1. Sends this artist's camera and sound into the show once the host
//      has gone live (lib/artistPublish.js, the same hook the board uses).
//   2. Shows what viewers are seeing, drawn by the same stage.
//   3. Lets them hear the others, by the rule the finished show follows.
//   4. Says where they are (talking, somebody performing, on stage), with
//      "End my turn" while they are the one on stage.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { useArtistPublish } from '../../lib/artistPublish';
import { describePublishing, canRetry, isPublishing } from '../../lib/publishing';
import { useShowRoom } from '../../lib/board/useShowRoom';
import { useGroupStage } from '../../lib/board/useGroupStage';
import { onAirLine } from '../../lib/board/groupStageWords';
import { stageFor, slotOfIdentity } from '../../lib/player/liveRoomRules';
import { normaliseOrientation } from '../../lib/orientation';
import { StageBox } from './board/Stage';
import { GroupStage, GroupVoices } from './board/GroupStage';
import { Skeleton, ErrorState } from '../viewer/States';

const NO_LOOK = { lut: 'none', strength: 1 };

export default function GroupGuestScreen({ showId }) {
  const router = useRouter();
  const { session, loading, accessToken } = useSession();
  useEffect(() => { if (!loading && !session) router.replace(`/login?next=${encodeURIComponent(`/artist/group/${showId}`)}`); }, [loading, session, router, showId]);

  const [note, setNote] = useState(null);
  const [notice, setNotice] = useState(null);
  const onNote = useCallback((n) => setNote(n), []);
  const group = useGroupStage({ showId, accessToken, enabled: Boolean(accessToken), note });
  const stage = group.stage;
  const show = stage?.show || null;
  const live = Boolean(show?.actual_started_at && !show?.actual_ended_at);
  const over = Boolean(show?.actual_ended_at || show?.cancelled_at);
  const mySeat = stage?.mySeat || null;

  // This artist's camera and sound, from the moment the host goes live.
  const publish = useArtistPublish({ showId, accessToken, enabled: live && !stage?.host });
  useEffect(() => {
    if (live && !stage?.host && publish.phase === 'idle') publish.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, stage?.host, publish.phase]);
  useEffect(() => { if (over) publish.stop?.(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [over]);

  // The whole room, to draw what viewers see and to hear the others.
  const { cameras, voices, linkState } = useShowRoom({ roomName: live && mySeat ? show.room_name : null, slot: mySeat || 'b', onNote, allSlots: true, withVoices: true });
  const inRoom = useMemo(() => [...new Set(cameras.map((c) => slotOfIdentity(c.identity) || 'a'))], [cameras]);
  const landscape = normaliseOrientation(show?.orientation) === 'landscape';
  const layers = useMemo(() => stageFor({ cameras, mode: 'group', view: stage?.view || 'conversation', orientation: show?.orientation }).map((l) => ({ identity: l.camera.identity, role: l.role, rect: l.rect, look: NO_LOOK })), [cameras, stage?.view, show?.orientation]);

  if (group.error && !stage) return <div className="v-live v-board" style={{ padding: 24 }}><ErrorState title="We could not open this show" body={group.error} retry={false} backHref="/notifications" backLabel="Inbox" /></div>;
  if (loading || !stage) return <div className="v-live v-board" style={{ padding: 24 }} role="status" aria-label="Loading the show"><Skeleton h={56} /><div style={{ height: 12 }} /><Skeleton h={420} /></div>;
  if (stage.host) return <div className="v-live v-board" style={{ padding: 24 }}><div className="v-board-card"><h1 className="v-board-title">You are the host of this show</h1><span>The host runs the show from the studio board.</span><a className="v-btn v-btn-lg v-btn-teal" href={`/artist/console/${showId}`} data-testid="host-to-board">Open the studio board</a></div></div>;

  const when = new Date(show.slated_at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="v-live v-board" data-testid="group-guest" data-live={live ? 'yes' : 'no'} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 980, margin: '0 auto' }}>
      <header className="v-col" style={{ gap: 4 }}>
        <span className="v-board-label">GROUP SHOW · YOU ARE A GUEST</span>
        <h1 style={{ fontSize: 24, margin: 0 }}>{show.title}</h1>
        <span className="v-muted" style={{ fontSize: 14 }}>{when} · {show.duration_minutes} minutes</span>
      </header>

      {notice ? <div className="v-error" role="alert"><span>{notice}</span><button type="button" className="v-btn v-btn-ghost-light" onClick={() => setNotice(null)}>Dismiss</button></div> : null}

      {over ? (
        <div className="v-board-card" data-testid="group-over"><h2 className="v-board-title">The show has ended</h2><span>Thank you for being part of it. The recording belongs to the host.</span><a className="v-btn v-btn-ghost-light" href="/profile">Back to your profile</a></div>
      ) : !live ? (
        <div className="v-board-card" data-testid="group-waiting">
          <h2 className="v-board-title">Waiting for the host to start</h2>
          <span>Keep this page open. Your camera and microphone come on by themselves when the host goes live, and you will see and hear everybody here.</span>
          <span className="v-muted" style={{ fontSize: 14 }}>Before the night: choose your camera and microphone in <a className="v-link" href="/settings/devices">Settings, Devices</a>, and wear earphones so the others are not picked up by your microphone.</span>
        </div>
      ) : (
        <>
          {publish.elsewhere || canRetry(publish.phase) || !isPublishing(publish.phase) ? (
            <div className="v-board-status" role="status" data-testid="publish-status" data-phase={publish.phase}>
              <span style={{ flex: '1 1 220px', fontSize: 14 }}>{publish.elsewhere ? 'You are in this show from another device.' : describePublishing(publish.phase, { error: publish.error })}</span>
              {publish.elsewhere ? <button type="button" className="v-btn v-btn-ghost-light" onClick={publish.takeOver} data-testid="publish-takeover">Use this device instead</button>
                : canRetry(publish.phase) ? <button type="button" className="v-btn v-btn-ghost-light" onClick={publish.retry} data-testid="publish-retry">Try again</button> : null}
            </div>
          ) : null}
          <section className="v-board-card">
            <span className="v-board-label">VIEWERS SEE</span>
            <div style={{ maxWidth: landscape ? 720 : 340, width: '100%' }}>
              <StageBox testid="group-program" tone="air" cameras={cameras} layers={layers} transition={null} landscape={landscape} />
            </div>
            <strong style={{ fontSize: 14 }} data-testid="group-on-air">{onAirLine(stage)}</strong>
            {linkState !== 'live' ? <span className="v-muted" role="status" style={{ fontSize: 13 }}>Reconnecting to the show.</span> : null}
          </section>
          <GroupVoices voices={voices} mySeat={mySeat} view={stage.view} sound={stage.sound} />
        </>
      )}

      {!over ? (
        <section className="v-board-card" aria-label="Who is in the show">
          <h2 className="v-board-title">The stage</h2>
          <GroupStage stage={stage} inRoom={inRoom} live={live} busy={group.busy} onPerform={group.perform} onTalk={group.talk} onSound={group.setSound} say={setNotice} />
        </section>
      ) : null}
    </div>
  );
}
