# Releasing Mycelium on Google Play

The app builds in two flavors from the same code:

| | `play` | `github` |
|---|---|---|
| Package | `com.midnightbitworks.mycelium` | `com.mycelium.game` |
| Output | `Mycelium-play.aab` (Android App Bundle) | `Mycelium-github.apk` |
| Updates the app itself | No: Google Play does that. No `REQUEST_INSTALL_PACKAGES`, no installer code. | Yes: the in-game Update button installs newer APKs from GitHub Releases. |
| Updates the game files (HTML/JS) | Yes, from this repo, hash-checked | Yes |
| Version | `0.2.0` (code 20) | `0.1.5` (code 9) |

Versions are set per flavor in `build.gradle` (`productFlavors`). Raise the play `versionCode` for every upload. Play refuses a code it has seen before.

The app's name under the icon is in `res/values/strings.xml` (`app_name`).

## 1. Make your upload key (once)

Play App Signing keeps the key that signs the app for players. You sign uploads with your own **upload key**. Make it with the JDK that ships with Android Studio, in this folder (`android/`):

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -keystore midnightbitworks-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

- It asks for a password (use a strong one and keep it in a password manager) and your name. "Midnight Bitworks" is fine for both name fields.
- Back up `midnightbitworks-upload.jks` and its password somewhere safe outside this folder. If you lose it, Google can reset the upload key, but that takes a support request.
- `*.jks` is git-ignored. Never commit it.

## 2. Fill in `keystore.properties`

Copy `keystore.properties.example` to `keystore.properties` in this folder (it's git-ignored) and fill it in:

```
PLAY_STORE_FILE=midnightbitworks-upload.jks
PLAY_STORE_PASSWORD=your password
PLAY_KEY_ALIAS=upload
PLAY_KEY_PASSWORD=your password
```

The `GITHUB_*` lines sign the sideload APK with the old `mycelium.keystore`. Keep that key too: a different key would stop GitHub updates from installing over existing apps.

Environment variables with the same names work instead of the file (handy on another PC).

## 3. Set the AdMob IDs

In the AdMob console, add the app (Android, package `com.midnightbitworks.mycelium`) and create a **rewarded** ad unit. Then add both to `keystore.properties`:

```
ADMOB_APP_ID=ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY
ADMOB_REWARDED_UNIT=ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ
```

- Debug builds always use Google's test ads.
- Only the **play release** build uses your IDs (they are registered to the Play package). The GitHub APK always shows test ads. If the IDs are missing, a play release build warns and falls back to test ads, which earn nothing. Don't upload to Play like that.
- Don't tap your own real ads. Test on debug builds, or add your phone as a test device in AdMob.

## 4. Build

From `android/` in Git Bash:

```sh
sh build.sh play     # Mycelium-play.aab
sh build.sh github   # Mycelium-github.apk
sh build.sh          # both
```

It needs Android Studio installed (its JDK and Android SDK). The first build downloads Gradle libraries. If the upload key isn't set, the AAB comes out unsigned and the script says so.

## 5. Play Console: what you do by hand

1. **Create the app** with package `com.midnightbitworks.mycelium`. The package is permanent once you upload.
2. **Play App Signing:** enroll when you first upload, and upload `Mycelium-play.aab` signed with your upload key.
3. **Store listing:** title **Mycelium: Idle** (the ": Idle" keeps it apart from the Mycelium crypto wallet in search), short and full description, 512×512 icon, 1024×500 feature graphic and phone screenshots (some are in `docs/screenshots`).
4. **Privacy policy URL** (required: the app has ads and purchases).
5. **Ads declaration:** the app contains ads (optional rewarded ads only).
6. **Data safety:**
   - AdMob collects device and advertising IDs, approximate location from IP, and app interactions, for ads and analytics.
   - Purchases go through Google Play Billing.
   - The app connects to GitHub (raw.githubusercontent.com and api.github.com) to download game-file updates.
   - Optional sign-in: if the player signs in (Settings → Account), their Google name, email and account ID, and the game save, are stored at midnightbitworks.com. Declare them as optional, used for account management and app functionality, deletable in the app.
   - Without sign-in, the game collects nothing. Saves stay on the device.
7. **Advertising ID:** declare that the app uses it (AdMob adds the `AD_ID` permission).
8. **Content rating questionnaire:** mild cartoon fighting with pests, no blood.
9. **Target audience: 13+.** Including under-13s brings in Google's Families ad rules.
10. **Payments profile** (bank and tax details), then the one-time in-app product **`supporter_pack`** with your price. Create the product after the first upload, since Play only allows it once a build with the billing library is uploaded.
11. **AdMob:** link the app once it's on Play, and host `app-ads.txt` at `midnightbitworks.com` (the website on your developer account).
12. **Google sign-in (Google Cloud, project `midnight-bitworks`):** add an Android OAuth client for `com.midnightbitworks.mycelium` with your **upload key's** SHA-1, and once Play App Signing is on, another with the **app signing key's** SHA-1 (Play Console → Test and release → App integrity). Without them, sign-in fails in the Play version. The GitHub version (`com.mycelium.game`) already has one. Get a key's SHA-1 with `keytool -list -v -keystore midnightbitworks-upload.jks`.
13. **Account deletion URL:** Play asks for a web link where people can delete their account: `https://midnightbitworks.com/delete-account`.
14. **Closed test:** 12+ testers opted in for 14 days in a row, then apply for production access.

## Notes

- **Moving a save between the two builds:** the Play and GitHub versions are different apps to Android (different packages), so they don't share saves. Players can move theirs with Settings → Export, then Import in the other app.
- **Target API:** the play flavor targets API 36 (Android 16), which Play requires for new apps.
- **Billing library:** the app uses Play Billing 8.
- **Game-file updates from GitHub:** these change only HTML and JavaScript run in the WebView, which Google Play's rules allow. Updates are pinned to this repo and SHA-256 checked. The rule bans downloading executable code (dex, jar, .so), which this doesn't do.
