# Genera assets/sounds/zarpe_bell.wav: campana de a bordo (doble golpe, ~1 s), sintetizada (original).
import math, struct, wave, os
SR = 22050
DUR = 1.0
f0 = 660.0
# parciales inarmónicos típicos de campana (relación, amplitud, decaimiento en s)
PARTIALS = [(0.5, 0.35, 0.9), (1.0, 1.0, 0.7), (1.19, 0.55, 0.5), (1.5, 0.45, 0.45), (2.0, 0.35, 0.35), (2.51, 0.25, 0.25), (3.0, 0.15, 0.18)]
STRIKES = [0.0, 0.32]
n = int(SR * DUR)
out = [0.0] * n
for st in STRIKES:
    s0 = int(st * SR)
    for i in range(s0, n):
        t = (i - s0) / SR
        att = min(1.0, t / 0.002)
        v = 0.0
        for r, a, d in PARTIALS:
            v += a * math.exp(-t / d) * math.sin(2 * math.pi * f0 * r * t + r)
        out[i] += att * v * (0.85 if st else 1.0)
# fundido final de 120 ms
for i in range(n):
    t = i / SR
    if t > DUR - 0.12:
        out[i] *= max(0.0, (DUR - t) / 0.12)
peak = max(abs(x) for x in out) or 1.0
gain = (10 ** (-4 / 20)) / peak
here = os.path.dirname(os.path.abspath(__file__))
dest = os.path.join(here, '..', 'app', 'assets', 'sounds', 'zarpe_bell.wav')
with wave.open(dest, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x * gain)) * 32767)) for x in out))
print(dest, os.path.getsize(dest))
