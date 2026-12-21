#!/usr/bin/env python3
"""Ilustración original de Kayak Seguro: kayak de pesca con pescador al atardecer.

Todo se dibuja con PIL + numpy (formas vectoriales en capas, sin fotos ni recursos externos).
Genera:
  app/assets/images/login-bg.jpg        1080x2400 (vertical)
  app/assets/images/login-bg-land.jpg   2400x1080 (horizontal)
  app/assets/icon.png                   1024x1024
  app/assets/android-icon-foreground.png 1024x1024 (transparente, dentro del 66 % seguro)
  app/assets/android-icon-background.png 1024x1024 (degradado atardecer)
  app/assets/android-icon-monochrome.png 1024x1024 (silueta blanca)
  app/assets/splash-icon.png            1024x1024 (transparente)
  app/assets/favicon.png                48x48
Uso: python3 tools/make_art.py
"""
import math
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'app', 'assets')
IMAGES = os.path.join(ASSETS, 'images')

SS = 2  # supermuestreo para bordes suaves

SKY = [  # (posición 0=arriba .. 1=horizonte, color)
    (0.00, (8, 14, 40)),
    (0.30, (34, 26, 78)),
    (0.55, (112, 44, 112)),
    (0.75, (205, 72, 104)),
    (0.89, (255, 128, 72)),
    (1.00, (255, 196, 120)),
]
SEA = [  # 0 = horizonte .. 1 = abajo
    (0.00, (236, 132, 96)),
    (0.10, (176, 76, 100)),
    (0.35, (78, 38, 88)),
    (0.70, (24, 22, 58)),
    (1.00, (8, 10, 30)),
]
SILHOUETTE = (14, 10, 30)


def ramp(stops, n):
    xs = np.linspace(0, 1, n)
    out = np.zeros((n, 3))
    ps = [s[0] for s in stops]
    for c in range(3):
        out[:, c] = np.interp(xs, ps, [s[1][c] for s in stops])
    return out


def bezier(pts, n=40):
    """Curva de Bézier (cualquier grado) muestreada."""
    pts = np.array(pts, dtype=float)
    out = []
    for t in np.linspace(0, 1, n):
        p = pts.copy()
        while len(p) > 1:
            p = (1 - t) * p[:-1] + t * p[1:]
        out.append(tuple(p[0]))
    return out


def hills(w, x0, x1, base, amp, seed, freq=1.0):
    rng = np.random.default_rng(seed)
    xs = np.linspace(x0, x1, 400)
    ph = rng.uniform(0, 6.28, 4)
    y = np.zeros_like(xs)
    for k, (f, a) in enumerate([(1.0, 1.0), (2.3, 0.45), (5.1, 0.18), (11.7, 0.06)]):
        y += a * np.sin(xs / w * f * freq * 6.28 + ph[k])
    y = (y - y.min()) / (np.ptp(y) + 1e-9)
    return xs, base - y * amp


def taper_mask(xs, x0, x1, edge):
    """0 en los extremos, 1 al centro: para que el cerro baje hasta el mar."""
    a = np.clip((xs - x0) / edge, 0, 1)
    b = np.clip((x1 - xs) / edge, 0, 1)
    return np.minimum(a, b) ** 0.7


# ---------------------------------------------------------------- kayak + pescador

