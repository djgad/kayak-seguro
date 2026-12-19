#!/usr/bin/env python3
"""Genera app/assets/sounds/zarpe_music.wav: tonada marinera ORIGINAL (composición propia) en 6/8,
re dórico, con timbre tipo acordeón/concertina (dos lengüetas desafinadas = trémolo "musette"),
bajo "oom-pah" y bodhrán suave. Mono, 22050 Hz, 16 bit, ~24 s, pico ~ -6 dBFS.

Uso:  python3 tools/make_zarpe_music.py            (desde la carpeta kayak-seguro)
Requiere numpy.
"""
import os
import wave

import numpy as np

SR = 22050
BPM_DOTTED = 76                    # negra con punto por minuto
EIGHTH = 60.0 / BPM_DOTTED / 3.0   # duración de una corchea (s)
BAR = EIGHTH * 6
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'assets', 'sounds', 'zarpe_music.wav')

NOTE_IDX = {'C': 0, 'C#': 1, 'D': 2, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'Ab': 8, 'A': 9, 'Bb': 10, 'B': 11}


def freq(name):
    n, o = name[:-1], int(name[-1])
    midi = 12 * (o + 1) + NOTE_IDX[n]
    return 440.0 * 2 ** ((midi - 69) / 12.0)


# ---- Melodía (nota, corcheas). 14 compases de 6 corcheas. 'R' = silencio. ----
MELODY = [
    # A
    [('D5', 2), ('A4', 1), ('D5', 2), ('E5', 1)],
    [('F5', 2), ('E5', 1), ('D5', 1), ('C5', 1), ('A4', 1)],
    [('G4', 2), ('C5', 1), ('E5', 2), ('D5', 1)],
    [('C5', 1), ('A4', 1), ('G4', 1), ('A4', 3)],
    # A'
    [('D5', 2), ('A4', 1), ('D5', 2), ('E5', 1)],
    [('F5', 2), ('G5', 1), ('A5', 2), ('F5', 1)],
    [('G5', 1), ('F5', 1), ('E5', 1), ('D5', 1), ('B4', 1), ('G4', 1)],
    [('E5', 2), ('C5', 1), ('A4', 3)],
    # B
    [('A5', 2), ('A5', 1), ('G5', 1), ('F5', 1), ('G5', 1)],
    [('E5', 2), ('C5', 1), ('G4', 3)],
    [('F5', 2), ('F5', 1), ('E5', 1), ('D5', 1), ('E5', 1)],
    [('C5', 2), ('A4', 1), ('E5', 3)],
    # Final
    [('D5', 1), ('E5', 1), ('F5', 1), ('G5', 2), ('E5', 1)],
    [('D5', 6)],
]
# Acordes por compás: (raíz del bajo, quinta del bajo, notas del acorde)
CHORDS = {
    'Dm': ('D2', 'A2', ['D3', 'F3', 'A3']),
    'C': ('C2', 'G2', ['C3', 'E3', 'G3']),
    'Am': ('A1', 'E2', ['A2', 'C3', 'E3']),
    'F': ('F2', 'C3', ['F3', 'A3', 'C4']),
    'G': ('G2', 'D3', ['G3', 'B3', 'D4']),
}
PROG = ['Dm', 'Dm', 'C', 'Am', 'Dm', 'F', 'G', 'Am', 'F', 'C', 'Dm', 'Am', 'G', 'Dm']
TAIL = 1.6  # segundos extra para que suene el último acorde
TOTAL = len(MELODY) * BAR + TAIL
N = int(TOTAL * SR)
mix = np.zeros(N)


def env_adsr(n, a=0.02, d=0.08, s=0.8, r=0.08):
    t = np.arange(n) / SR
    dur = n / SR
    e = np.ones(n) * s
    e = np.where(t < a, t / a, e)
    dmask = (t >= a) & (t < a + d)
    e = np.where(dmask, 1 - (1 - s) * (t - a) / d, e)
    rmask = t > dur - r
    e = np.where(rmask, e * np.clip((dur - t) / r, 0, 1), e)
    return e


def reed(f, n, bright=1.0):
    """Lengüeta de acordeón: diente de sierra suave con armónicos decrecientes."""
    t = np.arange(n) / SR
    out = np.zeros(n)
    for h in range(1, 9):
        if f * h > SR / 2.2:
            break
        amp = (1.0 / h) ** (1.3 / bright) * (0.75 if h % 2 == 0 else 1.0)
        out += amp * np.sin(2 * np.pi * f * h * t + h * 0.3)
    return out


