#!/usr/bin/env python3
"""Video promocional de Kayak Seguro (1080x1920, 30 fps, ~35 s, H.264 + AAC).

Escenas animadas con la ilustración original (tools/make_art.py) y maquetas de teléfono
dibujadas con PIL que imitan las pantallas principales de la app (colores de src/theme.js).
Sin datos personales reales: nombres de contactos y coordenadas son de ejemplo.
Música: app/assets/sounds/zarpe_music.wav (tema original de la app), en bucle con fundidos.

Uso: python3 tools/make_promo.py [salida.mp4]
"""
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_art as art  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
OUT_DIR = '/mnt/project-files/entregas'
_args = [a for a in sys.argv[1:] if not a.startswith('--') and not a[:1].isdigit()]
OUT = os.path.abspath(_args[0]) if _args else os.path.join(OUT_DIR, 'KayakSeguro-promo.mp4')
COVER = os.path.join(os.path.dirname(OUT), 'KayakSeguro-promo-cover.jpg')
MUSIC = os.path.join(APP, 'assets', 'sounds', 'zarpe_music.wav')

W, H, FPS = 1080, 1920, 30

# paleta de src/theme.js
NAVY = (11, 37, 69)
NAVY_DARK = (7, 26, 51)
NAVY_SOFT = (19, 49, 92)
SEA = (29, 78, 137)
ORANGE = (255, 138, 0)
BG = (238, 243, 248)
CARD = (255, 255, 255)
TEXT = (11, 37, 69)
SOFT = (58, 75, 99)
MUTED = (95, 110, 132)
GREEN = (21, 122, 58)
GREEN_SOFT = (223, 243, 230)
RED = (193, 18, 31)
RED_DARK = (142, 13, 23)
BORDER = (221, 230, 239)
WHITE = (255, 255, 255)

FD = '/usr/share/fonts/opentype/inter/'
_fonts = {}


def F(size, w='SemiBold', display=False):
    key = (size, w, display)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(FD + ('InterDisplay-' if display else 'Inter-') + w + '.otf', size)
    return _fonts[key]


