// Disaster Rewind video engine. Reads stories/<slug>/spec.json (+ timing.json from voice.py)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const W = 1080, H = 1920, AMBER = '#ffb23e';
await document.fonts.load('100px Anton'); await document.fonts.load('800 100px Inter');
const SLUG = new URLSearchParams(location.search).get('story');
const spec = await (await fetch(`stories/${SLUG}/spec.json?${Date.now()}`)).json();
let timing = null;
try { const r = await fetch(`stories/${SLUG}/timing.json?${Date.now()}`); if (r.ok) timing = await r.json(); } catch (e) { }

// ---------- utils ----------
let seed = [...SLUG].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 1234567;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const HR = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOutBack = t => { const c = 1.70158; t = clamp(t); return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- normalize spec ----------
const SC = spec.scenes;
for (const k of ['hook', 'rewind', 'setup', 'detail', 'buildup', 'impact', 'toll']) {
  if (Array.isArray(SC[k])) SC[k] = { lines: SC[k] };
  SC[k] = SC[k] || { lines: [] }; SC[k].lines = SC[k].lines || [];
}
const EFFECTS = (spec.effects || [{ type: 'fire', at: 0 }]).map(e => ({ at: 0, ...e }));
const has = t => EFFECTS.find(e => e.type === t);
const mainFx = EFFECTS[0].type;
const DEF_HOOK_S0 = { fire: 4, explosion: -0.6, collapse: -0.6, flood: 0.4, sink: 2.5 };
const hookS0 = spec.hook_s0 ?? DEF_HOOK_S0[mainFx] ?? -0.6;
const impactS0 = spec.impact_s0 ?? -0.8, impactSpeed = spec.impact_speed ?? 1;

// ---------- renderer / world ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const TIME = spec.world?.time || 'day';
const PAL = {
  day: { sky: ['#56636e', '#a9b2b7', '#cfd3d2'], fog: 0xb9c0c2, hemi: [0xc4ced4, 0x4b4036, 1.25], sun: [0xfff1dd, 2.2], env: 0.55, exp: 1.0 },
  dusk: { sky: ['#232a40', '#7a5048', '#d0895a'], fog: 0x5a4c50, hemi: [0x8a8aa8, 0x3a2a22, 0.85], sun: [0xffb070, 1.5], env: 0.35, exp: 1.0 },
  night: { sky: ['#03050a', '#0b111d', '#1a2130'], fog: 0x0b0f17, hemi: [0x50628f, 0x1a140f, 0.7], sun: [0x8fa3d6, 0.55], env: 0.15, exp: 1.15 },
  storm: { sky: ['#20262b', '#3e474d', '#59636a'], fog: 0x4a5257, hemi: [0x9aa6ad, 0x2f2a25, 1.0], sun: [0xd8e0e6, 0.9], env: 0.35, exp: 1.0 },
}[TIME] || null;
const P = PAL;
renderer.toneMappingExposure = P.exp;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = P.env;
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
scene.background = canvasTex(8, 512, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, P.sky[0]); gr.addColorStop(0.55, P.sky[1]); gr.addColorStop(1, P.sky[2]);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
scene.fog = new THREE.Fog(P.fog, 30, 125);
scene.add(new THREE.HemisphereLight(P.hemi[0], P.hemi[1], P.hemi[2] * ((spec.world?.water === 'all' && TIME === 'night') ? 1.6 : 1)));
const sun = new THREE.DirectionalLight(P.sun[0], P.sun[1]);
sun.position.set(-18, 30, 14); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 110 }); sun.shadow.bias = -0.0006;
scene.add(sun);
const fireLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff7a2a, 0, 60, 1.6); scene.add(l); return l; });

const WATER_MODE = spec.world?.water || 'none'; // none | back | all
const GROUND = spec.world?.ground || 'cobble';
const groundTex = canvasTex(512, 512, (g, w, h) => {
  const base = { cobble: '#5d5a55', dirt: '#6b5842', grass: '#4d5a36', snow: '#d9dde0', sand: '#b8a27a' }[GROUND] || '#5d5a55';
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  if (GROUND === 'cobble') {
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -10 : 0; x < w; x += 22) {
      const v = 70 + rnd() * 40 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 9})`; g.beginPath(); g.roundRect(x + 1.5, y + 1.5, 19, 13, 4); g.fill();
    }
  } else for (let i = 0; i < 6000; i++) { const v = (rnd() - 0.5) * 40; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 400})`; g.fillRect(rnd() * w, rnd() * h, 3, 3); }
});
groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(60, 60);
const waterMat = new THREE.MeshPhysicalMaterial({ color: TIME === 'night' ? 0x1c2d3a : 0x34474f, roughness: 0.18, metalness: 0.1, clearcoat: 0.6 });
if (WATER_MODE === 'all') {
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 200, 200), waterMat); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = true; scene.add(sea);
  scene.userData.sea = sea;
  const shore = new THREE.Mesh(new THREE.PlaneGeometry(260, 40), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
  shore.rotation.x = -Math.PI / 2; shore.position.set(0, 0.05, -78); scene.add(shore);
} else {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  if (WATER_MODE === 'back') { const wt = new THREE.Mesh(new THREE.PlaneGeometry(260, 80), waterMat); wt.rotation.x = -Math.PI / 2; wt.position.set(0, 0.02, -58); scene.add(wt); }
}

// ---------- town ----------
function brickTex(base, win = '#1d2226') {
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = (y / 8) % 2 ? -8 : 0; x < w; x += 16) { const k = 0.85 + rnd() * 0.3; g.fillStyle = `rgba(0,0,0,${0.18 * (1 - k) + 0.05})`; g.fillRect(x, y, 15, 7); }
    g.fillStyle = '#e8dccb'; g.fillRect(84, 60, 88, 130); g.fillStyle = win; g.fillRect(92, 68, 72, 114);
    g.fillStyle = '#e8dccb'; g.fillRect(124, 68, 8, 114); g.fillRect(92, 120, 72, 6);
    g.fillStyle = 'rgba(160,180,190,0.25)'; g.fillRect(96, 72, 26, 46);
  });
  const emi = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(92, 68, 32, 52); g.fillRect(132, 68, 32, 52); g.fillRect(92, 126, 32, 56); g.fillRect(132, 126, 32, 56); });
  return { map, emi };
}
const PALETTE = ['#7a3b2a', '#8a5236', '#6b3a2f', '#94704f', '#5f4a3d', '#6e6a63'];
const townTex = PALETTE.map(c => brickTex(c));
function addBuilding(x, z, w, d, h) {
  const tt = townTex[(rnd() * townTex.length) | 0]; const lit = TIME === 'night' && rnd() < 0.55;
  const map = tt.map.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(Math.max(1, Math.round(Math.max(w, d) / 1.4)), Math.max(1, Math.round(h / 1.4))); map.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  if (lit) { const e = tt.emi.clone(); e.wrapS = e.wrapT = THREE.RepeatWrapping; e.repeat.copy(map.repeat); e.needsUpdate = true; m.emissiveMap = e; m.emissive = new THREE.Color(0xffb766); m.emissiveIntensity = 0.25 + rnd() * 0.35; }
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, h / 2, z); b.castShadow = b.receiveShadow = true; scene.add(b);
  const c = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.25, d + 0.25), new THREE.MeshStandardMaterial({ color: 0x3a2e28, roughness: 0.8 }));
  c.position.set(x, h + 0.12, z); c.castShadow = true; scene.add(c);
}

