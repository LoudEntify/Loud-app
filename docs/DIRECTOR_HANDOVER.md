# Director data handover for Ugo

20 December 2026. Written for Ugo, at Korey's request. The same text is a doc in the Loudentify project ("Director data handover for Ugo"), which has the diagram.

## In short

From 20 December the staging build writes down everything a director needs to learn from: every cut and camera move, who made it, what the sound was doing at that moment, and whether the artist thought the cut was good. No model is built yet. This document lists the data, shows how it can train a first director, and suggests five days of work to get one running in shadow before the end of the year.

The learning loop, where every operated show makes the next director better:

1. A show runs, cut by hand or by cue sheet.
2. Everything is logged: cuts, sound facts, thumbs.
3. Export: one row per second of show.
4. Train: a small model, one weights file.
5. Shadow mode: compare with the person.
6. The blended director (rules, audio rules, learned) directs the next show. Back to 1.

The loop is built as far as "Everything is logged". Export, Train, Shadow mode and the blended director are the five-day road map.

The data is only written inside a performance. A show is the whole broadcast, and a performance is one song inside it. The artist taps Perform to start one and End performance to finish it, so five songs are five performances. Perform asks who cuts: the saved cuts for the track, the Auto director, or by hand. Talking between songs records nothing, and the director rests.

What was built for this, all merged to `staging`:

| Piece | What it does | Pull request |
| --- | --- | --- |
| Decision log | One row for every cut, mode change, look, transition and camera move in a performance. | #123, 19 December |
| Sound facts | Level, voice on or off, phrase length, onsets and energy, measured on the performing device and stored beside each decision and for the whole performance. No audio is recorded. | #124, 20 December |
| Thumbs | The artist marks a cut good or bad, with a reason for bad. On the board during a performance and for every cut after the show. | #125, 20 December |
| Per-camera recordings | Each camera's own picture for each performance, video only. Switched on from 23 December, now the LiveKit plan is paid. Not yet seen on a real show. | #126, 20 December |
| Performances | Perform and End performance on the website and the phone. One row per performance, saying who was asked to cut it. Everything above is recorded only inside one. | #128, 20 December |

Three things to know before reading on:

- The director today is rules only and does not listen. The quickest audible gain is six audio rules on the sound facts, which need no training.
- The first learned model should be small: a logistic regression on about 12 numbers, blended with the rules, with a say that grows as the data does.
- There is no real data yet. Every director table on staging held 0 rows on 20 December. Day 1 of the road map is running the first shows.

## How this lines up with the 8 December meeting

Every point from the meeting has a place in the build. Two of them change shape: the SQL or NoSQL question goes away, and training effects from video clips is not needed for the first version.

| What was said on 8 December | Where the build stands on 20 December |
| --- | --- |
| Camera switching must be calculated, not random. | Today the rules director holds each shot for a length picked inside the artist's pace range. It is repeatable, but it does not listen. The audio rules in this document replace that with moments worked out from the voice and the track. |
| Textbook rules in version one, such as a close-up of 8 seconds at most. | Not enforced yet. A shot away from Main is held for 70% of the pace's hold, so on the Calm pace a close-up can run past 11 seconds. The road map adds the 8 second cap as a hard guardrail. |
| The AI works inside preset frames (cinematic, disco hall) that the artist can tune. | The parts exist as the artist's direction settings: pace, which techniques are allowed, which transitions, and the look. A named frame is a saved bundle of those plus the audio rule numbers. Bundles are not built. |
| Ugo: learn the effects from labelled clips. Korey: pre-created effects. Agreed: run both. | The effects are real lens moves on the phone (zoom, pan, bop, dolly) and colour looks in the compositor. Every use is logged with the lens state. That is the "when to use it" data. Learning "how to do it" from clips stays a research track and nothing in version one depends on it. |
| Learn the "when" from our own users' button presses, or from 20,000 YouTube videos. | Our own presses are logged from now on, with each artist's consent on record. No outside video is needed for the "when", so the licensing question does not arise for version one. |
| Aligning audio time with decisions may need NoSQL. | It does not. A decision and a chunk of sound facts each carry `offset_ms`, the time since the show started by the server's clock. They join on that. A 30 minute show is about 90 sound rows and 70 to 150 decision rows in Postgres. |
| We must build audio awareness ourselves. | Done as our own code with no library and no model: `lib/audio/soundFacts.js`, about 230 lines. It turns the microphone level into voice, phrase, onsets and energy. |
| Labels come from human decisions in live shows and from cue markings on backing tracks. | Every decision row has a `label`: `human-live`, `human-cue` or `rules`. |
| Cameras are static, on tripods, at home. | The design assumes fixed cameras with a job each: Main, Close, Side. A move is a lens move. Dolly is the only one that needs a person holding the phone. |
| January launch without the AI; rules and backing tracks first; training 3 to 6 months later. | Unchanged. The launch runs on rules. Data collection is on from the first show, so the model has data when its time comes. The learned part starts with almost no say and earns more as shows come in. |
| Ugo works on staging. | Everything here is on the `staging` branch and the staging database. |
| Stress test with 10 performers. | Not started. The logging adds one small insert per cut and one per 20 seconds per show. |

