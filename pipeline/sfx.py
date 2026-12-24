"""Synthesize the sound-effects bed from build/timeline.json. Usage: python3 pipeline/sfx.py <slug>"""
import sys, os, json, numpy as np, wave
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(ROOT, 'stories', sys.argv[1], 'build')
SR = 44100
tl = json.load(open(f'{B}/timeline.json'))
dur = sum(s['dur'] for s in tl['scenes'])
N = int(dur * SR) + SR
out = np.zeros((N, 2))
rng = np.random.default_rng(7)

def lp(x, a):
    # one-pole lowpass via cumulative filter (vectorised with scipy if available)
    try:
        from scipy.signal import lfilter
        return lfilter([a], [1, a - 1], x)
    except ImportError:
        y = np.empty_like(x); acc = 0.0
        for i in range(len(x)): acc += a * (x[i] - acc); y[i] = acc
        return y
def env(n, att, rel):
    t = np.arange(n) / SR; return np.minimum(1, t / max(att, 1e-4)) * np.exp(-t / rel)
def add(t, sig, gain=1.0, pan=0.0):
    i = int(t * SR); n = min(len(sig), N - i)
    if n <= 0 or i < 0: return
    out[i:i+n, 0] += sig[:n] * gain * (1 - max(0, pan)); out[i:i+n, 1] += sig[:n] * gain * (1 + min(0, pan))
def noise(sec): return rng.standard_normal(int(sec * SR))
def tt(sec): return np.arange(int(sec * SR)) / SR
def norm(x): return x / max(1e-9, np.abs(x).max())

def sub_hit(f0=55, sec=0.9):
    t = tt(sec); f = f0 * (1 + 1.5 * np.exp(-t * 18)); return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(t), 0.002, 0.28)
def whoosh(sec=0.32):
    t = tt(sec); return norm(lp(noise(sec), 0.12)) * np.sin(np.pi * t / sec) ** 2
HIT = sub_hit(48, 0.9); CLICK = lp(noise(0.06), 0.6) * env(int(0.06 * SR), 0.0005, 0.012)
WH = whoosh(); POP = sub_hit(90, 0.35) * 0.6
def burst():
    t = tt(2.5)
    crack = lp(noise(2.5), 0.7) * env(len(t), 0.001, 0.08); boom = sub_hit(38, 2.5) * 1.2
    rumble = norm(lp(noise(2.5), 0.01)) * env(len(t), 0.01, 0.9)
    return crack * 0.8 + boom + rumble * 0.9
def roar(sec):
    sec = max(0.5, min(sec, 12)); t = tt(sec)
    r = norm(lp(noise(sec), 0.02)); mid = norm(lp(noise(sec), 0.08))
    sw = np.minimum(1, t / 0.4) * (0.7 + 0.3 * np.sin(t * 7)) * np.clip((sec - t) / 0.4, 0, 1)
    return (r * 0.9 + mid * 0.35) * sw
def crackle(sec):
    sec = max(0.5, min(sec, 12)); t = tt(sec); n = len(t)
    bed = norm(lp(noise(sec), 0.05)) * 0.5
    pops = np.zeros(n); idx = rng.integers(0, n - 2000, int(sec * 38))
    for i in idx: L = rng.integers(80, 900); pops[i:i+L] += rng.standard_normal(L) * np.exp(-np.arange(L) / (L / 4)) * rng.uniform(0.2, 1)
    return (bed + lp(pops, 0.5) * 0.9) * np.minimum(1, t / 0.3) * np.clip((sec - t) / 0.4, 0, 1)
def ignite():
    t = tt(1.4); return norm(lp(noise(1.4), 0.15)) * np.minimum(1, t / 0.25) * np.exp(-t / 0.6) + np.pad(sub_hit(60, 1.0), (0, len(t) - int(1.0 * SR))) * 0.6
def creak():
    t = tt(0.9); f = 70 + 30 * np.sin(t * 7) + 25 * t
    return lp(np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * 0.3, 0.15) * np.sin(np.pi * t / 0.9)
def ticks(n, dt):
    y = np.zeros(int((n * dt + 0.1) * SR))
    for k in range(n): i = int(k * dt * SR); y[i:i+len(CLICK)] += CLICK * 1.4
    return y
def rewind():
    t = tt(1.4); f = 300 + 2500 * (t / 1.4) ** 0.6 + 200 * np.sin(t * 40)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.15 + lp(noise(1.4), 0.3) * 0.25) * np.minimum(1, (1.4 - t) / 0.1)

# ---------- crowd voices (synthesized, distant, never close-up) ----------
from scipy.signal import butter, lfilter as _lf
def bp(x, lo, hi):
    b, a = butter(2, [max(20, lo) / (SR / 2), min(hi, SR / 2 - 100) / (SR / 2)], 'band'); return _lf(b, a, x)
