"""Write game-manifest.json: every file the game needs, with its SHA-256. The Android app compares this with the
copy it has, downloads the files whose hash changed from GitHub, and switches to them the next time it starts.

    python tools/make_manifest.py      (from the repo root; the GitHub Action runs it on every push too)
"""
import hashlib, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = ["index.html", "game.js", "sound.js", "pixelfx", "voices"]
MIN_APP = 2  # the lowest app versionCode that can run these files

files = {}
for top in GAME:
    p = os.path.join(ROOT, top)
    paths = [p] if os.path.isfile(p) else [os.path.join(d, f) for d, _, fs in os.walk(p) for f in fs]
    for f in paths:
        rel = os.path.relpath(f, ROOT).replace(os.sep, "/")
        data = open(f, "rb").read()
        files[rel] = {"sha": hashlib.sha256(data).hexdigest(), "size": len(data)}
files = dict(sorted(files.items()))
version = hashlib.sha256("".join(f"{k}:{v['sha']}\n" for k, v in files.items()).encode()).hexdigest()[:12]
with open(os.path.join(ROOT, "game-manifest.json"), "w", encoding="utf-8", newline="\n") as out:
    json.dump({"version": version, "minApp": MIN_APP, "files": files}, out, indent=1)
    out.write("\n")
print(f"game-manifest.json: version {version}, {len(files)} files")
