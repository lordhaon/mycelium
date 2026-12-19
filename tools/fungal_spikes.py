"""Turn a recording of fungal electrical activity into the spike file Mycelium's sound engine replays.

    python tools/fungal_spikes.py RECORDING.txt --species enoki [--out voices/enoki.json]

RECORDING is plain text with one row per sample and one column per electrode pair (commas, tabs or spaces).
A first column that only ever increases is read as time in seconds; otherwise samples are taken as one per
second, as in the Adamatzky recordings on Zenodo (doi 10.5281/zenodo.5790768). Lines that aren't numbers are
skipped. Values are read as millivolts.

Spikes are found with the method of Adamatzky 2022 (R. Soc. Open Sci. 9:211926, section 2): sample i is a spike
when |x_i| - |a_i| > delta, a_i being the mean of the samples within 2w either side, and spikes closer than d
samples to a stronger one are dropped. --species picks the paper's w, delta and d for that fungus; --w, --delta
and --d override them (useful for your own recordings, e.g. from an Arduino or a PlantWave).
"""

import argparse
from array import array
import json
import os
import re
import sys

# the paper's parameters per species, and the names Mycelium's sound engine uses
SPECIES = {
    "cordyceps": dict(w=200, delta=0.1, d=300, name="Cordyceps militaris", paper=881),
    "enoki": dict(w=200, delta=0.1, d=300, name="Flammulina velutipes", paper=958),
    "commune": dict(w=100, delta=0.005, d=100, name="Schizophyllum commune", paper=530),
    "ghost": dict(w=50, delta=0.003, d=100, name="Omphalotus nidiformis", paper=1117),
}
NUM = re.compile(r"^([-+]?(\d+[.,]?\d*|[.,]\d+)([eE][-+]?\d+)?|nan|NaN|NAN)$")


def read(path):
    """Columns as compact float arrays. A header line, if any, says how many columns are channels (extra
    unnamed columns are dropped). NaN samples repeat the last good value; a channel that is mostly NaN is
    left out."""
    names, cols, rows = None, None, 0
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            raw = line.rstrip("\r\n")
            parts = re.split(r"\t|,|;", raw) if ("\t" in raw or "," in raw or ";" in raw) else raw.split()
            parts = [q.strip() for q in parts]
            if names is None and cols is None and any(q and not NUM.match(q) for q in parts):
                names = [q for q in parts if q]
                continue
            vals = [q for q in parts if q]
            if not vals or not all(NUM.match(q) for q in vals):
                continue
            if cols is None:
                width = len(names) if names else len(vals)
                cols = [array("d") for _ in range(width)]
            if len(vals) < len(cols):
                continue
            for c, q in zip(cols, vals):
                c.append(float(q.replace(",", ".")))
            rows += 1
    if not rows:
        sys.exit("No numeric rows found in " + path)
    keep, labels = [], []
    for k, c in enumerate(cols):
        bad = sum(1 for v in c if v != v)
        if bad > len(c) / 2:
            print(f"column {k} is mostly NaN: left out", file=sys.stderr)
            continue
        last = 0.0
        for i, v in enumerate(c):
            if v != v:
                c[i] = last
            else:
                last = v
        keep.append(c)
        labels.append(names[k] if names and k < len(names) else f"channel {k}")
    first = keep[0]
    if len(keep) > 1 and all(first[i + 1] > first[i] for i in range(min(len(first) - 1, 5000))) and all(first[i + 1] > first[i] for i in range(len(first) - 1)):
        return first, keep[1:], labels[1:]
    return None, keep, labels


def candidates(x, w, delta, d=0):
    """Samples standing out by more than delta: [(index, excess, amplitude)], thinned as it goes to the
    strongest within d samples (d=0 keeps them all)."""
    n = len(x)
    cum = array("d", [0.0]) * (n + 1)
    acc = 0.0
    for i, v in enumerate(x):
        acc += v
        cum[i + 1] = acc
    out = []
    for i in range(n):
        lo = i - 2 * w if i > 2 * w else 0
        hi = i + 2 * w + 1 if i + 2 * w + 1 < n else n
        a = (cum[hi] - cum[lo]) / (hi - lo)
        e = abs(x[i]) - abs(a)
        if e > delta:
            if d and out and i - out[-1][0] <= d:
                if e > out[-1][1]:
                    out[-1] = (i, e, x[i] - a)
                continue
            out.append((i, e, x[i] - a))
    return out


