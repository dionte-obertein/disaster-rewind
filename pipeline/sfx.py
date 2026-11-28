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

t = np.arange(N) / SR
drone = (np.sin(2 * np.pi * 41.2 * t) * 0.5 + np.sin(2 * np.pi * 61.7 * t) * 0.3 + np.sin(2 * np.pi * 82.4 * t) * 0.15) * (0.6 + 0.4 * np.sin(t * 0.7))
pad = norm(lp(rng.standard_normal(N), 0.004))
dr = (drone * 0.12 + pad * 0.08) * np.minimum(1, t / 0.5) * np.clip((dur - t) / 0.6, 0, 1)
out[:, 0] += dr; out[:, 1] += dr
out = out[:int(dur * SR)]; out = np.tanh(out * 1.1) * 0.92; out = out / np.abs(out).max() * 0.95
with wave.open(f'{B}/sfx.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype('<i2').tobytes())
print('sfx ok', round(dur, 2))
