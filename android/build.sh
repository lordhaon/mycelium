#!/bin/sh
# Builds Mycelium.apk from the game in the folder above, with the Android SDK's own tools (no Gradle). Run from this folder.
set -e
SDK="$LOCALAPPDATA/Android/Sdk"; BT="$SDK/build-tools/36.0.0"; JAR="$SDK/platforms/android-35/android.jar"
rm -rf build && mkdir -p build/res build/classes build/dex build/apk/assets/www
# the game's files go in as assets: exactly the ones game-manifest.json lists, plus the manifest itself
python -I ../tools/make_manifest.py
python -I -c "
import json, shutil, os
m = json.load(open('../game-manifest.json'))
for p in list(m['files']) + ['game-manifest.json']:
    d = os.path.join('build/apk/assets/www', p); os.makedirs(os.path.dirname(d), exist_ok=True); shutil.copyfile(os.path.join('..', p), d)
"
"$BT/aapt2.exe" compile --dir res -o build/res/res.zip
"$BT/aapt2.exe" link -o build/base.apk -I "$JAR" --manifest AndroidManifest.xml build/res/res.zip -A build/apk/assets --auto-add-overlay
javac --release 11 -nowarn -classpath "$JAR" -d build/classes src/com/mycelium/game/*.java 2>&1 | grep -v "^warning\|^Note\|^1 warning" || true
jar cf build/classes.jar -C build/classes .
cmd //c "$(cygpath -w "$BT/d8.bat")" --release --min-api 24 --lib "$(cygpath -w "$JAR")" --output build/dex build/classes.jar
cp build/base.apk build/unsigned.apk
python -I -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED).write(sys.argv[2],'classes.dex')" build/unsigned.apk build/dex/classes.dex
"$BT/zipalign.exe" -f -p 4 build/unsigned.apk build/aligned.apk
# a local signing key, made once and kept here so updates install over the old app
[ -f mycelium.keystore ] || keytool -genkeypair -keystore mycelium.keystore -storepass mycelium -keypass mycelium -alias mycelium -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Mycelium" >/dev/null 2>&1
cmd //c "$(cygpath -w "$BT/apksigner.bat")" sign --ks mycelium.keystore --ks-pass pass:mycelium --out Mycelium.apk build/aligned.apk
ls -la Mycelium.apk