// ---------- particles (stateless, driven by time) ----------
const puff = (soft) => canvasTex(128, 128, (g, w, h) => {
  if (soft) { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); return; }
  for (let i = 0; i < 14; i++) { const x = 34 + rnd() * 60, y = 34 + rnd() * 60, r = 14 + rnd() * 20; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
}, false);
const TEX_SOFT = puff(true), TEX_SMOKE = puff(false);
const ptsScale = { value: 1 };
function makePoints(n, additive, tex) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), size = new Float32Array(n), col = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('col', new THREE.BufferAttribute(col, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, scale: ptsScale },
    vertexShader: `attribute float size; attribute vec4 col; varying vec4 vC; uniform float scale;
      void main(){ vC=col; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(520., size*scale/max(0.2,-mv.z)); }`,
    fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t=texture2D(map, gl_PointCoord); float a=vC.a*t.a; if(a<0.004) discard; gl_FragColor=vec4(vC.rgb, a); }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; scene.add(p);
  let k = 0;
  return {
    pts: p,
    begin() { k = 0; size.fill(0); },
    add(x, y, z, s, r, gg, b, a) { if (k >= n || s <= 0 || a <= 0) return; pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z; size[k] = s; col[k * 4] = r; col[k * 4 + 1] = gg; col[k * 4 + 2] = b; col[k * 4 + 3] = a; k++; },
    end() { g.attributes.position.needsUpdate = g.attributes.size.needsUpdate = g.attributes.col.needsUpdate = true; },
  };
}
const FLAME = makePoints(2600, true, TEX_SOFT);
const SMOKE = makePoints(1500, false, TEX_SMOKE);
const steelMat = new THREE.MeshStandardMaterial({ color: 0x2b2d2e, roughness: 0.6, metalness: 0.4 });
const DEB_N = 140;
const debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.3, 0.12), new THREE.MeshStandardMaterial({ color: 0x3a3330, roughness: 0.8 }), DEB_N);
debrisMesh.castShadow = true; scene.add(debrisMesh);
const dummy = new THREE.Object3D();

// ---------- hero ----------
const HS = spec.hero || { type: 'building' };
const hero = { R: 6, Hh: 6, emitters: [], update: () => { } };
const hasCollapse = !!has('collapse');

function signTexture(text, w, h) {
  return canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = '#1a1410'; g.fillRect(0, 0, cw, ch); g.strokeStyle = '#c9a25a'; g.lineWidth = 10; g.strokeRect(10, 10, cw - 20, ch - 20);
    let fs = ch * 0.62; g.font = `${fs}px Anton`; while (g.measureText(text).width > cw * 0.88) { fs -= 4; g.font = `${fs}px Anton`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffe2a8'; g.shadowColor = '#ffb040'; g.shadowBlur = 24; g.fillText(text, cw / 2, ch / 2 + 4);
  });
}

if (HS.type === 'tank') {
  const TR = HS.r || 4.5, TH = HS.h || 5, NP = 12;
  const tankMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#7d8284'), roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide });
  const panels = [];
  for (let i = 0; i < NP; i++) {
    const t0 = i / NP * Math.PI * 2, tl = Math.PI * 2 / NP, mid = t0 + tl / 2;
    const geo = new THREE.CylinderGeometry(TR, TR, TH, 6, 1, true, t0, tl); geo.translate(0, TH / 2, 0);
    const px = Math.sin(mid) * TR, pz = Math.cos(mid) * TR; geo.translate(-px, 0, -pz);
    const m = new THREE.Mesh(geo, tankMat); m.castShadow = m.receiveShadow = true;
    const piv = new THREE.Group(); piv.position.set(px, 0, pz); piv.add(m); scene.add(piv);
    panels.push({ piv, mid, px, pz, speed: 0.7 + rnd() * 0.8, delay: rnd() * 0.12, spin: (rnd() - 0.5) * 0.6, fly: rnd() });
  }
  const lid = new THREE.Mesh(new THREE.ConeGeometry(TR + 0.15, 0.9, 48), tankMat); lid.castShadow = true; scene.add(lid);
  Object.assign(hero, { R: TR, Hh: TH, center: new THREE.Vector3(0, TH / 2, 0) });
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; hero.emitters.push({ p: new THREE.Vector3(Math.sin(a) * TR, TH * (0.3 + 0.7 * rnd()), Math.cos(a) * TR), n: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)) }); }
  const burstAt = (EFFECTS.find(e => ['flood', 'explosion', 'collapse'].includes(e.type)) || { at: 1e9 }).at;
  hero.update = (s) => {
    const sb = s - burstAt;
    for (const p of panels) {
      const t = Math.max(0, sb - p.delay); const toward = Math.cos(p.mid);
      const tilt = Math.min(Math.PI / 2 * 1.02, Math.pow(t * (1.6 + p.speed), 2));
      const outD = (1 - Math.exp(-t * 1.6)) * (2 + 3 * p.fly + 2.5 * Math.max(0, toward));
      p.piv.position.set(p.px + Math.sin(p.mid) * outD, 0, p.pz + Math.cos(p.mid) * outD);
      p.piv.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(p.mid), 0, -Math.sin(p.mid)), tilt); if (t > 0) p.piv.rotateY(p.spin * t);
    }
    const lt = Math.max(0, sb); lid.position.set(0, Math.max(0.5, TH + 0.45 + 2.5 * lt - 4.4 * lt * lt), 0);
    lid.rotation.set(Math.min(lt, 0.8) * 1.2, 0, Math.min(lt, 0.8) * 0.5); lid.visible = lt < 0.9;
  };
} else if (HS.type === 'ship') {
  const L = HS.l || 24, B = HS.b || 4.2, FB = HS.freeboard || 2.6;
  const g = new THREE.Group(); scene.add(g);
  const hullGeo = new THREE.BoxGeometry(L, FB + 1.5, B, 24, 2, 2); const hp = hullGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) { const x = hp.getX(i); const k = x > L / 2 - 5 ? 1 - (x - (L / 2 - 5)) / 5 * 0.95 : x < -L / 2 + 2 ? 0.8 : 1; hp.setZ(i, hp.getZ(i) * k); }
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#30353b'), roughness: 0.5, metalness: 0.3 })); hull.position.y = (FB + 1.5) / 2 - 1.5; hull.castShadow = true; g.add(hull);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 0.25, B * 1.01), new THREE.MeshStandardMaterial({ color: 0x8a1d18 })); stripe.position.y = -0.6; g.add(stripe);
  const supMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.deck_color || '#e8e2d4'), roughness: 0.7 });
  if (TIME === 'night') { supMat.emissiveMap = townTex[0].emi; supMat.emissive = new THREE.Color(0xffd08a); supMat.emissiveIntensity = 0.5; }
  const decks = HS.decks || 2;
  for (let d = 0; d < decks; d++) { const sw = L * (0.62 - d * 0.12); const s = new THREE.Mesh(new THREE.BoxGeometry(sw, 1.3, B * 0.8), supMat); s.position.set(-L * 0.04, FB + 0.65 + d * 1.3, 0); s.castShadow = true; g.add(s); }
  const nf = HS.funnels ?? 2, fMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.funnel_color || '#c9a040'), roughness: 0.6 });
  const fTop = [];
  for (let f = 0; f < nf; f++) { const x = -L * 0.22 + f * (L * 0.44 / Math.max(1, nf - 1)) * (nf > 1 ? 1 : 0); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 3.6, 20), fMat); c.position.set(x, FB + decks * 1.3 + 1.6, 0); c.rotation.z = 0.08; c.castShadow = true; g.add(c); fTop.push(new THREE.Vector3(x + 0.15, FB + decks * 1.3 + 3.4, 0)); }
  for (const x of [L * 0.38, -L * 0.42]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 8), steelMat); m.position.set(x, FB + 4, 0); g.add(m); }
  Object.assign(hero, { R: L / 2, Hh: FB + decks * 1.3 + 3, center: new THREE.Vector3(0, FB, 0), group: g, funnels: fTop });
  for (let i = 0; i < 26; i++) { const x = (rnd() - 0.5) * L * 0.7; hero.emitters.push({ p: new THREE.Vector3(x, FB + rnd() * decks * 1.3, (rnd() < 0.5 ? -1 : 1) * B * 0.42), n: new THREE.Vector3(0, 0, 1), local: true }); }
  const sinkFx = has('sink');
  hero.update = (s) => {
    if (!sinkFx) return; const ss = s - sinkFx.at, dur = sinkFx.duration || 9;
    const k = smooth(0, dur, ss), k2 = smooth(dur * 0.4, dur, ss);
    g.rotation.z = -0.32 * k - 0.6 * k2 * (sinkFx.upend ? 1 : 0.2); g.rotation.x = 0.08 * k;
    g.position.y = -(hero.Hh + 3) * Math.pow(k, 1.6);
  };
} else {
  // building made of blocks (so it can collapse)
  const w = HS.w || 14, d = HS.d || 10, ht = HS.h || 6;
  const nx = Math.max(2, Math.round(w / 3.5)), ny = Math.max(1, Math.round(ht / 3)), nz = Math.max(2, Math.round(d / 3.5));
  const bw = w / nx, bh = ht / ny, bd = d / nz;
  const bt = brickTex(HS.color || '#6b3a2f', HS.window_color || '#1d2226');
  const map = bt.map.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(Math.max(1, Math.round(bw / 2.2)), Math.max(1, Math.round(bh / 2.4))); map.needsUpdate = true;
  const emi = bt.emi.clone(); emi.wrapS = emi.wrapT = THREE.RepeatWrapping; emi.repeat.copy(map.repeat); emi.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.88, emissiveMap: emi, emissive: new THREE.Color(0xffb766), emissiveIntensity: TIME === 'night' ? 0.55 : 0 });
  hero.mat = mat; hero.baseColor = new THREE.Color(1, 1, 1);
  const blocks = [];
  for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) {
    if (ix > 0 && ix < nx - 1 && iz > 0 && iz < nz - 1 && iy < ny - 1 && !hasCollapse) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.999, bh * 0.999, bd * 0.999), mat); m.castShadow = m.receiveShadow = true;
    const x = -w / 2 + bw * (ix + 0.5), y = bh * (iy + 0.5), z = -d / 2 + bd * (iz + 0.5); m.position.set(x, y, z); scene.add(m);
    blocks.push({ m, x, y, z, iy, r1: rnd(), r2: rnd(), r3: rnd() });
  }
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.4, d + 0.4), new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.8 }));
  trim.position.y = ht + 0.2; trim.castShadow = true; scene.add(trim);
  let sign = null, awning = null;
  if (HS.sign) {
    const sw = Math.min(w * 0.75, 2 + HS.sign.length * 0.55), sh = 1.3;
    sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshStandardMaterial({ map: signTexture(HS.sign, sw, sh), emissive: 0xffffff, emissiveMap: signTexture(HS.sign, sw, sh), emissiveIntensity: TIME === 'night' ? 0.9 : 0.15 }));
    sign.position.set(0, Math.min(ht - 0.9, 3.6), d / 2 + 0.6); scene.add(sign);
    awning = new THREE.Mesh(new THREE.BoxGeometry(sw * 0.9, 0.25, 1.4), new THREE.MeshStandardMaterial({ color: 0x3a1d16, roughness: 0.7 }));
    awning.position.set(0, sign.position.y - 1.0, d / 2 + 0.7); awning.castShadow = true; scene.add(awning);
  }
  Object.assign(hero, { R: Math.max(w, d) / 2, Hh: ht, center: new THREE.Vector3(0, ht / 2, 0), w, d });
  // fire emitters: window spots on visible faces + roof
  for (let ix = 0; ix < nx * 2; ix++) for (let iy = 0; iy < ny * 2; iy++) {
    hero.emitters.push({ p: new THREE.Vector3(-w / 2 + (w / (nx * 2)) * (ix + 0.5), (ht / (ny * 2)) * (iy + 0.6), d / 2 + 0.15), n: new THREE.Vector3(0, 0, 1) });
  }
  for (let iz = 0; iz < nz * 2; iz++) for (const sx of [-1, 1]) hero.emitters.push({ p: new THREE.Vector3(sx * (w / 2 + 0.15), ht * (0.3 + 0.5 * rnd()), -d / 2 + (d / (nz * 2)) * (iz + 0.5)), n: new THREE.Vector3(sx, 0, 0) });
  for (let i = 0; i < 18; i++) hero.emitters.push({ p: new THREE.Vector3((rnd() - 0.5) * w * 0.9, ht + 0.3, (rnd() - 0.5) * d * 0.9), n: new THREE.Vector3(0, 1, 0), roof: true });
  const col = has('collapse');
  hero.update = (s, F) => {
    // charring + window glow from fire
    const char = clamp(F * 1.1);
    mat.color.setRGB(1 - 0.8 * char, 1 - 0.85 * char, 1 - 0.87 * char);
    mat.emissive.setRGB(1, 0.72 - 0.35 * char, 0.4 - 0.3 * char);
    mat.emissiveIntensity = (TIME === 'night' ? 0.55 : 0) + F * 4.0 * (0.85 + 0.15 * Math.sin(s * 23));
    if (sign) { sign.material.emissiveIntensity = (TIME === 'night' ? 0.9 : 0.15) * (1 - char * 0.9); }
    if (!col) return;
    const cs = s - col.at;
    for (const b of blocks) {
      const delay = (b.iy / Math.max(1, ny)) * 0.15 + b.r1 * 0.35, t = Math.max(0, cs - delay);
      if (cs < delay) { b.m.position.set(b.x, b.y, b.z); b.m.rotation.set(0, 0, 0); continue; }
      const rest = 0.4 + b.r2 * bh * 0.5 + (b.iy / ny) * bh * 0.6;
      const y = Math.max(rest, b.y - 4.9 * t * t);
      const outk = (1 - Math.exp(-t * 2)) * (0.6 + b.r3 * 1.6);
      const ox = b.x * (1 + outk * 0.35), oz = b.z * (1 + outk * 0.35);
      b.m.position.set(ox, y, oz); const rr = Math.min(1, t * 1.3); b.m.rotation.set(rr * (b.r1 - 0.5) * 1.6, rr * b.r2, rr * (b.r3 - 0.5) * 1.6);
    }
    const tt = Math.max(0, cs); trim.position.y = Math.max(0.3, ht + 0.2 - 4.9 * tt * tt); trim.rotation.z = Math.min(0.5, tt * 0.4);
    if (sign) { sign.position.y = Math.max(0.6, Math.min(ht - 0.9, 3.6) - 4.9 * tt * tt); awning.position.y = Math.max(0.3, sign.position.y - 1.0); }
  };
}