## Every data label we keep

Six tables hold the director's data, all in the staging Postgres, all closed to browsers (row level security on, no policies, server only). The show id is the key everywhere: `session_id` equals `shows.id`. Every time is also stored as `offset_ms`, the milliseconds since the show started by the server's clock.

Rows are only written while a performance is on. A cut, a camera move or a sound reading made while the artist is talking is not stored. Each stored row carries the number of the performance it belongs to.

### One row per show: `director_sessions`

| Label | Meaning |
| --- | --- |
| `id` | The show's id. Join key for everything below. |
| `kind` | `show` for app shows. (`rehearsal` and `spike` are older kinds.) |
| `artist_id` | The artist's account id. A pseudonymous uuid, no name. |
| `started_at`, `ended_at` | When the show went live and ended. |
| `app_version`, `schema_version` | Which build wrote it and which row shape. |

### One row per performance: `director_performances`

This is the label that says which stretches of a show are a song. The export should start from it.

| Label | Meaning | Values |
| --- | --- | --- |
| `n` | The performance's number in the show, from 1. | integer |
| `direction` | Who the artist asked to cut it when they tapped Perform. | `cue` (the saved cuts for the track), `auto` (the rules director), `manual` (a person) |
| `track` | The backing track loaded when it started: hash, playing or not, position. |  |
| `started_at`, `started_offset_ms` | When it started. |  |
| `ended_at`, `ended_offset_ms` | When it ended. Empty while it is on. |  |
| `started_by`, `ended_by` | Who tapped. | `artist`, `controller`; `show-end` when the show was ended with it still on |

The live state is also in the show's programme, `shows.program.perf`, which is how every screen knows a performance is on.

### One row per decision: `director_decisions`

Columns: `session_id`, `decision_id`, `source` (`artist` for a person or their cue sheet, `rule` for the rules director; `director` is reserved for the learned director), `slot` (`a` or `b` in a versus show), `decided_at`, `payload`. Rows are never changed or deleted.

A cut, or a change of mode, look or transition (`payload.type = 'programme'`):

| Label in `payload` | Meaning | Values |
| --- | --- | --- |
| `label` | Who decided, in the three kinds training cares about. | `human-live`, `human-cue`, `rules` |
| `by` | The actor. | `artist`, `controller`, `cue`, `director` |
| `changed` | What changed in this decision. | any of `cut`, `mode`, `look`, `transition` |
| `cut.from`, `cut.to` | The camera left and the camera taken. Null when it was not a cut. | `main`, `close`, `side` |
| `on_air` | The camera on air after the decision. | same |
| `mode.from`, `mode.to` | Auto or Manual, before and after. A person's cut moves the show to Manual. | `auto`, `manual` |
| `cut_seq` | The cut's number in the show, from 1. | integer |
| `held_ms` | How long the previous shot was held. | ms |
| `offset_ms` | When in the show. | ms |
| `transition` | How the cut was made. | `cut`, `fade` and the artist's other allowed ones |
| `looks` | The colour look on each camera, when it changed. | look names |
| `context.cameras` | The cameras that were there to choose from. | list of jobs |
| `context.pace` | The artist's pace setting. | `calm`, `balanced`, `lively` |
| `context.techniques` | Which moves the artist allows the director. | zoom, pan, bop: true or false |
| `context.performance_mode`, `context.versus_view`, `context.orientation` | Solo or versus, which side is shown, portrait or landscape. |  |
| `audio` | The sound facts at that moment (next table). Present when the deciding device is the one with the microphone. |  |

Every decision row also carries `perf` in its payload: the number of the performance it was made in. Decision rows written from 20 December have `schema_version` 3.

A camera move (`payload.type = 'camera'`):