def pick(cands, delta, d):
    """One pass: a spike within d samples of the last one replaces it only if it stands out more."""
    keep = []
    for i, e, amp in cands:
        if e <= delta:
            continue
        if keep and i - keep[-1][0] <= d:
            if e > keep[-1][1]:
                keep[-1] = (i, e, amp)
            continue
        keep.append((i, e, amp))
    return [(i, amp) for i, _, amp in keep]


def spikes(x, w, delta, d):
    """Spike peaks: |x_i| - |a_i| > delta, a_i the mean within 2w samples either side. Going through the
    recording once, a spike within d samples of the last one replaces it only if it stands out more."""
    n = len(x)
    cum = array("d", [0.0]) * (n + 1)
    acc = 0.0
    for i, v in enumerate(x):
        acc += v
        cum[i + 1] = acc
    keep = []  # [index, excess, amplitude]
    for i in range(n):
        lo = i - 2 * w if i > 2 * w else 0
        hi = i + 2 * w + 1 if i + 2 * w + 1 < n else n
        a = (cum[hi] - cum[lo]) / (hi - lo)
        e = abs(x[i]) - abs(a)
        if e <= delta:
            continue
        if keep and i - keep[-1][0] <= d:
            if e > keep[-1][1]:
                keep[-1] = [i, e, x[i] - a]
            continue
        keep.append([i, e, x[i] - a])
    return [(i, amp) for i, _, amp in keep]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("recording")
    ap.add_argument("--species", required=True, choices=sorted(SPECIES))
    ap.add_argument("--out")
    ap.add_argument("--w", type=int)
    ap.add_argument("--delta", type=float)
    ap.add_argument("--d", type=int)
    ap.add_argument("--target", type=int, help="raise the threshold until this many spikes are found in all")
    ap.add_argument("--match-paper", action="store_true", help="calibrate to the spike count the paper reports for the species")
    ap.add_argument("--rate", type=float, default=1.0, help="samples per second when the file has no time column (default 1)")
    ap.add_argument("--source", default="", help="where the recording came from, shown in the game's credits")
    ap.add_argument("--license", default="", help="the recording's license, e.g. CC BY 4.0")
    a = ap.parse_args()
    p = dict(SPECIES[a.species])
    for k in ("w", "delta", "d"):
        if getattr(a, k) is not None:
            p[k] = getattr(a, k)
    t, chans, labels = read(a.recording)
    rate = a.rate
    target = p.get("paper") if a.match_paper else a.target
    found_all = []
    if target:
        # raise the threshold until all channels together give the target count; spikes must also be at least a
        # quarter of the mean interval apart, so one long spike counts once
        n = len(chans[0])
        d = max(p["d"], int(n / (target / len(chans)) / 4))
        cands = [candidates(x, p["w"], p["delta"], max(1, d // 8)) for x in chans]
        lo, hi = p["delta"], max((e for c in cands for _, e, _ in c), default=p["delta"])
        for _ in range(30):
            mid = (lo * hi) ** 0.5 if lo > 0 else (lo + hi) / 2
            count = sum(len(pick(c, mid, d)) for c in cands)
            lo, hi = (mid, hi) if count > target else (lo, mid)
        found_all = [pick(c, hi, d) for c in cands]
        p["delta"], p["d"] = round(hi, 5), d
        print(f"calibrated to {target} spikes: delta {hi:.4f} mV, d {d} samples", file=sys.stderr)
    out = []
    for ch, x in enumerate(chans):
        found = found_all[ch] if target else spikes(x, p["w"], p["delta"], p["d"])
        out += [[round(t[i] if t else i / rate, 1), round(amp, 5), ch] for i, amp in found]
        amps = sorted(abs(v) for _, v in found)
        med = amps[len(amps) // 2] if amps else 0
        print(f"{labels[ch]}: {len(found)} spikes, median amplitude {med:.4f} mV", file=sys.stderr)
    out.sort()
    path = a.out or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "voices", a.species + ".json")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"species": p["name"], "source": a.source, "license": a.license, "params": {k: p[k] for k in ("w", "delta", "d")}, "calibrated": bool(target), "spikes": out}, f, separators=(",", ":"))
    # keep voices/index.json listing every species with a real recording
    idx = os.path.join(os.path.dirname(os.path.abspath(path)), "index.json")
    try:
        with open(idx, encoding="utf-8") as f:
            have = json.load(f).get("species", [])
    except (OSError, ValueError):
        have = []
    if a.species not in have:
        have.append(a.species)
    with open(idx, "w", encoding="utf-8") as f:
        json.dump({"species": sorted(have)}, f)
    print(f"{len(out)} spikes from {len(chans)} channels, {len(chans[0])} samples -> {path}", file=sys.stderr)


if __name__ == "__main__":
    main()
