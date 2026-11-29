"""Generate the Fenrir voiceover for a story and write timing.json (scene lengths follow the voice).
Usage: python3 pipeline/voice.py <slug>
Narrator: ElevenLabs (config voice_engine "elevenlabs", voice eleven_voice_id = Hank) made through GitHub Actions,
see pipeline/eleven.py. If that fails, falls back to Kokoro Fenrir (models/*, pipeline/setup.sh) so the post still goes out."""
import sys, os, json, numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_cfg = json.load(open(os.path.join(ROOT, 'config.json'))) if os.path.exists(os.path.join(ROOT, 'config.json')) else {}
VOICE, SPEED, SR = _cfg.get('voice', 'am_fenrir'), _cfg.get('voice_speed', 1.1), 24000
NAMES = ['hook', 'rewind', 'setup', 'detail', 'buildup', 'impact', 'toll']
MIN = {'hook': 3.6, 'rewind': 2.2, 'setup': 4.0, 'detail': 4.0, 'buildup': 4.0, 'impact': 4.5, 'toll': 4.5}
LEAD = {'hook': 0.9, 'rewind': 0.25, 'setup': 0.3, 'detail': 0.2, 'buildup': 0.5, 'impact': 0.9, 'toll': 1.3}
GAP, TAIL, CTA = 0.14, 0.35, 1.6

slug = sys.argv[1]
S = os.path.join(ROOT, 'stories', slug)
spec = json.load(open(f'{S}/spec.json'))
ENGINE, CLIPS, k = _cfg.get('voice_engine', 'kokoro'), None, None
if ENGINE == 'elevenlabs':
    from eleven import get_clips
    texts = []
    for name in NAMES:
        sc = spec['scenes'].get(name, [])
        texts += [ln['say'] for ln in (sc if isinstance(sc, list) else sc.get('lines', [])) if ln.get('say')]
    CLIPS = get_clips(slug, texts, _cfg)
    if CLIPS is None:
        print('WARNING: ElevenLabs narration failed, using the Kokoro backup voice for this video'); ENGINE = 'kokoro'
if ENGINE != 'elevenlabs':
    from kokoro_onnx import Kokoro
    k = Kokoro(f'{ROOT}/models/kokoro-v1.0.onnx', f'{ROOT}/models/voices-v1.0.bin')

def speak(say):
    if CLIPS is not None: return CLIPS[say]
    return k.create(say, voice=VOICE, speed=SPEED, lang='en-us')[0]

def trim(a, thr=0.008):
    i = np.where(np.abs(a) > thr)[0]
    return a[max(0, i[0] - 240): i[-1] + 1500] if len(i) else a

lines, durs, clips = {}, {}, []
start = 0.0
for name in NAMES:
    sc = spec['scenes'].get(name, [])
    L = sc if isinstance(sc, list) else sc.get('lines', [])
    t = LEAD[name]; lines[name] = []
    for ln in L:
        say = ln.get('say')
        if not say:
            lines[name].append({'t': round(t, 3), 'dur': 0.8}); continue
        a = trim(speak(say))
        d = len(a) / SR
        lines[name].append({'t': round(t, 3), 'dur': round(d, 3)})
        clips.append((start + t, a)); t += d + GAP
    durs[name] = round(max(MIN[name], t - GAP + TAIL) + (CTA if name == 'toll' else 0), 3)
    start += durs[name]

json.dump({'durs': durs, 'lines': lines, 'engine': ENGINE, 'voice': _cfg.get('eleven_voice_name') if ENGINE == 'elevenlabs' else VOICE, 'speed': SPEED}, open(f'{S}/timing.json', 'w'), indent=1)
os.makedirs(f'{S}/build', exist_ok=True)
track = np.zeros(int((start + 0.5) * SR))
for t0, a in clips:
    i = int(t0 * SR); track[i:i + len(a)] += a[:len(track) - i]
sf.write(f'{S}/build/voice.wav', track / max(1e-6, np.abs(track).max()) * 0.9, SR)
print('voice ok, total', round(start, 2), 's', durs)