def lowp(x, f):
    b, a = butter(2, min(0.99, f / (SR / 2)), 'low'); return _lf(b, a, x)
VOWELS = {'a': (800, 1200, 2500), 'o': (450, 800, 2600), 'e': (400, 2000, 2600), 'u': (350, 700, 2400)}
def voiced(f0curve, vowel, breath=0.25):
    ph = 2 * np.pi * np.cumsum(f0curve) / SR; src = 2 * ((ph / (2 * np.pi)) % 1) - 1  # sawtooth
    src = src + breath * rng.standard_normal(len(src))
    F = VOWELS[vowel]; return norm(bp(src, F[0] * 0.8, F[0] * 1.25) + 0.6 * bp(src, F[1] * 0.85, F[1] * 1.15) + 0.25 * bp(src, F[2] * 0.9, F[2] * 1.1))
def room(x, wet=0.35):
    y = x.copy()
    for d, g in [(0.031, 0.5), (0.047, 0.4), (0.071, 0.32), (0.113, 0.25), (0.167, 0.18)]:
        i = int(d * SR); y[i:] += x[:-i] * g * wet / 0.5
    return y
def murmur(sec, busy=1.0):
    n = int(sec * SR); out_ = np.zeros(n)
    for v in range(10):
        f1 = rng.uniform(300, 750); f2 = rng.uniform(1000, 2200)
        src = rng.standard_normal(n); voice = bp(src, f1 * 0.8, f1 * 1.2) + 0.5 * bp(src, f2 * 0.9, f2 * 1.1)
        syl = lowp(rng.random(n) ** 6, 6.0 * busy); syl = np.clip(norm(syl), 0, 1) ** 0.7
        phrase = (np.sin(2 * np.pi * rng.uniform(0.15, 0.4) * np.arange(n) / SR + rng.uniform(0, 6)) > -0.2).astype(float)
        out_ += norm(voice) * syl * lowp(phrase, 3)
    return lowp(norm(out_), 3200)
def scream(sec=None):
    sec = sec or rng.uniform(0.7, 1.4); t = tt(sec); base = rng.uniform(450, 750)
    f0 = base * (1 + 0.35 * np.sin(np.pi * np.clip(t / sec, 0, 1)) ** 0.7) * (1 + 0.025 * np.sin(2 * np.pi * 6 * t))
    e = np.minimum(1, t / 0.06) * np.clip((sec - t) / (sec * 0.45), 0, 1)
    return voiced(f0, rng.choice(['a', 'e']), 0.4) * e
def gasp():
    sec = rng.uniform(0.35, 0.6); t = tt(sec); f0 = rng.uniform(160, 320) * (1 - 0.15 * t / sec)
    return voiced(f0, 'o', 0.9) * np.minimum(1, t / 0.03) * np.exp(-t / (sec * 0.5))
def cough_one():
    parts = []
    for k in range(rng.integers(2, 4)):
        L = rng.uniform(0.09, 0.16); t = tt(L); src = rng.standard_normal(len(t)) + 0.4 * np.sign(np.sin(2 * np.pi * rng.uniform(110, 180) * t))
        c = norm(bp(src, 350, 1100) + 0.5 * bp(src, 1500, 3000)) * np.minimum(1, t / 0.004) * np.exp(-t / (L * 0.35))
        parts += [c, np.zeros(int(rng.uniform(0.06, 0.16) * SR))]
    return np.concatenate(parts)
def crowd(kind, sec, quiet=False):
    sec = max(0.5, min(sec, 14)); n = int(sec * SR); y = np.zeros(n); t = np.arange(n) / SR
    if kind == 'murmur':
        y = murmur(sec) * (0.5 if quiet else 0.8)
    elif kind == 'cough':
        y = murmur(sec, 0.6) * 0.25; tc = rng.uniform(0, 0.4)
        while tc < sec - 0.3:
            c = cough_one(); i = int(tc * SR); m = min(len(c), n - i); y[i:i+m] += c[:m] * rng.uniform(0.35, 0.8); tc += rng.uniform(0.5, 1.4)
    elif kind in ('screams', 'gasps'):
        y = murmur(sec, 2.2) * 0.9
        first = 0.05
        for k in range(14 if kind == 'screams' else 16):
            ts = first + (rng.uniform(0, 0.35) if kind == 'gasps' else rng.exponential(0.7) * (k / 4 + 0.2))
            if ts > sec - 0.3: continue
            v = scream() if kind == 'screams' else gasp(); i = int(ts * SR); m = min(len(v), n - i); y[i:i+m] += v[:m] * rng.uniform(0.25, 0.6) * (1.0 if kind == 'gasps' else 0.8)
    y = room(lowp(y, 4200)) * np.minimum(1, t / 0.25) * np.clip((sec - t) / 0.35, 0, 1)
    return norm(y)

