# Mycelium

A pixel-art idle game about growing a glowing fungal network under a night forest floor. Absorb nutrients, grow
eight tiers of mycelium, catch truffles, fruit for spores, climb a 216-skill spore tree, adopt and level pets,
take on challenges, and fight pests and bosses in the wilds.

## Play

Serve this folder with any static web server and open `index.html`, for example `python -m http.server 8830`.

## Android app

`android/` is a small WebView app that plays the game offline. On each launch it checks this repository's
`game-manifest.json`, downloads any changed game files, verifies their SHA-256 hashes, and switches to them the
next time it starts, keeping your save.

- Build: `cd android && sh build.sh` (needs the Android SDK and a JDK). It signs with `android/mycelium.keystore`,
  which is kept out of the repository.
- Ship a game update: commit and push the game files. The GitHub Action regenerates `game-manifest.json`, and
  the app picks it up. Changes to the Android code itself need a new APK.

## Credits

- Pixel effects: `pixelfx/`, MIT License; see `pixelfx/LICENSE.txt` and `pixelfx/NOTICE.txt`.
- Fungal voices: spike trains from Adamatzky, *Language of fungi derived from their electrical spiking activity*
  (2022), data at Zenodo doi 10.5281/zenodo.5790768, CC BY 4.0, converted with `tools/fungal_spikes.py`.