| Label in `payload` | Meaning | Values |
| --- | --- | --- |
| `camera` | Which camera moved. | `main`, `close`, `side` |
| `kind` | The move. | `zoom`, `pan`, `bop`, `dolly`, `zoom-set` |
| `move` | Its numbers: target zoom, direction, duration, bop tempo, degree, strength. |  |
| `technique` | The technique as chosen on the board or the cue. |  |
| `lens` | The phone's lens when asked: zoom, zoom limits, front or back, frame rate. |  |
| `by`, `label`, `offset_ms`, `audio` | As above. `by` is `controller`, `cue` or `director`. |  |

### Sound facts

Measured on the performing device from the microphone level. No sound is recorded or sent, only these numbers.

Beside a decision, in `payload.audio`:

| Label | Meaning |
| --- | --- |
| `level` | Loudness now, in dB below full scale, smoothed. |
| `floor` | The room's own level when nobody sings. Everything else is judged against it. |
| `voice` | Is someone singing or speaking now. On at 12 dB above the floor, off at 6 dB with a 400 ms hang so a breath is not a stop. |
| `voice_ms` | How long the current phrase has run. |
| `quiet_ms` | How long since the last phrase ended. |
| `onsets` | Sharp rises a second over the last 4 seconds: the attacks of words and notes. A plain measure of how busy it is. |
| `energy` | 0 to 1. How far above the room the last 4 seconds were. |
| `age_ms` | How old the reading was when sent. |
| `track.hash`, `track.playing`, `track.position_ms` | Which backing track, whether it is playing, and where in it. |

For the whole show, in `director_audio` (one row about every 20 seconds, never changed):

| Label | Meaning |
| --- | --- |
| `started_at`, `offset_ms` | When the first bin began. A chunk that began before go-live has a negative `offset_ms`. |
| `bin_ms` | Length of a bin. 500. |
| `bins` | A list of `[level dB, voice 0 or 1, onsets]`, oldest first. About 40 to a row. |
| `track` | The backing track's hash, playing or not, and position when sent. |

Both `director_audio` and `director_camera_recordings` have a `performance` column with the same number. A chunk of sound that runs across the start or the end of a performance is cut to it on the server before it is stored.

### The artist's verdict on a cut: `director_feedback`

| Label | Meaning | Values |
| --- | --- | --- |
| `decision_id` | The cut being judged. |  |
| `verdict` | Thumbs up or down. | `good`, `bad` |
| `reason_code` | Why, for a bad cut. Optional. | `too-early`, `too-late`, `wrong-camera`, `too-tight`, `too-wide`, `too-fast`, `too-slow`, `missed-moment`, `other` |
| `given_at` | When. A changed mind adds a row. The newest row is the verdict. |  |

### Each camera's own picture: `director_camera_recordings`

On from 23 December, wherever the real recorder runs. One file per camera per performance.

| Label | Meaning |
| --- | --- |
| `role`, `slot`, `device_identity`, `track_sid` | Which camera and the job it held. |
| `bucket`, `object_path` | Where the video file is. Video only. The table refuses a row that claims sound. |
| `started_at`, `started_offset_ms`, `ended_at` | When in the show the file begins and ends. |
| `status` | `recording`, `complete` or `failed`. Until `checked_at` is set this is only what was hoped at the moment the recorder was asked to stop. |
| `checked_at` | When LiveKit's final answer was written, after the upload. Since 24 December. |
| `size_bytes` | The size of the saved file, from LiveKit. |
| `error` | The recorder's own words when the file was not saved. |

**Use a file only where `checked_at` is set and `status` is `complete`.** A recorder stops first and uploads second, and the upload can fail. `size_bytes` and `object_path` are then what storage itself holds; the path ends in the extension LiveKit chose (`.webm` so far).

**The first saved files are from 29 December**, show `e0e90346` (one performance on Auto director, about 2 minutes 20 seconds): the show's recording as directed (`recordings/show-6dea49c7-1798556826465.mp4`, 75.5 MB) and one file per camera under `training/cameras/e0e90346-df64-4ae1-ac90-0c4c53254db0/` (main 50.1 MB, side 50.6 MB, close 28.3 MB). LiveKit also writes a small `.json` beside each file; it is not a recording.

Shows before that have numbers and no pictures. From 24 to 29 December six shows were run and none of their files was saved: first because the recorder's storage keys in Vercel were the pilot's, then because of a fault in the app's own storage check. Their performances, decisions and sound facts are real and usable. None of the decisions so far is a human label: every show has been on Auto director.

### Kept elsewhere, and joinable by show

