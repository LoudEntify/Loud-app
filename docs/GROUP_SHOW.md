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

**Performing.** The performer fills the frame. The others are a single row of thumbnails along the bottom, on the right, each in the frame's own shape. With nine others the row runs the width of the frame and each thumbnail is about a tenth of it.

**When a picture drops.** The show never stops. If the performer's picture is missing, everybody else goes back to the grid until it returns. One artist alone fills the frame.

## Build order

| Piece | What | State |
|---|---|---|
| 1 | The database allows it; seats, stage rules and both layouts, with tests | This change |
| 2 | Scheduling a group show with its invites; accepting a seat; the stage route; who is in the show, for every screen | Next |
| 3 | The composing page draws the grid and the stage from the artists in the room | After 2 |
| 4 | The host's board and a guest's screen on the website: join, see everybody, Talk, Perform and who | After 3 |
| 5 | The same on the phone | After 4 |
| 6 | What a viewer sees if the finished stream is not there; the schedule and Discover cards; a rehearsal run sheet | After 5 |

Nothing can be run until piece 4. Nothing can be scheduled until piece 2.

## Known before starting

- **No Versus has ever been run on staging.** Every one of its 21 shows is solo. A group show reuses the Versus machinery (seats, invites, one artist's picture beside another's), so the first two-artist rehearsal will find things a group show also depends on.
- **Ten artists on ten home connections.** The layout handles a picture dropping. Sound is a harder question: everybody hears everybody through LiveKit, with a short delay. Talking is fine. Two people in different places cannot play in time together, which is why the design is turns.
- **Cost.** Ten artists sending video for an hour is ten times the artist minutes of a solo show, plus the composing and the stream. To be measured on the first rehearsal.
- **"Rolled back after launch."** It is its own kind of show behind its own rules for that reason. Switching it off is: stop offering it when scheduling. Nothing else depends on it.

## Decisions made without asking (reasons in `docs/DECISIONS.md`, 29 Dec)

- The host runs the stage. Ten people asking each other for it, as two do in a Versus, does not work.
- Thumbnails sit at the bottom right, where a Versus has kept its small window since 1 October.
- Ten in a tall frame is 3 by 4 with the tenth centred, not 2 by 5. In 2 by 5 each cell is wide and short and would show only the middle of a portrait picture.
- One camera per artist.
