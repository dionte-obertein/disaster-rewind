"""Fetch PUBLIC DOMAIN archival photos from Wikimedia Commons for a story.
Triggered by pushing stories/<slug>/photos/request.json:
  {"queries": ["Category:Halifax Explosion", "Halifax explosion 1917 ruins"], "max": 24, "requested_at": <time>}
Writes stories/<slug>/photos/NN.jpg + credits.json (title, license, artist, date, source url).
Only files whose Commons license is public domain or CC0 are kept, so nothing copyrighted is ever used."""
import glob, json, os, re, time, urllib.parse, urllib.request

API = 'https://commons.wikimedia.org/w/api.php'
UA = {'User-Agent': 'DisasterRewindBot/1.0 (https://github.com/dionte-obertein/disaster-rewind)'}

def get(params):
    q = urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2})
    with urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers=UA), timeout=40) as r:
        return json.load(r)

def titles_for(query, limit):
    if query.startswith('Category:'):
        out, cont = [], {}
        while len(out) < limit:
            d = get({'action': 'query', 'list': 'categorymembers', 'cmtitle': query, 'cmtype': 'file', 'cmlimit': 100, **cont})
            out += [m['title'] for m in d.get('query', {}).get('categorymembers', [])]
            if 'continue' not in d: break
            cont = d['continue']
        return out[:limit]
    d = get({'action': 'query', 'list': 'search', 'srsearch': query, 'srnamespace': 6, 'srlimit': limit})
    return [m['title'] for m in d.get('query', {}).get('search', [])]

def strip(html): return re.sub(r'<[^>]+>', '', html or '').strip()

def is_pd(meta):
    lic = (meta.get('LicenseShortName', {}).get('value', '') + ' ' + meta.get('License', {}).get('value', '')).lower()
    return 'public domain' in lic or lic.strip().startswith('pd') or ' pd' in lic or 'cc0' in lic

for req_path in glob.glob('stories/*/photos/request.json'):
    d = os.path.dirname(req_path); req = json.load(open(req_path))
    done = os.path.join(d, 'credits.json')
    if os.path.exists(done) and json.load(open(done)).get('requested_at') == req.get('requested_at'): continue
    mx = req.get('max', 24); seen, credits = [], []
    for q in req.get('queries', []):
        try: seen += [t for t in titles_for(q, mx * 2) if t not in seen and re.search(r'\.(jpe?g|png|tiff?)$', t, re.I)]
        except Exception as e: print('query failed', q, e)
    for i in range(0, len(seen), 40):
        if len(credits) >= mx: break
        info = get({'action': 'query', 'titles': '|'.join(seen[i:i + 40]), 'prop': 'imageinfo', 'iiprop': 'url|size|extmetadata', 'iiurlwidth': 1600})
        for p in info.get('query', {}).get('pages', []):
            if len(credits) >= mx: break
            ii = (p.get('imageinfo') or [{}])[0]; meta = ii.get('extmetadata', {})
            if not ii or not is_pd(meta) or ii.get('width', 0) < 700: continue
            fn = f'{len(credits):02d}.jpg'
            try:
                with urllib.request.urlopen(urllib.request.Request(ii.get('thumburl') or ii['url'], headers=UA), timeout=60) as r: open(os.path.join(d, fn), 'wb').write(r.read())
            except Exception as e: print('download failed', p['title'], e); continue
            credits.append({'file': fn, 'title': p['title'], 'license': meta.get('LicenseShortName', {}).get('value', ''), 'artist': strip(meta.get('Artist', {}).get('value', '')),
                            'date': strip(meta.get('DateTimeOriginal', {}).get('value', '')), 'description': strip(meta.get('ImageDescription', {}).get('value', ''))[:300],
                            'source': ii.get('descriptionurl', '')})
            time.sleep(0.3)
    json.dump({'requested_at': req.get('requested_at'), 'photos': credits}, open(done, 'w'), indent=1)
    print(d, len(credits), 'public-domain photos')
