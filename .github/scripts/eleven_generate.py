"""Runs inside GitHub Actions. For every stories/*/eleven/request.json, makes each missing line with
ElevenLabs (raw 16-bit PCM, 24 kHz, mono) as stories/<slug>/eleven/<id>.pcm. Needs the
ELEVENLABS_API_KEY repository secret."""
import os, glob, json, time, urllib.request, urllib.error

KEY = os.environ.get('ELEVENLABS_API_KEY', '').strip()
for req_path in sorted(glob.glob('stories/*/eleven/request.json')):
    d = os.path.dirname(req_path)
    req = json.load(open(req_path))
    todo = [l for l in req['lines'] if not os.path.exists(f"{d}/{l['id']}.pcm")]
    if not todo:
        continue
    err = None
    if not KEY:
        err = 'ELEVENLABS_API_KEY secret is missing in this repo (Settings > Secrets and variables > Actions).'
    for l in todo:
        if err: break
        body = {'text': l['text'], 'model_id': req.get('model_id', 'eleven_v3')}
        if req.get('voice_settings'): body['voice_settings'] = req['voice_settings']
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{req['voice_id']}?output_format=pcm_24000"
        for attempt in range(4):
            try:
                r = urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode(),
                    headers={'xi-api-key': KEY, 'Content-Type': 'application/json'}), timeout=120)
                open(f"{d}/{l['id']}.pcm", 'wb').write(r.read()); print('ok', d, l['id']); break
            except urllib.error.HTTPError as e:
                msg = e.read().decode(errors='ignore')[:400]
                if e.code in (429, 500, 502, 503) and attempt < 3: time.sleep(5 * (attempt + 1)); continue
                err = f'HTTP {e.code} on line {l["id"]}: {msg}'; break
            except Exception as e:
                if attempt < 3: time.sleep(5); continue
                err = f'{type(e).__name__}: {e}'; break
    if err:
        open(f'{d}/error.txt', 'w').write(err + '\n'); print('ERROR', d, err)
    elif os.path.exists(f'{d}/error.txt'):
        os.remove(f'{d}/error.txt')