| Data | Where | Use |
| --- | --- | --- |
| Cue sheets: for each cue, the time in the track, the camera, and since 14 December an optional technique and look. | `cue_sheets`, by backing track | A person's plan for a song, made with time to think. |
| The artist's direction settings: pace, allowed techniques, transitions, look, opening camera. | `direction_settings.settings` | The frame the artist wants the director to work inside. |
| Viewer reactions with `offset_ms`. No viewer identity is ever exported. | `reaction_events` | A weak signal of which moments landed. |
| The show as directed (the composite recording). | `recordings` and storage | The finished picture, to watch a decision back. |
| Training consent, per artist, with date. | `consent_records`, type `training_data` | Only artists who allow it are used. |

Never collected: viewer identity, chat text, raw audio, face data.

## How each label can be used to build the director

The director answers two questions every second: should I cut now, and to which camera. The labels split into what the model is taught (targets), what it sees (features), and what keeps it honest (checks).

### Targets: what the model learns to copy

| Label | Use | Care needed |
| --- | --- | --- |
| A cut with `label = human-live` | The best teacher. A person chose this moment and this camera while watching. Positive example for "cut now", and `cut.to` is the answer for "which camera". | Only made in shows somebody operates. |
| A cut with `label = human-cue` | A person's considered plan for a song. Also a positive example. | Its timing is tied to the track, so `track.position_ms` matters more than the live sound. |
| Every second a person was operating and did not cut | The "hold" examples. For each second between two human cuts, the answer is "do not cut". There are 20 to 30 of these for each cut, and they are free. | Only count seconds while `mode` is `manual`, or while a cue sheet is running. On Auto nobody was deciding. |
| A cut with `label = rules` | Not a target. Teaching the model from the rules' own cuts only teaches it the rules. | Use it as the baseline to beat. |
| `verdict` on any cut | Turns a rules cut into a label. Good is a positive example. Bad is a negative one. On a human cut, bad removes it from training. | Thin at first. Weight it below a live human cut. |
| `reason_code` | Says which way the mistake went. `too-early` and `too-late` tune timing. `too-fast` and `too-slow` tune pace. `wrong-camera`, `too-tight`, `too-wide` tune the camera choice. | Count them per artist before changing a rule. |

The performance row tells the builder which rule applies. In a performance with `direction = manual` every second is a person deciding. With `direction = cue` the cuts are a person's plan. With `direction = auto` the cuts are the rules' and only the thumbs make labels. A hand cut inside an `auto` or `cue` performance shows in the decisions as a change of `mode` to `manual`, and the seconds after it count as a person deciding until Auto is pressed again. The talk between songs is never in the data, so it does not have to be filtered out.

### Features: what the model sees at each second

| Feature | Built from | Why it matters |
| --- | --- | --- |
| Seconds since the last cut | `held_ms`, `offset_ms` | The strongest single signal. Nobody cuts after one second, and few hold past twenty. |
| Camera on air | `on_air` | A close-up tires sooner than a wide. |
| Cameras available | `context.cameras` | With one extra camera the choice is trivial. With two it is a real choice. |
| Voice on or off, phrase length, quiet length | `voice`, `voice_ms`, `quiet_ms`, or the bins | A cut sits best at the end of a phrase. A voice starting calls for the close camera. |
| Energy and its change over the last few seconds | `energy`, bins | Busy music is cut faster. A lift in energy is a moment. |
| Onsets a second | `onsets`, bins | A stand-in for rhythm until the track's beat is known. |
| Position in the track | `track.position_ms`, with `track.hash` | The same song has the same shape every time. Cue sheets and past shows of that track line up on it. |
| Pace and allowed techniques | `context.pace`, `context.techniques` | The artist's taste. The model works inside it. |
| The artist | `artist_id` | Personal style. A small per-artist adjustment once an artist has a few hundred labelled cuts. |

### Moves and looks

Camera move rows teach when a move is used: which move, on which camera, at what zoom, at what energy, and how long into the shot. The `lens` block says what the phone could do at that moment, so the model never learns a move a phone would refuse. Looks and transitions in programme rows do the same for colour and for fades. This is the "when to deploy an effect" half of the parallel plan from 8 December.

### Checks: what keeps it honest

| Data | Use |
| --- | --- |
| Viewer reactions with `offset_ms` | A weak, noisy sign that a moment landed. Use it to compare two directors over many shows, not to judge one cut. |
| The composite recording | Watch a decision back when the numbers look odd. |
| Per-camera recordings, once switched on | The missing half of every decision: what the cameras that were not chosen were showing. Needed for any model that looks at the picture. Not needed for version one. |
| Consent | A filter on every export. No consent, no rows. |

## A simple audio-aware algorithm

