"""One command: voice -> render -> sfx -> mix -> videos/<slug>.mp4 (+ cover.jpg)
Usage: python3 pipeline/make_video.py <slug>"""
import sys, os, subprocess, json, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
slug = sys.argv[1]
S = f'{ROOT}/stories/{slug}'; B = f'{S}/build'
def run(*a): print('>>', ' '.join(a), flush=True); subprocess.run(a, check=True, cwd=ROOT)

skip_render = '--mix-only' in sys.argv
if not skip_render:
    run('python3', '-I', 'pipeline/voice.py', slug)
    run('python3', 'pipeline/render.py', slug, 'full')
run('python3', '-I', 'pipeline/sfx.py', slug)
run('ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{B}/scenes/list.txt', '-c', 'copy', f'{B}/silent.mp4')
os.makedirs(f'{ROOT}/videos', exist_ok=True)
final = f'{ROOT}/videos/{slug}.mp4'
fc = ('[2:a]aresample=44100,pan=stereo|c0=c0|c1=c0,highpass=f=90,equalizer=f=3000:t=q:w=1.2:g=2.5,'
      'acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=4,asplit=2[vo][sc];'
      '[1:a]volume=0.9[sfx];[sfx][sc]sidechaincompress=threshold=0.1:ratio=2.5:attack=20:release=300:makeup=1[duck];'
      '[duck][vo]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9[a]')
run('ffmpeg', '-y', '-loglevel', 'error', '-i', f'{B}/silent.mp4', '-i', f'{B}/sfx.wav', '-i', f'{B}/voice.wav', '-filter_complex', fc,
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', final)
cover = (json.load(open(f'{B}/timeline.json')).get('cover') or {}).get('t', 1.6)
run('ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{cover:.3f}', '-i', final, '-frames:v', '1', '-q:v', '3', f'{ROOT}/videos/{slug}.jpg')
dur = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', final], capture_output=True, text=True).stdout.strip()
print('COVER_MS', round(cover * 1000)); print('DONE', final, f'{os.path.getsize(final)/1e6:.1f} MB', dur, 's')
