#!/bin/sh
# Builds Mycelium.apk: copies the game's files in as assets, then builds and signs with Gradle. Run from this folder.
# Needs Android Studio (its JDK and the Android SDK). The ad and Play Billing libraries come from Google's Maven.
set -e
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
# a local signing key, made once and kept here so updates install over the old app
[ -f mycelium.keystore ] || "$JAVA_HOME/bin/keytool" -genkeypair -keystore mycelium.keystore -storepass mycelium -keypass mycelium -alias mycelium -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Mycelium" >/dev/null 2>&1
./gradlew -q assembleRelease
cp build/outputs/apk/release/app-release.apk Mycelium.apk 2>/dev/null || cp build/outputs/apk/release/*-release.apk Mycelium.apk
ls -la Mycelium.apk
