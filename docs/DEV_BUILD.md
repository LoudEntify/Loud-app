# Running Loudentify on your Mac

Written 30 November 2026. This is how the app gets built and tested from
here on: everything on the computer first, a real phone once at the end.

## The idea, in one paragraph

There are two kinds of app build. The **release** build has all its
screens baked in, so every change means a new 86 MB download and a
reinstall. The **development** build is the other kind: it loads its
screens from a small server running on your Mac. You install it once,
and every change after that appears in about a second with nothing to
download. You only need a new development build when the native code
changes (the camera and audio code), which is rare.

## What a simulator can and cannot tell you

| | Android emulator | Real phone |
|---|---|---|
| Every screen, the layout, the navigation | Yes | Yes |
| Sign up, log in, booking a show, the database | Yes | Yes |
| The camera | A cartoon room, not a camera | Yes |
| The microphone | Your Mac's, once switched on (see below) | Yes |
| The Kit Check microphone bar, uploading and playing a backing track | Yes | Yes |
| Whether the headphone delay check runs | Yes | Yes |
| The delay number it gives, and the track reaching viewers in time | **No** | Yes |
| Pairing a second camera | **No** | Yes |

So the emulator is for the flow, and the phone is still the judge of
anything that touches a lens or timing.

**The emulator's microphone is off until you switch it on.** In the
emulator's side bar click the three dots (**...**), then **Microphone**,
then switch on **Virtual microphone uses host audio input**. The emulator
forgets this each time it restarts. Without it every microphone reading
is pure silence, and Settings, Audio, Sound readout will say
*Open, but completely silent*.

**About an iPhone simulator.** The iPhone side of the camera and audio
code is a fraction of the Android side: no vocal chain, no input meter,
no headphone check, no backing track. An iPhone simulator today would
show features that have not been written yet, not bugs. It is worth
setting up when that Swift work is scheduled, and not before.

---

## Part 1. One time only: the Android emulator (about 30 minutes)

1. Download **Android Studio** from developer.android.com/studio and
   install it like any Mac app.
2. Open it. Click through the setup wizard with the default choices. It
   downloads the Android tools; let it finish.
3. On the welcome screen click **More Actions**, then **Virtual Device
   Manager**.
4. Click **Create Device** (the plus sign). Pick **Pixel 8**. Click
   **Next**.
5. Pick the system image marked **Recommended** (click the download
   arrow beside it if there is one and wait). **Next**, then **Finish**.
6. Press the **play** triangle next to your new device. A phone appears
   on your screen. Leave it open.

## Part 2. One time only: the development app

1. Go to the repository on GitHub, then **Actions**, then **android-dev**
   in the left-hand list.
2. Open the newest run with a green tick. At the bottom, under
   **Artifacts**, click **loudentify-dev-apk**. It downloads a zip.
3. Double-click the zip to open it. Inside is a file ending `.apk`.
4. **Drag that `.apk` file onto the emulator window.** It installs, and
   Loudentify appears among the emulator's apps.

For a real Android phone later it is the same file: send it to the phone
and install it as before. If the release version of Loudentify is
already on that phone you do not need to uninstall it; this one replaces
it.

## Part 3. One time only: the project on your Mac

Open the **Terminal** app and paste these, one line at a time. If the
project is already on your Mac, skip the first line and `cd` into where
it lives instead.

```
git clone https://github.com/LoudEntify/Loud-app.git
cd Loud-app
git checkout staging
```

You need Node version 22. Type `node -v` to check. If it says anything
lower, or "command not found", install it from nodejs.org first.

## Part 4. Every time you want to run the app

1. Make sure the emulator is open (Part 1, step 6).
2. In Terminal, from the project folder:

```
cd native
npm run dev
```

3. When the text settles and you see a QR code, press the **a** key.
   The app opens on the emulator.

That one command does everything else: it writes the settings file the
first time, installs what is needed, and keeps itself up to date. While
it is running it checks for new changes every 15 seconds, so when a
change is pushed it appears on the emulator shortly afterwards without
you doing anything.

To stop it, press **Ctrl + C** in the Terminal.

### On a real phone, same Wi-Fi as the Mac

Open the Loudentify development app on the phone and scan the QR code
the Terminal is showing. From then on the phone gets changes the same
way the emulator does.

### If pressing "a" does nothing

Open Loudentify on the emulator yourself. On its first screen choose
**Enter URL manually** and type `http://10.0.2.2:8081`. That address is
how an emulator says "the Mac I am running on".

### What the Terminal messages mean

- `pulled …` : a change arrived. It is already on the emulator.
- `dependencies changed` : press Ctrl + C and run `npm run dev` again.
- `NATIVE code changed` : this one needs a new development app. Repeat
  Part 2 with the newest android-dev run.
- `could not pull cleanly` : something on your Mac differs from GitHub.
  Nothing is broken; say so and it will be sorted out.

---

## The final test

When the flow is built and wired, the last step is one sitting on real
devices with the **release** build (Actions, then **android**, newest
green run, `loudentify-release-apk`). The checklist for that sitting is
in `docs/NEEDS_KOREY.md`.