// town layout around hero
const AV = hero.R + 4;
if (WATER_MODE === 'all') {
  for (let x = -110; x < 110;) { const w = 3 + rnd() * 5; addBuilding(x + w / 2, -72 - rnd() * 8, w, 4 + rnd() * 3, 3 + rnd() * 9); x += w + rnd() * 2; }
} else {
  for (const side of [-1, 1]) { let z = AV + 10; while (z < 75) { const dd = 3 + rnd() * 3; addBuilding(side * 6.8, z + dd / 2, 6, dd - 0.05, 3 + rnd() * 3.2); z += dd; } }
  for (let i = 0; i < 75; i++) {
    const a = rnd() * Math.PI * 2, r = AV + 6 + rnd() * 38; const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > AV - 2 && Math.abs(x) < 13) continue; if (WATER_MODE === 'back' && z < -16) continue;
    addBuilding(x, z, 3 + rnd() * 4, 3 + rnd() * 4, 2.5 + rnd() * 4.5);
  }
}

// ---------- flood surface ----------
const floodFx = has('flood');
let flood = null;
if (floodFx) {
  const MW = 80, MD = 80, SX = 160, SZ = 160;
  const geo = new THREE.PlaneGeometry(MW, MD, SX, SZ); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 10);
  const base = Float32Array.from(geo.attributes.position.array);
  const color = { water: 0x2d4650, mud: 0x4a3a28, molasses: 0x2c1205, lava: 0x3a0d02 }[floodFx.liquid || 'water'];
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: floodFx.liquid === 'molasses' ? 0.38 : 0.15, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.5, emissive: floodFx.liquid === 'lava' ? 0xff4a10 : 0, emissiveIntensity: floodFx.liquid === 'lava' ? 0.6 : 0 });
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; scene.add(mesh);
  const Hgt = floodFx.height || 4, speed = floodFx.speed || 6, src = floodFx.source || (HS.type === 'tank' ? 'hero' : 'far');
  const level = floodFx.level || Math.max(0.6, Hgt * 0.35);
  const fh = (x, z, s) => {
    if (s < 0) return -1;
    if (src === 'hero') {
      const r = Math.hypot(x, z) + 1e-6, fwd = Math.max(0, z / r); const TR = hero.R;
      const R = TR + speed * 0.85 * s - 0.25 * s * s; const Reff = TR + (R - TR) * (1 + 0.5 * fwd * fwd);
      const Pp = Math.max(level * 0.6, hero.Hh * Math.pow(TR / (TR + (R - TR) * 0.9), 1.35));
      const A = (Hgt * 0.55 * Math.exp(-s / 3.5) + 0.5); const dd = r - Reff;
      const inside = dd < 0 ? 1 : Math.exp(-((dd / 0.5) ** 2)); const front = dd > 0 ? Math.exp(-((dd / 0.75) ** 2)) : Math.exp(-((dd / 3.2) ** 2));
      let h = Pp * inside + A * front * smooth(0, 0.35, s); if (r < TR) h = Math.max(h, hero.Hh * (1 - smooth(0, 0.6, s)) + Pp);
      return h + (h > 0.05 ? 0.07 * Math.sin(x * 1.7 + s * 3.1) * Math.sin(z * 1.3 - s * 5) : 0);
    }
    const front = -(hero.R + 14) + speed * s, dd = x - front; if (dd > 4) return -1;
    let h = dd < 0 ? level + (Hgt - level) * Math.exp(dd / 6) : Hgt * Math.exp(-((dd / 1.4) ** 2));
    return h + 0.12 * Math.sin(x * 0.9 + s * 2.3) * Math.sin(z * 0.7 - s * 3.4) + 0.06 * Math.sin(x * 3.1 - z * 2.7 + s * 6);
  };
  flood = {
    h: fh, update(s) {
      mesh.visible = s >= 0; if (!mesh.visible) return; const a = geo.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) { const h = fh(base[i], base[i + 2], s); a[i + 1] = h > 0.03 ? h : -0.5; }
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    }, src, speed, Hgt
  };
}