def kayak_layers(cx, cy, L, facing=1, rods=True, thick=1.0):
    """Devuelve (lista de polígonos, lista de líneas (pts, ancho), lista de elipses) en px.
    Coordenadas locales: largo 100, línea de flotación y=0, proa hacia +x (o -x si facing=-1)."""
    s = L / 100.0

    def P(x, y):
        return (cx + facing * x * s, cy + y * s)

    polys, lines = [], []
    # casco: cubierta y fondo
    deck = bezier([(51, -9.5), (44, -5.2), (20, -4.6), (-30, -4.6), (-46, -5.0), (-50.5, -6.8)], 50)
    bottom = bezier([(-50.5, -6.8), (-49, 0.2), (-20, 1.8), (25, 1.8), (44, 0.0), (51, -9.5)], 50)
    polys.append([P(*p) for p in deck + bottom])
    # borda elevada en proa (más volumen al casco)
    polys.append([P(*p) for p in bezier([(51, -9.5), (40, -7.4), (26, -6.2)], 20) + bezier([(26, -4.4), (40, -4.6), (51, -9.5)], 20)])
    # caja de pesca (crate) en la popa
    polys.append([P(-27, -4.6), P(-27.5, -11.5), P(-39.5, -11.5), P(-40, -4.6)])
    # asiento con respaldo
    polys.append([P(-4, -4.6), P(-13.5, -4.6), P(-14.5, -15.5), P(-11.5, -16.2), P(-9.5, -6.5), P(-4, -6.5)])
    # piernas (rodillas flexionadas)
    lw = 3.9 * s * thick
    lines.append(([P(-6, -7), P(6, -13.2), P(17, -6.4)], lw))
    lines.append(([P(17, -6.4), P(21.5, -6.2)], lw * 0.8))
    # torso con chaleco
    polys.append([P(*p) for p in bezier([(-10.5, -6), (-12.5, -14), (-9.5, -22.8), (-3.5, -24.2)], 20)
                  + bezier([(-3.5, -24.2), (1.8, -22), (1.5, -13), (-1.5, -6)], 20)])
    # cuello + cabeza + jockey con visera hacia proa
    polys.append([P(-4.6, -23), P(-2.0, -23), P(-1.9, -25.4), P(-4.5, -25.4)])
    head = [P(-2.9 + 3.15 * math.cos(a), -27.9 + 3.3 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 40)]
    polys.append(head)
    # jockey: casquete + visera hacia proa
    cap = [P(-2.9 + 3.5 * math.cos(a), -28.6 + 3.2 * math.sin(a)) for a in np.linspace(math.pi, 2 * math.pi, 24)]
    polys.append(cap + [P(4.9, -28.7), P(4.6, -27.9), P(-6.4, -28.2)])
    # remo: pala alta atrás, pala baja adelante tocando el agua
    A, B = (-13.5, -45.5), (31.0, 0.5)
    lines.append(([P(*A), P(*B)], 0.95 * s * thick))
    for (ex, ey), sgn in ((A, -1), (B, 1)):
        ang = math.atan2(B[1] - A[1], B[0] - A[0])
        blade = []
        for t in np.linspace(0, 2 * math.pi, 30):
            u, v = 4.2 * math.cos(t), 1.45 * math.sin(t) * (1.0 + 0.25 * math.cos(t) * sgn)
            u += sgn * 3.2
            blade.append(P(ex + u * math.cos(ang) - v * math.sin(ang), ey + u * math.sin(ang) + v * math.cos(ang)))
        polys.append(blade)

    def on_shaft(t):
        return (A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t)

    h1, h2 = on_shaft(0.33), on_shaft(0.58)
    aw = 2.15 * s * thick
    lines.append(([P(-4.5, -21.5), P(-1.0, -16.5), P(*h1)], aw))
    lines.append(([P(-1.5, -20.5), P(6.0, -15.0), P(*h2)], aw))
    polys.append([P(h1[0] + 1.4 * math.cos(a), h1[1] + 1.4 * math.sin(a)) for a in np.linspace(0, 6.28, 16)])
    polys.append([P(h2[0] + 1.4 * math.cos(a), h2[1] + 1.4 * math.sin(a)) for a in np.linspace(0, 6.28, 16)])

    tips = []
    if rods:
        # dos cañas en los portacañas de la caja, inclinadas hacia popa, con su carrete
        for base, mid, tip, reel in (
            ((-29.5, -6), (-38, -30), (-49, -55), (-31.0, -13.0)),
            ((-36.5, -6), (-48, -26), (-63, -41), (-38.6, -12.0)),
        ):
            pts = bezier([base, mid, tip], 30)
            n = len(pts)
            for i in range(n - 1):
                wdt = (0.95 - 0.6 * i / n) * s * thick
                lines.append(([P(*pts[i]), P(*pts[i + 1])], max(wdt, 1.0)))
            polys.append([P(reel[0] + 1.9 * math.cos(a), reel[1] + 1.6 * math.sin(a)) for a in np.linspace(0, 6.28, 18)])
            tips.append(P(*tip))
    return polys, lines, tips