def accordion(f, dur, vol, bright=1.0, a=0.025, r=0.09):
    n = int(dur * SR)
    # dos lengüetas desafinadas ±4 cents -> trémolo suave "musette"
    det = 2 ** (4 / 1200)
    s = reed(f, n, bright) + 0.8 * reed(f * det, n, bright) + 0.35 * reed(f / det, n, bright)
    # leve "respiración" del fuelle
    t = np.arange(n) / SR
    s *= 1 + 0.04 * np.sin(2 * np.pi * 0.9 * t)
    return vol * s * env_adsr(n, a=a, d=0.1, s=0.85, r=r) / 2.2


def bass(f, dur, vol):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    e = np.exp(-t * 3.2) * np.clip(t / 0.008, 0, 1)
    e *= np.clip((dur - t) / 0.05, 0, 1)
    return vol * s * e


rng = np.random.default_rng(1806)


def bodhran(vol, low=True):
    dur = 0.35 if low else 0.12
    n = int(dur * SR)
    t = np.arange(n) / SR
    if low:
        fr = 55 + 70 * np.exp(-t * 30)
        phase = 2 * np.pi * np.cumsum(fr) / SR
        s = np.sin(phase) * np.exp(-t * 11)
        noise = rng.standard_normal(n) * np.exp(-t * 60) * 0.15
    else:
        fr = 110 + 60 * np.exp(-t * 50)
        phase = 2 * np.pi * np.cumsum(fr) / SR
        s = 0.5 * np.sin(phase) * np.exp(-t * 30)
        noise = rng.standard_normal(n) * np.exp(-t * 90) * 0.25
    # suavizar el ruido (pasa-bajos simple)
    noise = np.convolve(noise, np.ones(6) / 6, mode='same')
    return vol * (s + noise)


def add(sig, start):
    i = int(start * SR)
    j = min(N, i + len(sig))
    if j > i:
        mix[i:j] += sig[: j - i]


last = len(MELODY) - 1
for b, bar in enumerate(MELODY):
    t0 = b * BAR
    # melodía (acordeón, mano derecha)
    pos = 0
    for k, (note, ln) in enumerate(bar):
        dur = ln * EIGHTH
        if b == last:
            dur += TAIL - 0.1
        if note != 'R':
            accent = 1.0 if pos in (0, 3) else 0.82
            # pequeña ornamentación: nota de gracia antes de las notas largas (no en el final)
            if ln >= 2 and b != last and k > 0:
                g = freq(note) * 2 ** (2 / 12)
                add(accordion(g, 0.045, 0.30 * accent, a=0.006, r=0.02), t0 + pos * EIGHTH)
                add(accordion(freq(note), dur * 0.95 - 0.04, 0.55 * accent), t0 + pos * EIGHTH + 0.04)
            else:
                add(accordion(freq(note), dur * 0.95, 0.55 * accent, r=0.5 if b == last else 0.09), t0 + pos * EIGHTH)
        pos += ln

    root, fifth, tri = CHORDS[PROG[b]]
    if b == last:
        add(bass(freq(root), BAR + TAIL, 0.55), t0)
        for cn in tri:
            add(accordion(freq(cn), BAR + TAIL - 0.2, 0.16, bright=0.7, a=0.08, r=1.2), t0)
        add(bodhran(0.6), t0)
        continue
    # bajo oom-pah: raíz en 1, quinta en 4
    add(bass(freq(root), 2 * EIGHTH, 0.5), t0)
    add(bass(freq(fifth), 2 * EIGHTH, 0.42), t0 + 3 * EIGHTH)
    # acordes cortos de la mano izquierda en corcheas 2-3 y 5-6
    for e8 in (1, 2, 4, 5):
        for cn in tri:
            add(accordion(freq(cn), EIGHTH * 0.6, 0.075, bright=0.7, a=0.01, r=0.04), t0 + e8 * EIGHTH)
    # bodhrán suave: golpes graves en 1 y 4, toques en el resto
    add(bodhran(0.5), t0)
    add(bodhran(0.38), t0 + 3 * EIGHTH)
    for e8 in (1, 2, 4, 5):
        add(bodhran(0.12 if e8 in (2, 5) else 0.08, low=False), t0 + e8 * EIGHTH)

# fundido de entrada y de salida
fi = int(0.5 * SR)
mix[:fi] *= np.linspace(0, 1, fi) ** 2
fo = int(1.2 * SR)
mix[-fo:] *= np.linspace(1, 0, fo) ** 1.5

peak = np.max(np.abs(mix))
target = 10 ** (-6 / 20)  # -6 dBFS
mix = mix / peak * target
pcm = np.clip(np.round(mix * 32767), -32768, 32767).astype('<i2')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with wave.open(OUT, 'wb') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'{OUT}: {len(pcm) / SR:.1f} s, {os.path.getsize(OUT) / 1024:.0f} KB, pico {20 * np.log10(np.max(np.abs(pcm)) / 32767):.1f} dBFS')