// ---------- crowd: stylized faceless clay figures (no faces, no blood, no injuries) ----------
// spec.crowd = { count, mode: flee | watch | sick | gather, react_at (story s), era: old | modern, where: street | deck | around }
let IDLE_T = 0; // global clock for idle motion (set every frame)
const CR = spec.crowd || null;
const crowd = { update: () => { }, people: [] };
if (CR && (CR.count ?? 30) > 0) {
  const N = Math.min(70, CR.count ?? 30), MODE = CR.mode || 'flee';
  const reactAt = CR.react_at ?? ((EFFECTS[0]?.at || 0) + (EFFECTS[0]?.type === 'fire' ? 1.0 : 0.15));
  const ERA = CR.era || 'old';
  const CLOTH = ERA === 'old' ? ['#2b2b30', '#3d342c', '#4a3f35', '#26303a', '#5a4b3c', '#3b3b3b', '#6b5a48', '#2f3a2f', '#55443a', '#7a6a58']
    : ['#2d4a6b', '#7a2e2e', '#3f5d3a', '#c9b38a', '#444a55', '#8a6a3a', '#2b2b2b', '#5b4a7a', '#b0b4b8', '#a0522d'];
  const clay = new THREE.MeshStandardMaterial({ color: 0xc9b8a3, roughness: 0.85 });
  const clothMats = CLOTH.map(c => new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.9 }));
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1f1c1a, roughness: 0.8 });
  const gTorso = new THREE.CapsuleGeometry(0.2, 0.5, 4, 10), gHead = new THREE.SphereGeometry(0.14, 14, 12), gLimb = new THREE.CapsuleGeometry(0.07, 0.62, 3, 8);
  gLimb.translate(0, -0.38, 0); const gArm = new THREE.CapsuleGeometry(0.055, 0.5, 3, 8); gArm.translate(0, -0.3, 0);
  const gHat = new THREE.CylinderGeometry(0.13, 0.15, 0.12, 12), gBrim = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 16), gSkirt = new THREE.ConeGeometry(0.32, 0.7, 12, 1, true);
  const onDeck = (CR.where || (HS.type === 'ship' ? 'deck' : 'street')) === 'deck' && hero.group;
  const front = (hero.d || hero.R * 2) / 2;
  const cx0 = hero.center.x || 0, cz0 = hero.center.z || 0;
  for (let i = 0; i < N; i++) {
    const g = new THREE.Group(); const cloth = clothMats[(rnd() * clothMats.length) | 0], legsMat = rnd() < 0.5 ? darkMat : clothMats[(rnd() * clothMats.length) | 0];
    const dress = ERA === 'old' && rnd() < 0.35;
    const hip = new THREE.Group(); hip.position.y = 0.98; g.add(hip);
    const torso = new THREE.Mesh(gTorso, cloth); torso.position.y = 0.42; hip.add(torso);
    const head = new THREE.Mesh(gHead, clay); head.position.y = 0.95; hip.add(head);
    if (ERA === 'old' && rnd() < 0.55) { const hat = new THREE.Mesh(gHat, darkMat); hat.position.y = 1.08; hip.add(hat); const br = new THREE.Mesh(gBrim, darkMat); br.position.y = 1.02; hip.add(br); }
    const legs = [-1, 1].map(sd => { const l = new THREE.Mesh(gLimb, legsMat); l.position.set(sd * 0.1, 0.02, 0); hip.add(l); return l; });
    if (dress) { const sk = new THREE.Mesh(gSkirt, cloth); sk.position.y = -0.25; hip.add(sk); }
    const arms = [-1, 1].map(sd => { const a = new THREE.Mesh(gArm, cloth); a.position.set(sd * 0.27, 0.66, 0); hip.add(a); return a; });
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    let x, z, y = 0;
    if (onDeck) { x = (rnd() - 0.5) * hero.R * 1.3; z = (rnd() - 0.5) * 2.2; y = (HS.freeboard || 2.6); hero.group.add(g); }
    else {
      if (rnd() < 0.72) { x = (rnd() - 0.5) * Math.min(2 * hero.R + 4, 11); z = front + 2.5 + rnd() * 14; }
      else { const a = rnd() * Math.PI * 2; const r = hero.R + 2.5 + rnd() * 4; x = Math.cos(a) * r; z = Math.sin(a) * r; }
      scene.add(g);
    }
    const sc = 0.92 + rnd() * 0.16; g.scale.setScalar(sc);
    // escapers: come out of the building's front during the disaster (fire/collapse buildings, flee mode only)
    const escaper = !onDeck && MODE === 'flee' && HS.type !== 'ship' && HS.type !== 'tank' && rnd() < 0.42;
    let emerge = 0; if (escaper) { x = (rnd() - 0.5) * (hero.w || hero.R * 2) * 0.55; z = front + 0.4; emerge = reactAt + 0.2 + rnd() * 9; }
    const side = escaper ? (rnd() < 0.5 ? -1 : 1) : (Math.sign(x - cx0) || (rnd() < 0.5 ? -1 : 1));
    const fx = side * (escaper ? 0.55 + rnd() * 0.4 : 0.9), fz = escaper ? 0.8 + rnd() * 0.3 : 0.25 + rnd() * 0.35; const fl = Math.hypot(fx, fz);
    crowd.people.push({ g, hip, torso, legs, arms, x, y, z, walker: rnd() < 0.45, wdir: rnd() * Math.PI * 2, ph: rnd() * 6.283, delay: 0.1 + rnd() * 1.4,
      speed: Math.max(3.6 + rnd() * 1.6, (flood?.speed || 0) * 1.35), fdir: [fx / fl, fz / fl], armsUp: rnd() < 0.4, cough: 3 + rnd() * 4, dress, escaper, emerge });
  }
  const pose = (p, run, k, lean, armsUp) => {
    const sw = Math.sin(run) * k;
    p.legs[0].rotation.x = sw * 0.9; p.legs[1].rotation.x = -sw * 0.9;
    if (armsUp > 0) { p.arms[0].rotation.set(-2.6 * armsUp + sw * 0.2, 0, -0.35 * armsUp); p.arms[1].rotation.set(-2.6 * armsUp - sw * 0.2, 0, 0.35 * armsUp); }
    else { p.arms[0].rotation.set(-sw * 0.9, 0, -0.08); p.arms[1].rotation.set(sw * 0.9, 0, 0.08); }
    p.hip.rotation.x = lean; p.hip.position.y = 0.98 + Math.abs(Math.sin(run)) * 0.06 * k;
  };
  crowd.reactAt = reactAt; crowd.mode = MODE;
  crowd.update = (s) => {
    for (const p of crowd.people) {
      if (p.escaper && s < p.emerge) { p.g.visible = false; continue; }
      const r = p.escaper ? s - p.emerge + 0.6 : s - reactAt - p.delay; let x = p.x, z = p.z, face = p.wdir;
      if (r <= 0 || MODE === 'sick') {
        const T = IDLE_T + p.ph * 3;
        if (MODE === 'sick') { // slow hunched shuffle, periodic cough bend
          const v = 0.45; x = p.x + Math.cos(p.wdir) * Math.sin(T * 0.12) * 2.5; z = p.z + Math.sin(p.wdir) * Math.sin(T * 0.12) * 2.5; face = p.wdir + (Math.cos(T * 0.12) < 0 ? Math.PI : 0);
          const c = (T % p.cough) / p.cough, bend = c < 0.08 ? Math.sin(c / 0.08 * Math.PI) : 0;
          pose(p, T * 3.2, 0.35, 0.35 + bend * 0.5, 0); p.arms[1].rotation.set(-1.4 * bend - 0.2, 0, 0.2);
        } else if (p.walker) {
          const L = 4; const u = Math.sin(T * 0.25); x = p.x + Math.cos(p.wdir) * u * L; z = p.z + Math.sin(p.wdir) * u * L; face = p.wdir + (Math.cos(T * 0.25) < 0 ? Math.PI : 0);
          pose(p, T * 5.5, 0.55, 0.02, 0);
        } else { pose(p, 0, 0, 0.02 * Math.sin(T * 0.8), 0); p.arms[0].rotation.z = -0.08 + 0.03 * Math.sin(T); face = Math.atan2(-p.x, -p.z) + Math.sin(p.ph) * 1.2; }
      } else if (MODE === 'watch') {
        const k = smooth(0, 0.5, r); face = Math.atan2(cx0 - p.x, cz0 - p.z); x = p.x - Math.sin(face) * k * 1.5; z = p.z - Math.cos(face) * k * 1.5;
        pose(p, r * 9, 0.4 * (1 - smooth(0.5, 0.9, r)), -0.1 * k, 0); p.arms.forEach((a, j) => a.rotation.set(-2.5 * k, 0, (j ? 0.6 : -0.6) * k));
      } else { // flee (gather = flee too once it happens)
        const acc = Math.min(r, 0.5), dist = p.speed * (r - 0.25) + p.speed * 0.25 * (acc / 0.5) ** 2 * (r < 0.5 ? 1 : 0);
        const d = Math.max(0, r < 0.5 ? p.speed * acc * acc : dist);
        if (onDeck) { const dirx = p.x >= 0 ? 1 : -1; x = clamp(p.x + dirx * d * 0.5, -hero.R * 0.8, hero.R * 0.8); face = dirx > 0 ? Math.PI / 2 : -Math.PI / 2; }
        else { x = p.x + p.fdir[0] * d; z = p.z + p.fdir[1] * d; face = Math.atan2(p.fdir[0], p.fdir[1]); }
        const k = smooth(0, 0.35, r); pose(p, r * 13 + p.ph, k, 0.25 * k, p.armsUp ? k * (r < 2.5 ? 1 : 0.4) : 0);
      }
      p.g.position.set(x, p.y, z); p.g.rotation.y = face;
      let hide = !onDeck && Math.hypot(x, z) > 95;
      if (flood && !onDeck) { const fh = flood.h(x, z, s - floodFx.at); if (fh > 0.9) hide = true; }
      p.g.visible = !hide;
    }
  };
}