Six rules on the sound facts make the director listen, and they need no training and no library. They are a suggestion: none of this is built. Each one is a pure function in the style of `lib/director/autoCut.js`, with a unit test.

### What the rules director does today

It runs on the server on the show's heartbeat, every 3 seconds. Main is home. It holds Main for a length picked inside the pace range (Calm 9 to 16 s, Balanced 5 to 10 s, Lively 2.5 to 5.5 s), goes out to Close or Side for 70% of that, and comes back. On about 4 cuts in 10 it adds a lens move: a push in, a pan or a bop, and the bop is fixed at 120 beats a minute. Manual always wins. It cuts only a performance that was given to it when the artist tapped Perform, and it rests between performances. It hears nothing.

### The six rules

| Rule | In plain words | From the sound facts |
| --- | --- | --- |
| A1. Pace follows energy | Busy music is cut faster, quiet music slower, inside the artist's pace range. | Hold = the long end of the range when `energy` is 0, the short end when it is 1. |
| A2. Cut at the end of a phrase | Do not cut across a sung line. Wait for the breath. | Once 60% of the hold has passed, cut at the first moment `quiet_ms` is between 200 and 1200. Never cut while `voice_ms` is under 1500. |
| A3. The voice comes in, go close | When singing starts after a gap, show the face. | `voice` turns on after `quiet_ms` of 4000 or more, Close is there, and the shot has run 2.5 s: take Close. |
| A4. No voice, go wide | Do not sit on a silent face through an instrumental. | `quiet_ms` over 6000 while on Close: return to Main or Side at the next chance. |
| A5. Moves fit the moment | A bop needs a beat. A push in needs a held note. | Bop only when `energy` is 0.6 or more and `onsets` is 2 a second or more. Push in when `voice_ms` passes 4000. |
| A6. Bop at the song's tempo | The bop should move with the music, not at a fixed 120. | Tempo from one analysis of the backing track at upload. Until then, estimate from `onsets`, kept between 80 and 140. |

### Guardrails that no rule or model may break

| Guardrail | Value |
| --- | --- |
| Shortest shot | 2.5 s |
| Longest shot | 20 s (30 s on Calm) |
| Longest close-up | 8 s, the textbook rule from the 8 December meeting |
| Manual means manual | A person's cut stops the director until Auto is pressed |
| Only inside a performance given to the director | As today |
| Only cameras that are sending | As today |
| The shot grammar does not change | A standing project rule. The director learns when and which, not new kinds of shot. |

### Timing: the one design decision in this

The server only hears from the device every 3 seconds, so a server rule can miss the end of a phrase by up to 3 seconds. That is too coarse for A2. Suggested fix: the server keeps deciding what happens and roughly when, and the performing device picks the exact moment.

1. On each heartbeat the server answers with a plan: the next camera, the earliest time it may cut, and the latest.
2. The performing device has the sound facts 10 to 20 times a second. It fires the cut at the first phrase end inside that window, as a normal programme change marked `by: director`.
3. If the device says nothing by the latest time, the server cuts, exactly as it does today.

There is still one director per show, because only one device has the microphone. A show whose device goes quiet still gets its cuts. The rejected alternative is a 1 second heartbeat, which triples the requests of every live show.

### The backing track's beat

Every decision already stores where the track was (`track.position_ms`). So the beat can be added later without touching any recorded show: analyse each track once at upload (tempo, the time of the first beat, and an energy curve), store it beside the track, and the device can then land a cut on a bar line and bop in time. A tempo estimate from the onset curve is about 150 lines of our own code. Meyda (MIT licence) is the fallback for the feature maths. Avoid Essentia: its licence is AGPL and its models are non-commercial.

## Blending the rules, the audio rules and the learned cuts

The first learned director is three voters and a set of guardrails, and the learned voter starts with a small say that grows with the data. A show never depends on the model: with no weights file the result is exactly the audio rules.

### The three voters

| Voter | What it gives each second | Where it comes from |
| --- | --- | --- |
| Rules | A chance of cutting that rises from 0 to 1 as the shot runs through the pace range. | Today's `autoCut.js`, turned from a yes or no into a number. |
| Audio rules | A push up or down on that chance: up at a phrase end or a lift in energy, down in the middle of a phrase. | Rules A1 to A4 above. |
| Learned | Its own chance of cutting, and a score for each camera. | A small model trained on our human cuts (below). |

### The blend