for c in tl['cues']:
    t, ty, L = c['t'], c['type'], c.get('len', 3.0)
    if ty == 'hit': add(t, HIT, 0.75); add(t - 0.25, WH, 0.35)
    elif ty == 'pop': add(t, POP, 0.5); add(t, CLICK, 0.6)
    elif ty == 'burst': add(t, burst(), 0.85)
    elif ty == 'roar': add(t, roar(L), 0.5)
    elif ty == 'crackle': add(t, crackle(L), 0.45)
    elif ty == 'ignite': add(t, ignite(), 0.7)
    elif ty == 'creak': add(t, creak(), 0.5)
    elif ty == 'engulf': add(t, sub_hit(35, 0.7), 0.9)
    elif ty == 'rewind': add(t, rewind(), 0.8)
    elif ty == 'ticks': add(t, ticks(16, 0.06), 0.5)
    elif ty == 'clock': add(t, ticks(4, 0.18), 0.6)
    elif ty == 'jet':  # jet engine bed (hero.type plane, added 2026-12-29): broadband roar + faint fan whine
        sec = max(0.3, min(L, 14)); tj = tt(sec); src = noise(sec)
        body = norm(bp(src, 250, 1800)) * 0.7 + norm(lp(src, 0.03)) * 0.6
        whine = np.sin(2 * np.pi * (2150 + 30 * np.sin(tj * 0.7)) * tj) * 0.05
        e = np.minimum(1, tj / 0.15) * np.clip((sec - tj) / 0.08, 0, 1)
        add(t, norm(body + whine) * e, 0.13 if c.get('quiet') else 0.3)
    elif ty == 'crowd':
        g = {'murmur': 0.16, 'cough': 0.3, 'screams': 0.34, 'gasps': 0.3}.get(c.get('kind'), 0.25)
        y = crowd(c.get('kind', 'murmur'), L, c.get('quiet', False)); add(t, y, g * 0.75, -0.3); add(t + 0.013, y[::-1] if c.get('kind') == 'murmur' else y, g * 0.45, 0.3)

# storm bed (added 2026-12-18): spec world.rain or world.sea 'rough' -> howling wind + rain hiss under everything before the toll card
try: SPEC = json.load(open(os.path.join(ROOT, 'stories', sys.argv[1], 'spec.json')))
except Exception: SPEC = {}
if SPEC.get('world', {}).get('rain') or SPEC.get('world', {}).get('snowfall') or SPEC.get('world', {}).get('sea') == 'rough':  # snowfall (2026-12-22): wind only, faint hiss
    st = 0.0; tend = dur
    for sc in tl['scenes']:
        if sc['name'] == 'toll': tend = st; break
        st += sc['dur']
    n = int(tend * SR); tw = np.arange(n) / SR; src = rng.standard_normal(n)
    gust = 0.55 + 0.45 * np.sin(tw * 0.9) * np.sin(tw * 0.37 + 1.0)
    howl = norm(bp(src, 300, 900)) * gust + 0.6 * norm(lp(src, 0.02)) * gust
    hiss = norm(bp(rng.standard_normal(n), 2500, 7000)) * (0.35 if (SPEC.get('world', {}).get('rain') or SPEC.get('world', {}).get('sea') == 'rough') else 0.08)
    bed = (howl + hiss) * np.minimum(1, tw / 0.3) * np.clip((tend - tw) / 0.5, 0, 1)
    add(0, norm(bed), 0.2, -0.2); add(0.02, norm(bed[::-1]), 0.14, 0.2)

t = np.arange(N) / SR
drone = (np.sin(2 * np.pi * 41.2 * t) * 0.5 + np.sin(2 * np.pi * 61.7 * t) * 0.3 + np.sin(2 * np.pi * 82.4 * t) * 0.15) * (0.6 + 0.4 * np.sin(t * 0.7))
pad = norm(lp(rng.standard_normal(N), 0.004))
dr = (drone * 0.12 + pad * 0.08) * np.minimum(1, t / 0.5) * np.clip((dur - t) / 0.6, 0, 1)
out[:, 0] += dr; out[:, 1] += dr
out = out[:int(dur * SR)]; out = np.tanh(out * 1.1) * 0.92; out = out / np.abs(out).max() * 0.95
with wave.open(f'{B}/sfx.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype('<i2').tobytes())
print('sfx ok', round(dur, 2))
