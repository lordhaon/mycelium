import struct, zlib, sys
# a 16x16 pixel toadstool, scaled up to 192x192
G = ["................",
     ".....RRRRRR.....",
     "...RRRWRRRRRR...",
     "..RRWWRRRRWWRR..",
     ".RRRWWRRRRWWRRR.",
     ".RRRRRRRRRRRRRR.",
     "RRRWWRRRRRRRWRRR",
     "RRRWWRRRRRRRRRRR",
     ".DDDDDDDDDDDDDD.",
     ".....CCCCCC.....",
     ".....CKCCKC.....",
     ".....CCPPCC.....",
     ".....CCCCCC.....",
     "...gggCCCCggg...",
     "..gGGgggggGGgg..",
     "................"]
P = {".": (13, 21, 17), "R": (236, 106, 63), "W": (255, 244, 228), "D": (138, 36, 24), "C": (255, 236, 210), "K": (26, 15, 18), "P": (255, 143, 163), "g": (116, 180, 28), "G": (200, 242, 122)}
S = 12
rows = b""
for y in range(16 * S):
    rows += b"\0" + b"".join(bytes(P[G[y // S][x // S]]) for x in range(16 * S))
def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16 * S, 16 * S, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")
open(sys.argv[1], "wb").write(png)