1. Start from the rules and the audio rules together. Call that chance `p_rules`.
2. Take the learned chance `p_learned`.
3. Final chance = `(1 - w) * p_rules + w * p_learned`.
4. `w` is the model's say. Suggested: `w = min(0.5, human cuts trained on / 2000)`. With 200 human cuts the model has a 10% say. It never passes 50% until we decide it has earned more.
5. Cut when the final chance passes a threshold and every guardrail agrees. The camera is the learned choice when `w` is 0.25 or more and the model is confident, otherwise the rules' choice.

Personal style comes in the same way: once one artist has about 200 labelled cuts of their own, add a small per-artist adjustment trained on their cuts only. Until then every artist shares one model.

### The learned voter, version one

It should be small enough to train on a laptop in seconds and to run inside the heartbeat with no new infrastructure.

| Part | Suggestion |
| --- | --- |
| Training rows | One row per second of operated show time. Target is 1 if a person cut in the next second, else 0. |
| Features | About 12 numbers: seconds since the last cut, camera on air, number of cameras, voice on or off, phrase length, quiet length, energy, energy change over 4 s, onsets, track playing, pace. |
| "Cut now" model | Logistic regression. It copes with a few hundred examples, and every weight can be read and explained to an artist. |
| "Which camera" model | With three cameras, a table of how often people chose each camera given the camera on air and whether the voice is on. Replace with a small model when there are thousands of cuts. |
| Output | One JSON file of weights with a version, the feature list, the scaling numbers and the count of cuts it was trained on. For example `lib/director/learned/weights.json`. |
| Running it | A dot product in plain JavaScript on the server. Microseconds. No GPU, no model server. |
| Judging it | Leave one show out, train on the rest, and measure on the show left out: how often its cut lands within 1.5 s of the person's cut, against the rules and against the audio rules. |

### Shadow mode first

Before the blended director cuts a real show, it runs silently beside the real one. Each time it would cut, it writes that as a decision row with `source = director` (the value kept free for it) and `payload.type = 'shadow'`, and changes nothing on air. After a show, compare its rows with what the person did. It goes live for an artist only when it agrees with people more often than the rules do. Then it is switched on per artist, not for everyone.

### Why not a bigger model now

A neural network that looks at the picture needs the per-camera recordings, tens of thousands of labelled cuts and a GPU. We have none of the three in December. The small model uses the data we will have in January, and everything it logs is what the bigger model will need later. That matches the plan from 8 December: rules at launch, AI training three to six months after.

## A suggested five-day road map

Five working days take this from logged data to a blended director running in shadow on staging, with the audio rules ready to switch on for a test artist. The days fit before the end of the year, for example 21, 22, 23, 29 and 30 December, with the 31st spare. This is a suggestion for Ugo to change.

| Day | Goal | Work | Done when |
| --- | --- | --- | --- |
| 1 | Real data, and a way to read it | Korey and Ugo run 5 shows on staging, 10 minutes each, 3 cameras, tapping Perform for every song and End performance after it: 2 shows cut by hand, 2 with saved cuts on a backing track, 1 with the Auto director and thumbs marked after. Ugo writes `scripts/director/export-dataset.mjs`: one file per show joining decisions, sound bins and verdicts on `offset_ms`, consent checked. Then the builder that turns a show into one row per second. | The export of each show has its cuts, its sound bins and its verdicts. Plotting voice against cuts for one show looks like the show. About 100 human cuts and 2,400 hold seconds exist. |
| 2 | The director listens | Rules A1 to A5 as pure functions beside `autoCut.js`, with unit tests fed from Day 1's real bins. The cut window in the heartbeat's answer, and the performing device firing at the phrase end, on the website board first. The 8 second close-up cap and the other guardrails. Behind a per-artist switch, off by default. | On a test show with the switch on, cuts land at phrase ends, the close camera comes in with the voice, and no close-up passes 8 s. The switch off gives exactly today's behaviour. |
| 3 | The first learned model | A training script (Python with scikit-learn, or plain Node) that reads the per-second rows, fits the "cut now" logistic regression and the camera table, and writes `weights.json`. Leave-one-show-out scores against the rules and the audio rules. | The weights file exists with its scores beside it. The scores are written down whether good or bad. With this little data, matching the audio rules is a pass. |
| 4 | Blend, in shadow | `lib/director/learned.js`: load the weights, compute the features on the heartbeat from the same sound facts, blend with `w`, apply the guardrails. Shadow rows written to `director_decisions`. A small report script: agreement with the person, per show. | A shadow show produces would-have-cut rows and an agreement figure, and the real show is untouched. Unit tests cover no weights file, a broken one, and every guardrail. |
| 5 | Test, tune, decide | Two more shows: one cut by hand with the blend in shadow, one with the audio rules live. Mark thumbs on both. Tune the thresholds from the reason codes. Write up: what the audio rules changed, what the model scored, and a yes or no on each for the January launch. If time allows, the backing track tempo analysis (rule A6). | A one-page result with numbers, and a decision recorded in `docs/DECISIONS.md`. |