def ease_out(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def ease_in_out(t):
    t = max(0.0, min(1.0, t))
    return 3 * t * t - 2 * t * t * t


def text_w(d, s, f):
    return d.textlength(s, font=f)


def center_text(d, cx, y, s, f, fill):
    d.text((cx - text_w(d, s, f) / 2, y), s, font=f, fill=fill)


# ------------------------------------------------------------------ fondos

def build_backgrounds():
    hills = [
        (-0.10, 0.55, 0.050, 0.060, (150, 62, 110), 11, 0.9),
        (0.48, 1.15, 0.035, 0.055, (160, 70, 112), 12, 1.1),
        (-0.15, 0.38, 0.030, 0.050, (98, 38, 92), 13, 1.2),
        (0.70, 1.20, 0.025, 0.045, (90, 34, 86), 14, 1.4),
        (-0.20, 0.22, 0.020, 0.040, (52, 24, 66), 15, 1.6),
    ]
    big = art.scene(int(W * 1.14), int(H * 1.14), horizon=0.47, sun_xy=(0.60, 0.452), sun_r=0.085,
                    kayak_xy=(0.52, 0.55), kayak_len=0.66, hill_cfg=hills)
    blur = big.resize((W, int(H * 1.1)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(22))
    arr = np.array(blur, dtype=np.float32) * 0.55
    blur = Image.fromarray(arr.astype(np.uint8))
    cam = Image.open(os.path.join(APP, 'assets', 'images', 'login-bg-land.jpg')).convert('RGB')
    return big, blur, cam


# ------------------------------------------------------------------ teléfono

PW, PH = 560, 1180  # pantalla
BEZ = 16
PR = 56


def rr_mask(w, h, r):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return m


SCREEN_MASK = rr_mask(PW, PH, PR - BEZ)


def phone_frame(screen):
    fw, fh = PW + 2 * BEZ, PH + 2 * BEZ
    ph = Image.new('RGBA', (fw + 80, fh + 80), (0, 0, 0, 0))
    sh = Image.new('L', ph.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle([40, 56, 40 + fw, 56 + fh], radius=PR, fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(24))
    ph.paste((0, 0, 0, 255), (0, 0), sh)
    d = ImageDraw.Draw(ph)
    d.rounded_rectangle([40, 40, 40 + fw, 40 + fh], radius=PR, fill=(16, 18, 26, 255), outline=(70, 74, 90, 255), width=3)
    ph.paste(screen.convert('RGB'), (40 + BEZ, 40 + BEZ), SCREEN_MASK)
    # cámara frontal
    d.ellipse([40 + fw / 2 - 9, 40 + BEZ + 14, 40 + fw / 2 + 9, 40 + BEZ + 32], fill=(10, 10, 14, 255))
    return ph


def status_bar(d, dark=False):
    col = WHITE if not dark else TEXT
    d.text((26, 14), '17:05', font=F(20, 'SemiBold'), fill=col)
    # batería y señal
    x = PW - 70
    d.rounded_rectangle([x, 18, x + 34, 34], radius=4, outline=col, width=2)
    d.rectangle([x + 4, 22, x + 26, 30], fill=col)
    for i in range(4):
        d.rectangle([x - 40 + i * 7, 32 - i * 4 - 4, x - 36 + i * 7, 32], fill=col)


def top_bar(img, title, sub=None):
    d = ImageDraw.Draw(img)
    g = art.ramp([(0, NAVY_DARK), (0.5, NAVY_SOFT), (1, SEA)], PW)
    bar = np.repeat(g[None, :, :], 150, axis=0).astype(np.uint8)
    img.paste(Image.fromarray(bar), (0, 0))
    status_bar(d)
    d.text((24, 64), title, font=F(30, 'Bold'), fill=WHITE)
    if sub:
        d.text((24, 104), sub, font=F(19, 'Medium'), fill=(200, 214, 232))
    return d


def card(d, x, y, w, h, fill=CARD, r=22, outline=BORDER):
    d.rounded_rectangle([x + 2, y + 4, x + w + 2, y + h + 6], radius=r, fill=(214, 222, 232))
    d.rounded_rectangle([x, y, x + w, y + h], radius=r, fill=fill, outline=outline, width=2)


def button(d, x, y, w, h, label, bg=ORANGE, fg=NAVY, size=26):
    d.rounded_rectangle([x, y, x + w, y + h], radius=20, fill=bg)
    f = F(size, 'Bold')
    center_text(d, x + w / 2, y + h / 2 - size * 0.62, label, f, fg)


def chip(d, x, y, label, on=False, size=20):
    f = F(size, 'SemiBold')
    w = text_w(d, label, f) + 36
    d.rounded_rectangle([x, y, x + w, y + 50], radius=25, fill=ORANGE if on else (227, 233, 240),
                        outline=ORANGE if on else BORDER, width=2)
    d.text((x + 18, y + 12), label, font=f, fill=NAVY if on else SOFT)
    return w


def wind_icon(d, x, y, s, col):
    for i, (dy, ln) in enumerate(((0, 0.9), (0.32, 1.0), (0.64, 0.6))):
        yy = y + dy * s
        d.line([(x, yy), (x + ln * s * 0.8, yy)], fill=col, width=max(3, int(s * 0.09)))
        d.arc([x + ln * s * 0.8 - s * 0.14, yy - s * 0.28, x + ln * s * 0.8 + s * 0.14, yy], 90, 300, fill=col, width=max(3, int(s * 0.09)))


def wave_icon(d, x, y, s, col):
    for row in range(2):
        pts = [(x + i / 20 * s, y + row * s * 0.38 + math.sin(i / 20 * 2 * math.pi * 1.5) * s * 0.12) for i in range(21)]
        d.line(pts, fill=col, width=max(3, int(s * 0.09)), joint='curve')


def screen_zarpe():
    img = Image.new('RGB', (PW, PH), BG)
    d = top_bar(img, 'Marcar zarpe', 'Tu familia sabrá cuándo vuelves')
    y = 176
    card(d, 20, y, PW - 40, 250)
    d.text((40, y + 20), '1. Hora de regreso', font=F(22, 'Bold'), fill=TEXT)
    d.text((40, y + 56), '17:30', font=F(84, 'SemiBold', True), fill=NAVY)
    d.text((300, y + 92), 'hoy', font=F(24, 'Medium'), fill=MUTED)
    x = 40
    for lb, on in (('30 min', False), ('1 hora', False), ('2 horas', True)):
        x += chip(d, x, y + 176, lb, on) + 12
    y += 274
    card(d, 20, y, PW - 40, 236)
    d.text((40, y + 20), '2. Contactos de emergencia', font=F(22, 'Bold'), fill=TEXT)
    for i, (n, t) in enumerate((('Familia', 'SMS y WhatsApp'), ('Club de pesca', 'SMS'))):
        yy = y + 70 + i * 78
        d.ellipse([40, yy, 92, yy + 52], fill=(223, 232, 244))
        center_text(d, 66, yy + 10, n[0], F(24, 'Bold'), SEA)
        d.text((108, yy + 2), n, font=F(22, 'SemiBold'), fill=TEXT)
        d.text((108, yy + 30), t, font=F(18, 'Medium'), fill=MUTED)
        d.ellipse([PW - 84, yy + 10, PW - 52, yy + 42], fill=GREEN)
        d.line([(PW - 76, yy + 26), (PW - 70, yy + 33), (PW - 59, yy + 18)], fill=WHITE, width=4)
    y += 260
    card(d, 20, y, PW - 40, 190)
    d.text((40, y + 20), '3. Viento y oleaje', font=F(22, 'Bold'), fill=TEXT)
    wind_icon(d, 46, y + 82, 54, SEA)
    d.text((112, y + 70), '12', font=F(44, 'SemiBold', True), fill=TEXT)
    d.text((170, y + 90), 'km/h', font=F(20, 'Medium'), fill=MUTED)
    wave_icon(d, 290, y + 86, 58, SEA)
    d.text((360, y + 70), '0,8', font=F(44, 'SemiBold', True), fill=TEXT)
    d.text((432, y + 90), 'm', font=F(20, 'Medium'), fill=MUTED)
    d.rounded_rectangle([40, y + 140, 220, y + 174], radius=17, fill=GREEN_SOFT)
    d.text((56, y + 145), 'Buen día para salir', font=F(17, 'SemiBold'), fill=GREEN)
    return img


def btn_zarpe(img, press):
    d = ImageDraw.Draw(img)
    y = PH - 150
    sc = 1 - 0.04 * press
    w, h = (PW - 40) * sc, 96 * sc
    x0, y0 = PW / 2 - w / 2, y + 48 - h / 2
    button(d, x0, y0, w, h, 'Confirmar zarpe', ORANGE if press < 0.5 else (224, 106, 0), NAVY, 30)


def draw_map(w, h, seed=1, coast=True):
    img = Image.new('RGB', (w, h))
    g = art.ramp([(0, (150, 205, 232)), (1, (98, 170, 214))], h)
    img.paste(Image.fromarray(np.repeat(g[:, None, :], w, axis=1).astype(np.uint8)))
    d = ImageDraw.Draw(img)
    if coast:
        pts = [(w, 0), (w * 0.62, 0)]
        for i in range(30):
            t = i / 29
            pts.append((w * (0.62 + 0.12 * math.sin(t * 7.0 + seed) + 0.07 * math.sin(t * 17 + seed)), t * h))
        pts += [(w, h)]
        d.polygon(pts, fill=(236, 230, 210))
        inner = [(x + 22, y) for x, y in pts[2:-1]]
        d.line(inner, fill=(214, 226, 190), width=30)
        d.line(pts[2:-1], fill=(250, 246, 232), width=5)
        for i in range(6):  # caminos
            yy = h * (0.1 + 0.16 * i)
            d.line([(w * 0.8, yy), (w, yy + 30)], fill=(255, 255, 255), width=4)
    # isobatas suaves
    for k in range(4):
        pts = [(x, h * (0.2 + 0.22 * k) + 18 * math.sin(x / 70 + k)) for x in range(0, int(w * 0.66), 8)]
        d.line(pts, fill=(130, 190, 226), width=2)
    return img


def screen_map():
    img = Image.new('RGB', (PW, PH), BG)
    img.paste(draw_map(PW, PH), (0, 0))
    top_bar(img, 'En el agua', 'Regreso 17:30 · todo en orden')
    return img


ROUTE = [(150, 1000), (170, 900), (210, 820), (200, 720), (250, 640), (300, 590), (330, 520)]
OTHERS = [(110, 420, 'Kayak 2'), (390, 760, 'Kayak 3'), (230, 300, 'Kayak 4')]


def along(route, t):
    seg = [math.dist(route[i], route[i + 1]) for i in range(len(route) - 1)]
    L = sum(seg) * max(0, min(1, t))
    for i, s in enumerate(seg):
        if L <= s:
            a = L / s
            return (route[i][0] + (route[i + 1][0] - route[i][0]) * a, route[i][1] + (route[i + 1][1] - route[i][1]) * a), i
        L -= s
    return route[-1], len(seg) - 1


def map_overlay(img, t):
    d = ImageDraw.Draw(img)
    p, idx = along(ROUTE, 0.35 + 0.65 * ease_in_out(t / 4.5))
    pts = ROUTE[:idx + 1] + [p]
    for i in range(len(pts) - 1):  # ruta discontinua
        a, b = pts[i], pts[i + 1]
        n = int(math.dist(a, b) / 14)
        for k in range(0, n, 2):
            u0, u1 = k / max(n, 1), min(1, (k + 1) / max(n, 1))
            d.line([(a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0), (a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1)], fill=ORANGE, width=6)
    sx, sy = ROUTE[0]
    d.rounded_rectangle([sx - 16, sy - 16, sx + 16, sy + 16], radius=6, fill=GREEN, outline=WHITE, width=4)
    for i, (x, y, n) in enumerate(OTHERS):
        dx = 8 * math.sin(t * 0.9 + i * 2)
        dy = 6 * math.cos(t * 0.7 + i)
        x, y = x + dx, y + dy
        d.ellipse([x - 15, y - 15, x + 15, y + 15], fill=NAVY, outline=WHITE, width=4)
        f = F(17, 'SemiBold')
        tw = text_w(d, n, f)
        d.rounded_rectangle([x - tw / 2 - 10, y + 22, x + tw / 2 + 10, y + 52], radius=15, fill=WHITE)
        center_text(d, x, y + 26, n, f, NAVY)
    # yo: pulso
    ph = (t * 1.2) % 1
    r = 20 + 46 * ph
    ov = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(ov).ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=ORANGE + (int(120 * (1 - ph)),))
    img.paste(ov, (0, 0), ov)
    d = ImageDraw.Draw(img)
    d.ellipse([p[0] - 20, p[1] - 20, p[0] + 20, p[1] + 20], fill=ORANGE, outline=WHITE, width=5)
    # chip "en vivo"
    d.rounded_rectangle([20, 170, 330, 222], radius=26, fill=WHITE)
    a = 0.5 + 0.5 * math.sin(t * 6)
    d.ellipse([38, 186, 58, 206], fill=(int(193 + 40 * a), 18, 31))
    d.text((70, 180), 'En vivo · 3 cerca', font=F(21, 'Bold'), fill=NAVY)
    # tarjeta inferior
    y = PH - 210
    card(d, 20, y, PW - 40, 180)
    d.text((40, y + 20), 'Regreso a las 17:30', font=F(22, 'Bold'), fill=TEXT)
    mins = 134 - int(t * 3)
    d.text((40, y + 54), f'{mins // 60} h {mins % 60:02d} min', font=F(46, 'SemiBold', True), fill=NAVY)
    d.rounded_rectangle([40, y + 128, PW - 40, y + 142], radius=7, fill=(220, 229, 239))
    d.rounded_rectangle([40, y + 128, 40 + (PW - 80) * (0.42 + 0.02 * t), y + 142], radius=7, fill=ORANGE)


def screen_sos():
    img = Image.new('RGB', (PW, PH), RED)
    g = art.ramp([(0, RED_DARK), (1, RED)], PH)
    img.paste(Image.fromarray(np.repeat(g[:, None, :], PW, axis=1).astype(np.uint8)))
    d = ImageDraw.Draw(img)
    status_bar(d)
    center_text(d, PW / 2, 70, 'ALARMA ACTIVA', F(24, 'Bold'), (255, 214, 214))
    center_text(d, PW / 2, 106, 'No confirmaste tu regreso', F(22, 'Medium'), WHITE)
    y = 640
    card(d, 24, y, PW - 48, 230, outline=CARD)
    d.text((48, y + 22), 'Aviso enviado a 2 contactos', font=F(22, 'Bold'), fill=TEXT)
    d.text((48, y + 62), 'Tu posición (UTM, huso 19H)', font=F(19, 'Medium'), fill=MUTED)
    d.text((48, y + 96), '254 312 E', font=F(40, 'SemiBold', True), fill=NAVY)
    d.text((48, y + 146), '6 340 118 N', font=F(40, 'SemiBold', True), fill=NAVY)
    d.text((48, y + 198), 'Coordenadas de ejemplo', font=F(15, 'Medium'), fill=MUTED)
    button(d, 24, y + 256, PW - 48, 86, 'Llamar a la Armada (137)', WHITE, RED_DARK, 25)
    button(d, 24, y + 360, PW - 48, 86, 'Estoy a salvo', GREEN, WHITE, 25)
    return img


def sos_overlay(img, t):
    cx, cy = PW / 2, 380
    ov = Image.new('RGBA', img.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for k in range(3):
        ph = (t * 0.8 + k / 3) % 1
        r = 120 + 150 * ph
        od.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 255, 255, int(170 * (1 - ph))), width=6)
    img.paste(ov, (0, 0), ov)
    d = ImageDraw.Draw(img)
    s = 1 + 0.05 * math.sin(t * 7)
    r = 118 * s
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=WHITE)
    f = F(int(72 * s), 'Black')
    center_text(d, cx, cy - 46 * s, 'SOS', f, RED)


