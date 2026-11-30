"""Build the map data for the globe fly-in: python3 pipeline/geo.py <slug>
Reads spec.geo = {"lat": .., "lon": ..} and writes stories/<slug>/build/geo.json:
  world: low-detail land (110m) for the spinning globe; near: high-detail coast (10m) around the place.
Data: Natural Earth via the world-atlas npm package (public domain)."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def decode(path):
    T = json.load(open(path)); tr = T.get('transform'); arcs = []
    for a in T['arcs']:
        x = y = 0; pts = []
        for p in a:
            if tr: x += p[0]; y += p[1]; pts.append((round(x * tr['scale'][0] + tr['translate'][0], 4), round(y * tr['scale'][1] + tr['translate'][1], 4)))
            else: pts.append(tuple(p))
        arcs.append(pts)
    def ring(ix):
        out = []
        for i in ix:
            pts = arcs[i] if i >= 0 else arcs[~i][::-1]
            out += pts if not out else pts[1:]
        return out
    rings = []
    for g in T['objects']['land']['geometries']:
        polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]
        for poly in polys:
            for r in poly: rings.append(ring(r))
    return rings

def main(slug):
    spec = json.load(open(f'{ROOT}/stories/{slug}/spec.json')); G = spec.get('geo')
    if not G: print('no geo in spec, skipping'); return
    lat, lon = G['lat'], G['lon']; R = G.get('radius_deg', 6)
    wa = f'{ROOT}/node_modules/world-atlas'
    world = [r[::2] if len(r) > 40 else r for r in decode(f'{wa}/land-110m.json')]
    near = []
    for r in decode(f'{wa}/land-10m.json'):
        xs = [p[0] for p in r]; ys = [p[1] for p in r]
        if max(xs) < lon - R * 1.6 or min(xs) > lon + R * 1.6 or max(ys) < lat - R or min(ys) > lat + R: continue
        # keep detail near the place, thin it out far away
        near.append([p for i, p in enumerate(r) if abs(p[0] - lon) < R * 1.6 and abs(p[1] - lat) < R or i % 12 == 0])
    os.makedirs(f'{ROOT}/stories/{slug}/build', exist_ok=True)
    json.dump({'world': world, 'near': near}, open(f'{ROOT}/stories/{slug}/build/geo.json', 'w'), separators=(',', ':'))
    print('geo ok', len(world), 'world rings', len(near), 'near rings', sum(map(len, near)), 'near points')

if __name__ == '__main__': main(sys.argv[1])
