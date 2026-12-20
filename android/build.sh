#!/bin/sh
# Builds the app. Run from this folder:  sh build.sh [all|github|play]   (default: all)
#   github -> Mycelium-github.apk  (sideload APK for GitHub Releases, signed with the GitHub key)
#   play   -> Mycelium-play.aab    (Google Play bundle, signed with your upload key if keystore.properties has one)
# Copies the game's files in as assets first. Needs Android Studio (its JDK and the Android SDK).
# Keys and AdMob IDs come from keystore.properties (see keystore.properties.example and PLAY_RELEASE.md).
set -e
WHAT="${1:-all}"
case "$WHAT" in all|github|play) ;; *) echo "usage: sh build.sh [all|github|play]"; exit 2 ;; esac
export JAVA_HOME="${JAVA_HOME_ANDROID:-/c/Program Files/Android/Android Studio/jbr}"
export ANDROID_HOME="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
# the game's files go in as assets: exactly the ones game-manifest.json lists, plus the manifest itself
python -I ../tools/make_manifest.py
rm -rf www-assets && mkdir -p www-assets/www
python -I -c "
import json, shutil, os
m = json.load(open('../game-manifest.json'))
for p in list(m['files']) + ['game-manifest.json']:
    d = os.path.join('www-assets/www', p); os.makedirs(os.path.dirname(d), exist_ok=True); shutil.copyfile(os.path.join('..', p), d)
"
TASKS=""
[ "$WHAT" = play ] || TASKS="$TASKS assembleGithubRelease"
[ "$WHAT" = github ] || TASKS="$TASKS bundlePlayRelease"
./gradlew -q $TASKS
if [ "$WHAT" != play ]; then
  APK=$(ls build/outputs/apk/github/release/*.apk | head -1)
  case "$APK" in *unsigned*) echo "WARNING: the GitHub APK is unsigned: set GITHUB_STORE_* in keystore.properties" ;; esac
  cp "$APK" Mycelium-github.apk && ls -la Mycelium-github.apk
fi
if [ "$WHAT" != github ]; then
  cp build/outputs/bundle/playRelease/*.aab Mycelium-play.aab && ls -la Mycelium-play.aab
  grep -q '^PLAY_STORE_FILE=..*' keystore.properties 2>/dev/null || [ -n "$PLAY_STORE_FILE" ] || echo "NOTE: Mycelium-play.aab is unsigned: add your upload key to keystore.properties before uploading to Play"
fi
