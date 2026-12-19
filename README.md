# Mycelium

A pixel-art idle game about growing a glowing fungal network under a night forest floor. Absorb nutrients, grow
eight tiers of mycelium, catch truffles, fruit for spores, climb a 216-skill spore tree, adopt and level pets,
take on challenges, and fight pests and bosses in the wilds.

![Mycelium: the forest, the glowing network and the growth list](docs/screenshots/desktop-grow.png)

| | |
|---|---|
| ![Boss fight against the Giant slug](docs/screenshots/desktop-boss.png) | ![The 216-skill spore tree](docs/screenshots/desktop-tree.png) |
| **The wilds:** pests and bosses, with gear and trophies | **The spore tree:** 216 skills and keystones |
| ![Pets tab](docs/screenshots/desktop-pets.png) | |
| **Pets:** seven forest friends to adopt and level up | |

On phones the game switches to a drawer layout:

<p>
  <img src="docs/screenshots/phone-grow.png" width="280" alt="Mycelium on a phone">
  <img src="docs/screenshots/phone-pets.png" width="280" alt="The pets tab on a phone">
</p>

## Play

Serve this folder with any static web server and open `index.html`, for example `python -m http.server 8830`.

## Android app

`android/` is a small WebView app that plays the game offline. On each launch it checks this repository's
`game-manifest.json`, downloads any changed game files, verifies their SHA-256 hashes, saves your game and
switches to the new files straight away.

- Build: `cd android && sh build.sh` (needs the Android SDK and a JDK). It signs with `android/mycelium.keystore`,
  which is kept out of the repository.
- Ship a game update: commit and push the game files. The GitHub Action regenerates `game-manifest.json`, and
  the app picks it up. Changes to the Android code itself need a new APK.

## Credits

- Pixel effects: `pixelfx/`, MIT License; see `pixelfx/LICENSE.txt` and `pixelfx/NOTICE.txt`.
- Fungal voices: spike trains from Adamatzky, *Language of fungi derived from their electrical spiking activity*
  (2022), data at Zenodo doi 10.5281/zenodo.5790768, CC BY 4.0, converted with `tools/fungal_spikes.py`.
