# Group shows: three to ten artists in one show

Started 29 December 2026. Korey: "Can we create the multi participant show path?"

His design, given on 7 December "for when we build it":
- Up to ten artists, each in a different place, so they take turns performing.
- Talking is like a meeting: all of them in a matrix, big enough to be seen and all on one page.
- Performing is one main stage with the performer on it and the other artists as video thumbnails.
- One button for performing with a choice of who, and another for talking. It can be a toggle.
- It is for the launch show. It is rolled back after launch.

## What a group show is

| | |
|---|---|
| Kind of show | `group`, beside `solo` and `versus`. It changes neither. |
| Size | 3 to 10 artists. Two is a Versus. |
| Seats | `a` to `j`. The host is seat `a` (`shows.artist_id`). Every other seat is a row in `show_slots` with its invite, as a Versus guest's has always been. |
| The stage | One fact per show, `shows.versus_view`: `conversation`, or `<seat>_performing`. |
| Who runs it | The host chooses who performs and calls everybody back to talk. The artist on stage can end their own turn. A guest cannot put anybody on stage. |
| Cameras | One per artist: their own device. No paired cameras and no director inside a seat. |
| Viewers | Receive the finished stream, as for every show. They are never in the room with the artists. |
| Recording | The finished stream, as for every show. No per-camera training files (those belong to performances, which a group show does not have). |

## The two pictures

Rules in `lib/pipeline/groupShow.js`, drawn by the same compositor as every other show (`lib/pipeline/compositor.js`).

**Talking.** A grid chosen so each artist's picture is as large as it can be without being cut.

| Artists | Tall frame (portrait show) | Wide frame (landscape show) |
|---|---|---|
| 2 | 1 across, 2 down | 2 across, 1 down |
| 3 or 4 | 2 by 2 | 2 by 2 |
| 5 or 6 | 2 across, 3 down | 3 across, 2 down |
| 7 to 9 | 3 by 3 | 3 by 3 |
| 10 | 3 across, 4 down | 4 across, 3 down |

A last row that is not full is centred.

**Performing (changed 30 Dec, Korey: "a main screen with thumbnails below").** The main screen is the frame above a strip at the bottom. The strip is one row of thumbnails, centred, each box in the frame's own shape and 12% of the frame's height. With more than seven others the boxes shrink in step to fit across. Nothing is drawn over the performer. The main screen is the same size for three artists as for ten.

**A camera held either way (30 Dec).** Every picture in a group show is fitted whole into its box: never cut, never stretched. A performer who holds the phone upright in a wide show, or on its side in an upright show, is shown whole with bars in the app's navy (`#011627`). If they turn the phone in the middle of a song the main screen follows by itself and the strip does not move. The same goes for each tile while they talk and for each thumbnail.

**Talking.** Each artist's tile is the frame's own shape. The tiles sit together and the block is centred.

**When a picture drops.** The show never stops. If the performer's picture is missing, everybody else goes back to the grid until it returns. One artist alone fills the frame.

## Build order