def draw_shapes(draw, polys, lines, fill):
    for p in polys:
        draw.polygon(p, fill=fill)
    for pts, w in lines:
        draw.line(pts, fill=fill, width=max(1, int(round(w))), joint='curve')
        r = w / 2
        for x, y in (pts[0], pts[-1]):
            draw.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def fishing_lines(draw, tips, water_y, s, color, width):
    """Sedales finos que caen desde las puntas hasta el agua (catenaria simple)."""
    out = []
    for i, (tx, ty) in enumerate(tips):
        ex = tx - (14 + 9 * i) * s
        ey = water_y + 0.5 * s
        pts = bezier([(tx, ty), (tx - 4 * s, ty + (ey - ty) * 0.75), (ex, ey)], 40)
        draw.line(pts, fill=color, width=width)
        out.append((ex, ey))
    return out


# ---------------------------------------------------------------- escena completa

def scene(W, H, horizon, sun_xy, sun_r, kayak_xy, kayak_len, hill_cfg, stars=True, birds=True, seed=3):
    w, h = W * SS, H * SS
    hy = int(horizon * h)
    img = np.zeros((h, w, 3))
    # cielo
    sky = ramp(SKY, hy)
    img[:hy] = sky[:, None, :]
    # mar
    sea = ramp(SEA, h - hy)
    img[hy:] = sea[:, None, :]
    sx, sy = sun_xy[0] * w, sun_xy[1] * h
    R = sun_r * w
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # resplandor del sol (sobre cielo y, atenuado, sobre el mar)
    d = np.sqrt((xx - sx) ** 2 + ((yy - sy) * 1.15) ** 2)
    glow = np.exp(-(d / (R * 4.2)) ** 1.6) * 0.75 + np.exp(-(d / (R * 1.7)) ** 2) * 0.55
    glow[hy:] *= 0.55
    gcol = np.array([255, 196, 120])
    img = img + (gcol - img) * np.clip(glow, 0, 1)[..., None] * 0.9
    # estrellas arriba
    if stars:
        rng = np.random.default_rng(seed)
        n = int(w * hy / 9000)
        ys = (rng.random(n) ** 2.2) * hy * 0.42
        xs = rng.random(n) * w
        br = rng.uniform(0.25, 0.9, n) * (1 - ys / (hy * 0.42))
        for x, y, b in zip(xs, ys, br):
            xi, yi = int(x), int(y)
            img[yi:yi + SS, xi:xi + SS] = img[yi:yi + SS, xi:xi + SS] * (1 - b) + 255 * b
    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), 'RGB')
    draw = ImageDraw.Draw(base)

    # disco del sol: mitad hundida en el horizonte si está bajo
    sun = Image.new('L', (w, h), 0)
    ImageDraw.Draw(sun).ellipse([sx - R, sy - R, sx + R, sy + R], fill=255)
    sun_np = np.array(sun, dtype=np.float32) / 255
    sun_np[hy:] = 0
    grad = np.clip((yy - (sy - R)) / (2 * R), 0, 1)
    sun_col = np.stack([255 + 0 * grad, 236 - 60 * grad, 170 - 90 * grad], -1)
    arr = np.array(base, dtype=np.float32)
    arr = arr * (1 - sun_np[..., None]) + sun_col * sun_np[..., None]
    base = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB')
    draw = ImageDraw.Draw(base)

    # cerros costeros en capas (más lejos = más neblina rosada)
    for (x0, x1, top, amp, col, sd, fr) in hill_cfg:
        xs, ys = hills(w, x0 * w, x1 * w, hy, amp * h, sd, fr)
        tm = taper_mask(xs, x0 * w, x1 * w, 0.12 * w)
        ys = hy - (hy - ys) * tm - top * h * tm
        pts = [(x0 * w, hy)] + list(zip(xs, ys)) + [(x1 * w, hy)]
        draw.polygon(pts, fill=col)

    # reflejo del sol en el agua: trazos horizontales que se ensanchan hacia abajo
    rng = np.random.default_rng(seed + 7)
    refl = Image.new('L', (w, h), 0)
    rd = ImageDraw.Draw(refl)
    y = hy + 2 * SS
    while y < h:
        t = (y - hy) / (h - hy)
        spread = R * (0.9 + 3.2 * t)
        for _ in range(int(3 + 4 * (1 - t))):
            cxs = sx + rng.normal(0, spread * 0.45)
            ln = rng.uniform(0.25, 1.0) * spread * (1.2 - 0.6 * abs(cxs - sx) / (spread + 1))
            th = max(SS, int((1.2 + 5 * t) * SS * rng.uniform(0.6, 1.2)))
            a = int(255 * (1 - t) ** 1.4 * rng.uniform(0.45, 1.0) * max(0, 1 - abs(cxs - sx) / (spread * 1.3)))
            rd.rounded_rectangle([cxs - ln / 2, y, cxs + ln / 2, y + th], radius=th / 2, fill=a)
        y += int((5 + 26 * t ** 1.3) * SS)
    refl = refl.filter(ImageFilter.GaussianBlur(0.8 * SS))
    gold = Image.new('RGB', (w, h), (255, 214, 150))
    base = Image.composite(gold, base, refl)

    # brillos sueltos del oleaje en todo el mar
    sh = Image.new('L', (w, h), 0)
    sd_ = ImageDraw.Draw(sh)
    for _ in range(int(w / 6)):
        yv = hy + (rng.random() ** 1.6) * (h - hy)
        t = (yv - hy) / (h - hy)
        xv = rng.random() * w
        ln = (6 + 50 * t) * SS * rng.uniform(0.5, 1.2)
        sd_.line([(xv - ln / 2, yv), (xv + ln / 2, yv)], fill=int(70 * (1 - t) + 25), width=SS)
    sh = sh.filter(ImageFilter.GaussianBlur(0.6 * SS))
    base = Image.composite(Image.new('RGB', (w, h), (255, 170, 140)), base, sh)

    # aves lejanas
    draw = ImageDraw.Draw(base)
    if birds:
        for bx, by, bs in ((0.30, 0.55, 1.0), (0.355, 0.50, 0.75), (0.40, 0.57, 0.6)):
            X, Y, S = bx * w, by * hy, bs * 0.012 * max(w, h) * 0.6
            draw.line(bezier([(X - S, Y - S * 0.2), (X - S * 0.5, Y - S * 0.6), (X, Y)], 12), fill=(40, 20, 50), width=max(2, int(S * 0.14)))
            draw.line(bezier([(X, Y), (X + S * 0.5, Y - S * 0.6), (X + S, Y - S * 0.2)], 12), fill=(40, 20, 50), width=max(2, int(S * 0.14)))

    # ---- kayak
    kx, ky = kayak_xy[0] * w, kayak_xy[1] * h
    L = kayak_len * w
    polys, lines, tips = kayak_layers(kx, ky, L)
    mask = Image.new('L', (w, h), 0)
    md = ImageDraw.Draw(mask)
    draw_shapes(md, polys, lines, 255)
    s = L / 100
    line_mask = Image.new('L', (w, h), 0)
    ends = fishing_lines(ImageDraw.Draw(line_mask), tips, ky, s, 200, max(1, int(0.22 * s)))

    # reflejo del kayak: volteado, ondulado y difuso
    m_np = np.array(mask, dtype=np.float32) / 255
    wl = int(ky + 2.0 * s)
    refl_k = np.zeros_like(m_np)
    span = min(h - wl, wl)
    flip = m_np[wl - span:wl][::-1]
    rows = np.arange(span)
    shift = (np.sin(rows / (1.3 * s) * 2.2) * 0.9 * s * (rows / max(span, 1) * 3 + 0.3)).astype(int)
    for i in range(0, span):
        refl_k[wl + i] = np.roll(flip[i], shift[i]) * max(0, 1 - i / (40 * s)) * (0.78 if (i // max(1, int(0.9 * s))) % 2 == 0 else 0.55)
    refl_img = Image.fromarray((refl_k * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5 * s))
    base = Image.composite(Image.new('RGB', (w, h), (26, 14, 40)), base, refl_img)

    # sombra de contacto: el casco se hunde en el agua
    cs = Image.new('L', (w, h), 0)
    ImageDraw.Draw(cs).ellipse([kx - 50 * s, ky - 1.2 * s, kx + 50 * s, ky + 4.2 * s], fill=170)
    cs = cs.filter(ImageFilter.GaussianBlur(1.6 * s))
    base = Image.composite(Image.new('RGB', (w, h), (22, 12, 36)), base, cs)
    # estela/ondas alrededor del casco
    draw = ImageDraw.Draw(base)
    for i, (dx, dy, ln) in enumerate([(-6, 2.6, 58), (12, 4.0, 44), (-20, 5.6, 34), (30, 1.8, 24), (-42, 3.4, 20)]):
        y0 = ky + dy * s
        x0 = kx + dx * s
        draw.line([(x0 - ln * s / 2, y0), (x0 + ln * s / 2, y0)], fill=(214, 124, 122), width=max(SS, int(0.32 * s)))

    # silueta + luz de borde del lado del sol
    sil = Image.new('RGB', (w, h), SILHOUETTE)
    base = Image.composite(sil, base, mask)
    dx = -1 if sun_xy[0] * w < kx else 1
    off = max(2, int(0.32 * s))
    shifted = ImageChops.offset(mask, -dx * off, off)
    rim = ImageChops.subtract(mask, shifted).filter(ImageFilter.GaussianBlur(0.12 * s))
    rim = ImageChops.multiply(rim, mask).point(lambda v: int(v * 0.9))
    base = Image.composite(Image.new('RGB', (w, h), (255, 150, 80)), base, rim)
    # parte sumergida del casco: se mezcla con el color del agua bajo la línea de flotación
    sub = np.array(mask, dtype=np.float32) / 255
    wly = int(ky + 0.3 * s)
    sub[:wly] = 0
    fade = np.clip((yy - wly) / (2.2 * s), 0, 1)
    sub = sub * (0.25 + 0.45 * fade)
    arr = np.array(base, dtype=np.float32)
    seac = np.array(SEA[1][1], dtype=np.float32) * 0.75
    arr = arr * (1 - sub[..., None]) + seac * sub[..., None]
    base = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(base)
    draw.line([(kx - 40 * s, wly), (kx + 42 * s, wly)], fill=(240, 160, 140), width=max(SS, int(0.25 * s)))
    # sedales (claros, finos, con brillo del sol)
    base = Image.composite(Image.new('RGB', (w, h), (255, 222, 180)), base, line_mask)
    draw = ImageDraw.Draw(base)
    for ex, ey in ends:
        draw.ellipse([ex - 1.6 * s, ey - 0.35 * s, ex + 1.6 * s, ey + 0.35 * s], outline=(255, 190, 150), width=max(1, SS))

    # viñeta suave
    v = np.array(base, dtype=np.float32)
    ny = (yy / h - 0.5) * 2
    nx = (xx / w - 0.5) * 2
    vig = 1 - 0.28 * np.clip((nx ** 2 * 0.6 + ny ** 2 * 0.8) - 0.3, 0, 1)
    v *= vig[..., None]
    base = Image.fromarray(np.clip(v, 0, 255).astype(np.uint8))
    return base.resize((W, H), Image.LANCZOS)


HILLS_PORTRAIT = [  # x0, x1, alto extra, amplitud, color, semilla, frecuencia
    (-0.10, 0.55, 0.034, 0.042, (150, 62, 110), 11, 0.9),
    (0.48, 1.15, 0.026, 0.038, (160, 70, 112), 12, 1.1),
    (-0.15, 0.38, 0.020, 0.034, (98, 38, 92), 13, 1.2),
    (0.70, 1.20, 0.016, 0.030, (90, 34, 86), 14, 1.4),
    (-0.20, 0.22, 0.012, 0.026, (52, 24, 66), 15, 1.6),
]
HILLS_LAND = [
    (-0.05, 0.42, 0.10, 0.10, (150, 62, 110), 21, 1.0),
    (0.58, 1.10, 0.08, 0.09, (160, 70, 112), 22, 1.2),
    (-0.10, 0.30, 0.07, 0.08, (98, 38, 92), 23, 1.3),
    (0.78, 1.15, 0.06, 0.07, (90, 34, 86), 24, 1.5),
    (-0.10, 0.16, 0.05, 0.06, (52, 24, 66), 25, 1.7),
]


def login_backgrounds():
    os.makedirs(IMAGES, exist_ok=True)
    p = scene(1080, 2400, horizon=0.235, sun_xy=(0.62, 0.222), sun_r=0.085,
              kayak_xy=(0.55, 0.272), kayak_len=0.66, hill_cfg=HILLS_PORTRAIT)
    p.save(os.path.join(IMAGES, 'login-bg.jpg'), quality=84, optimize=True, progressive=True)
    l = scene(2400, 1080, horizon=0.56, sun_xy=(0.60, 0.53), sun_r=0.045,
              kayak_xy=(0.33, 0.77), kayak_len=0.36, hill_cfg=HILLS_LAND)
    l.save(os.path.join(IMAGES, 'login-bg-land.jpg'), quality=84, optimize=True, progressive=True)
    return p, l


# ---------------------------------------------------------------- íconos

def icon_parts(N, inset=1.0):
    """Dibuja el motivo del ícono (sol, mar, kayak) en un lienzo N*SS. inset<1 lo encoge al centro."""
    n = N * SS
    c = n / 2

    def T(x, y):  # coordenadas 0..1 del motivo -> px, encogidas hacia el centro
        return (c + (x - 0.5) * n * inset, c + (y - 0.5) * n * inset)

    return n, T


def icon_background(N, horizon=0.60):
    """Cielo de atardecer arriba y mar morado abajo (el horizonte coincide con el del motivo)."""
    n = N * SS
    hy = int(horizon * n)
    sky = ramp([(0, (40, 26, 88)), (0.40, (150, 52, 112)), (0.75, (246, 104, 84)), (1, (255, 178, 104))], hy)
    sea = ramp([(0, (150, 60, 104)), (0.25, (84, 36, 96)), (1, (30, 20, 64))], n - hy)
    img = np.concatenate([sky, sea])
    img = np.repeat(img[:, None, :], n, axis=1)
    return Image.fromarray(img.astype(np.uint8))


def icon_foreground(N, inset, with_sea=True, mono=False):
    """Motivo sobre transparente: sol, franja de mar con reflejo, kayak con pescador y cañas."""
    n, T = icon_parts(N, inset)
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    white = (255, 255, 255, 255)
    # sol
    sx, sy = T(0.5, 0.50)
    R = 0.25 * n * inset
    if mono:
        # contorno de sol (anillo) para que la silueta lea en monocromo
        d.ellipse([sx - R, sy - R, sx + R, sy + R], outline=white, width=int(0.035 * n * inset))
    else:
        for k in range(10, 0, -1):
            rr = R * (1 + k * 0.05)
            d.ellipse([sx - rr, sy - rr, sx + rr, sy + rr], fill=(255, 226, 150, int(10 + 3 * (10 - k))))
        d.ellipse([sx - R, sy - R, sx + R, sy + R], fill=(255, 232, 166, 255))
    # el sol se esconde bajo el horizonte (el mar está en la capa de fondo)
    hy = T(0.5, 0.60)[1]
    if not mono:
        img.paste((0, 0, 0, 0), (0, int(hy), n, n))
        d = ImageDraw.Draw(img)
    if with_sea and not mono:
        # reflejo dorado
        for i, (w_, dy) in enumerate([(0.34, 0.035), (0.24, 0.085), (0.15, 0.135), (0.08, 0.18)]):
            xa, ya = T(0.5 - w_ / 2, 0.60 + dy)
            xb, _ = T(0.5 + w_ / 2, 0)
            th = 0.022 * n * inset
            d.rounded_rectangle([xa, ya, xb, ya + th], radius=th / 2, fill=(255, 200, 130, 255 - 40 * i))
    # kayak grande, centrado sobre el horizonte
    kx, ky = T(0.54, 0.60)
    L = 0.70 * n * inset
    polys, lines, tips = kayak_layers(kx, ky, L, rods=True, thick=1.6)
    col = white if mono else (18, 12, 36, 255)
    draw_shapes(d, polys, lines, col)
    if mono:
        # olas bajo el kayak
        for dy, w_ in ((0.10, 0.62), (0.17, 0.40)):
            xa, ya = T(0.5 - w_ / 2, 0.60 + dy)
            xb, _ = T(0.5 + w_ / 2, 0)
            th = 0.03 * n * inset
            d.rounded_rectangle([xa, ya, xb, ya + th], radius=th / 2, fill=white)
    return img


def icons():
    N = 1024
    bg = icon_background(N, 0.60).convert('RGBA')
    fg_full = icon_foreground(N, inset=1.0)
    icon = Image.alpha_composite(bg, fg_full)
    # esquinas redondeadas suaves para el ícono "legacy"
    icon.resize((N, N), Image.LANCZOS).convert('RGB').save(os.path.join(ASSETS, 'icon.png'), optimize=True)
    # adaptive: el motivo entra en el 66 % central (zona segura)
    fg = icon_foreground(N, inset=0.64)
    fg.resize((N, N), Image.LANCZOS).save(os.path.join(ASSETS, 'android-icon-foreground.png'), optimize=True)
    bg = icon_background(N, 0.5 + 0.10 * 0.64).convert('RGBA')
    bg.resize((N, N), Image.LANCZOS).convert('RGB').save(os.path.join(ASSETS, 'android-icon-background.png'), optimize=True)
    mono = icon_foreground(N, inset=0.64, with_sea=False, mono=True)
    mono.resize((N, N), Image.LANCZOS).save(os.path.join(ASSETS, 'android-icon-monochrome.png'), optimize=True)
    splash = icon_foreground(N, inset=0.92)
    splash.resize((N, N), Image.LANCZOS).save(os.path.join(ASSETS, 'splash-icon.png'), optimize=True)
    icon.resize((48, 48), Image.LANCZOS).convert('RGB').save(os.path.join(ASSETS, 'favicon.png'))
    # vista previa (no se usa en la app): ícono adaptativo con máscara circular, en tamaños chicos
    prev = Image.new('RGB', (520, 200), (240, 240, 240))
    full = Image.alpha_composite(bg, fg).resize((N, N), Image.LANCZOS)
    x = 10
    for sz in (192, 96, 48):
        m = Image.new('L', (sz, sz), 0)
        ImageDraw.Draw(m).ellipse([0, 0, sz - 1, sz - 1], fill=255)
        crop = full.crop((N * 0.0833, N * 0.0833, N * 0.9167, N * 0.9167)).resize((sz, sz), Image.LANCZOS)
        prev.paste(crop, (x, 4), m)
        x += sz + 20
    mm = mono.resize((96, 96), Image.LANCZOS)
    prev.paste(Image.new('RGB', (96, 96), (30, 40, 60)), (410, 100))
    prev.paste(mm, (410, 100), mm)
    prev.save('/tmp/ks-icon-preview.png')


if __name__ == '__main__':
    login_backgrounds()
    icons()
    for f in ('images/login-bg.jpg', 'images/login-bg-land.jpg', 'icon.png', 'android-icon-foreground.png',
              'android-icon-background.png', 'android-icon-monochrome.png', 'splash-icon.png', 'favicon.png'):
        p = os.path.join(ASSETS, f)
        print(f, Image.open(p).size, os.path.getsize(p) // 1024, 'KB')