### What to expect at the end of the five days

- The audio rules are the improvement an artist will hear this year. They need no data.
- The learned model will be weak, because it will have seen about 150 cuts. Its say in the blend will be under 10%. That is the right size for it.
- The value of the model work is the loop itself, working end to end: show, logs, export, train, weights, shadow, compare. After that, every operated show improves it without new engineering.

### The flywheel after launch

A show has about 2.4 cuts a minute, so about 70 in a 30 minute show. Fifty artists with four operated shows a month is about 14,000 human cuts a month, plus the hold seconds between them. That is enough for a solid "when to cut and to which camera" model within two to three months of launch. It is not enough for a model that looks at the picture.

The pilot is the evidence for this rate: 3,061 decisions were logged, 447 of them by people, and 216 of the 225 live overrides came from the 13 sessions that had someone operating. Labels come from operated shows. The more shows have a person at the board, or a cue sheet, the faster the director learns.

## What is not done, the risks, and the open decisions

The collection is built and tested in code, but there is no real data yet: on 20 December every director table on staging held 0 rows, because no show has been run there since the logging went in.

### Not done

| Item | State |
| --- | --- |
| A real show through the new logging | None yet. Day 1 of the road map is the first. |
| Sound facts on a real microphone | Tested with made-up levels only. The voice gate numbers (12 dB on, 6 dB off) are first guesses to tune on Day 1. |
| Sound facts from the phone | Need the new Android install. The website sends them as it is. |
| Thumbs on the phone's console | Website only for now. |
| Per-camera recordings | Built, tested against a stand-in LiveKit, and switched on from 23 December. Never yet run against real LiveKit: the first show with a performance is the first run. |
| The audio rules, the model, the blend, shadow mode, the export script | Not built. They are the road map. |
| Backing track tempo analysis | Not built. |
| Named frames (cinematic, disco hall) | Not built. The settings they would bundle exist. |

### Risks

| Risk | Why it matters | What reduces it |
| --- | --- | --- |
| The backing track plays out of a speaker into the microphone | The level then includes the track, and "voice" reads on during an instrumental. | Earphones, which Kit Check already asks for. Later, subtract the track's known energy curve at `track.position_ms`. |
| A room that turns much louder mid-show | Reads as a voice for up to two minutes while the floor catches up. | Known limit. Tune the floor's rise on real shows. |
| Too few operated shows | Labels only come when a person cuts or a cue sheet runs. Shows left on Auto teach nothing except through thumbs. | Ask the launch artists to use cue sheets and to mark thumbs. Make the post-show review quick. |
| The model copies one person | The first hundred cuts will be Korey's and Ugo's. | Keep the model's say small until many artists have contributed. |
| Three seconds of lag | A server-only director cannot hit a phrase end. | The cut window design above. |
| Versus shows | Two performers and two microphones. Sound facts are stored per side, in slot, but the rules above assume one voice. | Version one is for solo shows. Decide versus later. |

One more risk comes with the Perform button. An artist who forgets to tap Perform records nothing, and the director does not cut for them. One who forgets End performance records their talking as part of the song. The bar on screen shows the performance number and a running clock so both are visible. Check for it in the first shows, and consider a reminder if a performance runs past ten minutes.

### Decisions for Korey and Ugo

1. Whether Ugo takes this road map as written, changes it, or keeps the launch on plain rules and starts after January.
2. Whether to export the pilot's 447 human decisions as a starter set. They have no sound facts, so they can only teach shot lengths and camera order. The pilot database is frozen, so this needs a read-only export that Korey approves.
3. The wording of the training clause in the artist terms. Each artist's choice is already recorded in the app. The legal text is still open.
4. Whether to keep per-camera recordings on. The paid LiveKit plan was taken on 23 December and they are on. They cost storage: roughly 1 GB for a 30 minute show with three cameras. That figure is an estimate, not a measurement.
5. Who may switch the blended director on for an artist, and what agreement figure in shadow mode is enough.

## Where things are in the code, and how to read the data

Everything is in the `LoudEntify/Loud-app` repository on the `staging` branch. The web app and the API are at the root, the phone app is in `native/`, and shared rules are in `lib/`.

### Code map