| Piece | What | State |
|---|---|---|
| 1 | The database allows it; seats, stage rules and both layouts, with tests | Done, 29 Dec (#136) |
| 2 | Booking a group show with its invites; accepting a seat; the stage route; who is in the show, for every screen | Done, 29 Dec (#137). Server only: no screen offers it yet |
| 3 | The composing page draws the grid and the stage from the artists in the room; the performer's sound only while one performs | Done, 29 Dec (#138) |
| 3b | Korey's changes of 30 Dec: thumbnails below the main screen; every picture fitted whole with navy bars; the host can open everybody's sound | Done, 30 Dec (#139) |
| 4 | Booking a group show from the schedule screen; the invite screen; the host's board and a guest's screen on the website: join, see everybody, hear everybody, Talk, Put on stage, the sound switch | Done, 30 Dec (#140). The first piece that can be tried. Run sheet below |
| 5 | The same on the phone: Group on the booking screen; an invite screen (the phone had none); a guest's own screen; the host's Stage sheet in the studio; hearing each other by the same rule | Done, 30 Dec (#142). Compiles in CI. Not yet run on a device |
| 6 | What a viewer sees if the finished stream is not there; the schedule and Discover cards; a rehearsal run sheet | After 5 |

Nothing can be run until piece 4. Until then a group show can be booked only by calling the server directly, which is how piece 2 was tested.

## What the server does (piece 2)

| Call | Who | What |
|---|---|---|
| `POST /api/artist/shows` with `mode: "group"` and `invitees: [usernames]` | Any artist, where group shows are switched on | Books the show. Two to nine other artists. Every name is checked first; one wrong name books nothing. Each gets seat b onward, their own invite and a notification. |
| `POST /api/artist/invite/accept` | The invited artist only | Takes the seat the invite is for. |
| `GET /api/artist/shows/:id/stage` | The host and every artist who has accepted | Who is in the show, who has accepted, who is on stage. Never an invite or an account id. |
| `POST /api/artist/shows/:id/stage` with `action: "perform"` and `seat`, or `action: "talk"` | The host. The artist on stage may send `talk` to end their own turn. | Changes the stage. Audited. |
| `POST /api/artist/shows/:id/stage` with `action: "sound"` and `sound: "everyone"` or `"performer"` | The host only, during a performance | Opens or closes everybody's sound for this performance. Audited. |
| `GET /api/artist/shows` | Any artist | Now also lists group shows the artist has a seat in, with `my_seat`. |

A guest gets into the room through the same door a Versus guest uses (`/api/performer/join-show`), which already recognises any accepted seat by account.

Everything else about a group show is still the host's alone: going live, ending, the look, the recording. Those routes ask `lib/artistShow.js`, which knows only the host of a group show. A route is opened to guests by name, not by default.

**The switch.** `LOUD_GROUP_SHOWS`. Group shows can be booked on staging without it. On production they can be booked only when it is set to `on`. Setting it to `off`, or removing it on production, stops new ones being booked and changes nothing else. That is the roll back after launch.

**Not built:** changing the line-up after booking (adding, removing or replacing an artist), inviting somebody with no account, a guest asking for the stage, Kit Check for a guest (they choose camera and microphone in Settings, Devices), a guest's shows listed on the phone's profile (they are reached from the inbox).

## What goes out to viewers (piece 3)

The finished picture is drawn by the same page as every show (`components/ProgramFeedPage.jsx`), from the artists actually in the room. A seat nobody has joined from is not drawn. The stage reaches that page through the room's note, which the stage route writes the moment the host presses.

**Sound.** While they talk, everybody is heard. While one performs, only the performer is heard in the stream and the recording. The host can open everybody's sound for that performance and close it again (`shows.stage_sound`, 30 Dec). Nobody else can, and every new performance starts with only the performer. Nine other open microphones, each playing the performance back through a speaker, would otherwise sit under the song. This is the finished programme only. What the artists hear from each other is decided on their own screens in piece 4.

Checked by running the real drawing code in a browser with ten stand-in cameras, tall and wide: the grid, the main stage, the thumbnails above it. Not yet seen with ten real cameras in a real room.

**Known gap.** If the show's own stream cannot be started and the recorder falls back to the pilot's page, that page does not know a group show and will draw it as a solo show. The show still goes out.

## The screens on the website (piece 4)

| Who | Where | What |
|---|---|---|
| Host | Schedule | Show type has **Group** where group shows are switched on. The invited artists are typed as usernames, one a line. |
| Guest | The invite in their inbox | Says it is a group show and how it works. Accept leads to **Open my screen for this show**. |
| Guest | `/artist/group/:id` (also listed on their profile under Upcoming) | Before the show: waiting. When the host goes live: their camera and sound go into the show, they see what viewers see and hear the others. While they are on stage: **End my turn**. Nothing of the host's. |
| Host | The studio board, `/artist/console/:id` | **Stage** section: **Talk**, a row for each artist with **Put on stage**, and during a performance **Performer only** or **Let everybody be heard**. "Viewers see" shows the group picture. The board plays the other artists' sound. |

What the artists hear from each other follows the same rule as the finished show: everybody while they talk; only the performer while one performs, unless the host has opened it. Nobody hears their own seat.

Walked on a local copy with real pages and a real database: booked, invite opened and accepted on a phone-width screen, the guest's waiting screen, the host's board, go live, the host put a guest on stage and opened everybody's sound from the board, the guest's screen followed and they ended their own turn, the board followed. No LiveKit locally, so cameras, sound and the finished picture with real people are not yet seen. That is the first rehearsal.

### On the phone (piece 5)

| Who | Where | What |
|---|---|---|
| Host | Schedule | **Group** beside Solo and Versus where group shows are switched on; usernames one a line. |
| Guest | Inbox, then the invite | An invite row now opens on the phone. Accept, then **Open my screen for this show**. |
| Guest | The show's guest screen | Waiting; then their camera and sound go in when the host is live; what viewers see, in the show's own shape; **End my turn** on stage. The screen stays awake. |
| Host | The studio, **Stage** button in the bottom row | A sheet with **Talk**, **Put on stage** beside each artist, and **Performer only** or **Everybody heard**. |

The phone applies the sound rule to what it fetches: a voice it is not meant to hear is not downloaded. It needs a new install (the next `android` build from staging).

### Run sheet for a first rehearsal on staging

Three people (or three browsers signed in as three artist accounts), each with earphones.

1. Host: Schedule, **Group**, type the other two usernames, book it 35 minutes ahead.
2. Each guest: open the invite from the inbox, **Accept**, **Open my screen for this show**. Leave it open.
3. Host: Kit Check, then the studio board. **Go live** inside the booked window.
4. Everybody: you should see all three in the picture and hear each other.
5. Host: Stage, **Put on stage** next to a guest. The picture becomes that guest large with two thumbnails below. Only that guest is heard.
6. That guest: turn the phone on its side, if on a phone. The main screen should follow with nothing cut.
7. Host: **Let everybody be heard**, say something, then **Performer only**.
8. The guest: **End my turn**. Everybody is back in the grid.
9. Host: put yourself on stage, then **Talk**.
10. Host: end the show. Open the post-show page and watch the recording: it should show what the viewers saw, with the performer's sound only during each performance.

Tell me what any step did that this list does not say.

## Known before starting

- **No Versus has ever been run on staging.** Every one of its 21 shows is solo. A group show reuses the Versus machinery (seats, invites, one artist's picture beside another's), so the first two-artist rehearsal will find things a group show also depends on.
- **Ten artists on ten home connections.** The layout handles a picture dropping. Sound is a harder question: everybody hears everybody through LiveKit, with a short delay. Talking is fine. Two people in different places cannot play in time together, which is why the design is turns.
- **Cost.** Ten artists sending video for an hour is ten times the artist minutes of a solo show, plus the composing and the stream. To be measured on the first rehearsal.
- **"Rolled back after launch."** It is its own kind of show behind its own rules for that reason. Switching it off is: stop offering it when scheduling. Nothing else depends on it.

## Decisions made without asking (reasons in `docs/DECISIONS.md`, 29 Dec)

- The host runs the stage. Ten people asking each other for it, as two do in a Versus, does not work.
- Thumbnails: first built over the picture at the bottom right. Changed on 30 Dec to a row below the main screen, on Korey's word.
- Ten in a tall frame is 3 by 4 with the tenth centred, not 2 by 5. In 2 by 5 each cell is wide and short and would show only the middle of a portrait picture.
- One camera per artist.