// ---------- effects update ----------
function fireColor(u) { // u 0..1 along life
  if (u < 0.25) return [1, lerp(0.95, 0.62, u / 0.25), lerp(0.7, 0.2, u / 0.25)];
  if (u < 0.6) return [1, lerp(0.62, 0.3, (u - 0.25) / 0.35), lerp(0.2, 0.05, (u - 0.25) / 0.35)];
  return [lerp(1, 0.5, (u - 0.6) / 0.4), lerp(0.3, 0.08, (u - 0.6) / 0.4), 0.03];
}
const _v = new THREE.Vector3();
function emitterWorld(e) { if (e.local && hero.group) { _v.copy(e.p); hero.group.localToWorld(_v); return _v; } return e.p; }
const emOrder = hero.emitters.map((e, i) => { const fx = has('fire'); const o = fx?.origin === 'left' ? (e.p.x + hero.R) / (2 * hero.R) : fx?.origin === 'right' ? (hero.R - e.p.x) / (2 * hero.R) : Math.hypot(e.p.x, e.p.y - hero.Hh * 0.3) / (hero.R + hero.Hh); return clamp(o * 0.8 + HR(i, 9) * 0.25 + (e.roof ? 0.15 : 0)); });

function setWorld(s) {
  FLAME.begin(); SMOKE.begin();
  let F = 0, flash = 0, shake = 0, lightI = 0;
  const lightPos = [];
  const dark = TIME === 'night' ? 1 : 0.55;
  for (const fx of EFFECTS) {
    const se = s - fx.at;
    if (fx.type === 'fire') {
      const spread = fx.spread || 4, E = hero.emitters.length; if (!E) continue;
      let sumK = 0; const ks = hero.emitters.map((e, i) => { const k = smooth(emOrder[i] * spread, emOrder[i] * spread + 1.4, se); sumK += k; return k; });
      const Ff = sumK / E; F = Math.max(F, Ff);
      const sc = (fx.size || 1) * Math.max(0.7, hero.R / 6);
      for (let i = 0; i < 1500; i++) {
        const ei = i % E, k = ks[ei]; if (k <= 0.01) continue;
        const e = hero.emitters[ei], p = emitterWorld(e), L = 0.55 + HR(i, 1) * 0.7;
        const age = (((se + HR(i, 2) * 10 * L) % L) + L) % L, u = age / L;
        const rise = 2.6 * u * (0.6 + HR(i, 3)) * sc * (0.5 + 0.5 * k);
        const sw = Math.sin(se * 3 + i) * 0.25 * u;
        const x = p.x + e.n.x * (0.5 * u + 0.2) + (HR(i, 4) - 0.5) * 0.9 * sc + sw, y = p.y + rise + e.n.y * 0.2, z = p.z + e.n.z * (0.5 * u + 0.2) + (HR(i, 5) - 0.5) * 0.9 * sc;
        const c = fireColor(u), sz = (0.7 + HR(i, 6) * 1.3) * sc * k * (u < 0.12 ? u / 0.12 : 1) * (1 - u * 0.4);
        FLAME.add(x, y, z, sz, c[0], c[1], c[2], 0.6 * Math.pow(1 - u, 1.3));
      }
      for (let i = 0; i < 260; i++) {
        const ei = (i * 7) % E, k = ks[ei]; if (k <= 0.01) continue;
        const e = hero.emitters[ei], p = emitterWorld(e), L = 3.5 + HR(i, 11) * 2.5;
        const age = (((se + HR(i, 12) * 10 * L) % L) + L) % L, u = age / L;
        const x = p.x + (HR(i, 13) - 0.5) * 2 + u * 6 * (fx.wind ?? 0.6) * sc, y = p.y + 1.5 * sc + u * 14 * sc, z = p.z + (HR(i, 14) - 0.5) * 2 - u * 2;
        const g = 0.09 + 0.12 * HR(i, 15) + 0.25 * (1 - u) * (TIME === 'night' ? 0.6 : 0.2);
        SMOKE.add(x, y, z, (2 + u * 7) * sc * (0.6 + 0.4 * k), g * 1.15, g * 0.95, g * 0.85, 0.8 * k * smooth(0, 0.08, u) * (1 - u));
      }
      lightI = Math.max(lightI, Ff * 60 * dark); lightPos.push(hero.center);
    } else if (fx.type === 'explosion') {
      const c = fx.center ? new THREE.Vector3(...fx.center) : hero.center.clone().setY(hero.Hh * 0.55);
      const Rb = (fx.size || 1) * Math.max(hero.R * 1.1, 6);
      if (se >= 0) {
        flash = Math.max(flash, Math.exp(-se * 9)); shake = Math.max(shake, 0.35 * Math.exp(-se * 1.2));
        for (let i = 0; i < 500; i++) {
          const born = HR(i, 21) * 0.18, age = se - born; if (age < 0 || age > 2.2) continue; const u = age / 2.2;
          const th = HR(i, 22) * Math.PI * 2, ph = Math.acos(lerp(-0.2, 1, HR(i, 23)));
          const dist = Rb * (1 - Math.exp(-age * 4.5)) * (0.35 + HR(i, 24) * 0.75);
          const x = c.x + Math.sin(ph) * Math.cos(th) * dist, y = c.y + Math.cos(ph) * dist + age * 2.5, z = c.z + Math.sin(ph) * Math.sin(th) * dist;
          const col = u < 0.08 ? [1, 1, 0.9] : fireColor(clamp((u - 0.08) * 1.3));
          FLAME.add(x, y, z, Rb * (0.25 + HR(i, 25) * 0.35) * (0.4 + (1 - Math.exp(-age * 6))), col[0], col[1], col[2], 0.9 * Math.pow(1 - u, 1.4));
        }
        for (let i = 0; i < 220; i++) {
          const born = 0.15 + HR(i, 31) * 3, age = se - born; if (age < 0) continue; const L = 7, u = Math.min(1, age / L);
          const th = HR(i, 32) * 6.283, rr = Rb * 0.4 * HR(i, 33);
          const y = c.y + Rb * 0.3 + age * 3.2 * (0.6 + HR(i, 34)), spreadk = 1 + age * 0.6;
          const g = 0.1 + 0.1 * HR(i, 35);
          SMOKE.add(c.x + Math.cos(th) * rr * spreadk + age * 0.8, y, c.z + Math.sin(th) * rr * spreadk, Rb * (0.35 + age * 0.22), g, g * 0.92, g * 0.85, 0.6 * (1 - u) * smooth(0, 0.3, age));
        }
        lightI = Math.max(lightI, 400 * Math.exp(-se * 2.5) * dark + 20); lightPos.push(c);
      }
      for (let i = 0; i < DEB_N; i++) {
        const t = se; if (t < 0) { dummy.scale.setScalar(0); }
        else {
          const th = HR(i, 41) * 6.283, v = 8 + HR(i, 42) * 16, vy = 4 + HR(i, 43) * 14;
          const y = c.y + vy * t - 4.9 * t * t; const tt = y < 0.1 ? (vy + Math.sqrt(vy * vy + 19.6 * c.y)) / 9.8 : t;
          dummy.position.set(c.x + Math.cos(th) * v * tt * 0.6, Math.max(0.1, y), c.z + Math.sin(th) * v * tt * 0.6); dummy.rotation.set(t * 9 * HR(i, 44), t * 7, 0);
          dummy.scale.setScalar(0.6 + HR(i, 45) * 2);
        }
        dummy.updateMatrix(); debrisMesh.setMatrixAt(i, dummy.matrix);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;
    } else if (fx.type === 'collapse') {
      if (se >= 0) {
        shake = Math.max(shake, 0.25 * smooth(0, 0.3, se) * Math.exp(-se * 0.7));
        for (let i = 0; i < 260; i++) {
          const born = HR(i, 51) * 1.2, age = se - born; if (age < 0) continue; const L = 6, u = Math.min(1, age / L);
          const th = HR(i, 52) * 6.283, rr = hero.R * (0.6 + 1.8 * (1 - Math.exp(-age * 0.9))) * (0.6 + HR(i, 53) * 0.6);
          const g = TIME === 'night' ? 0.25 : 0.55;
          SMOKE.add(Math.cos(th) * rr, 0.6 + age * 0.9 * HR(i, 54) * 3, Math.sin(th) * rr, 3 + age * 1.4, g * 1.05, g * 0.97, g * 0.85, 0.5 * (1 - u) * smooth(0, 0.3, age));
        }
      }
    } else if (fx.type === 'sink' && hero.funnels) {
      for (let i = 0; i < 400; i++) {
        const f = hero.funnels[i % hero.funnels.length]; _v.copy(f); hero.group.localToWorld(_v); const L = 4, age = (((s + HR(i, 61) * 10 * L) % L) + L) % L, u = age / L;
        const g = 0.12;
        SMOKE.add(_v.x - u * 5, _v.y + u * 6, _v.z, 1.2 + u * 4, g, g, g, 0.45 * (1 - u) * smooth(0, 0.1, u) * (1 - smooth(fx.at, fx.at + 4, s) * 0.8));
      }
      if (se > 0) for (let i = 0; i < 500; i++) {
        const L = 1.6, age = (((se + HR(i, 62) * 10 * L) % L) + L) % L, u = age / L, x = (HR(i, 63) - 0.3) * hero.R * 1.6;
        SMOKE.add(x, 0.3 + u * 1.5 * HR(i, 64), (HR(i, 65) - 0.5) * 6, 1 + u * 2.5, 0.8, 0.85, 0.88, 0.35 * (1 - u) * (1 - smooth(fx.duration || 9, (fx.duration || 9) + 2, se)));
      }
    } else if (fx.type === 'flood' && flood) {
      if (se > 0) {
        shake = Math.max(shake, 0.12 * Math.exp(-se * 0.6));
        for (let i = 0; i < 500; i++) { // spray at the front
          const L = 1.2, age = (((se + HR(i, 71) * 10 * L) % L) + L) % L, u = age / L; const x = (HR(i, 72) - 0.5) * 70;
          let z; if (flood.src === 'hero') { const a = HR(i, 73) * 6.283; const R = hero.R + flood.speed * 0.85 * se; z = Math.cos(a) * R; const xx = Math.sin(a) * R; if (se > 4) continue; SMOKE.add(xx, flood.h(xx, z, se) + u * 2, z, 1.2 + u * 2, 0.55, 0.45, 0.35, 0.25 * (1 - u)); continue; }
          const fx2 = -(hero.R + 14) + flood.speed * se; z = (HR(i, 72) - 0.5) * 70; const hh = flood.h(fx2, z, se);
          SMOKE.add(fx2 + u * 1.5, hh + u * 3 * HR(i, 74), z, 1.5 + u * 3, 0.85, 0.9, 0.92, 0.35 * (1 - u));
        }
      }
    }
  }
  hero.update(s, F); crowd.update(s);
  if (flood) flood.update(s - floodFx.at);
  // sea bob
  if (scene.userData.sea) { const sg = scene.userData.sea.geometry, a = sg.attributes.position.array; for (let i = 0; i < a.length; i += 3) a[i + 2] = 0.12 * Math.sin(a[i] * 0.3 + s * 1.3) + 0.08 * Math.sin(a[i + 1] * 0.45 + s * 1.9); sg.attributes.position.needsUpdate = true; }
  fireLights.forEach((l, i) => {
    const c = lightPos[0] || hero.center; l.position.set(c.x + (i - 1) * hero.R * 0.7, hero.Hh * 0.9 + 1, c.z + hero.R * 0.6 + 2);
    l.intensity = lightI * (0.8 + 0.2 * Math.sin(s * (17 + i * 5) + i)) / 3;
  });
  FLAME.end(); SMOKE.end();
  return { F, flash, shake };
}

// ---------- 2D compositing ----------
const camera = new THREE.PerspectiveCamera(52, W / H, 0.1, 500);
const out = document.createElement('canvas'); out.width = W; out.height = H; document.body.appendChild(out);
const ctx = out.getContext('2d');
const grains = Array.from({ length: 4 }, () => { const c = document.createElement('canvas'); c.width = 540; c.height = 960; const g = c.getContext('2d'); const id = g.createImageData(540, 960); for (let i = 0; i < id.data.length; i += 4) { const v = rnd() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); return c; });
function post(fno, grain = 0.07, vig = 0.55) {
  ctx.save(); ctx.globalAlpha = grain; ctx.globalCompositeOperation = 'overlay'; ctx.drawImage(grains[fno % 4], 0, 0, W, H); ctx.restore();
  const vg = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.25, W / 2, H * 0.5, H * 0.72); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${vig})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}
