"""Render a story to video frames. Usage:
  python3 pipeline/render.py <slug> test <scene>:<t> ...   -> stories/<slug>/build/test/*.jpg
  python3 pipeline/render.py <slug> full                   -> stories/<slug>/build/scenes/s*.mp4 + timeline.json
"""
import sys, base64, json, subprocess, os, time, http.server, threading, functools
from playwright.sync_api import sync_playwright

FPS = 30
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
slug, mode = sys.argv[1], sys.argv[2]
B = os.path.join(ROOT, 'stories', slug, 'build'); os.makedirs(B, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
handler = functools.partial(Q, directory=ROOT)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
chrome = next((p for p in ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'] if os.path.exists(p)), None)

with sync_playwright() as p:
    kw = dict(headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    if chrome: kw['executable_path'] = chrome
    b = p.chromium.launch(**kw)
    pg = b.new_page(viewport={'width': 1080, 'height': 1920})
    pg.on('console', lambda m: None if ('GL Driver' in m.text or '404' in m.text) else print('console:', m.text))
    pg.on('pageerror', lambda e: print('pageerror:', e))
    pg.goto(f'http://127.0.0.1:{port}/index.html?story={slug}')
    pg.wait_for_function('window.READY === true', timeout=180000)
    scenes = pg.evaluate('window.SCENES')
    json.dump({'scenes': scenes, 'cues': pg.evaluate('window.CUES'), 'cover': pg.evaluate('window.COVER')}, open(f'{B}/timeline.json', 'w'), indent=1)
    if mode == 'test':
        os.makedirs(f'{B}/test', exist_ok=True)
        for spec in sys.argv[3:]:
            si, t = spec.split(':'); si = int(si); t = float(t)
            d = pg.evaluate(f'window.renderFrame({si},{t},{int(t*FPS)})')
            open(f'{B}/test/s{si}_{t:.2f}.jpg', 'wb').write(base64.b64decode(d.split(',')[1]))
        print('scenes', [(s['name'], round(s['dur'], 2)) for s in scenes])
    else:
        os.makedirs(f'{B}/scenes', exist_ok=True)
        only = [int(x) for x in os.environ.get('ONLY', '').split(',') if x]
        for si in range(len(scenes)):
            if only and si not in only: continue
            n = round(scenes[si]['dur'] * FPS)
            tmp, final = f'{B}/scenes/tmp_{si}.mp4', f'{B}/scenes/s{si}.mp4'
            ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(FPS), '-c:v', 'mjpeg', '-i', '-',
                                   '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', str(FPS), tmp], stdin=subprocess.PIPE)
            t0 = time.time()
            for f in range(n):
                d = pg.evaluate(f'window.renderFrame({si},{f/FPS},{f})')
                ff.stdin.write(base64.b64decode(d.split(',')[1]))
            ff.stdin.close()
            if ff.wait() == 0: os.replace(tmp, final)
            print('scene', si, scenes[si]['name'], n, 'frames', f'{time.time()-t0:.1f}s', flush=True)
        with open(f'{B}/scenes/list.txt', 'w') as fh:
            for si in range(len(scenes)): fh.write(f"file 's{si}.mp4'\n")
    b.close()
