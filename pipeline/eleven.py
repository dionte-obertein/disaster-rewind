"""ElevenLabs narration through GitHub Actions.

The cloud machines that run the daily task cannot reach api.elevenlabs.io, but GitHub can.
So: write the lines we need into stories/<slug>/eleven/request.json, push, and the
"ElevenLabs voiceover" workflow (.github/workflows/voiceover.yml) makes one 24 kHz PCM clip per
line and pushes them back. Clips are cached by a hash of voice + model + text, so re-running
voice.py after a small script edit only asks for the changed lines.

get_clips(slug, texts, cfg) -> {text: numpy float array at 24 kHz} or None (caller falls back to Kokoro).
"""
import os, json, time, hashlib, subprocess
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 24000


def key(voice_id, model, text):
    return hashlib.sha1(f'{voice_id}|{model}|{text}'.encode()).hexdigest()[:16]


def git(*a, check=True):
    return subprocess.run(['git', '-c', 'user.name=Dionte Obertein',
                           '-c', 'user.email=dionte-obertein@users.noreply.github.com', *a],
                          cwd=ROOT, check=check, capture_output=True, text=True)


def load(path):
    a = np.frombuffer(open(path, 'rb').read(), dtype='<i2').astype(np.float32) / 32768.0
    return a


def get_clips(slug, texts, cfg, timeout=600):
    vid, model = cfg.get('eleven_voice_id'), cfg.get('eleven_model', 'eleven_v3')
    if not vid:
        return None
    d = os.path.join(ROOT, 'stories', slug, 'eleven')
    os.makedirs(d, exist_ok=True)
    want = {t: key(vid, model, t) for t in dict.fromkeys(texts)}
    missing = lambda: [t for t, h in want.items() if not os.path.exists(f'{d}/{h}.pcm')]
    if missing():
        req = {'voice_id': vid, 'model_id': model, 'voice_settings': cfg.get('eleven_settings', {}),
               'lines': [{'id': want[t], 'text': t} for t in missing()], 'requested_at': time.time()}
        json.dump(req, open(f'{d}/request.json', 'w'), indent=1)
        try:
            git('add', f'{d}/request.json')
            git('commit', '-m', f'voiceover request: {slug} ({len(req["lines"])} lines)')
            git('pull', '--rebase', '--autostash', '-q', check=False)
            git('push', '-q')
        except subprocess.CalledProcessError as e:
            print('ElevenLabs: could not push the request:', (e.stderr or '')[-300:])
            return None
        print(f'ElevenLabs: asked GitHub for {len(req["lines"])} lines, waiting...', flush=True)
        t0 = time.time()
        while missing() and time.time() - t0 < timeout:
            time.sleep(20)
            git('pull', '--rebase', '--autostash', '-q', check=False)
            err = f'{d}/error.txt'
            if os.path.exists(err) and os.path.getmtime(err) > t0 - 5:
                print('ElevenLabs workflow error:', open(err).read()[:500])
                break
        if missing():
            print(f'ElevenLabs: {len(missing())} lines still missing after {int(time.time()-t0)}s')
            return None
    return {t: load(f'{d}/{h}.pcm') for t, h in want.items()}
