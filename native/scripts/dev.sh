#!/usr/bin/env bash
# native/scripts/dev.sh — one command to run the app from this Mac.
#
#   cd native && npm run dev
#
# ── WHAT IT DOES ──────────────────────────────────────────────
# 1. Writes native/.env if it is missing, with the three STAGING values
#    the app needs. None is a secret: the key is the staging project's
#    publishable key, the one meant to live in client apps, and the same
#    three lines are already in native/eas.json.
# 2. Installs dependencies when package-lock.json has changed since the
#    last install, and only then.
# 3. Starts the dev server the development build loads its JavaScript
#    from (.github/workflows/android-dev.yml builds that app).
# 4. While the server runs, pulls this branch every 15 seconds.
#
# ── WHY IT PULLS ──────────────────────────────────────────────
# Korey, 30 Nov: build the whole flow and test it on the computer, then
# install on the phone once at the end. The changes are made in a cloud
# session and pushed; without step 4 every one of them would need a
# `git pull` typed by hand before it could be seen. With it, a push
# shows up on the emulator about fifteen seconds later and nobody types
# anything.
#
# Fast-forward only, so it can never rewrite or merge anything: if this
# checkout has local changes that conflict, the pull is skipped and says
# so once, and the server keeps running on what is here.
set -euo pipefail
cd "$(dirname "$0")/.."

PULL_EVERY="${DEV_PULL_SECONDS:-15}"

# ── 1. the staging values ─────────────────────────────────────
if [ ! -f .env ]; then
  cat > .env <<'EOF'
EXPO_PUBLIC_SUPABASE_URL=https://htepkxumrwtpbkahdric.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ocRnAxMgflUq-u4DtmRFSQ_2xQOtLec
EXPO_PUBLIC_API_BASE=https://loud-app-git-staging-korey-alashe.vercel.app
EOF
  echo "▶ wrote native/.env (staging)"
fi

# ── 2. dependencies, only when the lockfile moved ─────────────
lock_hash() { shasum -a 256 package-lock.json 2>/dev/null | cut -d' ' -f1 || sha256sum package-lock.json | cut -d' ' -f1; }
STAMP=node_modules/.loud-lock-hash
install_if_needed() {
  local now; now="$(lock_hash)"
  if [ ! -d node_modules ] || [ "$(cat "$STAMP" 2>/dev/null || true)" != "$now" ]; then
    echo "▶ installing dependencies (package-lock.json changed)"
    npm install --no-audit --no-fund
    # The web app's lib/ is imported through a Metro alias, so its
    # dependencies have to be present too.
    (cd .. && npm install --no-audit --no-fund)
    echo "$now" > "$STAMP"
  fi
}
install_if_needed

# ── 4. keep up with the branch while the server runs ──────────
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
(
  warned=""
  while sleep "$PULL_EVERY"; do
    before="$(git rev-parse HEAD)"
    if git pull --ff-only --quiet origin "$BRANCH" 2>/dev/null; then
      after="$(git rev-parse HEAD)"
      if [ "$before" != "$after" ]; then
        echo ""
        echo "▶ pulled $(git log --oneline -1)"
        if ! git diff --quiet "$before" "$after" -- package-lock.json ../package-lock.json; then
          echo "▶ dependencies changed: stop this (Ctrl+C) and run 'npm run dev' again"
        fi
        # Only the phone-side code: the Kotlin and Swift under each
        # module, and the app's own config. modules/ also holds the
        # JavaScript wrapper, which reloads like any other screen code;
        # counting it sent Korey to download an app he did not need.
        if ! git diff --quiet "$before" "$after" -- 'modules/*/android' 'modules/*/ios' 'modules/*/expo-module.config.json' app.json; then
          echo "▶ NATIVE code changed: this needs a new development build before it shows up"
        fi
      fi
      warned=""
    elif [ -z "$warned" ]; then
      echo ""
      echo "▶ could not pull '$BRANCH' cleanly; carrying on with what is here"
      warned=1
    fi
  done
) &
PULLER=$!
trap 'kill $PULLER 2>/dev/null || true' EXIT

echo "▶ branch '$BRANCH' · pulling every ${PULL_EVERY}s · press 'a' for the Android emulator"

# ── 3. the dev server ─────────────────────────────────────────
npx expo start --dev-client "$@"