| What | File |
| --- | --- |
| The rules director: when to cut and to which camera | `lib/director/autoCut.js` |
| The rules director's lens moves | `lib/director/moves.js` |
| What the director is given on each heartbeat | `lib/director/inputs.js` |
| The shape of a decision row | `lib/director/decisionLog.js` |
| Writing decisions and sound chunks | `lib/director/decisionStore.js` |
| Sound facts: the maths | `lib/audio/soundFacts.js` |
| Sound facts: reading the microphone on the website and on the phone | `lib/board/useSoundFacts.js`, `native/src/soundFacts.js` |
| Thumbs: rules, route, board buttons, post-show review | `lib/director/feedback.js`, `app/api/artist/shows/[id]/decisions/route.js`, `components/artist/board/CutThumbs.jsx`, `components/artist/CutReview.jsx` |
| Per-camera recordings | `lib/pipeline/cameraRecordings.js` |
| The heartbeat, where the director runs | `app/api/artist/shows/[id]/tick/route.js` |
| A cut or a change by a person | `app/api/artist/shows/[id]/program/route.js` |
| The programme: the one fact of what is on air | `lib/program.js` |
| Pace ranges and the artist's direction settings | `lib/direction.js` |
| Techniques (shot sizes, pan, bop, dolly) | `lib/techniques.js` |
| Cue sheets | `lib/cueSheetValidation.js`, `lib/cueTake.js` |
| Tables | `supabase/migrations/20261012010000_director_data_spike.sql`, `supabase/migrations/20261220120000_director_audio_and_camera_recordings.sql` |
| The data rules: what may and may not be collected | `docs/DIRECTOR_DATA_SPEC.md` |
| Why each thing was decided | `docs/DECISIONS.md`, entries dated 13, 19 and 20 December |
| Tests | `tests/auto-cut.test.mjs`, `tests/director-moves.test.mjs`, `tests/decision-log.test.mjs`, `tests/sound-facts.test.mjs`, `tests/cut-feedback.test.mjs`, `tests/camera-recordings.test.mjs` |

Added with the Perform button on 20 December: the rules of a performance are in `lib/program.js` (`perf`, `directing`), the words and the sound-chunk cutting are in `lib/director/performances.js`, the buttons are `components/artist/board/PerformBar.jsx` and `native/src/console/PerformBar.js`, the table is `supabase/migrations/20261220140000_director_performances.sql`, and the tests are `tests/performances.test.mjs`.

### Reading one show

The tables are closed to browser keys, so read them from the Supabase SQL editor on the staging project or with the service role in a script. Replace `:show` with the show's id.

The performances of a show, which is where an export starts:

```sql
select n, direction, started_offset_ms, ended_offset_ms,
       (ended_offset_ms - started_offset_ms) / 1000 as seconds,
       started_by, ended_by, track->>'hash' as track
from director_performances
where session_id = :show
order by n;
```

The cuts of a show, in order:

```sql
select (payload->>'offset_ms')::int as at_ms,
       payload->>'label' as label,
       payload->'cut'->>'from' as cut_from,
       payload->'cut'->>'to' as cut_to,
       (payload->>'held_ms')::int as held_ms,
       payload->'audio'->>'voice' as voice,
       payload->'audio'->>'energy' as energy
from director_decisions
where session_id = :show
  and payload->>'type' = 'programme'
  and payload->'cut'->>'to' is not null
order by decided_at;
```

The sound of a show as one row per half second:

```sql
select a.offset_ms + (b.i - 1) * a.bin_ms as at_ms,
       (b.bin->>0)::numeric as level_db,
       (b.bin->>1)::int as voice,
       (b.bin->>2)::int as onsets
from director_audio a,
     jsonb_array_elements(a.bins) with ordinality as b(bin, i)
where a.session_id = :show
order by 1;
```

Each cut with the artist's newest verdict:

```sql
select d.payload->>'cut_seq' as cut, f.verdict, f.reason_code
from director_decisions d
left join lateral (
  select verdict, reason_code from director_feedback
  where decision_id = d.decision_id
  order by given_at desc limit 1
) f on true
where d.session_id = :show
  and d.payload->'cut'->>'to' is not null
order by d.decided_at;
```

### House rules that apply to this work

- Work in small pull requests into `staging`. Production is promoted by a workflow and nobody holds its keys.
- Never touch the pilot database or the `pilot-freeze-v2` branch.
- Every table change is a timestamped migration with a rollback script, and row level security stays on.
- The show must never stop. A failed check warns. Logging is bounded and swallowed, and the director must be the same.
- Do not collect viewer identity, chat text, raw audio or face data.
- The shot grammar is not changed by the director work.
- Staging holds test data only.