function setCam(c) {
  camera.fov = c.fov || 52; camera.updateProjectionMatrix(); ptsScale.value = H / (2 * Math.tan(camera.fov * Math.PI / 360));
  camera.position.set(...c.pos); camera.lookAt(...c.look);
}
function render3D(filter) { renderer.render(scene, camera); ctx.save(); if (filter) ctx.filter = filter; ctx.drawImage(renderer.domElement, 0, 0); ctx.restore(); }

function caption(text, y, size, t, t0, opts = {}) {
  const dt = t - t0; if (dt < 0) return; if (opts.until !== undefined && t > opts.until) return;
  const fadeOut = opts.until !== undefined ? 1 - smooth(opts.until - 0.12, opts.until, t) : 1;
  const sc0 = opts.noPop ? 1 : 0.6 + 0.4 * easeOutBack(dt / 0.22);
  const words = text.split(' '); ctx.save(); ctx.font = `${size}px Anton`; ctx.textBaseline = 'middle';
  let widths = words.map(w => ctx.measureText(w.replace(/\*/g, '')).width); const sp = size * 0.24;
  const total = widths.reduce((a, b) => a + b, 0) + sp * (words.length - 1);
  const fit = Math.min(1, (opts.maxW || 980) / total);
  ctx.translate(opts.x ?? W / 2, y); ctx.scale(sc0 * fit, sc0 * fit); ctx.rotate((opts.rot ?? 0) * (1 - easeOut(dt / 0.25)));
  ctx.globalAlpha = clamp(dt / 0.08) * fadeOut; let x = -total / 2;
  words.forEach((w, i) => {
    const hl = w.includes('*'), s = w.replace(/\*/g, '');
    ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.16; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = size * 0.25; ctx.shadowOffsetY = size * 0.06; ctx.strokeText(s, x, 0); ctx.shadowColor = 'transparent';
    ctx.fillStyle = hl ? (opts.hl || AMBER) : (opts.color || '#fff'); ctx.fillText(s, x, 0); x += widths[i] + sp;
  });
  ctx.restore();
}
function label(text, x, y, size, alpha = 1, color = '#fff', font = 'Inter', weight = 800, align = 'center') {
  ctx.save(); ctx.globalAlpha = alpha; ctx.font = `${weight} ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  let w = ctx.measureText(text).width; if (w > 1000) { ctx.font = `${weight} ${size * 1000 / w}px ${font}`; }
  ctx.lineWidth = size * 0.2; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.restore();
}
function bigText(txt, y, size, alpha, color = AMBER) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.font = `${size}px Anton`; const w = ctx.measureText(txt).width; if (w > 980) { size *= 980 / w; ctx.font = `${size}px Anton`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = size * 0.08; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.strokeText(txt, W / 2, y); ctx.fillStyle = color; ctx.fillText(txt, W / 2, y); ctx.restore();
}

// ---------- timing ----------
const NAMES = ['hook', 'rewind', 'setup', 'detail', 'buildup', 'impact', 'toll'];
const MIN = { hook: 3.6, rewind: 2.2, setup: 4.0, detail: 4.0, buildup: 4.0, impact: 4.5, toll: 4.5 };
const LEAD = { hook: 0.9, rewind: 0.25, setup: 0.3, detail: 0.2, buildup: 0.5, impact: 0.9, toll: 1.3 };
const CTA = 1.6;
const lineT = {};
const SCENES = NAMES.map(name => {
  let dur, lt;
  if (timing?.lines?.[name]) { lt = timing.lines[name]; dur = timing.durs[name]; }
  else { let t = LEAD[name]; lt = SC[name].lines.map(l => { const d = 0.33 * (l.say || l.cap || '').split(/\s+/).length + 0.2; const r = { t, dur: d }; t += d + 0.12; return r; }); dur = Math.max(MIN[name], t + 0.35) + (name === 'toll' ? CTA : 0); }
  lineT[name] = lt; return { name, dur };
});
let acc = 0; for (const s of SCENES) { s.start = acc; acc += s.dur; }
const SD = Object.fromEntries(SCENES.map(s => [s.name, s]));
// captions: "A / B" = two rows from one line. Rows are grouped two per screen.
function captionGroups(name) {
  const L = SC[name].lines, lt = lineT[name], groups = []; let cur = [];
  L.forEach((l, k) => {
    if (!l.cap) return; const rows = l.cap.split(' / ').map((c, j) => ({ c, t: lt[k].t + j * lt[k].dur * 0.45 }));
    if (cur.length + rows.length > 2) { groups.push(cur); cur = []; }
    cur.push(...rows);
  });
  if (cur.length) groups.push(cur); return groups;
}
const CG = {};
function drawLines(name, t, y0, size = 96, gap = 150, opt = {}) {
  const groups = CG[name] || (CG[name] = captionGroups(name));
  groups.forEach((g, gi) => {
    const next = groups[gi + 1]?.[0].t;
    g.forEach((r, j) => caption(r.c, y0 + j * gap, j ? size * 1.1 : size, t, r.t, { until: next !== undefined ? next - 0.05 : opt.until, rot: j ? -0.05 : 0.04, noPop: opt.noPop }));
  });
}

// ---------- audio cues ----------
const cues = []; const cue = (name, t, type, extra = {}) => cues.push({ t: +(SD[name].start + t).toFixed(3), type, ...extra });
const FX_CUE = { fire: ['ignite', 'crackle'], explosion: ['burst', 'roar'], collapse: ['burst', 'roar'], flood: ['burst', 'roar'], sink: ['roar', 'creak'] };
function fxCues(name, s0, dur) {
  for (const fx of EFFECTS) {
    const tAt = fx.at - s0; const types = FX_CUE[fx.type] || [];
    if (tAt >= 0 && tAt < dur) types.forEach(ty => cue(name, tAt, ty, { len: dur - tAt }));
    else if (tAt < 0 && fx.type === 'fire') cue(name, 0, 'crackle', { len: dur });
    else if (tAt < 0) cue(name, 0, 'roar', { len: dur });
  }
}
fxCues('hook', hookS0, SD.hook.dur); lineT.hook.forEach(l => cue('hook', l.t, 'hit')); cue('hook', SD.hook.dur - 0.4, 'engulf');
cue('rewind', 0, 'rewind'); lineT.rewind.forEach(l => cue('rewind', l.t, 'hit'));
lineT.setup.forEach(l => cue('setup', l.t, 'pop')); lineT.detail.forEach(l => cue('detail', l.t, 'pop'));
cue('buildup', 0.3, 'ticks'); lineT.buildup.forEach(l => cue('buildup', l.t, 'pop'));
cue('impact', 0.1, 'clock'); fxCues('impact', impactS0, SD.impact.dur); lineT.impact.forEach(l => cue('impact', l.t, 'hit'));
cue('toll', 0.2, 'ticks'); cue('toll', 0.2, 'hit'); lineT.toll.forEach(l => cue('toll', l.t, 'pop')); cue('toll', SD.toll.dur - CTA, 'hit');

// crowd ambience: calm before the moment, panic sounds after (spec.sound = { calm, panic } overrides)
if (CR && crowd.reactAt !== undefined) {
  const M = crowd.mode;
  const calm = spec.sound?.calm ?? (M === 'sick' ? 'cough' : 'murmur');
  const panic = spec.sound?.panic ?? ({ flee: 'screams', gather: 'screams', watch: 'gasps', sick: 'cough' }[M] || 'screams');
  const crowdScene = (name, sOf) => {
    const D = SD[name].dur; let tr = null; for (let t = 0; t < D; t += 0.02) if (sOf(t) >= crowd.reactAt) { tr = t; break; }
    if (tr === null) { if (calm !== 'none') cue(name, 0, 'crowd', { kind: calm, len: D }); return; }
    if (tr > 0.05 && calm !== 'none') cue(name, 0, 'crowd', { kind: calm, len: tr });
    if (panic !== 'none') cue(name, tr, 'crowd', { kind: panic, len: D - tr });
  };
  crowdScene('hook', t => hookS0 + t);
  crowdScene('impact', t => impactS0 + Math.max(0, t + impactS0) * (impactSpeed - 1) + t);
  for (const n of ['setup', 'detail', 'buildup']) if (calm !== 'none') cue(n, 0, 'crowd', { kind: calm, len: SD[n].dur, quiet: n === 'buildup' });
}

// ---------- cameras ----------
const R = HS.type === 'ship' ? hero.R * 0.62 : hero.R, Hh = hero.Hh;
const camFloor = flood ? flood.Hgt + 1.8 : 0;
const farFlood = flood && flood.src === 'far';
const CAM = {
  hook: (t, sh) => ({ pos: [R * 0.12 + sh * Math.sin(t * 61), Math.max(0.8, camFloor, Hh * 0.25 + 0.6) + sh * Math.sin(t * 47), R * 2.9 + 9 - t * 0.4], look: [0, Hh * 0.85 + sh * 2 * Math.sin(t * 37), 0], fov: 54 }),
  setup: t => { const a = -0.28 + t * 0.05, r = R * 2.4 + 10; return { pos: [Math.sin(a) * r, Hh * 1.1 + 5 - t * 0.25, Math.cos(a) * r], look: [0, Hh * 0.45, 0], fov: 50 }; },
  detail: t => { const a = 0.5 - t * 0.04, r = R * 1.7 + 7 - t * 0.3; return { pos: [Math.sin(a) * r, Hh * 0.35 + 1.2, Math.cos(a) * r], look: [0, Hh * 0.6, 0], fov: 46 }; },
  buildup: t => { const a = -0.42 + t * 0.03, r = R * 1.5 + 5; return { pos: [Math.sin(a) * r, 1.3 + t * 0.15, Math.cos(a) * r], look: [0, Hh * 0.7, 0], fov: 48 }; },
  impact: (t, sh) => { const a = 0.18 + t * 0.02, r = R * 2.8 + 14 - t * 0.5; return { pos: [Math.sin(a) * r + sh * Math.sin(t * 50), Hh * 1.5 + 8 - t * 0.4, Math.cos(a) * r], look: [farFlood ? -6 : 0, Hh * 0.35, 0], fov: 54 }; },
};
const GRADE = { hook: 'contrast(1.1) saturate(1.0)', setup: 'contrast(1.06) saturate(0.92)', detail: 'contrast(1.08) saturate(0.95)', buildup: 'contrast(1.1) saturate(0.7) brightness(0.55) sepia(0.3)', impact: 'contrast(1.1) saturate(1.0)' };
const ACCENT_BG = { fire: ['#1c0703', '#050101'], explosion: ['#1a0c03', '#050201'], flood: ['#03121a', '#010407'], collapse: ['#141414', '#040404'], sink: ['#04101a', '#010306'] }[mainFx] || ['#1a0a03', '#050201'];

function hookFrame(t, fno, rewind = false) {
  const s = hookS0 + t; const st = setWorld(s);
  setCam(CAM.hook(t, st.shake)); render3D(rewind ? 'saturate(0.35) contrast(1.15) brightness(0.95) hue-rotate(-8deg)' : GRADE.hook);
  if (st.flash > 0.02) { ctx.fillStyle = `rgba(255,240,215,${st.flash * 0.85})`; ctx.fillRect(0, 0, W, H); }
}
function frame(si, t, fno) {
  ctx.clearRect(0, 0, W, H); const sc = SCENES[si].name, D = SCENES[si].dur; IDLE_T = SCENES[si].start + t;
  if (sc === 'hook') {
    hookFrame(t, fno);
    if (spec.hook_label) caption(spec.hook_label, 330, 64, t, 0.05, { until: D - 0.3, noPop: true, color: '#e9e4da' });
    drawLines('hook', t, 820, 130, 170);
    const e = smooth(D - 0.4, D, t); if (e > 0) { ctx.fillStyle = `rgba(0,0,0,${e})`; ctx.fillRect(0, 0, W, H); }
    post(fno);
  } else if (sc === 'rewind') {
    const HD = SD.hook.dur, tr = Math.max(0.15, HD - 0.5 - (HD - 0.65) * easeOut(Math.min(1, t / 1.35) ** 1.3));
    hookFrame(tr, fno, true);
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#000'; for (let y = (fno * 7) % 6; y < H; y += 6) ctx.fillRect(0, y, W, 2); ctx.restore();
    if (t < 1.4) { ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#fff'; const by = (fno * 173) % H; ctx.fillRect(0, by, W, 8 + (fno % 3) * 6); ctx.restore(); }
    label('◀◀ REWIND', 90, 200, 52, t < 1.4 ? (fno % 16 < 10 ? 1 : 0.3) : 0, '#fff', 'Inter', 800, 'left');
    drawLines('rewind', t, 820, 112, 140);
    post(fno, 0.12, 0.6);
  } else if (['setup', 'detail', 'buildup'].includes(sc)) {
    setWorld(-50); setCam(CAM[sc](t)); render3D(GRADE[sc]);
    if (sc === 'setup') {
      if (SC.setup.title) caption(SC.setup.title, 230, 84, t, 0.2, { noPop: true });
      if (spec.date_label) label(spec.date_label, W / 2, 330, 46, smooth(0.35, 0.6, t), '#e9e4da');
      drawLines('setup', t, 1380, 92, 140);
    } else if (sc === 'detail') {
      drawLines('detail', t, 680, 96, 150);
    } else {
      const B = SC.buildup.big;
      if (B) {
        let txt = B.text || '';
        if (B.to !== undefined) { const k = easeOut(clamp((t - 0.4) / 1.6)); txt = (B.prefix || '') + Math.round(lerp(B.from ?? 0, B.to, k)).toLocaleString('en-US') + (B.suffix || ''); }
        if (B.top) label(B.top, W / 2, 540, 54, smooth(0.15, 0.35, t), '#e9e4da');
        bigText(txt, 790, B.size || 300, smooth(0.15, 0.35, t));
      }
      drawLines('buildup', t, 1150, 88, 135);
    }
    post(fno);
  } else if (sc === 'impact') {
    const s = impactS0 + Math.max(0, t + impactS0) * (impactSpeed - 1) + t; const st = setWorld(s);
    setCam(CAM.impact(t, st.shake)); render3D(GRADE.impact);
    if (st.flash > 0.02) { ctx.fillStyle = `rgba(255,240,215,${st.flash * 0.8})`; ctx.fillRect(0, 0, W, H); }
    const pre = -impactS0 - (EFFECTS[0].at > 0 ? 0 : 0);
    if (SC.impact.time && t < 0.85) { ctx.save(); ctx.globalAlpha = 0.55 * (1 - smooth(0.7, 0.85, t)); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore(); bigText(SC.impact.time, 860, 150, smooth(0.05, 0.15, t) * (1 - smooth(0.7, 0.85, t)), '#fff'); }
    drawLines('impact', t, 540, 94, 145);
    post(fno);
  } else if (sc === 'toll') {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, ACCENT_BG[0]); g.addColorStop(1, ACCENT_BG[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // drifting ash / bubbles
    ctx.save(); for (let i = 0; i < 90; i++) { const sp = 40 + HR(i, 81) * 90, x = (HR(i, 82) * W + Math.sin(t * 0.8 + i) * 20), y = ((HR(i, 83) * H + (mainFx === 'flood' || mainFx === 'sink' ? -1 : 1) * sp * t) % H + H) % H; ctx.globalAlpha = 0.15 + 0.35 * HR(i, 84); ctx.fillStyle = mainFx === 'fire' || mainFx === 'explosion' ? (HR(i, 85) < 0.3 ? '#ff8a3a' : '#9a8f86') : '#9fb6c2'; ctx.beginPath(); ctx.arc(x, y, 2 + HR(i, 86) * 4, 0, 7); ctx.fill(); } ctx.restore();
    const ctaT = D - CTA;
    if (t < ctaT) {
      const T = SC.toll; const n = Math.round((T.number || 0) * easeOut(clamp((t - 0.2) / 1.0)));
      if (T.number !== undefined) bigText(n.toLocaleString('en-US') + (T.suffix || ''), 700, 400, smooth(0.15, 0.3, t));
      if (T.label) label(T.label, W / 2, 960, 70, smooth(0.5, 0.7, t), '#fff', 'Anton', 400);
      if (T.sub) label(T.sub, W / 2, 1060, 52, smooth(0.9, 1.1, t), '#cfc6b8', 'Anton', 400);
      drawLines('toll', t, 1290, 72, 100, { noPop: true, until: ctaT });
    } else {
      caption('FOLLOW FOR A NEW', 820, 100, t, ctaT);
      caption('*DISASTER* EVERY DAY', 960, 104, t, ctaT + 0.2, { rot: -0.04 });
      label('@disaster.rewind', W / 2, 1120, 46, smooth(ctaT + 0.4, ctaT + 0.6, t), '#cfc6b8');
    }
    post(fno, 0.09, 0.5);
  }
  return out.toDataURL('image/jpeg', 0.92);
}

window.SCENES = SCENES.map(s => ({ name: s.name, dur: s.dur, start: s.start }));
window.DBG = { FLAME, SMOKE, fireLights, sun, renderer };
window.CUES = cues; window.LINES = lineT;
window.renderFrame = (si, t, fno) => frame(si, t, fno);
window.READY = true;