def screen_ar(cam):
    img = Image.new('RGB', (PW, PH))
    cw, ch = cam.size
    crop = cam.crop((int(cw * 0.56), 0, int(cw * 0.56) + int(ch * PW / PH), ch)).resize((PW, PH), Image.LANCZOS)
    img.paste(crop)
    d = ImageDraw.Draw(img)
    status_bar(d)
    return img


def ar_overlay(img, t):
    ov = Image.new('RGBA', img.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    # tarjeta superior translúcida
    od.rounded_rectangle([20, 60, PW - 20, 250], radius=24, fill=(7, 12, 34, 200))
    img.paste(ov, (0, 0), ov)
    d = ImageDraw.Draw(img)
    d.text((44, 80), 'Volver a casa', font=F(26, 'Bold'), fill=WHITE)
    dist = 1.24 - 0.06 * t
    d.text((44, 120), f'{dist:.2f} km'.replace('.', ','), font=F(52, 'SemiBold', True), fill=ORANGE)
    d.text((44, 190), 'Rumbo 72° · llegada en 18 min', font=F(20, 'Medium'), fill=(220, 228, 240))
    # marcador de destino en el horizonte
    hx, hy = PW * 0.62 + 10 * math.sin(t * 0.8), PH * 0.53
    d.polygon([(hx, hy), (hx - 22, hy - 40), (hx + 22, hy - 40)], fill=GREEN)
    d.ellipse([hx - 26, hy - 86, hx + 26, hy - 34], fill=GREEN, outline=WHITE, width=4)
    f = F(18, 'Bold')
    lab = 'Punto de zarpe'
    tw = text_w(d, lab, f)
    d.rounded_rectangle([hx - tw / 2 - 12, hy - 132, hx + tw / 2 + 12, hy - 98], radius=17, fill=WHITE)
    center_text(d, hx, hy - 128, lab, f, NAVY)
    # flecha AR en perspectiva sobre el agua
    bob = 14 * math.sin(t * 3)
    cx, cy = PW / 2 + 20, PH * 0.74 + bob
    ov = Image.new('RGBA', img.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for k in range(3):
        y0 = cy - k * 90
        sc = 1 - 0.22 * k
        a = int(235 * (1 - 0.28 * k) * (0.75 + 0.25 * math.sin(t * 4 - k)))
        w, h = 200 * sc, 70 * sc
        x0 = cx + k * 24
        od.polygon([(x0 - w / 2, y0), (x0, y0 - h), (x0 + w / 2, y0), (x0 + w * 0.3, y0), (x0, y0 - h * 0.45), (x0 - w * 0.3, y0)],
                   fill=(255, 138, 0, a))
    img.paste(ov, (0, 0), ov)


def screen_pique():
    img = Image.new('RGB', (PW, PH), BG)
    top_bar(img, 'Mapa de pique', 'Dónde y cuándo pican')
    d = ImageDraw.Draw(img)
    x = 20
    for lb, on in (('Corvina', False), ('Lenguado', True), ('Cabrilla', False)):
        x += chip(d, x, 170, lb, on) + 10
    m = draw_map(PW - 40, 420, seed=3)
    mm = rr_mask(PW - 40, 420, 22)
    img.paste(m, (20, 240), mm)
    y = 690
    card(d, 20, y, PW - 40, 460)
    d.text((40, y + 20), 'Mareas y luna', font=F(24, 'Bold'), fill=TEXT)
    # luna
    mx, my = PW - 90, y + 50
    d.ellipse([mx - 30, my - 30, mx + 30, my + 30], fill=(250, 232, 170))
    d.ellipse([mx - 46, my - 32, mx + 6, my + 30], fill=CARD)
    d.text((40, y + 58), 'Luna creciente · 62 %', font=F(19, 'Medium'), fill=MUTED)
    return img


HEAT = [(150, 140, 70), (240, 230, 90), (110, 320, 60), (320, 90, 55)]  # coordenadas dentro del mapa


def pique_overlay(img, t):
    ov = Image.new('RGBA', (PW - 40, 420), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for i, (x, y, r) in enumerate(HEAT):
        a = ease_out((t - 0.4 - i * 0.35) / 0.8)
        if a <= 0:
            continue
        for k in range(6, 0, -1):
            rr = r * k / 6 * (0.9 + 0.1 * math.sin(t * 2 + i))
            col = (255, int(80 + 120 * k / 6), 40, int(a * (38 + 8 * (6 - k))))
            od.ellipse([x - rr, y - rr, x + rr, y + rr], fill=col)
    blurred = ov.filter(ImageFilter.GaussianBlur(10))
    img.paste(blurred, (20, 240), blurred)
    d = ImageDraw.Draw(img)
    # curva de marea dibujándose
    y = 690
    gx0, gx1, gy0, gy1 = 44, PW - 44, y + 110, y + 300
    prog = ease_in_out((t - 0.5) / 2.2)
    pts = []
    for i in range(101):
        u = i / 100
        if u > prog:
            break
        pts.append((gx0 + (gx1 - gx0) * u, (gy0 + gy1) / 2 - math.sin(u * 2 * math.pi * 1.6 + 0.4) * (gy1 - gy0) * 0.42))
    d.line([(gx0, gy1), (gx1, gy1)], fill=BORDER, width=2)
    if len(pts) > 1:
        poly = pts + [(pts[-1][0], gy1), (gx0, gy1)]
        ov2 = Image.new('RGBA', img.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov2).polygon(poly, fill=SEA + (40,))
        img.paste(ov2, (0, 0), ov2)
        d = ImageDraw.Draw(img)
        d.line(pts, fill=SEA, width=6, joint='curve')
        px, py = pts[-1]
        d.ellipse([px - 10, py - 10, px + 10, py + 10], fill=ORANGE, outline=WHITE, width=3)
    a = ease_out((t - 2.4) / 0.6)
    if a > 0:
        col = tuple(int(255 + (c - 255) * a) for c in TEXT)
        d.text((44, y + 330), 'Pleamar  15:42  ·  1,4 m', font=F(22, 'SemiBold'), fill=col)
        d.text((44, y + 370), 'Bajamar  21:58  ·  0,3 m', font=F(22, 'SemiBold'), fill=col)
        d.text((44, y + 412), 'Mejor pique: 15:00 – 17:30', font=F(20, 'Bold'), fill=tuple(int(255 + (c - 255) * a) for c in GREEN))


# ------------------------------------------------------------------ captions

def caption(frame, t, title, sub, y=150, t0=0.25):
    a = ease_out((t - t0) / 0.6)
    if a <= 0:
        return
    layer = Image.new('RGBA', frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    off = (1 - a) * 40
    ft = F(66, 'ExtraBold', True)
    lines = title.split('\n')
    yy = y + off
    for ln in lines:
        tw = text_w(d, ln, ft)
        for dx, dy in ((0, 4),):
            d.text((W / 2 - tw / 2 + dx, yy + dy), ln, font=ft, fill=(0, 0, 0, int(110 * a)))
        d.text((W / 2 - tw / 2, yy), ln, font=ft, fill=(255, 255, 255, int(255 * a)))
        yy += 80
    if sub:
        a2 = ease_out((t - t0 - 0.35) / 0.6)
        fs = F(34, 'Medium')
        for ln in sub.split('\n'):
            tw = text_w(d, ln, fs)
            d.text((W / 2 - tw / 2, yy + 14 + (1 - a2) * 20), ln, font=fs, fill=(255, 222, 190, int(255 * a2)))
            yy += 46
    frame.paste(layer, (0, 0), layer)


def accent_bar(frame, t, y=118):
    a = ease_out((t - 0.1) / 0.5)
    d = ImageDraw.Draw(frame)
    w = 120 * a
    d.rounded_rectangle([W / 2 - w / 2, y, W / 2 + w / 2, y + 8], radius=4, fill=ORANGE)


# ------------------------------------------------------------------ escenas

class Ctx:
    pass


def phone_scene(ctx, t, dur, screen, overlay, title, sub, idx):
    drift = int(120 * t / dur)
    frame = ctx.blur.crop((0, drift, W, drift + H)).copy()
    accent_bar(frame, t)
    caption(frame, t, title, sub)
    scr = screen.copy()
    if overlay:
        overlay(scr, t)
    ph = phone_frame(scr)
    a = ease_out(t / 0.8)
    float_y = 8 * math.sin(t * 1.6 + idx)
    x = W / 2 - ph.width / 2
    y = 560 + (1 - a) * 380 + float_y
    if a < 1:
        alpha = ph.getchannel('A').point(lambda v: int(v * a))
        ph.putalpha(alpha)
    frame.paste(ph, (int(x), int(y)), ph)
    return frame


def scene_hook(ctx, t, dur):
    big = ctx.big
    z = 1.04 + 0.10 * (t / dur)
    bw, bh = big.size
    cw, ch = bw / z, bh / z
    cx = min(max(bw / 2 + 12 * t, cw / 2), bw - cw / 2)
    cy = min(max(bh * 0.52, ch / 2), bh - ch / 2)
    box = (cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2)
    frame = big.resize((W, H), Image.BILINEAR, box=box)
    # velo superior para el texto
    caption(frame, t, '¿Sales a pescar\nen kayak?', None, y=260, t0=0.3)
    caption(frame, t, 'Hazlo tranquilo.', None, y=1460, t0=2.0)
    return frame


def scene_end(ctx, t, dur):
    sharp = ctx.big.resize((W, H), Image.BILINEAR)
    soft = ctx.blur.crop((0, 120, W, 120 + H))
    frame = Image.blend(sharp, soft, ease_out(t / 0.9))
    a = ease_out((t - 0.2) / 0.7)
    s = int(300 * (0.85 + 0.15 * a))
    ic = ctx.icon.resize((s, s), Image.LANCZOS)
    m = rr_mask(s, s, int(s * 0.22))
    m = m.point(lambda v: int(v * a))
    frame.paste(ic, (int(W / 2 - s / 2), int(560 - s / 2)), m)
    layer = Image.new('RGBA', frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    a2 = ease_out((t - 0.6) / 0.6)
    ft = F(104, 'Black', True)
    center_text(d, W / 2, 780 + (1 - a2) * 30, 'Kayak Seguro', ft, (255, 255, 255, int(255 * a2)))
    a3 = ease_out((t - 1.1) / 0.6)
    fs = F(40, 'SemiBold')
    lab = 'Disponible para Android'
    tw = text_w(d, lab, fs)
    d.rounded_rectangle([W / 2 - tw / 2 - 40, 950, W / 2 + tw / 2 + 40, 1040], radius=45, fill=ORANGE + (int(255 * a3),))
    center_text(d, W / 2, 970, lab, fs, NAVY + (int(255 * a3),))
    a4 = ease_out((t - 1.6) / 0.6)
    center_text(d, W / 2, 1110, 'Descarga Kayak Seguro y sal a pescar', F(36, 'Medium'), (255, 230, 205, int(255 * a4)))
    center_text(d, W / 2, 1160, 'con alguien cuidando tu regreso.', F(36, 'Medium'), (255, 230, 205, int(255 * a4)))
    frame.paste(layer, (0, 0), layer)
    return frame


def build_scenes(ctx):
    zs, ms, ss, ars, ps = screen_zarpe(), screen_map(), screen_sos(), screen_ar(ctx.cam), screen_pique()

    def zarpe_ov(img, t):
        press = 1.0 if 2.6 < t < 2.9 else 0.0
        btn_zarpe(img, press)
        if t >= 2.9:
            d = ImageDraw.Draw(img)
            a = ease_out((t - 2.9) / 0.4)
            y = PH - 150
            d.rounded_rectangle([20, y, PW - 20, y + 96], radius=20, fill=GREEN)
            center_text(d, PW / 2, y + 30, 'Zarpe marcado', F(30, 'Bold'), tuple(int(c * a + 21 * (1 - a)) for c in WHITE))

    return [
        (5.0, lambda t, d: scene_hook(ctx, t, d)),
        (5.0, lambda t, d: phone_scene(ctx, t, d, zs, zarpe_ov, 'Marca tu zarpe', 'con tu hora de regreso', 0)),
        (5.0, lambda t, d: phone_scene(ctx, t, d, ms, map_overlay, 'Mapa en vivo', 'y kayakistas cercanos', 1)),
        (5.5, lambda t, d: phone_scene(ctx, t, d, ss, sos_overlay, 'Alarma y SOS', 'avisa a tus contactos\ncon tu posición UTM', 2)),
        (5.0, lambda t, d: phone_scene(ctx, t, d, ars, ar_overlay, 'Vuelve a casa', 'guiado por la cámara', 3)),
        (5.0, lambda t, d: phone_scene(ctx, t, d, ps, pique_overlay, 'Mapa de pique', 'mareas y luna', 4)),
        (5.0, lambda t, d: scene_end(ctx, t, d)),
    ]


def make_cover(ctx):
    """Portada 1080x1080."""
    cov = art.scene(1080, 1080, horizon=0.60, sun_xy=(0.70, 0.575), sun_r=0.075, kayak_xy=(0.45, 0.76),
                    kayak_len=0.52, hill_cfg=art.HILLS_LAND, birds=False)
    arr = np.array(cov, dtype=np.float32)
    arr *= 1 - np.clip(0.5 - np.linspace(0, 1, 1080), 0, 1)[:, None, None] * 0.9
    cov = Image.fromarray(arr.astype(np.uint8))
    d = ImageDraw.Draw(cov)
    ic = ctx.icon.resize((150, 150), Image.LANCZOS)
    cov.paste(ic, (60, 60), rr_mask(150, 150, 34))
    d.text((236, 70), 'Kayak Seguro', font=F(80, 'Black', True), fill=WHITE)
    d.text((240, 168), 'Zarpe · SOS · Volver a casa', font=F(34, 'SemiBold'), fill=(255, 222, 190))
    lab = 'Disponible para Android'
    fs = F(36, 'Bold')
    tw = text_w(d, lab, fs)
    d.rounded_rectangle([540 - tw / 2 - 36, 960, 540 + tw / 2 + 36, 1036], radius=38, fill=ORANGE)
    center_text(d, 540, 976, lab, fs, NAVY)
    cov.save(COVER, quality=88, optimize=True)


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    ctx = Ctx()
    ctx.big, ctx.blur, ctx.cam = build_backgrounds()
    ctx.icon = Image.open(os.path.join(APP, 'assets', 'icon.png')).convert('RGB')
    scenes = build_scenes(ctx)
    total = sum(s[0] for s in scenes)
    nframes = int(total * FPS)
    XF = 0.4  # fundido entre escenas

    starts = []
    acc = 0.0
    for dur, _ in scenes:
        starts.append(acc)
        acc += dur

    def render(tg):
        for i, (dur, fn) in enumerate(scenes):
            if starts[i] <= tg < starts[i] + dur or i == len(scenes) - 1:
                lt = min(tg - starts[i], dur)
                fr = fn(lt, dur)
                if i + 1 < len(scenes) and lt > dur - XF:
                    a = ease_in_out((lt - (dur - XF)) / XF)
                    nx = scenes[i + 1][1](0.0, scenes[i + 1][0])
                    fr = Image.blend(fr, nx, a)
                return fr.convert('RGB')

    if '--cover' in sys.argv:
        make_cover(ctx)
        return
    if '--preview' in sys.argv:
        for tg in [float(x) for x in sys.argv[sys.argv.index('--preview') + 1].split(',')]:
            render(tg).resize((540, 960)).save(f'/tmp/promo_{tg:05.1f}.png')
        return

    audio = ['-stream_loop', '1', '-i', MUSIC]
    af = (f'[1:a]aresample=44100,atrim=0:{total},asetpts=N/SR/TB,afade=t=in:st=0:d=0.8,'
          f'afade=t=out:st={total - 2.5}:d=2.5,volume=0.9[a]')
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS),
           '-i', '-'] + audio + ['-filter_complex', af, '-map', '0:v', '-map', '[a]',
                                 '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p',
                                 '-profile:v', 'high', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
                                 '-t', str(total), OUT]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in range(nframes):
        p.stdin.write(render(f / FPS).tobytes())
        if f % 150 == 0:
            print(f'frame {f}/{nframes}', flush=True)
    p.stdin.close()
    p.wait()
    if p.returncode:
        raise SystemExit('ffmpeg falló')

    make_cover(ctx)
    print('OK', OUT, os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
