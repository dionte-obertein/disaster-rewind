// Disaster Rewind video engine. Reads stories/<slug>/spec.json (+ timing.json from voice.py)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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
const DEF_HOOK_S0 = { crash: -0.8, cyclone: 1.2, lahar: 1.0, gale: 1.0, strike: -0.8, fire: 4, explosion: -0.6, collapse: -0.6, flood: 0.4, sink: 2.5, ram: -1.0 };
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
  day: { sky: ['#4a6a8c', '#9fb6c8', '#d5dcdf'], fog: 0xaebbc4, hemi: [0xc4ced4, 0x4b4036, 1.25], sun: [0xfff1dd, 2.2], env: 0.55, exp: 1.0 },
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
scene.fog = new THREE.Fog(P.fog, TIME === 'day' ? 45 : 30, TIME === 'day' ? 170 : 125);
scene.add(new THREE.HemisphereLight(P.hemi[0], P.hemi[1], P.hemi[2] * ((spec.world?.water === 'all' && TIME === 'night') ? 1.6 : 1)));
const sun = new THREE.DirectionalLight(P.sun[0], P.sun[1]);
sun.position.set(-18, 30, 14); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 110 }); sun.shadow.bias = -0.0006;
scene.add(sun);
const fireLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff7a2a, 0, 60, 1.6); scene.add(l); return l; });

const WATER_MODE = spec.world?.water || 'none'; // none | back | all
const GROUND = spec.world?.ground || 'cobble';
const GH = new Float32Array(512 * 512).fill(0.5);
const groundTex = canvasTex(512, 512, (g, w, h) => {
  const base = { cobble: '#5d5a55', dirt: '#6b5842', grass: '#4d5a36', snow: '#d9dde0', sand: '#b8a27a', asphalt: '#3a3b3d' }[GROUND] || '#5d5a55';
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  if (GROUND === 'cobble') {
    g.fillStyle = '#2f2c29'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -10 : 0; x < w; x += 22) {
      const v = 70 + rnd() * 45 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 9})`; g.beginPath(); g.roundRect(x + 1.5, y + 1.5, 19, 13, 5); g.fill();
      for (let yy = 2; yy < 14; yy++) for (let xx = 2; xx < 20; xx++) { const X = (x + xx + w) % w, Y = y + yy; if (Y < h) GH[Y * w + X] = 0.75 + 0.2 * Math.sin(Math.PI * (yy - 2) / 12) * Math.sin(Math.PI * (xx - 2) / 18); }
    }
  } else for (let i = 0; i < 9000; i++) { const v = (rnd() - 0.5) * 40; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 400})`; const X = rnd() * w, Y = rnd() * h; g.fillRect(X, Y, 3, 3); GH[(Y | 0) * w + (X | 0)] = 0.5 + v / 80; }
});
const groundNormal = heightToNormal(GH, 512, 512, GROUND === 'cobble' ? 5 : 2); groundNormal.wrapS = groundNormal.wrapT = THREE.RepeatWrapping; groundNormal.repeat.set(60, 60);
const WET = TIME === 'night' || TIME === 'storm';
groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(60, 60);
const WH = new Float32Array(256 * 256); { const WAVES = [[1, 2, 1.0, 0.3], [3, -1, 0.6, 1.7], [-2, 5, 0.4, 2.9], [7, 3, 0.25, 0.8], [-5, -9, 0.15, 4.1], [11, -6, 0.1, 5.3]];
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { let v = 0; for (const [a, b, amp, ph] of WAVES) v += amp * Math.sin(2 * Math.PI * (a * x + b * y) / 256 + ph); WH[y * 256 + x] = 0.5 + v * 0.12; } }
const waterNormal = heightToNormal(WH, 256, 256, 6); waterNormal.wrapS = waterNormal.wrapT = THREE.RepeatWrapping; waterNormal.repeat.set(40, 40);
const waterMat = new THREE.MeshPhysicalMaterial({ color: TIME === 'night' ? 0x162633 : 0x2c4552, roughness: 0.12, metalness: 0.1, clearcoat: 0.8, normalMap: waterNormal, normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4 });
// world.sea: 'rough' (added 2026-12-18): typhoon/gale seas, big rolling swells (seaH), grey foamy water; ships ride and roll on them
const ROUGH = spec.world?.sea === 'rough';
const seaH = (x, z, s) => ROUGH ? 1.05 * Math.sin(x * 0.11 + z * 0.05 + s * 1.15) + 0.55 * Math.sin(-x * 0.07 + z * 0.13 + s * 1.6 + 1.3) + 0.18 * Math.sin(x * 0.4 + z * 0.33 + s * 2.6) : 0.12 * Math.sin(x * 0.3 + s * 1.3) + 0.08 * Math.sin(-z * 0.45 + s * 1.9);
if (ROUGH) { waterMat.color.set(0x34444c); waterMat.roughness = 0.3; waterMat.normalScale.set(1.4, 1.4); }
if (spec.world?.ice) { waterMat.color.set(TIME === 'night' ? 0x8a9aa8 : 0xc9d6df); waterMat.roughness = 0.45; waterMat.clearcoat = 0.3; waterMat.normalScale.set(0.15, 0.15); } // world.ice: frozen river/harbor
if (WATER_MODE === 'all') {
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 200, 200), waterMat); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = true; scene.add(sea);
  scene.userData.sea = sea;
  if (!spec.world?.open_sea) { // world.open_sea: true (added 2026-12-18) = no shore or harbor town, open ocean to the horizon
    const shore = new THREE.Mesh(new THREE.PlaneGeometry(260, 40), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
    shore.rotation.x = -Math.PI / 2; shore.position.set(0, 0.05, -78); scene.add(shore);
  }
} else {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ map: groundTex, normalMap: groundNormal, roughness: WET ? 0.45 : 0.92, envMapIntensity: WET ? 1.6 : 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  if (WATER_MODE === 'back') { const wt = new THREE.Mesh(new THREE.PlaneGeometry(260, 80), waterMat); wt.rotation.x = -Math.PI / 2; wt.position.set(0, 0.02, -58); scene.add(wt); }
}

// ---------- town: detailed facades (brick / stone / plaster / wood) with depth, grime and windows ----------
const ERA_OLD = (spec.crowd?.era || spec.era || 'old') === 'old';
function heightToNormal(hgt, w, h, strength = 3) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const id = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = hgt[y * w + ((x - 1 + w) % w)], r = hgt[y * w + ((x + 1) % w)], u = hgt[((y - 1 + h) % h) * w + x], d = hgt[((y + 1) % h) * w + x];
    let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1; const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    id.data[i * 4] = (nx * 0.5 + 0.5) * 255; id.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; id.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}
const FACADE_CACHE = {};
// 512x512 texture = 2 bays (3 m each) x 2 floors (3.2 m each)
function facadeTex(style = 'brick', base = '#6b3a2f', win = '#1d2226', variant = 0) {
  const key = [style, base, win, variant].join('|'); if (FACADE_CACHE[key]) return FACADE_CACHE[key];
  const S = 512; const col = document.createElement('canvas'); col.width = col.height = S; const g = col.getContext('2d');
  const hc = document.createElement('canvas'); hc.width = hc.height = S; const hg = hc.getContext('2d');
  const ec = document.createElement('canvas'); ec.width = ec.height = S; const eg = ec.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, S, S);
  const rc = document.createElement('canvas'); rc.width = rc.height = S; const rg = rc.getContext('2d'); rg.fillStyle = 'rgb(0,225,0)'; rg.fillRect(0, 0, S, S);
  const bc = new THREE.Color(base); const tint = (k, j = 0) => { const c = bc.clone().multiplyScalar(k); return `rgb(${clamp(c.r + j) * 255 | 0},${clamp(c.g + j * 0.9) * 255 | 0},${clamp(c.b + j * 0.8) * 255 | 0})`; };
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, S, S);
  if (style === 'brick') {
    g.fillStyle = tint(0.55); g.fillRect(0, 0, S, S); hg.fillStyle = '#4a4a4a'; hg.fillRect(0, 0, S, S);
    const bw = 24, bh = 10;
    for (let y = 0, row = 0; y < S; y += bh, row++) for (let x = (row % 2) * -bw / 2; x < S; x += bw) {
      g.fillStyle = tint(0.8 + rnd() * 0.45, (rnd() - 0.5) * 0.06); g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      const v = 150 + rnd() * 40 | 0; hg.fillStyle = `rgb(${v},${v},${v})`; hg.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    }
  } else if (style === 'stone') {
    g.fillStyle = tint(0.7); g.fillRect(0, 0, S, S); hg.fillStyle = '#3c3c3c'; hg.fillRect(0, 0, S, S);
    for (let y = 0, row = 0; y < S; y += 32, row++) for (let x = (row % 2) * -32; x < S; x += 64) {
      g.fillStyle = tint(0.88 + rnd() * 0.25); g.fillRect(x + 2, y + 2, 60, 28); const v = 160 + rnd() * 50 | 0; hg.fillStyle = `rgb(${v},${v},${v})`; hg.fillRect(x + 2, y + 2, 60, 28);
    }
  } else if (style === 'wood') {
    g.fillStyle = tint(0.9); g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 16) { g.fillStyle = tint(0.65); g.fillRect(0, y + 13, S, 3); const grd = hg.createLinearGradient(0, y, 0, y + 16); grd.addColorStop(0, '#9a9a9a'); grd.addColorStop(0.8, '#c8c8c8'); grd.addColorStop(1, '#505050'); hg.fillStyle = grd; hg.fillRect(0, y, S, 16); }
  } else { // plaster
    g.fillStyle = tint(1.0); g.fillRect(0, 0, S, S);
  }
  // noise + grime (darker toward the bottom of each floor and in streaks)
  for (let i = 0; i < 9000; i++) { const a = rnd() * 0.06; g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.5})`; g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 3); }
  // string course between floors
  for (const fy of [0, 256]) { g.fillStyle = 'rgba(225,215,200,0.55)'; g.fillRect(0, fy, S, 7); hg.fillStyle = '#d0d0d0'; hg.fillRect(0, fy, S, 7); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, fy + 7, S, 4); }
  const frameC = ERA_OLD ? (rnd() < 0.5 ? '#e4dccd' : '#2d2a26') : '#c9ccd0';
  for (let fl = 0; fl < 2; fl++) for (let b = 0; b < 2; b++) {
    const wx = b * 256 + 128 - 48, wy = fl * 256 + 52, ww = 96, wh = 150;
    // lintel + sill
    g.fillStyle = '#cfc4b2'; g.fillRect(wx - 10, wy - 14, ww + 20, 12); hg.fillStyle = '#e0e0e0'; hg.fillRect(wx - 10, wy - 14, ww + 20, 12);
    g.fillStyle = '#d6ccbb'; g.fillRect(wx - 8, wy + wh + 2, ww + 16, 10); hg.fillStyle = '#f0f0f0'; hg.fillRect(wx - 8, wy + wh + 2, ww + 16, 10);
    const sg = g.createLinearGradient(0, wy + wh + 12, 0, wy + wh + 80); sg.addColorStop(0, 'rgba(0,0,0,0.28)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.fillRect(wx, wy + wh + 12, ww, 68);
    // frame
    g.fillStyle = frameC; g.fillRect(wx, wy, ww, wh); hg.fillStyle = '#b0b0b0'; hg.fillRect(wx, wy, ww, wh);
    // glass (sky reflection)
    const gl = g.createLinearGradient(0, wy, 0, wy + wh); gl.addColorStop(0, win === '#1d2226' ? '#56636c' : win); gl.addColorStop(0.45, '#1e252b'); gl.addColorStop(1, '#0d1114');
    g.fillStyle = gl; g.fillRect(wx + 7, wy + 7, ww - 14, wh - 14); hg.fillStyle = '#383838'; hg.fillRect(wx + 7, wy + 7, ww - 14, wh - 14);
    rg.fillStyle = 'rgb(0,40,0)'; rg.fillRect(wx + 7, wy + 7, ww - 14, wh - 14);
    g.fillStyle = frameC; g.fillRect(wx + ww / 2 - 3, wy + 7, 6, wh - 14); g.fillRect(wx + 7, wy + wh * 0.48, ww - 14, 6);
    hg.fillStyle = '#b0b0b0'; hg.fillRect(wx + ww / 2 - 3, wy + 7, 6, wh - 14); hg.fillRect(wx + 7, wy + wh * 0.48, ww - 14, 6);
    // lit windows (warm, with a curtain shape)
    const lit = HR(variant * 7 + fl * 2 + b, 91) < 0.45;
    if (lit) { const eg2 = eg.createLinearGradient(0, wy, 0, wy + wh); eg2.addColorStop(0, '#6b4a22'); eg2.addColorStop(0.6, '#ffcc88'); eg2.addColorStop(1, '#a87038'); eg.fillStyle = eg2; eg.fillRect(wx + 7, wy + 7, ww - 14, wh - 14);
      eg.fillStyle = '#000'; eg.fillRect(wx + ww / 2 - 3, wy + 7, 6, wh - 14); eg.fillRect(wx + 7, wy + wh * 0.48, ww - 14, 6); eg.fillStyle = 'rgba(0,0,0,0.55)'; eg.fillRect(wx + 7, wy + 7, 18, wh - 14); eg.fillRect(wx + ww - 25, wy + 7, 18, wh - 14); }
  }
  for (let i = 0; i < 14; i++) { const x = rnd() * S, y0 = rnd() * S; const st = g.createLinearGradient(0, y0, 0, y0 + 120); st.addColorStop(0, 'rgba(0,0,0,0.12)'); st.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = st; g.fillRect(x, y0, 3 + rnd() * 8, 120); }
  const hd = hg.getImageData(0, 0, S, S).data; const hgt = new Float32Array(S * S); for (let i = 0; i < S * S; i++) hgt[i] = hd[i * 4] / 255;
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const emi = new THREE.CanvasTexture(ec); emi.colorSpace = THREE.SRGBColorSpace;
  const out = { map, emi, normal: heightToNormal(hgt, S, S, style === 'plaster' ? 1.5 : 4), rough: new THREE.CanvasTexture(rc) };
  FACADE_CACHE[key] = out; return out;
}
const brickTex = (base, win) => facadeTex(HS_STYLE(), base, win, 0);
function HS_STYLE() { return spec.hero?.style || 'brick'; }
const TOWN_STYLES = ERA_OLD ? [['brick', '#7a3b2a'], ['brick', '#8a5236'], ['brick', '#6b3a2f'], ['stone', '#a89a85'], ['stone', '#8d8678'], ['plaster', '#c9b99a'], ['brick', '#5f4a3d'], ['wood', '#7d6b55']]
  : [['brick', '#7a4a3a'], ['stone', '#b3aa9c'], ['plaster', '#d8d2c4'], ['plaster', '#b8c0c4'], ['brick', '#6e5a50'], ['stone', '#9c9a95']];
const townTex = TOWN_STYLES.flatMap(([st, c], i) => [0, 1].map(v => facadeTex(st, c, '#1d2226', i * 2 + v)));
const repTex = (t, rx, ry) => { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
const roofMat = new THREE.MeshStandardMaterial({ color: 0x2e2a27, roughness: 0.95 });
const corniceMat = new THREE.MeshStandardMaterial({ color: ERA_OLD ? 0x6b6258 : 0x8a8680, roughness: 0.8 });
const chimMat = new THREE.MeshStandardMaterial({ color: 0x5a3a2c, roughness: 0.9 });
// effect 'cyclone' (added 2026-12-20): every roof gets a corrugated-iron sheet roof that the wind tears off and carries away (+x = downwind)
const CYC = EFFECTS.find(e => e.type === 'cyclone');
const tinTex = canvasTex(256, 64, (g, w, h) => { for (let x = 0; x < w; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#6d7377'); gr.addColorStop(0.5, '#c4c9cc'); gr.addColorStop(1, '#6d7377'); g.fillStyle = gr; g.fillRect(x, 0, 8, h); } g.fillStyle = 'rgba(120,70,40,0.18)'; for (let i = 0; i < 40; i++) g.fillRect(rnd() * w, rnd() * h, 6 + rnd() * 20, 2 + rnd() * 6); });
// CYC.roof: 'tin' (default, corrugated iron) | 'slate' (added 2027-01-06: 1800s slate roofs; chimneys stay, the wind strips the slates off in pieces)
const SLATE = CYC?.roof === 'slate';
const slateTex = canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#3c434b'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 8) for (let x = (y / 8 % 2) * 8; x < w; x += 16) { const v = 52 + rnd() * 26 | 0; g.fillStyle = `rgb(${v},${v + 6},${v + 14})`; g.fillRect(x + 1, y + 1, 14, 6); } });
const tinMat = SLATE ? new THREE.MeshStandardMaterial({ map: slateTex, color: 0x9aa3ad, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide })
  : new THREE.MeshStandardMaterial({ map: tinTex, color: 0xb8bcbe, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide });
if (TIME === 'night') { tinMat.emissive = new THREE.Color(SLATE ? 0x5a6470 : 0x3a4046); tinMat.emissiveMap = SLATE ? slateTex : tinTex; tinMat.emissiveIntensity = SLATE ? 1.5 : 0.8; }
const cycRoofs = []; // { m, x, y, z, rz, delay, r1, r2, r3 }
function addTinRoof(x, z, w, d, h, delay) {
  const n = Math.max(1, Math.round(w / (SLATE ? 1.1 : 2.2))), sw = (w + 0.4) / n, nd = SLATE ? 3 : 1, sd = (d + 0.4) / nd;
  for (let i = 0; i < n; i++) for (let j = 0; j < nd; j++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sw * 0.98, 0.07, sd * 0.98), tinMat); m.castShadow = true;
    const xx = x - (w + 0.4) / 2 + sw * (i + 0.5), zz = z - (d + 0.4) / 2 + sd * (j + 0.5); m.position.set(xx, h + 0.32, zz); scene.add(m);
    cycRoofs.push({ m, x: xx, y: h + 0.32, z: zz, delay: delay + i * (0.12 + rnd() * 0.2) + j * rnd() * 0.5, r1: rnd(), r2: rnd(), r3: rnd() });
  }
}
function addBuilding(x, z, w, d, h) {
  const tt = townTex[(rnd() * townTex.length) | 0]; const lit = TIME === 'night' || TIME === 'dusk';
  const rx = Math.max(1, Math.round(Math.max(w, d) / 6 * 2) / 2), ry = Math.max(0.5, Math.round(h / 6.4 * 2) / 2);
  const m = new THREE.MeshStandardMaterial({ map: repTex(tt.map, rx, ry), normalMap: repTex(tt.normal, rx, ry), roughnessMap: repTex(tt.rough, rx, ry), roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
  if (lit) { m.emissiveMap = repTex(tt.emi, rx, ry); m.emissive = new THREE.Color(0xffc077); m.emissiveIntensity = (TIME === 'night' ? 1.6 : 0.8) * (0.6 + rnd() * 0.7); }
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, h / 2, z); b.castShadow = b.receiveShadow = true; scene.add(b);
  const c = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.3, d + 0.35), corniceMat); c.position.set(x, h + 0.05, z); c.castShadow = true; scene.add(c);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.12, d + 0.18), corniceMat); c2.position.set(x, h - 0.25, z); scene.add(c2);
  const top = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.05, d - 0.1), roofMat); top.position.set(x, h + 0.22, z); scene.add(top);
  const nc = CYC && !SLATE ? 0 : rnd() < 0.7 ? 1 + (rnd() * 2 | 0) : 0;
  for (let k = 0; k < nc; k++) { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1 + rnd() * 0.8, 0.45), chimMat); ch.position.set(x + (rnd() - 0.5) * (w - 1), h + 0.6, z + (rnd() - 0.5) * (d - 1)); ch.castShadow = true; scene.add(ch); }
  if (!ERA_OLD && rnd() < 0.25 && h > 4 && !CYC) { const tk = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.9 })); tk.position.set(x + (rnd() - 0.5) * (w - 2), h + 1.4, z); tk.castShadow = true; scene.add(tk); }
  if (CYC && Math.hypot(x, z) < 70 && rnd() < 0.85) addTinRoof(x, z, w, d, h, 0.3 + rnd() * 7 + Math.max(0, x + 40) * 0.02);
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
    uniforms: { map: { value: tex }, scale: ptsScale, gam: { value: additive ? 1.5 : 2.2 } },
    vertexShader: `attribute float size; attribute vec4 col; varying vec4 vC; uniform float scale;
      void main(){ vC=col; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(520., size*scale/max(0.2,-mv.z)); }`,
    fragmentShader: `uniform sampler2D map; uniform float gam; varying vec4 vC; void main(){ vec4 t=texture2D(map, gl_PointCoord); float a=vC.a*t.a; if(a<0.004) discard; gl_FragColor=vec4(pow(vC.rgb, vec3(gam)), a); }`,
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

if (HS.type === 'tank' && HS.sphere) {
  // hero.sphere (added 2027-01-04): pressurised LPG storage sphere on steel legs (Feyzin-style tank farm). `neighbors`: [[x,z],...] extra intact spheres.
  // A fire under it = jet fire from the drain; an explosion = BLEVE: the shell bursts into curved plates that fly out and fall.
  const TR = HS.r || 4.5, LEG = HS.leg ?? TR * 0.55, CY = LEG + TR;
  const tankMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#d9dcdc'), roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x6d7276, roughness: 0.6, metalness: 0.5 });
  const mkSphere = (x, z, r, pieces) => {
    const NT = 6, NPh = 4, out = [];
    for (let a = 0; a < NPh; a++) for (let b = 0; b < NT; b++) {
      const t0 = b / NT * Math.PI * 2, tl = Math.PI * 2 / NT, p0 = a / NPh * Math.PI, pl = Math.PI / NPh;
      const geo = new THREE.SphereGeometry(r, 10, 6, t0, tl, p0, pl);
      const tm = t0 + tl / 2, pm = p0 + pl / 2, dir = new THREE.Vector3(-Math.cos(tm) * Math.sin(pm), Math.cos(pm), Math.sin(tm) * Math.sin(pm));
      geo.translate(-dir.x * r, -dir.y * r, -dir.z * r);
      const m = new THREE.Mesh(geo, tankMat); m.castShadow = m.receiveShadow = true;
      const g = new THREE.Group(); g.position.set(x + dir.x * r, LEG + r + dir.y * r, z + dir.z * r); g.add(m); scene.add(g);
      if (pieces) out.push({ g, dir, v: (4 + rnd() * 5) * (dir.z > 0.2 ? 0.45 : 1), vy: 2 + rnd() * 4, spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(6) });
    }
    const NL = 8; const legs = [];
    for (let i = 0; i < NL; i++) {
      const a = (i + 0.5) / NL * Math.PI * 2, lx = x + Math.cos(a) * r * 0.98, lz = z + Math.sin(a) * r * 0.98;
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * r / 4.5, 0.2 * r / 4.5, LEG + r, 8), legMat); l.position.set(lx, (LEG + r) / 2, lz); l.castShadow = true; scene.add(l); legs.push(l);
      const n = (i + 1) % NL, a2 = (n + 0.5) / NL * Math.PI * 2; // cross bracing
      const bx = x + Math.cos(a2) * r * 0.98, bz = z + Math.sin(a2) * r * 0.98, len = Math.hypot(bx - lx, bz - lz, LEG * 0.8);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 5), legMat); br.position.set((lx + bx) / 2, LEG * 0.5, (lz + bz) / 2);
      br.lookAt(bx, LEG * 0.9, bz); br.rotateX(Math.PI / 2); scene.add(br);
    }
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, LEG + r * 1.5, 6), legMat); st.position.set(x + r * 1.02, (LEG + r * 1.5) / 2, z + 0.3); scene.add(st); // stair/pipe column
    return { out, legs };
  };
  const main = mkSphere(0, 0, TR, true);
  for (const [nx, nz] of (HS.neighbors || [])) mkSphere(nx, nz, TR, false);
  const bund = new THREE.Mesh(new THREE.BoxGeometry(TR * 3.2, 0.5, TR * 3.2), new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.95 }));
  bund.position.y = 0.25; bund.receiveShadow = true; scene.add(bund);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(TR * 3.0, 0.52, TR * 3.0), new THREE.MeshStandardMaterial({ color: 0x3c3a37, roughness: 0.9 })); inner.position.y = 0.27; scene.add(inner);
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, LEG, 6), legMat); drain.position.set(0, LEG / 2, 0); scene.add(drain);
  Object.assign(hero, { R: TR, Hh: LEG + 2 * TR, center: new THREE.Vector3(0, CY, 0) });
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, rr = rnd() * TR * 0.8; hero.emitters.push({ p: new THREE.Vector3(Math.cos(a) * rr, 0.6 + rnd() * LEG * 0.9, Math.sin(a) * rr), n: new THREE.Vector3(0, 1, 0) }); }
  for (let i = 0; i < 8; i++) { const a = rnd() * Math.PI * 2; hero.emitters.push({ p: new THREE.Vector3(Math.cos(a) * TR * 0.5, CY - TR * 0.95, Math.sin(a) * TR * 0.5), n: new THREE.Vector3(0, 1, 0), roof: true }); }
  const burstAt = HS.intact ? 1e9 : (EFFECTS.find(e => ['explosion', 'collapse'].includes(e.type)) || { at: 1e9 }).at;
  hero.update = (s) => {
    const t = Math.max(0, s - burstAt);
    for (const p of main.out) {
      const bx = p.dir.x * TR, by = CY + p.dir.y * TR, bz = p.dir.z * TR;
      if (t <= 0) { p.g.position.set(bx, by, bz); p.g.rotation.set(0, 0, 0); continue; }
      const vy = p.vy * (0.5 + p.dir.y), tf = Math.min(t, (vy + Math.sqrt(vy * vy + 19.6 * by)) / 9.8);
      const y = by + vy * tf - 4.9 * tf * tf;
      p.g.position.set(bx + p.dir.x * p.v * tf, Math.max(0.3, y), bz + p.dir.z * p.v * tf);
      p.g.rotation.set(p.spin.x * tf, p.spin.y * tf, p.spin.z * tf);
    }
    main.legs.forEach((l, i) => { const k = Math.min(1, t * 1.5) * (i % 3 === 0 ? 1.2 : 0.5); l.rotation.set(Math.sin(i) * k, 0, Math.cos(i) * k); });
  };
} else if (HS.type === 'tank') {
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
  // HS.intact (added 2027-01-03): the shell stays standing through an explosion (e.g. SL-1, a steam blast inside a steel reactor building)
  const burstAt = HS.intact ? 1e9 : (EFFECTS.find(e => ['flood', 'explosion', 'collapse'].includes(e.type)) || { at: 1e9 }).at;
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
  // HS.sub: true (added 2026-12-17) = 1920s-style submarine: low cigar hull, conning tower + periscope, no funnels/masts.
  // It rides slightly awash before the first effect (a submerged run) and rises to the surface just before it.
  const SUB = !!HS.sub;
  // HS.monitor: true (added 2026-12-31) = Civil War ironclad (USS Monitor style): flat iron raft riding barely above the water,
  // one big round gun turret amidships with 2 gun ports, a tiny pilothouse forward, two small vent stacks aft, a red lantern on the turret.
  const MON = !SUB && !HS.carrier && !!HS.monitor;
  const L = HS.l || 24, B = HS.b || (SUB ? 2.8 : MON ? 5.0 : 4.2), FB = HS.freeboard || (SUB ? 1.0 : MON ? 0.45 : 2.6);
  const g = new THREE.Group(); scene.add(g);
  const hullGeo = new THREE.BoxGeometry(L, FB + 1.5, B, 24, 2, 2); const hp = hullGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) { const x = hp.getX(i); const k = x > L / 2 - 5 ? 1 - (x - (L / 2 - 5)) / 5 * 0.95 : x < -L / 2 + (SUB ? 4 : 2) ? (SUB ? 0.25 + 0.75 * (x + L / 2) / 4 : 0.8) : 1; hp.setZ(i, hp.getZ(i) * k); if (SUB && hp.getY(i) > 0) hp.setY(i, hp.getY(i) * (0.55 + 0.45 * Math.min(1, k * 1.2))); }
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#30353b'), roughness: 0.5, metalness: 0.3 })); hull.position.y = (FB + 1.5) / 2 - 1.5; hull.castShadow = true; g.add(hull);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 0.25, B * 1.01), new THREE.MeshStandardMaterial({ color: 0x8a1d18 })); stripe.position.y = -0.6; g.add(stripe);
  const supTex = facadeTex('plaster', HS.deck_color || '#e8e2d4', '#1d2226', 3); const supMat = new THREE.MeshStandardMaterial({ map: repTex(supTex.map, 2, 0.35), normalMap: repTex(supTex.normal, 2, 0.35), roughness: 0.75 });
  if (TIME === 'night') { supMat.emissiveMap = townTex[0].emi; supMat.emissive = new THREE.Color(0xffd08a); supMat.emissiveIntensity = 0.5; }
  const CARRIER = !SUB && !!HS.carrier;
  const decks = SUB || CARRIER || MON ? 0 : (HS.decks || 2);
  if (CARRIER) { // hero.carrier (added 2026-12-19): 1960s aircraft carrier fitting out: flat overhanging flight deck, island on the far side, wooden scaffolding on the near hull
    const fdMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.deck_color || '#3e4246'), roughness: 0.85 });
    const fd = new THREE.Mesh(new THREE.BoxGeometry(L * 1.06, 0.4, B * 1.55), fdMat); fd.position.set(-L * 0.01, FB - 0.2, -B * 0.08); fd.castShadow = true; fd.receiveShadow = true; g.add(fd);
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.8 });
    const cl = new THREE.Mesh(new THREE.BoxGeometry(L * 0.9, 0.02, 0.08), lineMat); cl.position.set(0, FB + 0.01, -B * 0.08); g.add(cl);
    const hMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#5c6369'), roughness: 0.55, metalness: 0.3 });
    const isl = new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, 3.0, B * 0.26), hMat); isl.position.set(L * 0.06, FB + 1.5, -B * 0.72); isl.castShadow = true; g.add(isl);
    const isl2 = new THREE.Mesh(new THREE.BoxGeometry(L * 0.07, 1.2, B * 0.2), hMat); isl2.position.set(L * 0.04, FB + 3.6, -B * 0.72); isl2.castShadow = true; g.add(isl2);
    const im = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.2), steelMat); im.position.set(L * 0.04, FB + 5.6, -B * 0.72); g.add(im);
    const scMat = new THREE.MeshStandardMaterial({ color: 0x5e4a33, roughness: 0.95 }), zS = B * 0.52;
    for (let x = -L * 0.38; x <= L * 0.3; x += 1.1) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, FB + 1.3, 0.08), scMat); p.position.set(x, (FB + 1.3) / 2 - 1.3, zS); g.add(p); }
    for (let yy = -0.6; yy < FB - 0.3; yy += 0.9) { const r = new THREE.Mesh(new THREE.BoxGeometry(L * 0.7, 0.06, 0.32), scMat); r.position.set(-L * 0.04, yy, zS); g.add(r); }
    for (let i = 0; i < 10; i++) { const op = new THREE.Mesh(new THREE.BoxGeometry(L * 0.05, 0.7, 0.05), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 })); op.position.set(-L * 0.36 + i * L * 0.075, FB - 1.0, B * 0.5 + 0.01); g.add(op); }
    stripe.visible = false;
  }
  if (SUB) { // conning tower (sail), periscope, thin deck rail
    const hMat = hull.material, tw = new THREE.Mesh(new THREE.BoxGeometry(L * 0.13, 2.0, B * 0.42, 4, 1, 1), hMat); tw.position.set(L * 0.06, FB + 0.75, 0); tw.castShadow = true; g.add(tw);
    const tp = tw.geometry.attributes.position; for (let i = 0; i < tp.count; i++) if (tp.getX(i) > 0) tp.setX(i, tp.getX(i) * (tp.getY(i) > 0 ? 0.6 : 1)); tw.geometry.computeVertexNormals();
    const per = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.6, 8), steelMat); per.position.set(L * 0.04, FB + 2.6, 0); g.add(per);
    const deckP = new THREE.Mesh(new THREE.BoxGeometry(L * 0.75, 0.12, B * 0.35), new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.9 })); deckP.position.set(0, FB - 0.25, 0); g.add(deckP);
    hull.material.color.set(HS.color || '#2f3337'); stripe.visible = false;
  }
  if (MON) {
    const iron = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#2c3034'), roughness: 0.55, metalness: 0.45 });
    hull.material = iron; stripe.visible = false;
    const dk = new THREE.Mesh(new THREE.BoxGeometry(L * 0.97, 0.08, B * 0.97), new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.deck_color || '#3d3a35'), roughness: 0.9 })); dk.position.set(0, FB + 0.02, 0); dk.receiveShadow = true; g.add(dk);
    const TR = HS.turret_r || B * 0.31, TH = HS.turret_h || 1.3;
    const tur = new THREE.Mesh(new THREE.CylinderGeometry(TR, TR, TH, 40), iron); tur.position.set(-L * 0.04, FB + TH / 2, 0); tur.castShadow = true; g.add(tur);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TR, 0.06, 6, 40), steelMat); rim.rotation.x = Math.PI / 2; rim.position.set(-L * 0.04, FB + TH, 0); g.add(rim);
    const portM = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.9 });
    for (const dz of [-0.45, 0.45]) { const pt = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), portM); pt.position.set(-L * 0.04 + dz, FB + TH * 0.5, TR + 0.01); pt.rotation.y = 0; g.add(pt);
      const pt2 = pt.clone(); pt2.position.z = -TR - 0.01; pt2.rotation.y = Math.PI; g.add(pt2); }
    const ph = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.8), iron); ph.position.set(L * 0.4, FB + 0.22, 0); ph.castShadow = true; g.add(ph);
    for (const [x, h] of [[-L * 0.3, 1.5], [-L * 0.36, 1.1]]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.45, h, 0.45), iron); st.position.set(x, FB + h / 2, 0); st.castShadow = true; g.add(st); }
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a })); lan.position.set(-L * 0.04, FB + TH + 0.55, 0); g.add(lan);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55), steelMat); pole.position.set(-L * 0.04, FB + TH + 0.27, 0); g.add(pole);
    const ll = new THREE.PointLight(0xff3020, 6, 9, 1.6); ll.position.copy(lan.position); g.add(ll);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(64, 64, (c, w, h) => { const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,80,50,0.9)'); gr.addColorStop(1, 'rgba(255,40,20,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1.3, 1.3, 1); glow.position.copy(lan.position); g.add(glow);
  }
  for (let d = 0; d < decks; d++) { const sw = L * (0.62 - d * 0.12); const s = new THREE.Mesh(new THREE.BoxGeometry(sw, 1.3, B * 0.8), supMat); s.position.set(-L * 0.04, FB + 0.65 + d * 1.3, 0); s.castShadow = true; g.add(s); }
  const nf = SUB || CARRIER || MON ? 0 : (HS.funnels ?? 2), fMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.funnel_color || '#c9a040'), roughness: 0.6 });
  const fTop = [];
  for (let f = 0; f < nf; f++) { const x = -L * 0.22 + f * (L * 0.44 / Math.max(1, nf - 1)) * (nf > 1 ? 1 : 0); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 3.6, 20), fMat); c.position.set(x, FB + decks * 1.3 + 1.6, 0); c.rotation.z = 0.08; c.castShadow = true; g.add(c); fTop.push(new THREE.Vector3(x + 0.15, FB + decks * 1.3 + 3.4, 0)); }
  if (!SUB && !CARRIER && !MON) for (const x of [L * 0.38, -L * 0.42]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 8), steelMat); m.position.set(x, FB + 4, 0); g.add(m); }
  if (HS.heading) { g.rotation.order = 'YXZ'; g.rotation.y = HS.heading * Math.PI / 180; } // hero.heading (deg, added 2026-12-18): turn the ship toward the camera so a roll/capsize reads
  Object.assign(hero, { R: L / 2, Hh: SUB ? FB + 3.2 : CARRIER ? FB + 3.5 : MON ? FB + 2.2 : FB + decks * 1.3 + 3, center: new THREE.Vector3(0, FB, 0), group: g, funnels: fTop });
  if (CARRIER) { // fire comes out of the hangar openings on the near side and up through the flight deck
    for (let i = 0; i < 22; i++) hero.emitters.push({ p: new THREE.Vector3((rnd() - 0.6) * L * 0.5, FB - 1.0 + rnd() * 0.6, B * 0.56), n: new THREE.Vector3(0, 0, 1), local: true });
    for (let i = 0; i < 14; i++) hero.emitters.push({ p: new THREE.Vector3((rnd() - 0.55) * L * 0.45, FB + 0.1, (rnd() - 0.3) * B * 0.9), n: new THREE.Vector3(0, 1, 0), local: true, roof: true });
  } else for (let i = 0; i < 26; i++) { const x = (rnd() - 0.5) * L * 0.7; hero.emitters.push({ p: new THREE.Vector3(x, FB + rnd() * Math.max(1, decks) * 1.3, (rnd() < 0.5 ? -1 : 1) * B * 0.42), n: new THREE.Vector3(0, 0, 1), local: true }); }
  const sinkFx = has('sink');
  hero.update = (s) => {
    const surf = SUB ? -0.75 * (1 - smooth(-4, -0.6, s - (EFFECTS[0]?.at || 0))) : 0; // awash on the submerged run, surfacing just before
    const swell = ROUGH ? seaH(0, 0, s) * 0.8 : 0, roll = ROUGH ? 0.2 * Math.sin(s * 1.05) + 0.07 * Math.sin(s * 2.3 + 1) : 0, pitch = ROUGH ? 0.06 * Math.sin(s * 0.9 + 0.7) : 0;
    if (!sinkFx) { g.position.y = surf + swell; g.rotation.x = roll; g.rotation.z = pitch; return; } const ss = s - sinkFx.at, dur = sinkFx.duration || 9;
    const k = smooth(0, dur, ss), k2 = smooth(dur * 0.4, dur, ss);
    if (sinkFx.capsize) { // sink.capsize (added 2026-12-18): heels over onto its side (away from camera), rolls past 90 degrees, then goes down
      const kr = smooth(-0.6, dur * 0.35, ss), kd = smooth(dur * 0.3, dur, ss);
      g.rotation.x = roll * (1 - kr) - 1.95 * kr; g.rotation.z = pitch * (1 - kr) - 0.12 * kd;
      g.position.y = surf + swell * (1 - kd) - 0.4 * kr - (hero.Hh + 4) * Math.pow(kd, 1.5); return;
    }
    g.rotation.z = pitch - 0.32 * k * (SUB ? 0.5 : 1) - 0.6 * k2 * (sinkFx.upend ? 1 : 0.2); g.rotation.x = roll * (1 - k) + (SUB ? 0.14 : 0.08) * k;
    g.position.y = surf + swell * (1 - k) - (hero.Hh + 3) * Math.pow(k, 1.6);
  };
  // hero.shore (added 2027-01-01, HMY Iolaire): a rocky headland close to the ship. { x, z } = its corner nearest the ship:
  // the land covers x < shore.x and z > shore.z (toward the near-left of the default cameras), top at shore.top (default 2.4).
  // crowd.where 'shore' stands the figures on it near the water. hero.reef: true = dark rocks breaking the surface around
  // the hull. hero.rope: true = a line from the stern to the shore, shown from 1 s after the first effect (a rope rescue).
  if (HS.shore) {
    const SX = HS.shore.x ?? -12, SZ = HS.shore.z ?? 6, TOP = HS.shore.top ?? 2.4;
    const landMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.shore.color || '#3b4033'), roughness: 0.95, flatShading: true });
    const rkMat = new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.9, flatShading: true });
    const land = new THREE.Mesh(new THREE.BoxGeometry(70, TOP + 4, 70, 14, 1, 14), landMat); const lp = land.geometry.attributes.position;
    for (let i = 0; i < lp.count; i++) if (lp.getY(i) > 0) lp.setY(i, lp.getY(i) + (HR(i, 91) - 0.5) * 0.5);
    land.geometry.computeVertexNormals(); land.position.set(SX - 35, (TOP - 4) / 2, SZ + 35); land.receiveShadow = true; land.castShadow = true; scene.add(land);
    const edge = []; for (let z = SZ; z < SZ + 40; z += 1.6) edge.push([SX, z]); for (let x = SX; x > SX - 50; x -= 1.6) edge.push([x, SZ]);
    edge.forEach(([x, z], i) => { const r = 0.8 + HR(i, 92) * 1.4, h = TOP + 0.6 + HR(i, 93) * 1.6; const rk = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6, 1), rkMat); rk.position.set(x + (HR(i, 94) - 0.3) * 1.4, h / 2 - 0.8, z + (HR(i, 95) - 0.3) * 1.4); rk.rotation.y = HR(i, 96) * 6; rk.castShadow = rk.receiveShadow = true; scene.add(rk); });
    hero.shore = { x: SX, z: SZ, top: TOP };
  }
  if (HS.reef) {
    const rkMat = new THREE.MeshStandardMaterial({ color: 0x3d3f43, roughness: 0.9, flatShading: true });
    const spots = [[L * 0.42, B * 0.9], [L * 0.3, -B * 0.95], [L * 0.1, B * 1.0], [-L * 0.05, -B * 1.05], [-L * 0.25, B * 0.95], [L * 0.55, 0.2], [-L * 0.4, -B * 0.9]];
    spots.forEach(([x, z], i) => { const r = 0.5 + HR(i, 97) * 0.6, h = 1.7 + HR(i, 98) * 1.0; const rk = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6, 1), rkMat); rk.position.set(x, h / 2 - 1.0, z); rk.rotation.y = HR(i, 99) * 6; rk.castShadow = true; scene.add(rk); });
  }
  if (HS.rope && hero.shore) {
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xcbb68a, roughness: 0.9 });
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 6), ropeMat); rope.visible = false; scene.add(rope);
    const A = new THREE.Vector3(), Bp = new THREE.Vector3(hero.shore.x - 1.5, hero.shore.top + 0.3, hero.shore.z + 2.5), up = new THREE.Vector3(0, 1, 0);
    const up0 = hero.update; const rAt = (EFFECTS[0]?.at || 0) + 1;
    hero.update = (s) => {
      up0(s); g.updateMatrixWorld(true); A.set(-L * 0.44, FB + 0.6, B * 0.35); g.localToWorld(A);
      const d = Bp.clone().sub(A), len = d.length(); rope.visible = s > rAt && A.y > -0.5; if (!rope.visible) return;
      rope.scale.set(1, len, 1); rope.position.copy(A).addScaledVector(d, 0.5); rope.position.y -= 0.25; rope.quaternion.setFromUnitVectors(up, d.normalize());
    };
  }
} else if (HS.type === 'plane') {
  // hero.type 'plane' (added 2026-12-29, Eastern Air Lines Flight 401, 1972): a 1970s wide-body trijet (two wing engines + a
  // third at the base of the fin with an S-duct intake), night lights (lit cabin windows, red/green nav lights, strobes, beacon,
  // landing light), gear down. Calm scenes: it flies level at altitude (P_CALM). Effect { type: 'crash', at } = it comes down in
  // a shallow descent and a left bank, the left wingtip touches the marsh at `at`, and it breaks into pieces that slide on
  // through the sawgrass throwing up water and mud (no fire, no people shown on or around the plane).
  // world.marsh: true = night Everglades: dark still water, sawgrass clumps, tree islands, a faint city glow on the horizon.
  // hero.airboat: [x, z] puts a small airboat there; crowd.where 'airboat' stands the figures on it (watch mode).
  const L = HS.l || 30, R0 = L * 0.056, SPAN = L * 0.87, V = HS.speed || 22, SINK = HS.sink || 3.2, BANK = (HS.bank ?? 28) * Math.PI / 180;
  const crashFx = has('crash'), CAT = crashFx ? crashFx.at : 1e9;
  const P_CALM = new THREE.Vector3(...(HS.calm || [0, 30, 0]));
  const whiteMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#e4e7ea'), roughness: 0.35, metalness: 0.25 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.3, metalness: 0.6 });
  const blueD = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.stripe || '#1f3f8f'), roughness: 0.4 });
  const blueL = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.stripe2 || '#3f8fd8'), roughness: 0.4 });
  const darkM = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.5, metalness: 0.5 });
  const lightM = c => new THREE.MeshBasicMaterial({ color: c });
  const winTex = canvasTex(1024, 32, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); for (let x = 10; x < w - 10; x += 12) { if (HR(x, 3) < 0.12) continue; g.fillStyle = `rgb(255,${200 + (HR(x, 4) * 40 | 0)},${120 + (HR(x, 5) * 60 | 0)})`; g.beginPath(); g.roundRect(x, 9, 6, 14, 3); g.fill(); } });
  const winMat = new THREE.MeshBasicMaterial({ map: winTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  // pieces: each one is { outer (placed in the world), c (its centre in plane coords), inner (geometry, offset by -c) }
  const pieces = [];
  const mkPiece = (name, c, k, yaw, roll, drop, side) => { const outer = new THREE.Group(), inner = new THREE.Group(); inner.position.set(-c[0], -c[1], -c[2]); outer.add(inner); scene.add(outer); const p = { name, outer, inner, c: new THREE.Vector3(...c), k, yaw, roll, drop, side }; pieces.push(p); return p; };
  const A = mkPiece('nose', [L * 0.33, 0, 0], 0.9, -0.25, -0.9, 0.3, 1.5);
  const B = mkPiece('mid', [0, 0, 0], 1.35, 0.35, -0.35, 0.55, -1.0);
  const C = mkPiece('tail', [-L * 0.33, 0, 0], 2.1, 0.9, 0.5, 0.4, 2.5);
  const D = mkPiece('lwing', [0, -R0 * 0.5, -SPAN * 0.3], 4.5, 1.8, -1.2, 0.8, -3.5);
  const add = (p, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; p.inner.add(m); return m; };
  const tube = (r1, r2, len, seg = 28) => new THREE.CylinderGeometry(r1, r2, len, seg, 1, false);
  // fuselage, split in 3: nose (x > 0.16L), mid, tail (x < -0.16L)
  const X1 = L * 0.16;
  add(A, tube(R0, R0, L * 0.5 - X1 - L * 0.07), whiteMat, (X1 + L * 0.43) / 2, 0, 0, 0, 0, Math.PI / 2);
  const nose = add(A, new THREE.SphereGeometry(R0, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), whiteMat, L * 0.43, 0, 0, 0, 0, -Math.PI / 2); nose.scale.set(1, 1.9, 1);
  add(B, tube(R0, R0, 2 * X1), whiteMat, 0, 0, 0, 0, 0, Math.PI / 2);
  add(C, tube(R0, R0 * 0.98, L * 0.18), whiteMat, -X1 - L * 0.09, 0, 0, 0, 0, Math.PI / 2);
  const tc = add(C, tube(R0 * 0.98, R0 * 0.25, L * 0.16), whiteMat, -L * 0.42, R0 * 0.25, 0, 0, 0, Math.PI / 2); tc.scale.set(1, 1, 0.9);
  // belly, cheatline stripes (Eastern "hockey stick"), lit cabin windows, cockpit windows
  for (const [p, x0, x1] of [[A, X1, L * 0.43], [B, -X1, X1], [C, -L * 0.34, -X1]]) {
    const len = x1 - x0, cx = (x0 + x1) / 2;
    add(p, new THREE.BoxGeometry(len, R0 * 0.7, R0 * 1.6), bellyMat, cx, -R0 * 0.62, 0);
    for (const sd of [-1, 1]) {
      add(p, new THREE.BoxGeometry(len, R0 * 0.16, 0.05), blueD, cx, -R0 * 0.08, sd * (R0 * 0.99 + 0.02));
      add(p, new THREE.BoxGeometry(len, R0 * 0.08, 0.05), blueL, cx, -R0 * 0.24, sd * (R0 * 0.99 + 0.02));
      if (p !== A || true) { const wl = Math.min(len, p === A ? len - L * 0.05 : len); const wm = new THREE.Mesh(new THREE.PlaneGeometry(wl, R0 * 0.2), winMat); wm.position.set(cx - (p === A ? L * 0.025 : 0), R0 * 0.2, sd * (R0 + 0.03)); if (sd < 0) wm.rotation.y = Math.PI; p.inner.add(wm); }
    }
  }
  for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { const xx = L * 0.43 + R0 * (0.75 + k * 0.32), rr = R0 * Math.sqrt(Math.max(0.05, 1 - ((xx - L * 0.43) / (1.9 * R0)) ** 2)), yy = R0 * 0.38, zz = Math.sqrt(Math.max(0.01, rr * rr - yy * yy)); add(A, new THREE.BoxGeometry(R0 * 0.26, R0 * 0.2, 0.08), new THREE.MeshBasicMaterial({ color: 0x8fb4e0 }), xx, yy, sd * (zz + 0.02), 0, sd * (0.35 + k * 0.25), 0); } // cockpit windows
  // wings: swept, tapered, low-mounted; the left one (-z) is its own piece (it tears off first)
  const wingGeo = (sd) => {
    const g = new THREE.BoxGeometry(1, R0 * 0.18, SPAN / 2 - R0 * 0.6, 1, 1, 6); g.translate(0, 0, sd * (SPAN / 4 + R0 * 0.3)); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = Math.abs(p.getZ(i)), u = clamp((z - R0 * 0.6) / (SPAN / 2 - R0 * 0.6)), chord = lerp(L * 0.24, L * 0.07, u); p.setX(i, p.getX(i) * chord - z * 0.62 + L * 0.06); p.setY(i, p.getY(i) * (1 - 0.6 * u) + z * 0.06); }
    g.computeVertexNormals(); return g;
  };
  add(B, wingGeo(1), whiteMat, 0, -R0 * 0.5, 0); add(D, wingGeo(-1), whiteMat, 0, -R0 * 0.5, 0);
  // wing engines + pylons, main gear, nose gear
  for (const [p, sd] of [[B, 1], [D, -1]]) {
    const ez = sd * SPAN * 0.2, ex = L * 0.06 - SPAN * 0.2 * 0.62 + L * 0.1;
    add(p, tube(R0 * 0.42, R0 * 0.36, L * 0.13, 20), whiteMat, ex, -R0 * 1.05, ez, 0, 0, Math.PI / 2);
    add(p, new THREE.CircleGeometry(R0 * 0.36, 20), darkM, ex + L * 0.066, -R0 * 1.05, ez, 0, Math.PI / 2, 0);
    add(p, new THREE.BoxGeometry(L * 0.08, R0 * 0.4, 0.12), whiteMat, ex - L * 0.02, -R0 * 0.72, ez);
    const tip = add(p, new THREE.SphereGeometry(0.14, 10, 8), lightM(sd < 0 ? 0xff2a20 : 0x2aff5a), L * 0.06 - SPAN * 0.5 * 0.62 + L * 0.02, -R0 * 0.5 + SPAN * 0.5 * 0.06, sd * SPAN * 0.5);
    tip.userData.nav = true;
  }
  for (const sd of [-1, 1]) { add(B, new THREE.CylinderGeometry(0.1, 0.1, R0 * 1.0), steelMat, -L * 0.02, -R0 * 1.3, sd * R0 * 0.9); for (const dx of [-0.5, 0.5]) add(B, new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16), darkM, -L * 0.02 + dx, -R0 * 1.8, sd * R0 * 0.9, Math.PI / 2, 0, 0); }
  add(A, new THREE.CylinderGeometry(0.08, 0.08, R0 * 0.9), steelMat, L * 0.36, -R0 * 1.25, 0);
  for (const sd of [-1, 1]) add(A, new THREE.CylinderGeometry(0.3, 0.3, 0.24, 14), darkM, L * 0.36, -R0 * 1.65, sd * 0.2, Math.PI / 2, 0, 0);
  const landL = add(A, new THREE.SphereGeometry(0.16, 10, 8), lightM(0xfff4d8), L * 0.38, -R0 * 0.7, 0);
  // tail: fin (swept), #2 engine at its base with the S-duct intake on top of the fuselage, stabilizers
  const finG = new THREE.BoxGeometry(L * 0.16, L * 0.2, 0.3, 1, 4, 1); { const p = finG.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + L * 0.1, u = y / (L * 0.2); p.setX(i, p.getX(i) * (1 - 0.55 * u) - y * 0.75); p.setY(i, y); } finG.computeVertexNormals(); }
  add(C, finG, whiteMat, -L * 0.37, R0 * 1.45, 0);
  add(C, tube(R0 * 0.5, R0 * 0.5, L * 0.18, 20), whiteMat, -L * 0.36, R0 * 1.05, 0, 0, 0, Math.PI / 2);
  add(C, new THREE.CircleGeometry(R0 * 0.42, 20), darkM, -L * 0.45 - 0.01, R0 * 1.05, 0, 0, -Math.PI / 2, 0);
  add(C, new THREE.BoxGeometry(L * 0.07, R0 * 0.55, R0 * 0.8), whiteMat, -L * 0.25, R0 * 0.95, 0, 0, 0, -0.18);
  for (const sd of [-1, 1]) { const st = new THREE.BoxGeometry(L * 0.09, 0.14, L * 0.16); st.translate(0, 0, sd * L * 0.09); const p = st.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - Math.abs(p.getZ(i)) * 0.6); st.computeVertexNormals(); add(C, st, whiteMat, -L * 0.41, R0 * 0.3, 0); }
  for (const yy of [0, 1]) { const s = add(C, new THREE.BoxGeometry(L * 0.13, L * 0.03, 0.33), yy ? blueL : blueD, -L * 0.37 - yy * L * 0.02 - L * 0.04, R0 * 1.45 + L * 0.05 + yy * L * 0.04, 0); s.rotation.z = 0; }
  const beacon = add(C, new THREE.SphereGeometry(0.16, 10, 8), lightM(0xff3020), -L * 0.05, R0 + 0.1, 0); beacon.parent.remove(beacon); B.inner.add(beacon); beacon.position.set(L * 0.02, R0 + 0.1, 0);
  const strobeT = add(C, new THREE.SphereGeometry(0.13, 10, 8), lightM(0xffffff), -L * 0.5 + 0.2, R0 * 0.3, 0);
  // landing light pool (a spot from the nose, forward and down)
  const spot = new THREE.SpotLight(0xfff0d0, 0, 90, 0.38, 0.6, 1.2); scene.add(spot); scene.add(spot.target);
  const navGlow = makePoints(16, true, TEX_SOFT); // soft glows around the nav lights / strobes / beacon
  // marsh scenery (world.marsh): sawgrass clumps, tree islands, distant city glow
  if (spec.world?.marsh) {
    waterMat.color.set(0x0e130d); waterMat.roughness = 0.2; waterMat.normalScale.set(0.25, 0.25); waterMat.envMapIntensity = 0.8;
    const grassG = new THREE.ConeGeometry(0.28, 1.5, 5, 1, true); grassG.translate(0, 0.55, 0);
    const NG = 7000, grass = new THREE.InstancedMesh(grassG, new THREE.MeshStandardMaterial({ color: 0x55603a, roughness: 0.9, side: THREE.DoubleSide }), NG); const dm = new THREE.Object3D();
    for (let i = 0; i < NG; i++) { const cl = (i / 14) | 0; const cx = (HR(cl, 1) - 0.5) * 300, cz = (HR(cl, 2) - 0.5) * 300 - 40; dm.position.set(cx + (HR(i, 3) - 0.5) * 6, -0.1, cz + (HR(i, 4) - 0.5) * 6); dm.rotation.set((HR(i, 5) - 0.5) * 0.5, HR(i, 6) * 6, (HR(i, 7) - 0.5) * 0.5); dm.scale.set(1, 0.6 + HR(i, 8) * 1.1, 1); dm.updateMatrix(); grass.setMatrixAt(i, dm.matrix); }
    grass.receiveShadow = true; scene.add(grass);
    const treeM = new THREE.MeshStandardMaterial({ color: 0x1a2416, roughness: 1 });
    for (let i = 0; i < 26; i++) { const a = HR(i, 11) * Math.PI * 2, r = 85 + HR(i, 12) * 70; const cx = Math.cos(a) * r, cz = Math.sin(a) * r - 30; for (let j = 0; j < 7; j++) { const t = new THREE.Mesh(new THREE.SphereGeometry(2.5 + HR(i * 7 + j, 13) * 3, 10, 8), treeM); t.position.set(cx + (HR(i * 7 + j, 14) - 0.5) * 12, 1.5 + HR(i * 7 + j, 15) * 3, cz + (HR(i * 7 + j, 16) - 0.5) * 8); t.scale.y = 0.8; scene.add(t); } }
    if (HS.city !== false) { // faint city glow on the horizon (the lights of Miami)
      const [gx, gz] = HS.city_at || [-300, -230], ang = Math.atan2(gz, gx);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(420, 70), new THREE.MeshBasicMaterial({ map: canvasTex(16, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,150,70,0)'); gr.addColorStop(0.75, 'rgba(255,150,70,0.22)'); gr.addColorStop(1, 'rgba(255,170,90,0.42)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }), transparent: true, fog: false, depthWrite: false }));
      glow.position.set(gx, 22, gz); glow.lookAt(0, 22, 0); scene.add(glow);
      const cityPts = makePoints(400, true, TEX_SOFT); cityPts.userData = { gx, gz, ang }; hero.city = cityPts;
    }
  }
  // airboat (hero.airboat = [x, z]): flat hull, raised seat, caged fan at the back, a headlamp
  if (HS.airboat) {
    const [bx, bz] = HS.airboat, bg = new THREE.Group(); bg.position.set(bx, 0, bz); bg.rotation.y = HS.airboat_rot ?? 0.6; scene.add(bg);
    const hullM = new THREE.MeshStandardMaterial({ color: 0x5d6a5a, roughness: 0.6, metalness: 0.3 });
    const hb = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.35, 2.1), hullM); hb.position.y = 0.12; bg.add(hb);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 2.1), hullM); bow.position.set(2.45, 0.22, 0); bow.rotation.z = 0.35; bg.add(bow);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 0.8), steelMat); seat.position.set(-0.9, 0.9, 0); bg.add(seat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.06, 8, 30), steelMat); ring.position.set(-1.9, 1.35, 0); ring.rotation.y = Math.PI / 2; bg.add(ring);
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.5), darkM); eng.position.set(-1.55, 1.35, 0); bg.add(eng);
    for (let k = 0; k < 2; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.9, 0.16), darkM); bl.position.set(-1.95, 1.35, 0); bl.rotation.x = k * Math.PI / 2 + 0.4; bg.add(bl); }
    bg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const bl = new THREE.PointLight(0xffd9a0, 2.5, 12, 1.4); bl.position.set(bx + 0.5, 2.6, bz + 1.5); scene.add(bl);
    hero.airboat = { x: bx, z: bz, g: bg };
  }
  // flight path and the breakup
  const tipDrop = R0 * 0.5 + (SPAN / 2) * Math.sin(BANK); // centre height when the left wingtip touches
  const flight = (s) => { // plane transform before the crash
    if (s < CAT - 8) return { p: P_CALM.clone().add(new THREE.Vector3(0, 0.25 * Math.sin(IDLE_T * 0.7), 0)), roll: -0.12 + 0.02 * Math.sin(IDLE_T * 0.5), pitch: 0.02, yaw: 0 };
    const se = s - CAT; return { p: new THREE.Vector3(V * se, tipDrop + SINK * -se, 0), roll: -lerp(0.1, BANK, smooth(-4, -0.3, se)), pitch: -0.035, yaw: 0.015 * -se };
  };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YZX'), _c = new THREE.Vector3();
  const rest = new THREE.Vector3(V / 1.3, 1, 0);
  Object.assign(hero, { R: L * 0.45, Hh: 6, center: rest.clone(), plane: { L, R0, SPAN, V, P_CALM, CAT, pieces, flight, tipDrop }, w: L, d: SPAN * 0.4 });
  hero.update = (s) => {
    const se = s - CAT, f = flight(Math.min(s, CAT));
    _e.set(f.roll, f.yaw, f.pitch); _q.setFromEuler(_e);
    for (const pc of pieces) {
      _c.copy(pc.c).applyQuaternion(_q).add(f.p);
      if (se <= 0) { pc.outer.position.copy(_c); pc.outer.quaternion.copy(_q); if (s < CAT - 8) pc.outer.position.x += 0; continue; }
      const kk = pc.k, slide = V * (1 - Math.exp(-kk * se)) / kk, fall = smooth(0, 0.45, se);
      const y0 = _c.y, yRest = Math.max(0.25, R0 * (pc === D ? 0.15 : 0.55)) - pc.drop * 0.4;
      pc.outer.position.set(_c.x + slide, lerp(y0, yRest, fall) + 0.6 * Math.sin(Math.PI * clamp(se / 0.6)) * (pc === D ? 1.6 : 0.4), _c.z + pc.side * (1 - Math.exp(-1.4 * se)));
      const kr = 1 - Math.exp(-2.2 * se);
      _e.set(lerp(f.roll, pc.roll, kr) + (pc === D ? 2.6 * clamp(se * 1.4) : 0), f.yaw + pc.yaw * kr, lerp(f.pitch, pc === C ? 0.12 : 0.04, kr)); pc.outer.quaternion.setFromEuler(_e);
    }
    // lights: strobes double-flash, beacon pulses, nav glows follow the pieces; landing light spot from the nose
    const T = IDLE_T, strobe = (T % 1.2) < 0.05 || ((T % 1.2) > 0.12 && (T % 1.2) < 0.16) ? 1 : 0, beat = (T % 1.0) < 0.15 ? 1 : 0.15, alive = se < 0.3 ? 1 : 0;
    strobeT.material.color.setScalar(0.3 + 0.7 * strobe * alive); beacon.material.color.setRGB(1 * (0.3 + 0.7 * beat * alive), 0.19 * beat, 0.12 * beat);
    navGlow.begin(); const wp = new THREE.Vector3();
    for (const pc of pieces) pc.inner.traverse(o => { if (!o.userData.nav) return; o.getWorldPosition(wp); navGlow.add(wp.x, wp.y, wp.z, 0.9, o.material.color.r, o.material.color.g, o.material.color.b, 0.7 * (se < 0.4 ? 1 : 0.2)); });
    strobeT.getWorldPosition(wp); if (strobe && alive) navGlow.add(wp.x, wp.y, wp.z, 2.2, 1, 1, 1, 0.9); beacon.getWorldPosition(wp); navGlow.add(wp.x, wp.y, wp.z, 1.2, 1, 0.2, 0.1, 0.8 * beat * alive);
    navGlow.end();
    landL.getWorldPosition(wp); spot.position.copy(wp); _c.set(1, -0.32, 0).applyQuaternion(A.outer.quaternion).multiplyScalar(30).add(wp); spot.target.position.copy(_c); spot.intensity = (HS.landing_light ?? 70) * (se < 0.2 ? 1 : Math.exp(-(se - 0.2) * 3));
    if (hero.city) { const c = hero.city, { gx, gz } = c.userData; c.begin(); for (let i = 0; i < 400; i++) { const u = (HR(i, 21) - 0.5) * 380, px = gx + Math.sin(c.userData.ang) * u, pz = gz - Math.cos(c.userData.ang) * u; c.add(px, 0.8 + HR(i, 22) * 4, pz, 1.5 + HR(i, 23) * 2.5, 1, 0.7 + HR(i, 24) * 0.25, 0.45, 0.25 + 0.3 * HR(i, 25) * (0.7 + 0.3 * Math.sin(T * 3 + i))); } c.end(); }
  };
} else if (HS.type === 'bridge' && HS.road) {
  // hero.road (added 2027-01-05, Tasman Bridge 1975): long concrete road bridge on tall twin-column piers across a wide estuary
  // at night (1 unit ~ 5 m): a gentle hump up to the central navigation span, centre-median street lamps, light Sunday-night
  // traffic (left-hand: eastbound lanes at -z), the city on the west shore with a mountain behind, a park headland on the east
  // shore downstream (+z) where the watchers stand. A bulk carrier (laden, low in the water, white aft accommodation, lit) comes
  // up toward the bridge (+z), drifts off course east of the navigation span, its bow swings to the west and it is carried
  // broadside into two piers. Effect { type: 'strike', at } = the moment it hits: the two piers topple downstream (+z), the three
  // spans they carried fall onto the ship, and it settles and sinks with them. The first car on each side stops with its front
  // over the broken edge and the cars behind queue up. No car is on the spans that fall and none is shown going over the edge;
  // no people are shown on the ship or in the cars.
  // HS = { type: 'bridge', road: true, deck_y: 12.5, nav: 11, pier_gap: 8.5, half: 78, ship_l: 23, ship_b: 4, ship_x: 23.8, cars_e: [...x at s=0], cars_w: [...] }
  const DY = HS.deck_y ?? 12.5, NAV = HS.nav ?? 11, PG = HS.pier_gap ?? 8.5, AX = HS.half ?? 78, BW = 4.6, XE = 125;
  const deckY = x => 3.2 + (DY - 3.2) * (1 - (x / XE) ** 2), slope = x => -2 * (DY - 3.2) * x / (XE * XE);
  const strike = has('strike'), SAT = strike ? strike.at : 1e9;
  const E1 = NAV, E2 = NAV + 3 * PG; // the gap: from the east end of the navigation span to 3 spans further east
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 0.9 });
  const concreteD = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.95 });
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x34363a, roughness: 0.8 });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.7 });
  const poleM = new THREE.MeshStandardMaterial({ color: 0x5a5e62, roughness: 0.5, metalness: 0.6 });
  const lampM = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(0xffc98a), emissiveIntensity: TIME === 'night' ? 7 : 1 });
  const box = (g, sx, sy, sz, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  // water over everything + the shores (west: the city; east: shore past the bridge end + a park headland downstream)
  const wat = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), waterMat); wat.rotation.x = -Math.PI / 2; wat.position.y = 0.04; wat.receiveShadow = true; scene.add(wat);
  const landM = new THREE.MeshStandardMaterial({ color: 0x232a1f, roughness: 1 });
  const LT = 0.8;
  for (const [x0, x1, z0, z1] of [[-300, -AX + 3, -300, 300], [AX - 3, 300, -300, 300], [HS.headland_x ?? 30, AX, HS.headland_z ?? 14, 300]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, LT + 1, z1 - z0), landM); m.position.set((x0 + x1) / 2, (LT - 1) / 2, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m);
  }
  { const rkM = new THREE.MeshStandardMaterial({ color: 0x3a3d3a, roughness: 0.95, flatShading: true }); const HX = HS.headland_x ?? 30, HZ = HS.headland_z ?? 14; // rocky edge of the headland
    for (let i = 0; i < 40; i++) { const onX = i < 22, x = onX ? HX + (HR(i, 301) - 0.5) * 1.2 : HX + (i - 22) * 1.7, z = onX ? HZ + i * 1.6 : HZ + (HR(i, 302) - 0.5) * 1.2; const r = 0.5 + HR(i, 303) * 0.8;
      const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rkM); rk.position.set(x, LT - 0.3, z); rk.rotation.set(HR(i, 304) * 3, HR(i, 305) * 3, 0); scene.add(rk); } }
  // piers: twin tall columns + cross-head; the two east of the navigation span at x = E1 + PG and E1 + 2 PG are hit
  const pierXs = []; for (const sd of [-1, 1]) for (let x = NAV; x < AX - 2; x += PG) pierXs.push(sd * x);
  pierXs.sort((a, b) => a - b);
  const piers = pierXs.map(x => {
    const g = new THREE.Group(); g.position.set(x, 0, 0); scene.add(g); const big = Math.abs(Math.abs(x) - NAV) < 0.1, cw = big ? 1.25 : 0.85;
    const dep = big ? 2.3 : 1.7, top = deckY(x) - dep - 0.05;
    box(g, cw + 1.0, 1.2, 4.4, 0, 0.1, 0, concreteD); // footing at the waterline
    for (const z of [-1.25, 1.25]) box(g, cw, top - 0.6, cw, 0, (top - 0.6) / 2, z, concrete);
    box(g, cw + 0.3, 0.9, 3.6, 0, top - 0.45, 0, concrete);
    const hit = Math.abs(x - (E1 + PG)) < 0.1 ? 1 : Math.abs(x - (E1 + 2 * PG)) < 0.1 ? 0 : -1;
    return { g, x, hit, t0: hit === 0 ? SAT : SAT + 0.35 };
  });
  // spans (deck + box girder + parapets + lane lines + median lamps), each a group placed on the deck curve
  const edges = [-AX, ...pierXs, AX], spans = [], lampHeads = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], b = edges[i + 1], L = b - a, xc = (a + b) / 2, nav = Math.abs(xc) < 0.1;
    const g = new THREE.Group(); scene.add(g);
    const ya = deckY(a), yb = deckY(b), y0 = (ya + yb) / 2, rz0 = Math.atan2(yb - ya, L);
    const Lr = Math.hypot(L, yb - ya) * 0.998;
    box(g, Lr, 0.35, BW, 0, -0.17, 0, concrete); // deck slab (top at the group origin)
    box(g, Lr, 0.02, BW - 0.6, 0, 0.01, 0, roadMat);
    box(g, Lr, (nav ? 2.0 : 1.4), BW * 0.62, 0, -(nav ? 1.35 : 1.05), 0, concreteD); // box girder
    for (const z of [-BW / 2 + 0.1, BW / 2 - 0.1]) box(g, Lr, 0.32, 0.18, 0, 0.16, z, concrete); // parapets
    box(g, Lr, 0.1, 0.3, 0, 0.05, 0, concrete); // median kerb
    for (let x = -Lr / 2 + 0.6; x < Lr / 2 - 0.5; x += 1.6) for (const z of [-1.05, 1.05]) box(g, 0.7, 0.025, 0.06, x, 0.03, z, lineMat);
    const nl = nav ? 3 : 1;
    for (let k = 0; k < nl; k++) { const lx = -Lr / 2 + Lr * (k + 0.5) / nl;
      box(g, 0.08, 1.8, 0.08, lx, 0.95, 0, poleM); box(g, 0.06, 0.06, 1.2, lx, 1.82, 0, poleM);
      for (const z of [-0.6, 0.6]) { const h = box(g, 0.28, 0.1, 0.18, lx, 1.78, z, lampM); h.castShadow = false; lampHeads.push(h); } }
    const fall = a >= E1 - 0.01 && b <= E2 + 0.01;
    g.position.set(xc, y0, 0); g.rotation.z = rz0;
    spans.push({ g, a, b, xc, y0, rz0, L, fall, t0: SAT + (Math.abs(a - E1 - PG) < 0.1 ? 0.3 : Math.abs(a - E1) < 0.1 ? 0.55 : 0.12), r1: HR(i, 311), r2: HR(i, 312) });
  }
  // ragged broken ends at the two edges (shown once the gap has opened)
  const rag = []; for (const [ex, sd] of [[E1, 1], [E2, -1]]) { const g = new THREE.Group(); g.position.set(ex, deckY(ex), 0); g.rotation.z = Math.atan(slope(ex)); g.visible = false; scene.add(g);
    for (let k = 0; k < 9; k++) { const m = box(g, 0.35 + HR(k, 321 + ex) * 0.5, 0.3 + HR(k, 322 + ex) * 0.9, 0.5 + HR(k, 323 + ex) * 0.6, sd * (0.15 + HR(k, 324 + ex) * 0.2), -0.4 - HR(k, 325 + ex) * 1.0, (k / 8 - 0.5) * (BW - 0.6), concreteD); m.rotation.set(HR(k, 326) * 0.6, 0, sd * HR(k, 327) * 0.5); }
    for (let k = 0; k < 14; k++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5 + HR(k, 328) * 0.6, 4), steelMat); r.position.set(sd * 0.35, -0.2 - HR(k, 329) * 1.3, (HR(k, 330) - 0.5) * BW * 0.8); r.rotation.z = sd * (1.2 + HR(k, 331) * 0.8); g.add(r); }
    rag.push(g); }
  // abutments + approach roads down onto the shores
  for (const sd of [-1, 1]) { box(scene, 4, deckY(AX), BW + 2, sd * (AX + 1), deckY(AX) / 2 - 0.4, 0, concreteD);
    for (let x = AX; x < 160; x += 10) { const xa = x, xb = x + 10, g = new THREE.Group(); g.position.set(sd * (xa + xb) / 2, (deckY(xa) + deckY(xb)) / 2, 0); g.rotation.z = sd * Math.atan2(deckY(xb) - deckY(xa), 10); scene.add(g);
      box(g, 10.05, 0.4, BW, 0, -0.2, 0, roadMat); box(g, 10.05, Math.max(0.1, (deckY(xa) + deckY(xb)) / 2 - LT), BW + 1.5, 0, -0.4 - Math.max(0.1, (deckY(xa) + deckY(xb)) / 2 - LT) / 2, 0, landM); } }
  // ---- the ship (local: bow +x, stern -x, port -z). Laden bulk carrier: low black hull, red boot-top, hatches, derrick masts, white aft house
  const SL = HS.ship_l ?? 23, SB = HS.ship_b ?? 4, SFB = HS.ship_fb ?? 1.6, SX = HS.ship_x ?? 23.8;
  const ship = new THREE.Group(); ship.rotation.order = 'YXZ'; scene.add(ship);
  const taper = (geo) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); const k = x > SL / 2 - 4 ? 1 - (x - (SL / 2 - 4)) / 4 * 0.92 : x < -SL / 2 + 1.2 ? 0.85 : 1; p.setZ(i, p.getZ(i) * k); } geo.computeVertexNormals(); return geo; };
  const hullM = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.ship_color || '#3c434b'), roughness: 0.55, metalness: 0.3 });
  const hull = new THREE.Mesh(taper(new THREE.BoxGeometry(SL, SFB + 2, SB, 28, 1, 2)), hullM); hull.position.y = (SFB + 2) / 2 - 2; hull.castShadow = true; ship.add(hull);
  const boot = new THREE.Mesh(taper(new THREE.BoxGeometry(SL * 1.002, 0.35, SB * 1.02, 28, 1, 2)), new THREE.MeshStandardMaterial({ color: 0x7a2018, roughness: 0.7 })); boot.position.y = 0.05; ship.add(boot);
  const deckM = new THREE.MeshStandardMaterial({ color: 0x5a3328, roughness: 0.9 });
  const dk = new THREE.Mesh(taper(new THREE.BoxGeometry(SL * 0.99, 0.05, SB * 0.94, 28, 1, 2)), deckM); dk.position.y = SFB + 0.01; ship.add(dk);
  const hatchM = new THREE.MeshStandardMaterial({ color: 0x3e4a40, roughness: 0.8 });
  for (let k = 0; k < 5; k++) box(ship, 2.3, 0.45, SB * 0.6, SL / 2 - 4.6 - k * 3.1, SFB + 0.22, 0, hatchM);
  const supTx = facadeTex('plaster', '#e8e2d4', '#1d2226', 3), supM = new THREE.MeshStandardMaterial({ map: repTex(supTx.map, 1, 0.3), normalMap: repTex(supTx.normal, 1, 0.3), roughness: 0.75 });
  if (TIME === 'night') { supM.emissiveMap = repTex(townTex[0].emi, 1, 0.3); supM.emissive = new THREE.Color(0xffd08a); supM.emissiveIntensity = 1.5; }
  const hx = -SL / 2 + 2.6;
  [[3.8, SB * 0.92], [3.2, SB * 0.86], [2.6, SB * 0.8]].forEach(([w, d], k) => box(ship, w, 1.1, d, hx, SFB + 0.55 + k * 1.1, 0, supM));
  box(ship, 0.6, 0.12, SB * 1.15, hx + 1.0, SFB + 3.3, 0, supM); // bridge wings
  const fun = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1.9, 16), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 })); fun.position.set(hx - 1.0, SFB + 4.2, 0); fun.castShadow = true; ship.add(fun);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.53, 0.56, 0.3, 16), new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.6 })); band.position.set(hx - 1.0, SFB + 4.4, 0); ship.add(band);
  const mastTops = [];
  for (const mx of [SL / 2 - 2.6, SL / 2 - 10.8, hx + 0.6]) { const h = mx === hx + 0.6 ? 2.2 : 4.4, y0 = mx === hx + 0.6 ? SFB + 3.3 : SFB; box(ship, 0.12, h, 0.12, mx, y0 + h / 2, 0, steelMat);
    if (mx !== hx + 0.6) { box(ship, 0.08, 0.08, 1.6, mx, y0 + h * 0.7, 0, steelMat); for (const sd of [-1, 1]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.4, 5), steelMat); d.position.set(mx + sd * 1.3, y0 + 1.4, 0); d.rotation.z = sd * 1.05; ship.add(d); } }
    mastTops.push(new THREE.Vector3(mx, y0 + h + 0.1, 0)); }
  const shipLights = [ // [local pos, r, g, b, size]
    [mastTops[0], 1, 0.97, 0.9, 1.0], [mastTops[2], 1, 0.97, 0.9, 1.0], [new THREE.Vector3(hx + 1.0, SFB + 3.4, -SB * 0.57), 1, 0.15, 0.1, 0.9], [new THREE.Vector3(hx + 1.0, SFB + 3.4, SB * 0.57), 0.15, 1, 0.3, 0.9],
    [new THREE.Vector3(-SL / 2 + 0.1, SFB + 0.9, 0), 1, 0.97, 0.9, 0.8],
    ...[0, 1, 2, 3].map(k => [new THREE.Vector3(SL / 2 - 4 - k * 4.6, SFB + 1.6, 0), 1, 0.8, 0.5, 0.8])];
  const deckLight = new THREE.PointLight(0xffd9a0, TIME === 'night' ? 30 : 5, 24, 1.4); deckLight.position.set(0, SFB + 3, 0); ship.add(deckLight);
  // ship path: keyframes [s - strike, x, z, swing (rad: 0 = bow +z, pi/2 = bow -x)]
  const KEYS = HS.ship_keys || [[-16, 3, -70, 0], [-8, 6, -34, 0.04], [-4, 11.5, -17, 0.55], [-1.4, 18.5, -8.6, 1.22], [0, SX, -SB / 2 - 2.25, 1.55], [0.9, SX + 0.5, -1.0, 1.6], [2.2, SX + 0.7, -0.4, 1.62], [30, SX + 0.8, -0.2, 1.62]];
  const keyAt = (u) => { // Catmull-Rom through the keys
    let i = 0; while (i < KEYS.length - 2 && u > KEYS[i + 1][0]) i++; const k0 = KEYS[Math.max(0, i - 1)], k1 = KEYS[i], k2 = KEYS[i + 1], k3 = KEYS[Math.min(KEYS.length - 1, i + 2)];
    const t = clamp((u - k1[0]) / (k2[0] - k1[0])), t2 = t * t, t3 = t2 * t;
    return [1, 2, 3].map(j => { const m1 = (k2[j] - k0[j]) / (k2[0] - k0[0]) * (k2[0] - k1[0]), m2 = (k3[j] - k1[j]) / (k3[0] - k1[0]) * (k2[0] - k1[0]);
      return (2 * t3 - 3 * t2 + 1) * k1[j] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * k2[j] + (t3 - t2) * m2; }); };
  const SINK0 = SAT + (HS.sink_at ?? 2.0), SINKD = HS.sink_dur ?? 11;
  const drop = s => -(SFB + 7.5) * Math.pow(smooth(SINK0, SINK0 + SINKD, s), 1.5);
  const shipPose = s => { if (s < SAT - 20) { const z = -46 + ((IDLE_T * 0.35) % 14); return [2.5, z, 0]; } return keyAt(Math.min(s - SAT, 30)); };
  // spans' landing height on the ship (hull deck, or the top of the aft house at the stern end)
  const houseX = () => { const [x] = shipPose(SAT + 1); return x - hx; }; // world x of the house (bow points -x after the swing, so local -x maps to world +x)
  const surfAt = x => SFB + 0.05 + (Math.abs(x - houseX()) < 2.2 ? 3.3 : 0);
  const ACC = 12;
  for (const sp of spans) if (sp.fall) { sp.land = surfAt(sp.xc) + 1.5; sp.tl = sp.t0 + Math.sqrt(2 * Math.max(0.1, sp.y0 - sp.land) / ACC); sp.tilt = (sp.r1 - 0.5) * 0.18 + (sp.xc > houseX() - 4 ? -0.12 : 0); }
  // ---- cars (scaled ~1 unit long). Eastbound (+x) in the -z lanes, westbound (-x) in the +z lanes.
  const carCols = ['#8a1f1f', '#1f3f6b', '#d8d2c0', '#2c5a3a', '#6b5a2a', '#3b3b3e', '#b0702a', '#5a6b78', '#7a7c80'];
  const CE = HS.cars_e || [7.6, 4.8, 1.2, -4.5, -11, -19, -30, -43, -58], CW = HS.cars_w || [40.2, 43.5, 47.6, 54, 61, 69, 80, 94];
  const V = HS.car_speed ?? 3.4, CLEN = 1.05, cars = [];
  const mkCar = (x0, dir, k) => { const g = new THREE.Group(); scene.add(g);
    const cm = new THREE.MeshStandardMaterial({ color: new THREE.Color(carCols[(HR(k, 341 + dir) * carCols.length) | 0]), roughness: 0.4, metalness: 0.5 });
    box(g, CLEN, 0.26, 0.5, 0, 0.2, 0, cm); box(g, 0.55, 0.2, 0.44, -0.06, 0.42, 0, new THREE.MeshStandardMaterial({ color: 0x1c2228, roughness: 0.2, metalness: 0.6 }));
    for (const z of [-0.22, 0.22]) for (const x of [-0.33, 0.33]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), steelMat); w.rotation.x = Math.PI / 2; w.position.set(x, 0.1, z); g.add(w); }
    const lane = dir > 0 ? (k % 3 === 1 ? -1.55 : -0.7) : (k % 3 === 1 ? 1.55 : 0.7);
    cars.push({ g, x0, dir, k, lane }); };
  CE.forEach((x, k) => mkCar(x, 1, k)); CW.forEach((x, k) => mkCar(x, -1, k));
  // stop points: queue behind each edge, first car's front 0.3 past the lip
  for (const dir of [1, -1]) { const q = cars.filter(c => c.dir === dir).sort((a, b) => dir * (b.x0 - a.x0)); q.forEach((c, i) => { c.stop = dir > 0 ? E1 - CLEN / 2 + 0.3 - i * 1.45 : E2 + CLEN / 2 - 0.3 + i * 1.45; c.first = i === 0; c.D = i === 0 ? 1.0 : 2.2; }); }
  const carX = (c, s) => {
    if (s < SAT - 20) { const span = 260, u = (((c.x0 + c.dir * V * IDLE_T + 130) % span) + span) % span - 130; return u; } // calm: free traffic both ways
    const xf = c.x0 + c.dir * V * (s - SAT), d = c.dir * (xf - (c.stop - c.dir * c.D)); return d <= 0 ? xf : c.stop - c.dir * c.D * Math.exp(-d / c.D); };
  // city on the west shore, the mountain behind it, lights along the east shore
  const glow = makePoints(1600, true, TEX_SOFT);
  const city = []; for (let i = 0; i < 700; i++) { const x = -AX - 6 - HR(i, 351) * 120, z = -150 + HR(i, 352) * 260; if (Math.abs(z) < 5) continue; city.push([x, LT + 0.5 + HR(i, 353) * (3 + Math.max(0, -x - AX - 40) * 0.12), z, 0.9 + HR(i, 354) * 1.4, HR(i, 355)]); }
  for (let i = 0; i < 260; i++) { const x = AX + 4 + HR(i, 361) * 90, z = -150 + HR(i, 362) * 170; if (Math.abs(z) < 5) continue; city.push([x, LT + 0.5 + HR(i, 363) * 3, z, 0.9 + HR(i, 364) * 1.2, HR(i, 365)]); }
  const mtM = new THREE.MeshStandardMaterial({ color: 0x141a24, roughness: 1, fog: false, flatShading: true, emissive: new THREE.Color(0x0a0e16), emissiveIntensity: 1 });
  { const [mx, mz] = HS.mountain || [-250, -210]; const geo = new THREE.CylinderGeometry(24, 150, 105, 30, 3); const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), z = pa.getZ(i), r = Math.hypot(x, z); if (r < 1) continue; const f = 1 + 0.12 * (Math.sin(Math.atan2(z, x) * 5) * 0.5 + HR(i % 31, 371) - 0.5); pa.setX(i, x * f); pa.setZ(i, z * f); } geo.computeVertexNormals();
    const mt = new THREE.Mesh(geo, mtM); mt.position.set(mx, 50, mz); scene.add(mt); }
  Object.assign(hero, { R: 14, Hh: DY, center: new THREE.Vector3(SX, 6, 0), bridge: { road: true, TX: NAV, AX, DY, TH: 4, BW, RIVER: AX - 3, startSide: 1, E1, E2, deckY, NAV, PG, SX, SAT, ship, headland: [HS.headland_x ?? 30, HS.headland_z ?? 14, LT] }, w: 2 * AX, d: BW });
  const _v = new THREE.Vector3(), _w = new THREE.Vector3();
  const gapLights = [0, 1].map(() => { const l = new THREE.PointLight(0xffd2a0, TIME === 'night' ? 10 : 2, 14, 1.5); scene.add(l); return l; });
  gapLights[0].position.set(E1 - 3, deckY(E1) + 2.2, 0); gapLights[1].position.set(E2 + 3, deckY(E2) + 2.2, 0);
  hero.update = (s) => {
    const se = s - SAT, open = se > 0.2;
    // ship
    const [x, z, sw] = shipPose(s), bob = 0.06 * Math.sin(IDLE_T * 0.9);
    ship.position.set(x, bob + drop(s), z); ship.rotation.y = -Math.PI / 2 - sw;
    ship.rotation.x = 0.03 * Math.sin(IDLE_T * 0.7) + 0.24 * smooth(SINK0 - 1, SINK0 + 5, s) + 0.05 * Math.exp(-Math.max(0, se) * 2) * (se > 0 ? Math.sin(se * 14) : 0);
    ship.rotation.z = -0.05 * smooth(SINK0, SINK0 + SINKD, s); ship.visible = ship.position.y > -(SFB + 7);
    deckLight.intensity = (TIME === 'night' ? 30 : 5) * (1 - smooth(SINK0 + 2, SINK0 + 6, s));
    // piers: the hit ones topple downstream and sink
    for (const p of piers) { if (p.hit < 0) continue; const t = s - p.t0; const a = 1.5 * clamp(t / 1.15) ** 2; p.g.rotation.x = a; p.g.position.y = -4 * smooth(p.t0 + 1.0, p.t0 + 3, s); p.g.visible = p.g.position.y > -3.8;
      if (t > 0 && t < 1.1) for (let i = 0; i < 40; i++) { const age = HR(i, 381 + p.hit) * t, u = age / 1.1; SMOKE.add(p.x + (HR(i, 382) - 0.5) * 2, 0.4 + age * (2 + HR(i, 383) * 3.5), -1.5 + HR(i, 384) * 2, 0.4 + u * 1.0, 0.88, 0.9, 0.92, 0.3 * (1 - u)); } // white water where the hull hits
      const tw = t - 1.0; if (tw > 0 && tw < 2.6) for (let i = 0; i < 45; i++) { const u = clamp(tw / 2.6), a2 = HR(i, 385) * 6.283, rr = 0.8 + tw * 2.5 * HR(i, 386); SMOKE.add(p.x + Math.cos(a2) * rr, 0.4 + tw * 4.5 * HR(i, 387) * (1 - u * 0.6), 4 + Math.sin(a2) * rr * 1.6, 0.7 + tw * 1.0, 0.85, 0.88, 0.9, 0.3 * (1 - u)); } }
    // spans
    for (const sp of spans) { if (!sp.fall) continue; const t = s - sp.t0;
      if (t <= 0) { sp.g.position.set(sp.xc, sp.y0, 0); sp.g.rotation.set(0, 0, sp.rz0); sp.g.visible = true; continue; }
      const yfree = sp.y0 - 0.5 * ACC * t * t, landed = s >= sp.tl, k = clamp(t / Math.max(0.2, sp.tl - sp.t0));
      const y = landed ? sp.land + drop(s) : yfree;
      sp.g.position.set(sp.xc + (sp.r2 - 0.5) * 0.6 * k, y, 0.45 * k + (landed ? 0 : 0)); sp.g.rotation.set(0.12 * k * (sp.r1 - 0.3), 0, lerp(sp.rz0, sp.tilt, k)); sp.g.visible = y > -3;
      const ts = s - sp.tl; if (ts > 0 && ts < 2.8) for (let i = 0; i < 50; i++) { const u = clamp(ts / 2.8), a2 = HR(i, 391 + sp.xc) * 6.283, rr = 1 + ts * 3.2 * HR(i, 392 + sp.xc); // dust and spray where it lands
        const gcol = HR(i, 393) < 0.5 ? 0.6 : 0.85; SMOKE.add(sp.xc + Math.cos(a2) * rr * 1.6, sp.land - 1 + ts * 4 * HR(i, 394) * (1 - u * 0.5), Math.sin(a2) * rr, 0.6 + ts * 0.9, gcol, gcol * 0.98, gcol * 0.95, 0.24 * (1 - u)); } }
    for (const r of rag) r.visible = open;
    // bubbles / white water around the hull as it goes down
    if (s > SINK0 && s < SINK0 + SINKD + 3) for (let i = 0; i < 160; i++) { const L = 1.4, age = (((s + HR(i, 401) * 10 * L) % L) + L) % L, u = age / L; const xx = x + (HR(i, 402) - 0.5) * SL * 0.9, zz = z + (HR(i, 403) - 0.5) * (SB + 2);
      SMOKE.add(xx, 0.2 + u * 0.7 * HR(i, 404), zz, 0.4 + u * 0.8, 0.82, 0.86, 0.88, 0.18 * (1 - u) * smooth(SINK0, SINK0 + 2, s) * (1 - smooth(SINK0 + SINKD, SINK0 + SINKD + 3, s))); }
    // cars
    for (const c of cars) { const cx = carX(c, s); const inGap = cx > E1 - 0.2 && cx < E2 + 0.2 && s >= SAT - 20 && open && !c.first;
      const y = deckY(cx);
      c.g.position.set(cx, y + 0.02, c.lane); c.g.rotation.set(0, c.dir > 0 ? 0 : Math.PI, Math.atan(slope(cx)) * c.dir - 0.1 * (c.first && open && Math.abs(cx - c.stop) < 0.3 ? 1 : 0));
      c.g.visible = !inGap && Math.abs(cx) < 160; c.g.updateMatrixWorld(true); }
    ship.updateMatrixWorld(true);
    // lights: lamp heads, car head/tail lights, ship lights, city
    glow.begin();
    for (const h of lampHeads) { h.getWorldPosition(_v); if (_v.y < 0.5) continue; glow.add(_v.x, _v.y - 0.05, _v.z, 1.3, 1, 0.78, 0.5, 0.5); }
    for (const c of cars) { if (!c.g.visible) continue; for (const [lx, r, g2, b, sz, a] of [[CLEN / 2 + 0.02, 1, 0.95, 0.8, 0.6, 0.85], [-CLEN / 2 - 0.02, 1, 0.12, 0.08, 0.22, 0.7]]) for (const lz of [-0.17, 0.17]) { _v.set(lx, 0.22, lz); c.g.localToWorld(_v); glow.add(_v.x, _v.y, _v.z, sz, r, g2, b, a); }
      if (c.first && open) { _v.set(CLEN / 2 + 1.6, -0.2, 0); c.g.localToWorld(_v); glow.add(_v.x, _v.y, _v.z, 1.3, 1, 0.95, 0.8, 0.16); } } // headlight beams into the gap
    if (ship.visible) for (const [p, r, g2, b, sz] of shipLights) { _v.copy(p); ship.localToWorld(_v); if (_v.y < 0.2) continue; glow.add(_v.x, _v.y, _v.z, sz, r, g2, b, 0.85 * (1 - smooth(SINK0 + 3, SINK0 + 7, s))); }
    for (const [cx, cy, cz, sz, ph] of city) glow.add(cx, cy, cz, sz * 1.6, 1, 0.75 + 0.15 * ph, 0.45, 0.3 + 0.25 * ph);
    glow.end();
  };
  scene.fog.near *= 1.5; scene.fog.far *= 1.5;
  if (TIME === 'night') { const moon = new THREE.DirectionalLight(0xa8b8e0, 1.0); moon.position.set(-40, 60, 50); scene.add(moon); scene.add(new THREE.AmbientLight(0x8090b0, 0.4)); }
} else if (HS.type === 'bridge' && HS.girders) {
  // hero.girders (added 2026-12-23, Tay Bridge 1879): long single-track railway bridge across a wide estuary at night.
  // Low spans (girders under the deck, brick piers) at both ends; in the middle the "high girders": lattice through-trusses the
  // train runs INSIDE of, on slender braced cast-iron piers over masonry bases. Effect { type: 'gale', at } = the storm blows the
  // whole high-girder section over sideways (+z, downstream), centre first, with the train inside; it falls into the water and sinks
  // (no people shown on the train). HS = { type: 'bridge', girders: true, deck_y: 11, high_spans: 6, north_spans: 2, south_spans: 8, cars: 8, speed: 9 }
  const DY = HS.deck_y || 11, PG = 12, BW = 3.2, TH = 3.8, MB = 2.2; // span length, deck width, truss height, masonry base height
  const HG = (HS.high_spans || 6) * PG / 2, NS = HG + (HS.north_spans ?? 2) * PG, SS = HG + (HS.south_spans ?? 8) * PG;
  const gale = has('gale'), GAT = gale ? gale.at : 1e9, FALL = gale?.duration || 2.0;
  waterMat.color.set(TIME === 'night' ? 0x1e2b33 : 0x3a4a52); waterMat.normalScale.set(1.3, 1.3); // gale-whipped estuary
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#3a3d40'), roughness: 0.55, metalness: 0.55 });
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x6a4234, roughness: 0.95 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6e6a62, roughness: 0.95 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.3, metalness: 0.9 });
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 1 });
  const box = (g, sx, sy, sz, x, y, z, mat, rz = 0, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; g.add(m); return m; };
  // the estuary (wind-whipped water) from the north shore out past the fog, with the shore bank
  const WG = new THREE.PlaneGeometry(340, 340, 110, 110); WG.rotateX(-Math.PI / 2); WG.translate(-NS + 2 + 170, 0, 0);
  const wbase = Float32Array.from(WG.attributes.position.array);
  const water = new THREE.Mesh(WG, waterMat); water.receiveShadow = true; scene.add(water);
  const bank = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 340), new THREE.MeshStandardMaterial({ color: 0x4a4036, roughness: 1 })); bank.position.set(-NS + 1.6, 0.15, 0); bank.rotation.z = -0.5; scene.add(bank);
  const waveH = (x, z, s) => 0.28 * Math.sin(x * 0.21 + z * 0.13 + s * 2.1) + 0.16 * Math.sin(-x * 0.37 + z * 0.29 + s * 3.3) + 0.07 * Math.sin(x * 1.1 - z * 0.9 + s * 6);
  // track (sleepers + rails + bed) of length L centred on g's origin, rails' top at y = 0.42
  const track = (g, L) => { box(g, L * 0.995, 0.25, BW - 0.4, 0, 0.02, 0, ironMat);
    for (let x = -L / 2 + 0.35; x < L / 2; x += 0.7) box(g, 0.28, 0.14, 2.3, x, 0.2, 0, sleeperMat);
    for (const z of [-0.6, 0.6]) box(g, L, 0.14, 0.1, 0, 0.34, z, railMat); };
  // low spans: plate girders under the deck on brick piers
  const lowEdges = []; for (let x = -NS; x < -HG - 0.1; x += PG) lowEdges.push([x, x + PG]); for (let x = HG; x < SS - 0.1; x += PG) lowEdges.push([x, x + PG]);
  for (const [a, b] of lowEdges) { const g = new THREE.Group(); g.position.set((a + b) / 2, DY, 0); scene.add(g); track(g, b - a);
    for (const z of [-BW / 2 + 0.25, BW / 2 - 0.25]) box(g, (b - a) * 0.995, 1.4, 0.3, 0, -0.65, z, ironMat); }
  for (let x = -NS + PG; x < SS - 0.1; x += PG) if (Math.abs(x) > HG + 0.1) { box(scene, 1.8, DY - 0.6, BW + 0.8, x, (DY - 0.6) / 2 - 0.3, 0, brickMat); }
  // north abutment + embankment into the town, south embankment far off in the fog
  box(scene, 4, DY + 0.6, BW + 3, -NS - 2, (DY + 0.6) / 2 - 0.6, 0, stoneMat);
  { const g = new THREE.Group(); g.position.set(-NS - 4 - 40, DY, 0); scene.add(g); track(g, 80); box(scene, 80, DY + 0.6, BW + 3, -NS - 44, (DY + 0.6) / 2 - 0.6, 0, new THREE.MeshStandardMaterial({ color: 0x3a3a30, roughness: 1 })); }
  { const g = new THREE.Group(); g.position.set(SS + 40, DY, 0); scene.add(g); track(g, 80); box(scene, 80, DY + 0.6, BW + 3, SS + 40, (DY + 0.6) / 2 - 0.6, 0, stoneMat); }
  // high girders: every piece goes into a fall group pivoting on the top of the masonry (y = MB, z = 0), so it topples +z
  const fallers = []; // { g, x }
  const tFall = x => GAT + 0.45 * Math.abs(x) / HG; // centre first, both ends a moment later
  const fallA = (x, s) => { const u = clamp((s - tFall(x)) / FALL); return 1.5 * u * u * (1.4 - 0.4 * u); };
  const fallSink = (x, s) => (DY + 8) * smooth(tFall(x) + FALL + 0.2, tFall(x) + FALL + 3.6, s);
  for (let x = -HG; x <= HG + 0.1; x += PG) { // braced iron piers on masonry bases
    box(scene, 3.0, MB + 1, BW + 3.4, x, (MB + 1) / 2 - 1, 0, stoneMat);
    const g = new THREE.Group(); g.position.set(x, MB, 0); scene.add(g); fallers.push({ g, x });
    const H = DY - MB - 0.6, CZ = BW / 2 + 0.9;
    for (const cx of [-0.55, 0.55]) for (const cz of [-CZ, 0, CZ]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, H, 8), ironMat); c.position.set(cx, H / 2, cz); c.castShadow = true; g.add(c); }
    const tiers = 3, th = H / tiers, dl = Math.hypot(th, CZ);
    for (let k = 0; k < tiers; k++) for (const cx of [-0.55, 0.55]) for (const sd of [-1, 1]) { // X bracing on both faces, both halves
      const ang = Math.atan2(th, CZ); box(g, 0.08, dl, 0.08, cx, (k + 0.5) * th, sd * CZ / 2, ironMat, 0, sd * (Math.PI / 2 - ang));
      box(g, 0.08, dl, 0.08, cx, (k + 0.5) * th, sd * CZ / 2, ironMat, 0, -sd * (Math.PI / 2 - ang));
      box(g, 0.1, 0.1, CZ * 2, cx, (k + 1) * th, 0, ironMat); }
    box(g, 1.6, 0.5, CZ * 2 + 0.6, 0, H + 0.25, 0, ironMat);
  }
  for (let a = -HG; a < HG - 0.1; a += PG) { // lattice through-truss spans (the train runs inside)
    const L = PG, xm = a + L / 2, g = new THREE.Group(); g.position.set(xm, MB, 0); scene.add(g); fallers.push({ g, x: xm });
    const t = new THREE.Group(); t.position.y = DY - MB; g.add(t); track(t, L);
    for (const z of [-BW / 2 - 0.1, BW / 2 + 0.1]) {
      box(t, L, 0.35, 0.3, 0, 0.1, z, ironMat); box(t, L, 0.3, 0.3, 0, TH, z, ironMat);
      const nb = 6, bw = L / nb, dl = Math.hypot(bw, TH);
      for (let i = 0; i <= nb; i++) box(t, 0.14, TH, 0.18, -L / 2 + i * bw, TH / 2, z, ironMat);
      for (let i = 0; i < nb; i++) { const ang = Math.atan2(TH, bw); box(t, dl, 0.09, 0.1, -L / 2 + (i + 0.5) * bw, TH / 2, z, ironMat, ang); box(t, dl, 0.09, 0.1, -L / 2 + (i + 0.5) * bw, TH / 2, z, ironMat, -ang); }
    }
    for (let x = -L / 2 + 1; x < L / 2; x += 2) box(t, 0.12, 0.12, BW + 0.4, x, TH, 0, ironMat);
  }
  // ---- the train: locomotive, tender, carriages + van (front faces -x, heading north toward the town)
  const nCars = HS.cars ?? 8, cars = [], V0 = HS.speed || 9, CL = HS.car_len || 6.4;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.5 });
  const carMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.car_color || '#5a2a1e'), roughness: 0.7 });
  const roofMat2 = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.8 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(0xffc77a), emissiveIntensity: TIME === 'night' ? 2.2 : 0.2 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff2cc), emissiveIntensity: 9 });
  let off = 0;
  const mk = (L, build) => { const g = new THREE.Group(); scene.add(g); build(g, L); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); cars.push({ g, L, off }); off += L + 0.35; };
  const wheels = (g, L, r = 0.3) => { for (const x of [-L / 2 + 0.8, L / 2 - 0.8]) for (const z of [-0.62, 0.62]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.12, 12), wheelMat); w.rotation.x = Math.PI / 2; w.position.set(x, r + 0.34, z); g.add(w); } };
  mk(6.0, (g, L) => { // 1870s 4-4-0 tank-style engine, front at -x, small enough to sit inside the trusses
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, L * 0.6, 16), bodyMat); boiler.rotation.z = Math.PI / 2; boiler.position.set(-L * 0.12, 1.55, 0); g.add(boiler);
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.75, 10), bodyMat); ch.position.set(-L / 2 + 0.6, 2.45, 0); g.add(ch);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), bodyMat); dome.position.set(-L * 0.08, 2.2, 0); g.add(dome);
    box(g, 1.5, 1.7, 1.9, L / 2 - 0.85, 1.85, 0, bodyMat); box(g, 1.8, 0.12, 2.1, L / 2 - 0.85, 2.75, 0, roofMat2); box(g, 0.6, 0.45, 1.92, L / 2 - 1.0, 2.2, 0, winMat);
    box(g, L, 0.3, 1.8, 0, 0.85, 0, bodyMat); const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), lampMat); lamp.position.set(-L / 2 + 0.1, 2.3, 0); g.add(lamp);
    wheels(g, L, 0.48);
  });
  mk(3.4, (g, L) => { box(g, L, 1.4, 1.9, 0, 1.45, 0, bodyMat); wheels(g, L); }); // tender
  for (let i = 2; i < nCars; i++) mk(CL, (g, L) => {
    const van = i === nCars - 1; box(g, L, 1.6, 2.0, 0, 1.6, 0, van ? bodyMat : carMat);
    const rf = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, L, 12, 1, false, -0.75, 1.5), roofMat2); rf.rotation.z = Math.PI / 2; rf.position.y = 1.62; g.add(rf);
    if (!van) for (const z of [-1.01, 1.01]) box(g, L * 0.8, 0.42, 0.02, 0, 1.95, z, winMat);
    wheels(g, L);
  });
  const smokeLocal = new THREE.Vector3(-6.0 / 2 + 0.6, 2.9, 0);
  // front position (x) of the locomotive: parked on the south approach in calm scenes, rolling north, stops when the girders go
  const FX0 = HS.front_at ?? -HG + 8;
  const frontX = s => s < -10 ? FX0 + V0 * (10 + GAT) + 4 + Math.sin(IDLE_T * 0.2) : FX0 - V0 * (Math.min(s, GAT + 0.25) - GAT);
  Object.assign(hero, { R: 14, Hh: DY + 4, center: new THREE.Vector3(0, DY, 0), bridge: { TX: HG, AX: SS, DY, TH, BW, RIVER: NS, startSide: 1, rail: true, girders: true, PX: 0, E: HG, HG, NS }, w: 2 * HG, d: BW });
  const _a = new THREE.Vector3(), _p = new THREE.Vector3();
  hero.update = (s) => {
    // chop on the water
    { const a = WG.attributes.position.array; for (let i = 0; i < a.length; i += 3) a[i + 1] = 0.6 + waveH(wbase[i], wbase[i + 2], IDLE_T); WG.attributes.position.needsUpdate = true; WG.computeVertexNormals(); }
    // the high girders topple downstream and sink
    for (const f of fallers) { const a = fallA(f.x, s), sk = fallSink(f.x, s); f.g.rotation.x = a; f.g.position.y = MB - sk; f.g.visible = sk < DY + 7.5;
      // white water where the girders hit the estuary
      if (a > 1.15 && s < tFall(f.x) + FALL + 3) { const se = s - (tFall(f.x) + FALL * 0.85); for (let i = 0; i < 70; i++) { const L = 1.0, age = (((se + HR(i, 211 + (f.x | 0)) * 10 * L) % L) + L) % L, u = age / L;
        const zz = 1 + HR(i, 212) * (DY + TH - 1), xx = f.x + (HR(i, 213) - 0.5) * PG; SMOKE.add(xx, 0.5 + u * (2 + 5 * HR(i, 214)) * Math.max(0, 1 - se / 3.5), zz, 1 + u * 2.6, 0.86, 0.9, 0.93, 0.42 * (1 - u) * Math.max(0, 1 - se / 3.2)); } } }
    // train: straight on the deck until its span goes, then rides the span over and down
    const fx = frontX(s);
    for (const c of cars) { const cx = fx + c.off + c.L / 2; const inHigh = Math.abs(cx) < HG;
      const a = inHigh ? fallA(cx, s) : 0, sk = inHigh ? fallSink(cx, s) : 0, py = DY + 0.07 - MB;
      c.g.position.set(cx, MB + py * Math.cos(a) - sk, py * Math.sin(a)); c.g.rotation.set(a, 0, 0); c.g.visible = sk < DY + 6; }
    // locomotive smoke + steam, blown hard downstream by the gale
    if (cars[0].g.visible && fallA(fx + 3, s) < 0.6) for (let i = 0; i < 110; i++) { const L = 2.4, age = (((s + HR(i, 161) * 10 * L) % L) + L) % L, u = age / L; _p.copy(smokeLocal); cars[0].g.localToWorld(_p);
      const g = 0.18 + 0.1 * HR(i, 162); SMOKE.add(_p.x + u * 2.5, _p.y + u * 1.6, _p.z + u * 7, 0.5 + u * 2.2, g, g, g, 0.42 * (1 - u)); }
    headLight.position.copy(cars[0].g.position).add(_a.set(-4, 2.2, 0)); headLight.visible = cars[0].g.visible && fallA(fx + 3, s) < 0.9;
  };
  const headLight = new THREE.PointLight(0xfff0c8, TIME === 'night' ? 30 : 10, 20, 1.6); scene.add(headLight);
  scene.fog.near *= 1.2; scene.fog.far *= 1.3;
  if (TIME === 'night') { const moon = new THREE.DirectionalLight(0xa8b8e0, 1.1); moon.position.set(-40, 60, 50); scene.add(moon); scene.add(new THREE.AmbientLight(0x8090b0, 0.35)); }
} else if (HS.type === 'bridge' && HS.rail) {
  // hero.rail (added 2026-12-24): low railway girder bridge on concrete piers over a river, a steam night express crossing it,
  // and effect { type: 'lahar', at } = a volcanic mudflow surging down the river (upstream = -z) that knocks out one pier;
  // the two spans beside it hinge down into the mud and the train runs off the edge down them. Cars sink out of sight in the mud
  // (no people shown on the train). HS = { type: 'bridge', rail: true, river: 30, deck_y: 5, pier_gap: 10, cars: 9, speed: 16, stop: 59 }
  const RIVER = HS.river || 30, DY = HS.deck_y || 5, PG = HS.pier_gap || 10, AX = RIVER + 6, BW = 3.2;
  const lah = has('lahar'), LAT = lah ? lah.at : 1e9, LV = lah?.speed || 8, LH = lah?.height || 3.4;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8a8780, roughness: 0.95 });
  const girderMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#3c3f42'), roughness: 0.6, metalness: 0.5 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.3, metalness: 0.9 });
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 1 });
  const ballastMat = new THREE.MeshStandardMaterial({ color: 0x4d4944, roughness: 1 });
  // river (normal water) + banks
  const river = new THREE.Mesh(new THREE.PlaneGeometry(RIVER * 2, 300), waterMat); river.rotation.x = -Math.PI / 2; river.position.y = 0.06; river.receiveShadow = true; scene.add(river);
  for (const sd of [-1, 1]) { const bank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 300), new THREE.MeshStandardMaterial({ color: 0x4a3e30, roughness: 1 })); bank.position.set(sd * (RIVER + 0.6), 0.2, 0); bank.rotation.z = sd * 0.5; scene.add(bank); }
  // track segment builder (deck + sleepers + rails), length L, centred on the group origin, top of the rails at y = 0.42
  const trackSeg = (g, L, girders) => {
    if (girders) for (const z of [-BW / 2 + 0.2, BW / 2 - 0.2]) { const gd = new THREE.Mesh(new THREE.BoxGeometry(L * 0.995, 1.5, 0.3), girderMat); gd.position.set(0, -0.6, z); gd.castShadow = true; g.add(gd);
      for (let x = -L / 2 + 1; x < L / 2; x += 2) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.42), girderMat); st.position.set(x, -0.6, z + Math.sign(z) * 0.08); g.add(st); } }
    const bed = new THREE.Mesh(new THREE.BoxGeometry(L * 0.995, 0.25, BW - 0.4), girders ? girderMat : ballastMat); bed.position.y = 0.02; bed.receiveShadow = true; g.add(bed);
    for (let x = -L / 2 + 0.35; x < L / 2; x += 0.7) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 2.3), sleeperMat); sl.position.set(x, 0.2, 0); g.add(sl); }
    for (const z of [-0.6, 0.6]) { const r = new THREE.Mesh(new THREE.BoxGeometry(L, 0.14, 0.1), railMat); r.position.set(0, 0.34, z); g.add(r); }
  };
  // piers (the one at pier_x is knocked out by the lahar)
  const PX = HS.pier_x ?? 0, piers = [];
  for (let x = -AX + PG / 2 + 1; x < AX - 1; x += PG) {
    const g = new THREE.Group(); g.position.set(x, 0, 0); scene.add(g);
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, DY - 0.9, BW + 0.6), concrete); p.position.y = (DY - 0.9) / 2 - 0.4; p.castShadow = p.receiveShadow = true; g.add(p);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.4, BW + 1.0), concrete); cap.position.y = DY - 1.45; g.add(cap);
    piers.push({ g, x, hit: Math.abs(x - PX) < 0.1 });
  }
  const pierXs = piers.map(p => p.x);
  // spans between piers (and to the abutments); the two touching the lost pier hinge down
  const spans = [], edges = [-AX, ...pierXs, AX];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], b = edges[i + 1], L = b - a, g = new THREE.Group(), inner = new THREE.Group(); scene.add(g); g.add(inner);
    const leftOfPier = Math.abs(b - PX) < 0.1, rightOfPier = Math.abs(a - PX) < 0.1;
    // pivot at the far end from the lost pier
    const pv = leftOfPier ? a : rightOfPier ? b : (a + b) / 2; g.position.set(pv, DY, 0); inner.position.x = (a + b) / 2 - pv;
    trackSeg(inner, L, true); spans.push({ g, drop: leftOfPier ? -1 : rightOfPier ? 1 : 0, L });
  }
  // abutments + approach embankments with track
  for (const sd of [-1, 1]) {
    const ab = new THREE.Mesh(new THREE.BoxGeometry(3, DY, BW + 2), concrete); ab.position.set(sd * (AX + 1.5), DY / 2 - 0.6, 0); ab.castShadow = true; scene.add(ab);
    const len = 90, emb = new THREE.Mesh(new THREE.BoxGeometry(len, DY + 0.6, BW + 3), new THREE.MeshStandardMaterial({ color: 0x3f4a2c, roughness: 1 })); emb.position.set(sd * (AX + len / 2), (DY + 0.6) / 2 - 0.6, 0); emb.receiveShadow = true; scene.add(emb);
    const tg = new THREE.Group(); tg.position.set(sd * (AX + len / 2), DY, 0); trackSeg(tg, len, false); scene.add(tg);
  }
  // ramp the train runs down once the span on its side has dropped (train comes from +x, moving toward -x)
  const E = Math.min(...edges.filter(x => x > PX)), theta = Math.asin(clamp((DY - 0.2) / (E - PX), 0, 0.9));
  // ---- the train: locomotive, tender, carriages (+ vans). car 0 = locomotive (front, facing -x)
  const nCars = HS.cars ?? 9, cars = [], V0 = HS.speed || 16, QSTOP = HS.stop ?? 59;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.5 });
  const redMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.car_color || '#6e2a22'), roughness: 0.7 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.8 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(0xffc77a), emissiveIntensity: TIME === 'night' ? 2.2 : 0.2 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(0xfff2cc), emissiveIntensity: 9 });
  let off = 0;
  const mk = (L, build) => { const g = new THREE.Group(); scene.add(g); build(g, L); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); cars.push({ g, L, off }); off += L + 0.35; };
  const wheels = (g, L, r = 0.32) => { for (const x of [-L / 2 + 0.9, -L / 2 + 1.6, L / 2 - 1.6, L / 2 - 0.9]) for (const z of [-0.62, 0.62]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.12, 12), wheelMat); w.rotation.x = Math.PI / 2; w.position.set(x, r + 0.34, z); g.add(w); } };
  mk(7.2, (g, L) => { // KA-style steam locomotive, front at -x
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, L * 0.62, 16), bodyMat); boiler.rotation.z = Math.PI / 2; boiler.position.set(-L * 0.12, 1.85, 0); g.add(boiler);
    const smk = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.7, 16), bodyMat); smk.rotation.z = Math.PI / 2; smk.position.set(-L / 2 + 0.55, 1.85, 0); g.add(smk);
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.7, 10), bodyMat); ch.position.set(-L / 2 + 0.75, 2.85, 0); g.add(ch);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), bodyMat); dome.position.set(-L * 0.1, 2.7, 0); g.add(dome);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.1, 2.1), bodyMat); cab.position.set(L / 2 - 1.0, 2.15, 0); g.add(cab);
    const cr = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 2.4), roofMat); cr.position.set(L / 2 - 1.0, 3.25, 0); g.add(cr);
    const cw = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 2.12), winMat); cw.position.set(L / 2 - 1.2, 2.55, 0); g.add(cw);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(L, 0.35, 1.9), bodyMat); fr.position.set(0, 0.95, 0); g.add(fr);
    const cow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 1.8), bodyMat); cow.position.set(-L / 2 - 0.1, 0.75, 0); cow.rotation.z = -0.5; g.add(cow);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), lampMat); lamp.position.set(-L / 2 + 0.15, 2.75, 0); g.add(lamp);
    wheels(g, L, 0.5);
  });
  mk(4.2, (g, L) => { const b = new THREE.Mesh(new THREE.BoxGeometry(L, 1.8, 2.1), bodyMat); b.position.y = 1.75; g.add(b); wheels(g, L); }); // oil tender
  for (let i = 2; i < nCars; i++) mk(8.4, (g, L) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(L, 1.75, 2.2), redMat); b.position.y = 1.8; g.add(b);
    const rf = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, L, 12, 1, false, -0.75, 1.5), roofMat); rf.rotation.z = Math.PI / 2; rf.rotation.y = 0; rf.position.y = 1.85; g.add(rf);
    if (i < nCars - 1) for (const z of [-1.11, 1.11]) { const w = new THREE.Mesh(new THREE.BoxGeometry(L * 0.82, 0.48, 0.02), winMat); w.position.set(0, 2.15, z); g.add(w); }
    wheels(g, L);
  });
  // path: d = distance travelled past the bridge edge E (negative = still on the far approach / bridge)
  const dropK = s => smooth(LAT + 0.35, LAT + 1.1, s);
  const pathAt = (d, s) => { const th = theta * dropK(s);
    if (d <= 0 || th < 0.02) return [E - d, DY + 0.07, 0];
    const L1 = E - PX; if (d <= L1) return [E - d * Math.cos(th), DY + 0.07 - d * Math.sin(th), 0];
    const e1 = [E - L1 * Math.cos(th), DY + 0.07 - L1 * Math.sin(th)], th2 = 0.95, u = d - L1; return [e1[0] - u * Math.cos(th2), e1[1] - u * Math.sin(th2), 0]; };
  // front travel q(s): brakes on at brake_at (the torch), stops at QSTOP past the edge
  const A = V0 * V0 / (2 * (QSTOP + (HS.brake_lead ?? 20))), SB = LAT + 1.55 - ((HS.brake_lead ?? 20) / V0);
  const qOf = s => { if (s < -10) return -(HS.static_q ?? 70) + Math.sin(IDLE_T * 0.15) * 1.5; // calm scenes: waiting far out on the approach
    if (s < SB) return -(HS.brake_lead ?? 20) - V0 * (SB - s); const t = Math.min(s - SB, V0 / A); return -(HS.brake_lead ?? 20) + V0 * t - 0.5 * A * t * t; };
  const smokeLocal = new THREE.Vector3(-7.2 / 2 + 0.75, 3.3, 0);
  // the volcano far upstream (silhouette with a snow cap) + pine plantations on the banks
  const volMat = new THREE.MeshStandardMaterial({ color: 0x2b2d33, roughness: 1, fog: false, flatShading: true, emissive: new THREE.Color(0x0d0f14), emissiveIntensity: 1 });
  const snowM = new THREE.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.9, fog: false, flatShading: true, emissive: new THREE.Color(0x2a3040), emissiveIntensity: 1 });
  const jag = (geo, k) => { const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), z = pa.getZ(i), r = Math.hypot(x, z); if (r < 1) continue; const f = 1 + k * (Math.sin(Math.atan2(z, x) * 7) * 0.5 + HR(i % 29, 201) - 0.5); pa.setX(i, x * f); pa.setZ(i, z * f); } geo.computeVertexNormals(); return geo; };
  const VZ = HS.volcano_z ?? -330, VX = HS.volcano_x ?? -60;
  const vol = new THREE.Mesh(jag(new THREE.CylinderGeometry(22, 170, 120, 28, 3), 0.12), volMat); vol.position.set(VX, 55, VZ); scene.add(vol);
  const cap = new THREE.Mesh(jag(new THREE.CylinderGeometry(22.5, 62, 44, 28, 1), 0.12), snowM); cap.position.set(VX, 93.5, VZ); scene.add(cap); const VS = HS.volcano_scale ?? 1; for (const m of [vol, cap]) { m.scale.setScalar(VS); m.position.y *= VS; }
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x1d2a1c, roughness: 1 });
  for (let i = 0; i < 160; i++) { const sd = rnd() < 0.5 ? -1 : 1, x = sd * (RIVER + 8 + rnd() * 50), z = (rnd() - 0.5) * 220; if (Math.abs(z) < BW + 6) continue; if (sd < 0 && z > 0 && z < 60 && Math.abs(x) < RIVER + 30) continue;
    const h = 3 + rnd() * 4, t = new THREE.Mesh(new THREE.ConeGeometry(0.9 + rnd() * 0.7, h, 7), treeMat); t.position.set(x, h / 2, z); t.castShadow = true; scene.add(t); }
  // the lahar surface (mud), confined to the river, front travelling +z, reaching the bridge (z = 0) at the effect time
  const LG = new THREE.PlaneGeometry(RIVER * 2 - 0.4, 280, 40, 220); LG.rotateX(-Math.PI / 2); LG.translate(0, 0, -100);
  const lbase = Float32Array.from(LG.attributes.position.array);
  const mud = new THREE.Mesh(LG, new THREE.MeshPhysicalMaterial({ color: 0x4a3c2c, roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.4, envMapIntensity: 0.6 })); mud.receiveShadow = true; scene.add(mud);
  const lh = (x, z, s) => { const zf = LV * (s - LAT), dd = z - zf; if (dd > 3) return -1;
    const edge = 1 - 0.55 * Math.pow(Math.abs(x) / RIVER, 4); let h = dd < 0 ? LH * (0.8 + 0.2 * Math.exp(dd / 8)) : LH * 1.25 * Math.exp(-((dd / 1.3) ** 2));
    return h * edge + 0.22 * Math.sin(x * 0.7 + s * 3.1 + z * 0.2) * Math.sin(z * 0.5 - s * 4) + 0.1 * Math.sin(x * 2.3 - z * 1.9 + s * 7); };
  Object.assign(hero, { R: 14, Hh: DY + 2, center: new THREE.Vector3(0, DY, 0), bridge: { TX: RIVER - 6, AX, DY, TH: 4, BW, RIVER, startSide: 1, rail: true, PX, E }, w: 2 * AX, d: BW, lahar: lh });
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  hero.update = (s) => {
    // mud
    mud.visible = s > LAT - 25; if (mud.visible) { const a = LG.attributes.position.array; for (let i = 0; i < a.length; i += 3) { const h = lh(lbase[i], lbase[i + 2], s); a[i + 1] = h > 0.05 ? h : -0.6; } LG.attributes.position.needsUpdate = true; LG.computeVertexNormals(); }
    // spray: the churning front + around the piers once the mud is through
    if (s > LAT - 6) { const zf = LV * (s - LAT); for (let i = 0; i < 300; i++) { const L = 1.1, age = (((s + HR(i, 171) * 10 * L) % L) + L) % L, u = age / L, x = (HR(i, 172) - 0.5) * RIVER * 1.9;
      if (zf < -150 || zf > 90) break; const g = 0.32 + 0.18 * HR(i, 175); SMOKE.add(x, LH * 1.1 + u * 3.2 * HR(i, 173), zf + u * 2.5 - 1, 1.4 + u * 3, g * 1.15, g, g * 0.8, 0.4 * (1 - u)); } }
    if (s > LAT) for (let i = 0; i < 140; i++) { const px = pierXs[i % pierXs.length], L = 0.9, age = (((s + HR(i, 181) * 10 * L) % L) + L) % L, u = age / L;
      if (Math.abs(px - PX) < 0.1 && s > LAT + 1.5) continue; const g = 0.36; SMOKE.add(px + (HR(i, 182) - 0.5) * 2.5, LH + u * 1.8, 1.8 + u * 3, 0.8 + u * 1.8, g * 1.1, g, g * 0.8, 0.35 * (1 - u) * smooth(LAT, LAT + 0.5, s)); }
    // pier knocked over downstream, spans hinge down
    for (const p of piers) if (p.hit) { const k = smooth(LAT + 0.1, LAT + 1.3, s); p.g.rotation.x = 1.35 * k; p.g.position.set(p.x, -2.5 * k, 3 * k); p.g.visible = k < 0.98; }
    const dk = dropK(s);
    for (const sp of spans) if (sp.drop) sp.g.rotation.z = sp.drop * theta * dk * (sp.drop > 0 ? 1 : 0.9);
    // train
    const q = qOf(s);
    for (const c of cars) {
      const df = q - c.off, dr = df - c.L, pf = pathAt(df, s), pr = pathAt(dr, s);
      _a.set(...pf); _b.set(...pr); c.g.position.copy(_a).add(_b).multiplyScalar(0.5);
      c.g.rotation.set(0, 0, Math.atan2(pr[1] - pf[1], pr[0] - pf[0]));
      const sunk = c.g.position.y < -1.2; c.g.visible = !sunk;
      // brown splash where a car meets the mud
      if (!sunk && Math.min(pf[1], pr[1]) < LH + 0.6 && s > LAT) for (let i = 0; i < 26; i++) { const L = 0.8, age = (((s + HR(i, 191 + c.off) * 10 * L) % L) + L) % L, u = age / L, ex = pf[1] < pr[1] ? pf[0] : pr[0];
        SMOKE.add(ex + (HR(i, 192) - 0.5) * 3, LH + u * 3, (HR(i, 193) - 0.5) * 3, 1 + u * 2, 0.5, 0.44, 0.36, 0.4 * (1 - u)); }
    }
    // locomotive smoke + steam
    if (cars[0].g.visible) for (let i = 0; i < 120; i++) { const L = 3, age = (((s + HR(i, 161) * 10 * L) % L) + L) % L, u = age / L; _a.copy(smokeLocal); cars[0].g.localToWorld(_a);
      const g = 0.16 + 0.1 * HR(i, 162); SMOKE.add(_a.x + u * 4, _a.y + u * 3.5, _a.z - u * 1.5, 0.6 + u * 2.6, g, g, g, 0.45 * (1 - u)); }
    // headlamp pool on the track
    headLight.position.copy(cars[0].g.position).add(new THREE.Vector3(-4.5, 2.4, 0)); headLight.visible = cars[0].g.visible;
  };
  const headLight = new THREE.PointLight(0xfff0c8, TIME === 'night' ? 35 : 10, 22, 1.6); scene.add(headLight);
  scene.fog.near *= 1.3; scene.fog.far *= 1.4;
  if (TIME === 'night') { const moon = new THREE.DirectionalLight(0xa8b8e0, 1.1); moon.position.set(-40, 60, 50); scene.add(moon); scene.add(new THREE.AmbientLight(0x8090b0, 0.35)); }
} else if (HS.type === 'bridge') {
  // eyebar-chain suspension bridge over a river (bridge runs along x, river flows along z, river banks at |x| = RIVER)
  // HS = { type: 'bridge', span, side, deck_y, tower_h, width, color, cars, start: 'right' | 'left' }
  const TX = (HS.span || 80) / 2, AX = TX + (HS.side || 34), DY = HS.deck_y || 12, TH = HS.tower_h || 30, BW = HS.width || 8;
  const CZ = BW / 2 + 0.5, RIVER = TX + 12, startSide = HS.start === 'left' ? -1 : 1;
  const silver = new THREE.MeshStandardMaterial({ color: new THREE.Color(HS.color || '#b8bdc2'), roughness: 0.42, metalness: 0.75 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.95 });
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x3a3b3d, roughness: 0.85 });
  const crackMat = new THREE.MeshStandardMaterial({ color: 0x401008, roughness: 0.4, metalness: 0.2, emissive: new THREE.Color(0xff5a1a), emissiveIntensity: 0 });
  // river + banks
  const river = new THREE.Mesh(new THREE.PlaneGeometry(RIVER * 2, 300), waterMat); river.rotation.x = -Math.PI / 2; river.position.y = 0.06; river.receiveShadow = true; scene.add(river);
  for (const sd of [-1, 1]) { const bank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 300), new THREE.MeshStandardMaterial({ color: 0x5b4c3a, roughness: 1 })); bank.position.set(sd * (RIVER + 0.6), 0.2, 0); bank.rotation.z = sd * 0.5; scene.add(bank); }
  const chainY = x => { const ax = Math.abs(x); if (ax <= TX) return DY + 2 + (TH - 2) * (ax / TX) ** 2; const u = (ax - TX) / (AX - TX); return lerp(DY + TH, DY + 0.8, u) - 3.2 * Math.sin(Math.PI * u); };
  // towers (pivot at the base so they can topple)
  const towers = [-1, 1].map(sd => {
    const g = new THREE.Group(); g.position.set(sd * TX, 0, 0); scene.add(g);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, BW + 4), concrete); pier.position.y = 0.6; pier.castShadow = true; g.add(pier);
    for (const z of [-CZ, CZ]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(1.1, DY + TH, 1.1), silver); leg.position.set(0, (DY + TH) / 2 + 1.5, z); leg.castShadow = true; g.add(leg); }
    for (const y of [DY - 1.2, DY + TH * 0.45, DY + TH - 0.4]) { const bm = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, CZ * 2), silver); bm.position.y = y + 1.5; bm.castShadow = true; g.add(bm); }
    for (const [y0, y1] of [[DY + 0.5, DY + TH * 0.45], [DY + TH * 0.45, DY + TH - 0.4]]) for (const s2 of [-1, 1]) {
      const L = Math.hypot(CZ * 2, y1 - y0), br = new THREE.Mesh(new THREE.BoxGeometry(0.35, L, 0.35), silver); br.position.set(0, (y0 + y1) / 2 + 1.5, 0); br.rotation.x = s2 * Math.atan2(CZ * 2, y1 - y0); g.add(br);
    }
    return { g, sd };
  });
  // deck segments with stiffening truss, cars ride on them
  const segL = 5, segs = [];
  const carCols = ['#8a1f1f', '#1f3f6b', '#d8d2c0', '#2c5a3a', '#6b5a2a', '#3b3b3e', '#b0702a', '#5a6b78'];
  let nCars = HS.cars ?? 30;
  for (let x0 = -AX; x0 < AX - 0.01; x0 += segL) {
    const xc = x0 + segL / 2, g = new THREE.Group(); g.position.set(xc, DY, 0); scene.add(g);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(segL * 0.995, 0.5, BW), roadMat); slab.castShadow = slab.receiveShadow = true; g.add(slab);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(segL * 0.5, 0.02, 0.15), new THREE.MeshStandardMaterial({ color: 0xd8c890 })); stripe.position.y = 0.26; g.add(stripe);
    for (const z of [-CZ, CZ]) {
      for (const y of [-0.6, 1.4]) { const ch = new THREE.Mesh(new THREE.BoxGeometry(segL, 0.3, 0.3), silver); ch.position.set(0, y, z); ch.castShadow = true; g.add(ch); }
      const dg = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(segL, 2), 0.18, 0.18), silver); dg.position.set(0, 0.4, z); dg.rotation.z = Math.atan2(2, segL) * (Math.round(xc / segL) % 2 ? 1 : -1); g.add(dg);
      const pst = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.22), silver); pst.position.set(-segL / 2, 0.4, z); g.add(pst);
      // hanger up to the chain (falls with the deck)
      const hy = chainY(xc) - DY; if (Math.abs(xc) < AX - 1 && hy > 1.6) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, hy - 1.4, 5), silver); hg.position.set(0, 1.4 + (hy - 1.4) / 2, z); g.add(hg); }
    }
    // traffic: two lanes, bumper to bumper at rush hour
    const cars = [];
    for (const lane of [-1, 1]) for (let k = 0; k < 2; k++) {
      if (nCars <= 0 || rnd() < 0.22) continue; nCars--;
      const car = new THREE.Group(); const cm = new THREE.MeshStandardMaterial({ color: new THREE.Color(carCols[(rnd() * carCols.length) | 0]), roughness: 0.4, metalness: 0.5 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 1.05), cm); body.position.y = 0.55; body.castShadow = true; car.add(body);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.42, 0.95), new THREE.MeshStandardMaterial({ color: 0x1c2228, roughness: 0.2, metalness: 0.6 })); cab.position.set(-0.1, 1.0, 0); car.add(cab);
      if (TIME !== 'day') { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.8), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(lane > 0 ? 0xfff0c8 : 0xff3020), emissiveIntensity: 4 })); hl.position.set(1.06, 0.6, 0); car.add(hl);
        const tl = hl.clone(); tl.material = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(lane > 0 ? 0xff3020 : 0xfff0c8), emissiveIntensity: 4 }); tl.position.x = -1.06; car.add(tl); }
      car.position.set(-segL / 2 + 1.25 + k * 2.5 + (rnd() - 0.5) * 0.3, 0.25, lane * BW * 0.24); car.rotation.y = lane > 0 ? 0 : Math.PI; g.add(car); cars.push(car);
    }
    const d = Math.abs(xc - startSide * TX);
    segs.push({ g, xc, delay: d / 36 + rnd() * 0.25, r1: rnd(), r2: rnd(), r3: rnd(), land: Math.abs(xc) > RIVER });
  }
  // eyebar chains: rows of flat bars pinned end to end (one bar on the start side hides "the crack")
  const links = [];
  for (const z of [-CZ, CZ]) for (let x = -AX; x < AX - 0.01; x += 4) {
    const x1 = Math.min(AX, x + 4), y0 = chainY(x), y1 = chainY(x1), L = Math.hypot(x1 - x, y1 - y0);
    const isCrack = z > 0 && Math.abs((x + x1) / 2 - startSide * (TX + 4)) < 1;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(L, 0.55, 0.28), silver); bar.castShadow = true;
    const g = new THREE.Group(); g.position.set((x + x1) / 2, (y0 + y1) / 2, z); g.rotation.z = Math.atan2(y1 - y0, x1 - x); g.add(bar);
    if (isCrack) { const mk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.04), crackMat); mk.position.set(L / 2 - 0.75, -0.04, 0.16); mk.rotation.z = 0.25; g.add(mk); }
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.4, 10), silver); pin.rotation.x = Math.PI / 2; pin.position.x = L / 2; g.add(pin);
    scene.add(g); links.push({ g, x: g.position.x, y: g.position.y, rz: g.rotation.z, delay: Math.abs(g.position.x - startSide * TX) / 40 + rnd() * 0.15, r1: rnd(), crack: isCrack });
  }
  // anchorages + approach ramps on the banks
  for (const sd of [-1, 1]) {
    const an = new THREE.Mesh(new THREE.BoxGeometry(5, DY + 1, BW + 3), concrete); an.position.set(sd * (AX + 2.5), (DY + 1) / 2, 0); an.castShadow = an.receiveShadow = true; scene.add(an);
    const rl = 34, ramp = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(rl, DY), 0.6, BW), roadMat); ramp.position.set(sd * (AX + 5 + rl / 2), DY / 2, 0); ramp.rotation.z = -sd * Math.atan2(DY, rl); ramp.castShadow = true; scene.add(ramp);
  }
  // shoreline towns are placed by the town layout below; fog pulled back so the far bank reads
  scene.fog.near *= 1.6; scene.fog.far *= 1.7;
  Object.assign(hero, { R: 14, Hh: DY + TH * 0.5, center: new THREE.Vector3(0, DY, 0), bridge: { TX, AX, DY, TH, BW, RIVER, startSide }, w: 2 * AX, d: BW });
  const colFx = has('collapse');
  hero.update = (s) => {
    crackMat.emissiveIntensity = s < -10 ? 5 + 3 * Math.sin(IDLE_T * 6) : 0;
    const cs = colFx ? s - colFx.at : -1;
    for (const p of segs) {
      const t = cs - p.delay;
      if (t <= 0) { p.g.position.set(p.xc, DY, 0); p.g.rotation.set(0, 0, 0); continue; }
      const fall = 4.9 * 1.4 * t * t, rest = p.land ? 0.5 : -0.2 - p.r2 * 0.5;
      const y = Math.max(rest, DY - fall); const k = Math.min(1, t * 1.1);
      p.g.position.set(p.xc - startSide * k * 1.2 * p.r3, y - (y <= rest && !p.land ? Math.min(1.5, (t - Math.sqrt(DY / 6.86)) * 0.3) : 0), (p.r1 - 0.5) * 2 * k);
      p.g.rotation.set((p.r1 - 0.5) * 0.9 * k, 0, (p.r2 - 0.5) * 0.7 * k);
      // splash when it hits the water
      const th = Math.sqrt((DY - rest) / 6.86), st = t - th;
      if (!p.land && st > 0 && st < 3) for (let i = 0; i < 26; i++) { const u = clamp(st / 3), a = HR(i, p.xc) * 6.283, rr = 1.5 + st * 3 * HR(i, p.xc + 1);
        SMOKE.add(p.xc + Math.cos(a) * rr, 0.6 + st * 5 * HR(i, p.xc + 2) * (1 - u * 0.5), Math.sin(a) * rr * 1.4, 2 + st * 2.4, 0.82, 0.86, 0.9, 0.45 * (1 - u)); }
    }
    for (const l of links) {
      const t = cs - l.delay; if (t <= 0) { l.g.position.set(l.x, l.y, l.g.position.z); l.g.rotation.set(0, 0, l.rz); l.g.visible = true; continue; }
      const y = l.y - 4.9 * 1.4 * t * t; l.g.position.y = Math.max(-1.5, y); l.g.rotation.set(l.r1 * t * 0.6, 0, l.rz + (l.r1 - 0.5) * t * 1.5); l.g.visible = y > -1.4;
    }
    for (const tw of towers) {
      const t = cs - (tw.sd === startSide ? 0.15 : 0.9); const a = t > 0 ? Math.min(1.45, 0.25 * t * t * 3.2) : 0;
      tw.g.rotation.z = tw.sd * a; tw.g.position.y = -Math.min(1, Math.max(0, t - 1.2)) * 2;
    }
  };
} else {
  // building made of blocks (so it can collapse)
  const w = HS.w || 14, d = HS.d || 10, ht = HS.h || 6;
  const nx = Math.max(2, Math.round(w / 3.5)), ny = Math.max(1, Math.round(ht / 3)), nz = Math.max(2, Math.round(d / 3.5));
  const bw = w / nx, bh = ht / ny, bd = d / nz;
  const bt = brickTex(HS.color || '#6b3a2f', HS.window_color || '#1d2226');
  const map = bt.map.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(Math.max(0.5, bw / 6), Math.max(0.5, bh / 6.4)); map.needsUpdate = true;
  const emi = bt.emi.clone(); emi.wrapS = emi.wrapT = THREE.RepeatWrapping; emi.repeat.copy(map.repeat); emi.needsUpdate = true;
  const nrm = bt.normal.clone(); nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping; nrm.repeat.copy(map.repeat); nrm.needsUpdate = true;
  const rgh = bt.rough.clone(); rgh.wrapS = rgh.wrapT = THREE.RepeatWrapping; rgh.repeat.copy(map.repeat); rgh.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map, normalMap: nrm, roughnessMap: rgh, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 1, emissiveMap: emi, emissive: new THREE.Color(0xffb766), emissiveIntensity: TIME === 'night' ? 0.55 : 0 });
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
  if (CYC) addTinRoof(0, 0, w, d, ht, 0);
  // cyclone: after the roof goes, some top-row wall blocks are torn off and carried downwind (+x)
  const cycWall = CYC ? blocks.filter(b => b.iy === ny - 1 && ny > 1 && b.r3 < (CYC.walls ?? 0.55)) : [];
  let sign = null, awning = null;
  if (HS.sign) {
    const sw = Math.min(w * 0.75, 2 + HS.sign.length * 0.55), sh = 1.3;
    sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshStandardMaterial({ map: signTexture(HS.sign, sw, sh), emissive: 0xffffff, emissiveMap: signTexture(HS.sign, sw, sh), emissiveIntensity: TIME === 'night' ? 0.9 : 0.15 }));
    sign.position.set(0, Math.min(ht - 0.9, 3.6), d / 2 + 0.6); scene.add(sign);
    awning = new THREE.Mesh(new THREE.BoxGeometry(sw * 0.9, 0.25, 1.4), new THREE.MeshStandardMaterial({ color: 0x3a1d16, roughness: 0.7 }));
    awning.position.set(0, sign.position.y - 1.0, d / 2 + 0.7); awning.castShadow = true; scene.add(awning);
  }
  // hero.mine (added 2027-01-07): 1890s coal mine. The building is the wooden shaft house; a tall timber headframe
  // (four raked legs, cross braces, back-brace legs, sheave wheels, hoist ropes) rises out of its roof over the shaft,
  // with a black coal tipple heap beside it. Pair with an `explosion` + `dust: true` (the blast comes up the shaft).
  if (HS.mine) {
    const timber = new THREE.MeshStandardMaterial({ color: HS.frame_color || 0x4a3626, roughness: 0.95 });
    const fh = HS.frame_h || ht + 11, top = 1.0, base = 2.4;
    const beam = (a, b, t) => { const v = new THREE.Vector3().subVectors(b, a), L = v.length(); const m = new THREE.Mesh(new THREE.BoxGeometry(t, L, t), timber);
      m.position.copy(a).addScaledVector(v, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); m.castShadow = true; scene.add(m); return m; };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sz] of corners) beam(V(sx * base, ht - 0.3, sz * base), V(sx * top, fh, sz * top), 0.42);
    for (let k = 0; k <= 4; k++) { const y = ht + 0.8 + (fh - ht - 0.8) * k / 4, r = lerp(base, top, (y - ht + 0.3) / (fh - ht + 0.3));
      for (let i = 0; i < 4; i++) { const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4]; beam(V(ax * r, y, az * r), V(bx * r, y, bz * r), 0.26); }
      if (k < 4) { const y2 = ht + 0.8 + (fh - ht - 0.8) * (k + 1) / 4, r2 = lerp(base, top, (y2 - ht + 0.3) / (fh - ht + 0.3));
        beam(V(-r, y, r + 0.02), V(r2, y2, r2 + 0.02), 0.18); beam(V(r, y, -r - 0.02), V(-r2, y2, -r2 - 0.02), 0.18); } }
    // back-brace legs down to the ground behind the shaft house (toward the hoist engine)
    for (const sx of [-1, 1]) beam(V(sx * top, fh - 0.4, -top), V(sx * 2.2, 0, -d / 2 - 7), 0.4);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(top * 2 + 1.2, 0.5, top * 2 + 1.2), timber); cap.position.set(0, fh + 0.2, 0); cap.castShadow = true; scene.add(cap);
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.5, metalness: 0.6 });
    for (const sx of [-0.55, 0.55]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.16, 8, 32), iron); wh.position.set(sx, fh + 1.6, 0); wh.rotation.y = Math.PI / 2; scene.add(wh);
      for (let j = 0; j < 3; j++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.3, 0.09), iron); sp.position.copy(wh.position); sp.rotation.set(j * Math.PI / 3, Math.PI / 2, 0); scene.add(sp); }
      beam(V(sx, fh + 1.6, 1.7), V(sx, ht - 0.2, 1.7), 0.06); beam(V(sx, fh + 3.2, -0.2), V(sx * 3, 1.2, -d / 2 - 12), 0.06); }
    // coal tipple heap beside the shaft house
    const coal = new THREE.Mesh(new THREE.ConeGeometry(HS.heap_r || 5.5, HS.heap_h || 4.2, 9), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.75, flatShading: true }));
    coal.position.set(w / 2 + (HS.heap_r || 5.5) + 1.5, (HS.heap_h || 4.2) / 2 - 0.1, -d / 2 + 1); coal.castShadow = coal.receiveShadow = true; scene.add(coal);
    hero.shaftTop = V(0, ht + 0.5, 0); hero.frameTop = fh;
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
    if (CYC) {
      const cs = s - CYC.at;
      for (const b of cycWall) {
        const t = cs - 2.2 - b.r1 * 3.5;
        if (t <= 0) { b.m.position.set(b.x, b.y, b.z); b.m.rotation.set(0, 0, 0); b.m.visible = true; continue; }
        const k = Math.min(t, 0.4) / 0.4; const tt = Math.max(0, t - 0.4);
        b.m.position.set(b.x + 0.4 * k + 14 * tt * tt + 6 * tt, b.y + 0.6 * k + 3 * tt * (0.5 + b.r2) - 1.2 * tt * tt * b.r3, b.z + (b.r2 - 0.5) * 6 * tt);
        b.m.rotation.set(tt * 4 * b.r2, tt * 2 * b.r3, -0.5 * k - tt * 5 * b.r1); b.m.visible = b.m.position.x < 140;
      }
      { const t = Math.max(0, cs - 1.8); trim.position.set(10 * t * t + 3 * t, ht + 0.2 + 4 * t, 0); trim.rotation.set(t * 0.8, 0, -t * 1.5); trim.visible = trim.position.x < 140; }
    }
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
const SETTING = spec.world?.setting || 'town'; // town | mountain (no streets: snowy peaks + a few wooden huts)
if (SETTING === 'mountain') {
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d8088, roughness: 0.95, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe9eef3, roughness: 0.8, flatShading: true });
  const peak = (x, z, r, h) => {
    const rock = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7, 1), rockMat); rock.position.set(x, h / 2 - 0.5, z); rock.rotation.y = rnd() * 6; rock.castShadow = rock.receiveShadow = true; scene.add(rock);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.56, h * 0.56, 7, 1), snowMat); cap.position.set(x, h - h * 0.28 - 0.45, z); cap.rotation.y = rock.rotation.y; cap.receiveShadow = true; scene.add(cap);
  };
  // the big slope the avalanche comes down from (avalanche front travels +x)
  peak(-hero.R - 46, -10, 34, 58); peak(-hero.R - 30, -42, 26, 44);
  for (let i = 0; i < 16; i++) { const a = Math.PI * (0.15 + rnd() * 0.85) + Math.PI, r = 85 + rnd() * 40; peak(Math.cos(a) * r, Math.sin(a) * r, 18 + rnd() * 16, 28 + rnd() * 34); }
  for (let i = 0; i < 6; i++) { const a = rnd() * Math.PI * 2, r = 95 + rnd() * 25; if (Math.sin(a) > 0.5) continue; peak(Math.cos(a) * r, Math.sin(a) * r, 16 + rnd() * 12, 24 + rnd() * 20); }
  const hutTex = [0, 1].map(v => facadeTex('wood', '#5c4a38', '#1d2226', 40 + v));
  const hut = (x, z, w, d, h) => {
    const tt = hutTex[(rnd() * 2) | 0]; const rx = Math.max(1, Math.round(Math.max(w, d) / 6 * 2) / 2), ry = Math.max(0.5, Math.round(h / 6.4 * 2) / 2);
    const m = new THREE.MeshStandardMaterial({ map: repTex(tt.map, rx, ry), normalMap: repTex(tt.normal, rx, ry), roughness: 1 });
    if (TIME === 'night' || TIME === 'dusk') { m.emissiveMap = repTex(tt.emi, rx, ry); m.emissive = new THREE.Color(0xffc077); m.emissiveIntensity = 0.9; }
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, h / 2, z); b.castShadow = b.receiveShadow = true; scene.add(b);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5), snowMat); roof.position.set(x, h + 0.17, z); roof.castShadow = true; scene.add(roof);
  };
  for (let i = 0; i < 7; i++) { const x = 9 + rnd() * 16, z = -6 + rnd() * 22; if (Math.abs(x) < hero.R + 4) continue; hut(x, z, 3 + rnd() * 2.5, 2.5 + rnd() * 2, 2 + rnd() * 1.2); }
} else if (HS.type === 'bridge') {
  // two riverside towns on the banks, nothing in the river or on the approach roads
  const BR = hero.bridge;
  if (BR.girders) for (let i = 0; i < 70; i++) { // girders: the town on the north shore behind the watchers (none in front of the cameras)
    const x = -BR.NS - 16 - rnd() * 70, z = -80 + rnd() * 110; if (Math.abs(z) < BR.BW + 4 || (z > -4 && x > -BR.NS - 45)) continue;
    addBuilding(x, z, 3 + rnd() * 5, 3 + rnd() * 5, 3 + rnd() * 7);
  }
  if (BR.road) { // road bridge: Hobart on the west shore, houses along the east shore, none on the headland in front of the cameras
    for (let i = 0; i < 90; i++) { const x = -BR.AX - 8 - rnd() * 70, z = -120 + rnd() * 190; if (Math.abs(z) < BR.BW + 4) continue; addBuilding(x, z, 3 + rnd() * 5, 3 + rnd() * 5, 3 + rnd() * 9); }
    for (let i = 0; i < 40; i++) { const x = BR.AX + 8 + rnd() * 50, z = -110 + rnd() * 105; if (Math.abs(z) < BR.BW + 4) continue; addBuilding(x, z, 3 + rnd() * 4, 3 + rnd() * 4, 2.5 + rnd() * 4); }
  }
  if (!BR.rail && !BR.road) for (let i = 0; i < 130; i++) {
    const sd = rnd() < 0.5 ? -1 : 1, x = sd * (BR.RIVER + 6 + rnd() * 60), z = (rnd() - 0.5) * 200;
    if (Math.abs(z) < BR.BW + 3 || (sd === -1 && z > 0 && z < 70 && Math.abs(x) < BR.RIVER + 30)) continue;
    addBuilding(x, z, 3 + rnd() * 5, 3 + rnd() * 5, 3 + rnd() * 6);
  }
} else if (WATER_MODE === 'all') {
  if (!spec.world?.open_sea) for (let x = -110; x < 110;) { const w = 3 + rnd() * 5; addBuilding(x + w / 2, -72 - rnd() * 8, w, 4 + rnd() * 3, 3 + rnd() * 9); x += w + rnd() * 2; }
} else {
  for (const side of [-1, 1]) { let z = AV + 10; while (z < 75) { const dd = 3 + rnd() * 3; addBuilding(side * 6.8, z + dd / 2, 6, dd - 0.05, 3 + rnd() * 3.2); z += dd; } }
  for (let i = 0; i < 75; i++) {
    const a = rnd() * Math.PI * 2, r = AV + 6 + rnd() * 38; const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > AV - 2 && Math.abs(x) < 13) continue; if (WATER_MODE === 'back' && z < -16) continue;
    addBuilding(x, z, 3 + rnd() * 4, 3 + rnd() * 4, 2.5 + rnd() * 4.5);
  }
}


// ---------- street detail: sidewalks, curbs, street lamps with light pools ----------
const lampOn = TIME !== 'day';
const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(ERA_OLD ? 0xffb35c : 0xffd9a0), emissiveIntensity: lampOn ? 6 : 0.2, roughness: 0.4 });
const poleMat = new THREE.MeshStandardMaterial({ color: ERA_OLD ? 0x1f2a24 : 0x3b3d40, roughness: 0.5, metalness: 0.6 });
const pavMat = new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#7d7871'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.08})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); } g.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < w; k += 64) { g.fillRect(k, 0, 2, h); g.fillRect(0, k, w, 2); } }), roughness: WET ? 0.5 : 0.9 });
const poolTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,190,120,0.9)'); gr.addColorStop(0.5, 'rgba(255,170,90,0.25)'); gr.addColorStop(1, 'rgba(255,160,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: TIME === 'night' ? 0.55 : 0.3 });
const lamps = [];
const R0LAMP = () => Math.max(AV + 12, (HS.type === 'ship' ? hero.R * 0.62 : hero.R) * 2.9 + 12);
function addLamp(x, z) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.8, 8), poleMat); pole.position.set(x, 1.9, z); pole.castShadow = true; scene.add(pole);
  const head = ERA_OLD ? new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.45, 0.32), lampHeadMat) : new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), lampHeadMat);
  head.position.set(x, 3.95, z); scene.add(head);
  if (ERA_OLD) { const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.25, 4), poleMat); cap.position.set(x, 4.3, z); cap.rotation.y = Math.PI / 4; scene.add(cap); }
  if (lampOn) { const pool = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), poolMat); pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.03, z); scene.add(pool); }
  lamps.push(new THREE.Vector3(x, 3.9, z));
}
if (WATER_MODE !== 'all' && SETTING !== 'mountain' && HS.type !== 'bridge') {
  const frontZ = (hero.d || hero.R * 2) / 2;
  for (const sd of [-1, 1]) {
    const len = 75 - (AV + 10); const sw = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, len), pavMat); sw.position.set(sd * 2.95, 0.08, AV + 10 + len / 2); sw.receiveShadow = true; scene.add(sw);
    for (let z = R0LAMP(); z < 75; z += 9) addLamp(sd * 2.35, z);
  }
  // plaza sidewalk in front of the hero
  if (HS.type !== 'ship') {
    const pw = (hero.w || hero.R * 2) + 4; const pl = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.14, 2.4), pavMat); pl.position.set(0, 0.07, frontZ + 1.2); pl.receiveShadow = true; scene.add(pl);
    for (const sd of [-1, 1]) addLamp(sd * (pw / 2 + 2.5), frontZ + 1.6);
  }
}
const lampLights = lampOn ? [0, 1].map(() => { const l = new THREE.PointLight(ERA_OLD ? 0xffb066 : 0xffd2a0, TIME === 'night' ? 25 : 10, 16, 1.8); scene.add(l); return l; }) : [];
lamps.sort((a, b) => a.length() - b.length()); lampLights.forEach((l, i) => lamps[i] && l.position.copy(lamps[i]));

// ---------- sky: real atmosphere for day/dusk, stars + moon at night ----------
if (false) {
} else if (TIME === 'night') {
  const n = 900, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const th = rnd() * Math.PI * 2, ph = rnd() * 1.2; pos[i * 3] = Math.cos(th) * Math.sin(ph) * 300; pos[i * 3 + 1] = Math.cos(ph) * 300 * 0.6 + 40; pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * 300; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  const moon = new THREE.Mesh(new THREE.CircleGeometry(4, 32), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false })); moon.position.set(-90, 120, -220); moon.lookAt(0, 0, 0); scene.add(moon);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(16, 32), new THREE.MeshBasicMaterial({ map: canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(180,195,255,0.35)'); gr.addColorStop(1, 'rgba(180,195,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }), transparent: true, fog: false, depthWrite: false }));
  glow.position.copy(moon.position).multiplyScalar(1.01); glow.lookAt(0, 0, 0); scene.add(glow);
}

// ---------- flood surface ----------
const floodFx = has('flood');
let flood = null;
if (floodFx) {
  const MW = 80, MD = 80, SX = 160, SZ = 160;
  const geo = new THREE.PlaneGeometry(MW, MD, SX, SZ); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, 10);
  const base = Float32Array.from(geo.attributes.position.array);
  const color = { water: 0x2d4650, mud: 0x4a3a28, molasses: 0x2c1205, lava: 0x3a0d02, snow: 0xb9c5d3, diesel: 0x5c4a1a }[floodFx.liquid || 'water']; // diesel (added 2027-01-02): amber-brown fuel oil
  const SNOWY = floodFx.liquid === 'snow';
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: SNOWY ? 0.85 : floodFx.liquid === 'molasses' ? 0.38 : floodFx.liquid === 'diesel' ? 0.08 : 0.15, clearcoat: SNOWY ? 0 : floodFx.liquid === 'diesel' ? 0.9 : 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.5, emissive: floodFx.liquid === 'lava' ? 0xff4a10 : 0, emissiveIntensity: floodFx.liquid === 'lava' ? 0.6 : 0 });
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


// ---------- ram (added 2026-12-17): a second ship that rams the hero ship at effect time ----------
// effect { type: 'ram', at, l, b, funnels, color, funnel_color, angle (deg, travel heading from +x; default -55 = comes from behind the hero, toward the camera's right), speed, hit_x (fraction of hero length) }
const ramFx = has('ram');
let rammer = null;
if (ramFx && HS.type === 'ship') {
  const L = ramFx.l || 22, B = ramFx.b || 2.6, FB = 2.0, g = new THREE.Group(); scene.add(g);
  const hMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(ramFx.color || '#5b636b'), roughness: 0.55, metalness: 0.3 });
  const hg = new THREE.BoxGeometry(L, FB + 1.5, B, 24, 2, 2); const hp = hg.attributes.position;
  for (let i = 0; i < hp.count; i++) { const x = hp.getX(i); const k = x > L / 2 - 6 ? 1 - (x - (L / 2 - 6)) / 6 * 0.97 : 1; hp.setZ(i, hp.getZ(i) * k); }
  hg.computeVertexNormals(); const hull = new THREE.Mesh(hg, hMat); hull.position.y = (FB + 1.5) / 2 - 1.5; hull.castShadow = true; g.add(hull);
  const sup = new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 1.6, B * 0.7), new THREE.MeshStandardMaterial({ color: 0x8c949b, roughness: 0.7 })); sup.position.set(L * 0.22, FB + 0.8, 0); sup.castShadow = true; g.add(sup);
  const nf = ramFx.funnels ?? 4, fMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(ramFx.funnel_color || '#4a5056'), roughness: 0.6 });
  for (let f = 0; f < nf; f++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 2.6, 16), fMat); c.position.set(L * 0.08 - f * L * 0.1, FB + 1.3, 0); c.castShadow = true; g.add(c); }
  for (const x of [L * 0.3, -L * 0.3]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6), steelMat); m.position.set(x, FB + 3, 0); g.add(m); }
  const ang = (ramFx.angle ?? -55) * Math.PI / 180, dir = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang)); // travel direction
  const HB = HS.b || 2.8, hit = new THREE.Vector3((ramFx.hit_x ?? 0.12) * (HS.l || 24), 0, dir.z > 0 ? -HB / 2 : HB / 2);
  g.rotation.y = Math.atan2(-dir.z, dir.x);
  const v = ramFx.speed || 5;
  rammer = { g, L, B, FB, hit, update(s) {
    const se = s - ramFx.at; // before: steaming in; after: bow pushes ~1.6 in and stops
    const d = se < 0 ? v * se : 1.6 * (1 - Math.exp(-se * 3));
    g.position.copy(hit).addScaledVector(dir, d - L / 2 + 0.3); g.position.y = 0.05 * Math.sin(s * 1.3);
    g.visible = se > -30;
  } };
}

// effect { type: 'escort', x, z, l, b, funnels, color } (added 2026-12-18): a second warship keeping station near the hero
// (no collision). With crowd.where 'rammer' its crew stands on its deck and watches the hero (e.g. a fleet in a typhoon).
const escFx = has('escort');
if (!rammer && escFx && HS.type === 'ship') {
  const L = escFx.l || 20, B = escFx.b || 2.6, FB = 2.0, g = new THREE.Group(); scene.add(g);
  const hMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(escFx.color || '#5b636b'), roughness: 0.55, metalness: 0.3 });
  const hg = new THREE.BoxGeometry(L, FB + 1.5, B, 24, 2, 2); const hp = hg.attributes.position;
  for (let i = 0; i < hp.count; i++) { const x = hp.getX(i); const k = x > L / 2 - 6 ? 1 - (x - (L / 2 - 6)) / 6 * 0.97 : 1; hp.setZ(i, hp.getZ(i) * k); }
  hg.computeVertexNormals(); const hull = new THREE.Mesh(hg, hMat); hull.position.y = (FB + 1.5) / 2 - 1.5; hull.castShadow = true; g.add(hull);
  const sup = new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 1.6, B * 0.7), new THREE.MeshStandardMaterial({ color: 0x8c949b, roughness: 0.7 })); sup.position.set(L * 0.22, FB + 0.8, 0); sup.castShadow = true; g.add(sup);
  const nf = escFx.funnels ?? 2, fMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(escFx.funnel_color || '#4a5056'), roughness: 0.6 });
  for (let f = 0; f < nf; f++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 2.6, 16), fMat); c.position.set(L * 0.05 - f * L * 0.12, FB + 1.3, 0); c.castShadow = true; g.add(c); }
  for (const x of [L * 0.3, -L * 0.3]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 6), steelMat); m.position.set(x, FB + 3, 0); g.add(m); }
  if (escFx.paddles) { // escort.paddles (added 2026-12-31): 1860s sidewheel steamer, a big paddle box on each side amidships
    const pbM = new THREE.MeshStandardMaterial({ color: new THREE.Color(escFx.paddle_color || '#3a3630'), roughness: 0.8 });
    for (const sd of [-1, 1]) { const pg = new THREE.CylinderGeometry(1.7, 1.7, 0.7, 24, 1, false, 0, Math.PI); pg.rotateX(Math.PI / 2); pg.rotateZ(Math.PI / 2); const pb = new THREE.Mesh(pg, pbM); pb.position.set(-L * 0.02, FB - 0.1, sd * (B / 2 + 0.35)); pb.castShadow = true; g.add(pb); }
  }
  const ex = escFx.x ?? -16, ez = escFx.z ?? 16; g.rotation.order = 'YXZ'; g.rotation.y = (escFx.heading || 0) * Math.PI / 180;
  rammer = { g, L, B, FB, escort: true, update(s) {
    g.position.set(ex, ROUGH ? seaH(ex, ez, s) * 0.8 : 0.05 * Math.sin(s * 1.3), ez);
    g.rotation.x = ROUGH ? 0.18 * Math.sin(s * 1.1 + 2) : 0; g.rotation.z = ROUGH ? 0.05 * Math.sin(s * 0.8 + 1.5) : 0;
  } };
}

// ---------- crowd: stylized faceless clay figures (no faces, no blood, no injuries) ----------
// spec.crowd = { count, mode: flee | watch | sick | gather, react_at (story s), era: old | modern, where: street | deck | around }
let IDLE_T = 0; // global clock for idle motion (set every frame)
const CR = spec.crowd || null;
const crowd = { update: () => { }, people: [] };
if (CR && (CR.count ?? 30) > 0) {
  const N0 = Math.min(70, CR.count ?? 30), MODE = CR.mode || 'flee';
  const N = ['deck', 'rammer'].includes(CR.where || (HS.type === 'ship' ? 'deck' : 'street')) ? Math.min(N0, 14) : N0;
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
  const onRam = CR.where === 'rammer' && !!rammer; // figures on the ramming ship's deck (e.g. its crew watching)
  const onDeck = !onRam && (CR.where || (HS.type === 'ship' ? 'deck' : 'street')) === 'deck' && hero.group;
  const front = (hero.d || hero.R * 2) / 2;
  const cx0 = hero.center.x || 0, cz0 = hero.center.z || 0;
  for (let i = 0; i < N; i++) {
    const g = new THREE.Group(); const cloth = clothMats[(rnd() * clothMats.length) | 0], legsMat = rnd() < 0.5 ? darkMat : clothMats[(rnd() * clothMats.length) | 0];
    const dress = ERA === 'old' && rnd() < 0.35 && CR.dress !== false; // crowd.dress:false for soldiers/workers
    const hip = new THREE.Group(); hip.position.y = 0.98; g.add(hip);
    const torso = new THREE.Mesh(gTorso, cloth); torso.position.y = 0.42; hip.add(torso);
    const head = new THREE.Mesh(gHead, clay); head.position.y = 0.95; hip.add(head);
    if (ERA === 'old' && rnd() < 0.55 && CR.hats !== false) { const hat = new THREE.Mesh(gHat, darkMat); hat.position.y = 1.08; hip.add(hat); const br = new THREE.Mesh(gBrim, darkMat); br.position.y = 1.02; hip.add(br); }
    const legs = [-1, 1].map(sd => { const l = new THREE.Mesh(gLimb, legsMat); l.position.set(sd * 0.1, 0.02, 0); hip.add(l); return l; });
    if (dress) { const sk = new THREE.Mesh(gSkirt, cloth); sk.position.y = -0.25; hip.add(sk); }
    const arms = [-1, 1].map(sd => { const a = new THREE.Mesh(gArm, cloth); a.position.set(sd * 0.27, 0.66, 0); hip.add(a); return a; });
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    let x, z, y = 0;
    if (onRam) { x = lerp(-0.4, 0.15, rnd()) * rammer.L; z = (rnd() - 0.5) * rammer.B * 0.55; y = rammer.FB; rammer.g.add(g); }
    else if (onDeck) { const Ls = HS.l || 24, Bs = HS.b || 4.2; x = (rnd() < 0.55 ? lerp(0.3, 0.43, rnd()) : -lerp(0.37, 0.47, rnd())) * Ls; z = (rnd() - 0.5) * Bs * 0.6; y = (HS.freeboard || 2.6); hero.group.add(g); }
    else {
      if (hero.shore && CR.where === 'shore') { const SH = hero.shore; x = SH.x - 0.9 - rnd() * 3; z = SH.z + 1.5 + rnd() * 4.5; y = SH.top; } // hero.shore: watchers on the rocky headland by the wreck
      else if (hero.airboat && CR.where === 'airboat') { const AB = hero.airboat, a = AB.g.rotation.y, lx = lerp(-0.3, 1.3, N > 1 ? i / (N - 1) : 0.5), lz = (HR(i, 7) - 0.5) * 0.9; x = AB.x + lx * Math.cos(a) + lz * Math.sin(a); z = AB.z - lx * Math.sin(a) + lz * Math.cos(a); y = 0.3; } // airboat (hero.type plane): figures stand on the boat
      else if (hero.bridge?.road) { const [hx, hz, lt] = hero.bridge.headland; const cw = spec.crowd?.at || [40, 34]; x = Math.max(hx + 1.5, cw[0] + (rnd() - 0.5) * 6); z = Math.max(hz + 1.5, cw[1] + (rnd() - 0.5) * 7); y = lt; } // road bridge: watchers on the park headland downstream
      else if (hero.bridge?.girders) { const d = 13 + rnd() * 8; x = -hero.bridge.NS - 16 + 0.87 * d + (rnd() - 0.5) * 3; z = 36 - 0.49 * d + (rnd() - 0.5) * 6; x = Math.min(x, -hero.bridge.NS - 1.5); } // girders: watchers on the north shore, in front of the hook/impact cameras
      else if (hero.bridge?.rail) { const d = 16 + rnd() * 9; x = -hero.bridge.RIVER - 26 + 0.87 * d + (rnd() - 0.5) * 2; z = 31 - 0.49 * d + (rnd() - 0.5) * 5; x = Math.min(x, -hero.bridge.RIVER - 1.5); } // rail bridge: a few people on the near bank by the line
      else if (hero.bridge) { x = -(hero.bridge.RIVER + 4.5 + rnd() * 14); z = 6 + rnd() * 24; } // watchers on the near river bank
      // crowd.gap (added 2026-12-22, default 0): extra distance between the hero and the crowd, e.g. so a collapsing building's debris never lands among figures
      else if (rnd() < 0.72) { x = (rnd() - 0.5) * Math.min(2 * hero.R + 4, 11); z = front + 2.5 + (CR.gap || 0) + rnd() * 14; }
      else { const a = rnd() * Math.PI * 2; const r = hero.R + 2.5 + (CR.gap || 0) + rnd() * 4; x = Math.cos(a) * r; z = Math.sin(a) * r; }
      scene.add(g);
    }
    const sc = 0.92 + rnd() * 0.16; g.scale.setScalar(sc);
    // escapers: come out of the building's front during the disaster (fire/collapse buildings, flee mode only)
    const escaper = !onDeck && MODE === 'flee' && HS.type !== 'ship' && HS.type !== 'tank' && rnd() < 0.42;
    let emerge = 0; if (escaper) { x = (rnd() - 0.5) * (hero.w || hero.R * 2) * 0.55; z = front + 0.4; emerge = reactAt + 0.2 + rnd() * 9; }
    const side = escaper ? (rnd() < 0.5 ? -1 : 1) : (Math.sign(x - cx0) || (rnd() < 0.5 ? -1 : 1));
    const fx = side * (escaper ? 0.55 + rnd() * 0.4 : 0.9), fz = escaper ? 0.8 + rnd() * 0.3 : 0.25 + rnd() * 0.35; const fl = Math.hypot(fx, fz);
    crowd.people.push({ g, hip, torso, legs, arms, x, y, z, walker: !onRam && CR.where !== 'airboat' && CR.where !== 'shore' && rnd() < 0.45, wdir: rnd() * Math.PI * 2, ph: rnd() * 6.283, delay: 0.1 + rnd() * 1.4,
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
        const k = smooth(0, 0.5, r); face = onRam ? (rammer.escort ? Math.atan2(-rammer.g.position.x, -rammer.g.position.z) - rammer.g.rotation.y : Math.PI / 2) : Math.atan2(cx0 - p.x, cz0 - p.z); const back = CR.where === 'airboat' ? 0.15 : 1.5; x = p.x - Math.sin(face) * k * back; z = p.z - Math.cos(face) * k * back;
        pose(p, r * 9, 0.4 * (1 - smooth(0.5, 0.9, r)), -0.1 * k, 0); p.arms.forEach((a, j) => a.rotation.set(-2.5 * k, 0, (j ? 0.6 : -0.6) * k));
      } else { // flee (gather = flee too once it happens)
        const acc = Math.min(r, 0.5), dist = p.speed * (r - 0.25) + p.speed * 0.25 * (acc / 0.5) ** 2 * (r < 0.5 ? 1 : 0);
        const d = Math.max(0, r < 0.5 ? p.speed * acc * acc : dist);
        if (onDeck) { const dirx = p.x >= 0 ? 1 : -1; x = clamp(p.x + dirx * d * 0.4, -hero.R * 0.94, hero.R * 0.86); face = dirx > 0 ? Math.PI / 2 : -Math.PI / 2; }
        else { x = p.x + p.fdir[0] * d; z = p.z + p.fdir[1] * d; face = Math.atan2(p.fdir[0], p.fdir[1]); }
        const k = smooth(0, 0.35, r); pose(p, r * 13 + p.ph, k, 0.25 * k, p.armsUp ? k * (r < 2.5 ? 1 : 0.4) : 0);
      }
      if (onRam && MODE === 'watch' && r > 0) { const k = smooth(0, 0.5, r); x = p.x + (rammer.escort ? 0 : k * 0.6); z = p.z - (rammer.escort ? k * 0.4 : 0); }
      p.g.position.set(x, p.y, z); p.g.rotation.y = face;
      let hide = !onDeck && !onRam && Math.hypot(x, z) > 95;
      if (flood && !onDeck && !onRam) { const fh = flood.h(x, z, s - floodFx.at); if (fh > 0.9) hide = true; }
      p.g.visible = !hide;
    }
  };
}

// ---------- cyclone (added 2026-12-20): palms bending, flying roof sheets, wind-driven mist, lightning ----------
const cyc = { update: () => ({ flash: 0, shake: 0 }), palms: [] };
if (CYC) {
  cyc.light = new THREE.DirectionalLight(0xcfe0ff, 0); cyc.light.position.set(-20, 60, 30); scene.add(cyc.light); // lightning
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.9, side: THREE.DoubleSide });
  const fGeo = new THREE.PlaneGeometry(0.55, 2.4); fGeo.translate(0, 1.2, 0);
  const addPalm = (x, z) => {
    const root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
    const segs = []; let parent = root; const n = 5, L = 1.0 + rnd() * 0.35;
    for (let i = 0; i < n; i++) { const g = new THREE.Group(); g.position.y = i ? L : 0; parent.add(g); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.13 - i * 0.012, 0.16 - i * 0.012, L, 7), trunkMat); m.position.y = L / 2; m.castShadow = true; g.add(m); segs.push(g); parent = g; }
    const crown = new THREE.Group(); crown.position.y = L; parent.add(crown);
    const fronds = []; for (let k = 0; k < 9; k++) { const a = new THREE.Group(); a.rotation.y = k / 9 * 6.283 + rnd() * 0.3; crown.add(a); const f = new THREE.Mesh(fGeo, frondMat); f.rotation.x = 1.0 + rnd() * 0.3; f.castShadow = true; a.add(f); fronds.push({ a, f, base: f.rotation.x, ay: a.rotation.y }); }
    cyc.palms.push({ root, segs, crown, fronds, ph: rnd() * 6.283 });
  };
  // CYC.flora: 'palm' (default) | 'bare' (added 2027-01-06: leafless winter trees; CYC.uproot = share blown over downwind after the hit, default 0.35)
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x3b3129, roughness: 1 });
  const addBare = (x, z) => {
    const root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
    const segs = []; let parent = root; const n = 4, L = 1.2 + rnd() * 0.5;
    for (let i = 0; i < n; i++) { const g = new THREE.Group(); g.position.y = i ? L : 0; parent.add(g); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2 - i * 0.04, 0.26 - i * 0.04, L, 7), barkMat); m.position.y = L / 2; m.castShadow = true; g.add(m); segs.push(g);
      if (i >= 1) for (let b = 0; b < 3; b++) { const br = new THREE.Group(); br.position.y = L * (0.3 + rnd() * 0.6); br.rotation.y = rnd() * 6.283; br.rotation.z = 0.6 + rnd() * 0.5; g.add(br); const bl = 0.9 + rnd() * 0.9 - i * 0.15; const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, bl, 5), barkMat); bm.position.y = bl / 2; bm.castShadow = true; br.add(bm);
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.035, bl * 0.6, 4), barkMat); tw.position.y = bl * 0.85; tw.rotation.z = -0.5 + rnd(); br.add(tw); }
      parent = g; }
    const crown = new THREE.Group(); crown.position.y = L; parent.add(crown);
    cyc.palms.push({ root, segs, crown, fronds: [], ph: rnd() * 6.283, fall: rnd() < (CYC.uproot ?? 0.35) ? 1.5 + rnd() * 7 : -1, fr: rnd() });
  };
  const BARE = CYC.flora === 'bare'; const addTree = BARE ? addBare : addPalm;
  const AVc = hero.R + 4;
  for (let z = AVc + 1; z < 72; z += 7 + rnd() * 3) for (const sd of [-1, 1]) if (rnd() < 0.8) addTree(sd * (4.3 + rnd() * 0.3), z + rnd() * 2);
  for (let i = 0; i < 26; i++) { const a = rnd() * 6.283, r = hero.R + 6 + rnd() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > AVc - 2 && Math.abs(x) < 10) continue; addTree(x, z); }
  const SN = SLATE ? 220 : 150, sheets = new THREE.InstancedMesh(SLATE ? new THREE.BoxGeometry(0.55, 0.04, 0.32) : new THREE.BoxGeometry(1.5, 0.05, 0.85), tinMat, SN); sheets.castShadow = true; scene.add(sheets);
  const dm = new THREE.Object3D();
  cyc.update = (s) => {
    const se = s - CYC.at, k = smooth(-0.5, 1.5, se), pre = CYC.pre ?? 0.3, wind = Math.max(pre, k);
    const gust = 0.5 + 0.5 * Math.sin(IDLE_T * 2.3) * Math.sin(IDLE_T * 0.9 + 1);
    for (const p of cyc.palms) {
      const bend = 0.06 + wind * (0.45 + 0.2 * gust) + 0.05 * Math.sin(IDLE_T * 3 + p.ph);
      p.segs.forEach((g, i) => { g.rotation.z = -bend / p.segs.length * (0.6 + i * 0.25); });
      if (p.fall !== undefined) { const ft = p.fall < 0 ? 0 : se - p.fall; const fk = ft <= 0 ? 0 : Math.min(1, ft * ft * 0.9); p.root.rotation.z = -1.42 * fk - (fk >= 1 ? 0 : 0); p.root.rotation.y = fk * (p.fr - 0.5) * 0.6; if (fk >= 1) p.segs.forEach(g => { g.rotation.z *= 0.15; }); }
      for (const f of p.fronds) { const toward = Math.cos(f.ay - Math.PI / 2); // fronds facing upwind fold over the crown, all stream downwind
        f.f.rotation.x = f.base + wind * (0.4 - 0.9 * toward) + 0.12 * Math.sin(IDLE_T * 9 + f.ay * 3 + p.ph) * (0.3 + wind); }
    }
    for (const r of cycRoofs) {
      const t = se - r.delay;
      if (t <= 0) { r.m.position.set(r.x, r.y, r.z); r.m.rotation.set(0, 0, se > -3 ? 0.03 * Math.sin(IDLE_T * 31 + r.r1 * 20) * smooth(-3, 0, se) : 0); r.m.visible = true; continue; }
      const kk = Math.min(t, 0.35) / 0.35, tt = Math.max(0, t - 0.35);
      r.m.position.set(r.x + 0.3 * kk + (7 + 4 * r.r1) * tt + 9 * tt * tt, r.y + 0.5 * kk + (4 + 6 * r.r2) * tt - 0.6 * tt * tt, r.z + (r.r3 - 0.5) * 9 * tt);
      r.m.rotation.set(tt * (2 + 4 * r.r2), tt * 3 * r.r3, -0.9 * kk - tt * (4 + 5 * r.r1));
      r.m.visible = r.m.position.x < 150 && r.m.position.y < 70;
    }
    for (let i = 0; i < SN; i++) { // sheets of roofing iron hurled across the town, well above head height
      const L = 2.0 + HR(i, 161) * 1.4, age = (((se + HR(i, 162) * 10 * L) % L) + L) % L, u = age / L;
      const on = se > 0.2 && HR(i, 163) < smooth(0.2, 3.5, se) * (CYC.debris ?? 1);
      if (!on) { dm.scale.setScalar(0); }
      else { dm.position.set(-90 + u * 190, 3.2 + HR(i, 164) * 18 + Math.sin(u * 7 + i) * 1.6, -55 + HR(i, 165) * 75); dm.rotation.set(age * 5 * HR(i, 166) + i, age * 3, age * 7 * HR(i, 167)); dm.scale.setScalar(0.6 + HR(i, 168) * 0.9); }
      dm.updateMatrix(); sheets.setMatrixAt(i, dm.matrix);
    }
    sheets.instanceMatrix.needsUpdate = true;
    const g = TIME === 'night' ? 0.32 : 0.7;
    for (let i = 0; i < 420; i++) { // wind-driven spray and mist streaming downwind
      const L = 1.1 + HR(i, 171) * 0.8, age = (((s + HR(i, 172) * 10 * L) % L) + L) % L, u = age / L;
      SMOKE.add(-60 + (HR(i, 173) * 60 + u * 60), 0.4 + HR(i, 174) * 9, -45 + HR(i, 175) * 70, 2.2 + u * 3, g, g * 1.03, g * 1.08, 0.13 * wind * Math.sin(Math.PI * u));
    }
    let flash = 0; // lightning
    if (se > -4) for (let j = 0; j < 40; j++) { const tk = CYC.at - 3.4 + j * 1.55 + HR(j, 177) * 0.7; const d = s - tk; if (d >= 0 && d < 0.5) flash = Math.max(flash, (HR(j, 178) < 0.4 ? 0.5 : 0.28) * Math.exp(-d * 10) * (d > 0.08 && d < 0.14 ? 0.3 : 1)); }
    return { flash, shake: 0.06 * k * (0.6 + 0.6 * gust) };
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
      for (let i = 0; i < 380; i++) { // embers: bright sparks riding the heat
        const ei = (i * 13) % E, k = ks[ei]; if (k <= 0.05) continue;
        const e = hero.emitters[ei], p = emitterWorld(e), L = 2.2 + HR(i, 16) * 2.5;
        const age = (((se + HR(i, 17) * 10 * L) % L) + L) % L, u = age / L;
        const x = p.x + Math.sin(se * 1.7 + i) * 1.2 * u + u * 3 * (fx.wind ?? 0.6), y = p.y + 1 + u * 12 * sc * (0.6 + HR(i, 18)), z = p.z + Math.cos(se * 1.3 + i * 0.7) * 1.2 * u;
        FLAME.add(x, y, z, 0.12 + HR(i, 19) * 0.12, 1, 0.55 + 0.3 * HR(i, 20), 0.2, k * (1 - u) * (0.6 + 0.4 * Math.sin(se * 20 + i)));
      }
      lightI = Math.max(lightI, Ff * 60 * dark); lightPos.push(hero.center);
    } else if (fx.type === 'explosion' && (fx.steam || fx.dust)) {
      // steam: true (added 2027-01-03): a blast INSIDE the hero: blue-white flash, hard shake, a white steam column
      // venting from the roof, no fireball and no flying debris (the shell stays put; pair with hero.intact).
      // dust: true (added 2027-01-07): the same vented blast as a coal-dust explosion coming up a mine shaft:
      // orange flash, then a black-brown dust and smoke column (with hero.mine it vents from the shaft under the headframe).
      const D = !!fx.dust;
      const c = fx.center ? new THREE.Vector3(...fx.center) : (hero.shaftTop ? hero.shaftTop.clone() : new THREE.Vector3(0, hero.Hh + 0.6, 0));
      const Rb = (fx.size || 1) * Math.max(hero.R * 0.8, 4);
      if (se >= 0) {
        flash = Math.max(flash, Math.exp(-se * 7)); shake = Math.max(shake, 0.45 * Math.exp(-se * 1.4));
        for (let i = 0; i < 420; i++) {
          const born = HR(i, 21) * 4, age = se - born; if (age < 0) continue; const L = 5.5, u = Math.min(1, age / L); if (u >= 1) continue;
          const th = HR(i, 22) * 6.283, burst = Math.exp(-born * 0.9);
          const rr = (0.3 + age * 0.9) * HR(i, 23) * Rb * 0.35;
          const y = c.y + age * (9 + 7 * burst) * (0.7 + 0.5 * HR(i, 24)) - age * age * 0.6;
          const g = D ? 0.07 + 0.09 * HR(i, 25) + 0.35 * Math.exp(-age * 2.5) : 0.62 + 0.3 * HR(i, 25);
          if (D) SMOKE.add(c.x + Math.cos(th) * rr + age * 0.9, y, c.z + Math.sin(th) * rr, Rb * (0.25 + age * 0.28), g * 1.15, g * 0.95, g * 0.8, 0.8 * (1 - u) * smooth(0, 0.12, age) * (0.5 + 0.5 * burst));
          else SMOKE.add(c.x + Math.cos(th) * rr + age * 0.9, y, c.z + Math.sin(th) * rr, Rb * (0.25 + age * 0.28), g * 0.93, g * 0.97, g, 0.75 * (1 - u) * smooth(0, 0.15, age) * (0.5 + 0.5 * burst));
        }
        const FL = D ? 1.7 : 0.9;
        for (let i = 0; i < (D ? 220 : 120); i++) { // the first instant: a hot blue-white burst out of the roof (dust: an orange fireball up the headframe)
          const age = se - HR(i, 26) * (D ? 0.35 : 0.1); if (age < 0 || age > FL) continue; const u = age / FL;
          const th = HR(i, 27) * 6.283, ph = Math.acos(lerp(0.1, 1, HR(i, 28))), dist = Rb * 0.6 * (1 - Math.exp(-age * 6)) * (0.4 + HR(i, 29));
          if (D) { const col = u < 0.1 ? [1, 0.95, 0.8] : fireColor(clamp(u * 1.2)); FLAME.add(c.x + Math.sin(ph) * Math.cos(th) * dist * 0.7, c.y + Math.cos(ph) * dist * 1.6, c.z + Math.sin(ph) * Math.sin(th) * dist * 0.7, Rb * 0.35 * (0.5 + u), col[0], col[1], col[2], 0.85 * Math.pow(1 - u, 1.4)); }
          else FLAME.add(c.x + Math.sin(ph) * Math.cos(th) * dist, c.y + Math.cos(ph) * dist, c.z + Math.sin(ph) * Math.sin(th) * dist, Rb * 0.35 * (0.5 + u), 0.85, 0.93, 1, 0.8 * Math.pow(1 - u, 1.6));
        }
        lightI = Math.max(lightI, 300 * Math.exp(-se * 3) * dark + 10); lightPos.push(c);
      }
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
        for (let i = 0; i < (HS.type === 'bridge' ? 0 : 260); i++) {
          const born = HR(i, 51) * 1.2, age = se - born; if (age < 0) continue; const L = 6, u = Math.min(1, age / L);
          const th = HR(i, 52) * 6.283, rr = hero.R * (0.6 + 1.8 * (1 - Math.exp(-age * 0.9))) * (0.6 + HR(i, 53) * 0.6);
          const g = TIME === 'night' ? 0.25 : 0.55;
          SMOKE.add(Math.cos(th) * rr, 0.6 + age * 0.9 * HR(i, 54) * 3, Math.sin(th) * rr, 3 + age * 1.4, g * 1.05, g * 0.97, g * 0.85, 0.5 * (1 - u) * smooth(0, 0.3, age));
        }
      }
    } else if (fx.type === 'sink' && hero.funnels) {
      if (hero.funnels.length) for (let i = 0; i < 400; i++) {
        const f = hero.funnels[i % hero.funnels.length]; _v.copy(f); hero.group.localToWorld(_v); const L = 4, age = (((s + HR(i, 61) * 10 * L) % L) + L) % L, u = age / L;
        const g = 0.12;
        SMOKE.add(_v.x - u * 5, _v.y + u * 6, _v.z, 1.2 + u * 4, g, g, g, 0.45 * (1 - u) * smooth(0, 0.1, u) * (1 - smooth(fx.at, fx.at + 4, s) * 0.8));
      }
      if (se > 0) for (let i = 0; i < 500; i++) {
        const L = 1.6, age = (((se + HR(i, 62) * 10 * L) % L) + L) % L, u = age / L, x = (HR(i, 63) - 0.3) * hero.R * 1.6;
        const zz = (HR(i, 65) - 0.5) * 6, hy = (HS.heading || 0) * Math.PI / 180, cx = Math.cos(hy), sx = Math.sin(hy);
        SMOKE.add(x * cx + zz * sx, 0.3 + u * 1.5 * HR(i, 64), -x * sx + zz * cx, 1 + u * 2.5, 0.8, 0.85, 0.88, 0.35 * (1 - u) * (1 - smooth(fx.duration || 9, (fx.duration || 9) + 2, se)));
      }
    } else if (fx.type === 'ram' && rammer) {
      if (se >= 0) {
        shake = Math.max(shake, 0.3 * Math.exp(-se * 1.5)); flash = Math.max(flash, 0.25 * Math.exp(-se * 12));
        _v.copy(rammer.hit); hero.group.localToWorld(_v); const hx = _v.x, hz = _v.z;
        for (let i = 0; i < 260; i++) { // white water thrown up at the point of impact
          const born = HR(i, 91) * 0.5, age = se - born; if (age < 0 || age > 2.4) continue; const u = age / 2.4;
          const th = HR(i, 92) * 6.283, vh = 2 + HR(i, 93) * 5, vy = 4 + HR(i, 94) * 7, y = Math.max(0.2, vy * age - 4.9 * age * age);
          SMOKE.add(hx + Math.cos(th) * vh * age, y, hz + Math.sin(th) * vh * age, 0.5 + u * 1.6, 0.9, 0.93, 0.95, 0.45 * (1 - u));
        }
      }
    } else if (fx.type === 'strike') { // ship into the piers (hero.road): a hard jolt at the hit, a second when the spans land
      if (se >= 0) { shake = Math.max(shake, 0.24 * Math.exp(-se * 1.6) + 0.12 * Math.exp(-Math.abs(se - 1.1) * 4)); flash = Math.max(flash, 0.1 * Math.exp(-se * 10)); }
    } else if (fx.type === 'gale') { // girders blown over (hero.girders): a rumble as they go, a jolt when they hit the water
      if (se > 0) shake = Math.max(shake, 0.06 * smooth(0, 0.6, se) * Math.exp(-se * 0.25) + 0.12 * Math.exp(-Math.abs(se - 2.1) * 3));
    } else if (fx.type === 'lahar') {
      if (se > -0.3) shake = Math.max(shake, 0.1 * smooth(-0.3, 0.2, se) * Math.exp(-Math.max(0, se) * 0.35));
    } else if (fx.type === 'crash' && hero.plane) { // plane breakup (hero.type 'plane'): water and mud thrown up along the slide, a jolt, a few sparks
      if (se >= 0) {
        shake = Math.max(shake, 0.32 * Math.exp(-se * 1.4)); flash = Math.max(flash, 0.12 * Math.exp(-se * 10));
        const PL = hero.plane;
        for (let i = 0; i < 900; i++) {
          const pc = PL.pieces[i % PL.pieces.length], born = HR(i, 151) * Math.min(se, 2.6), age = se - born; if (age < 0 || age > 2.2) continue; const u = age / 2.2;
          // where the piece was when this drop was thrown
          const kk = pc.k, xb = pc.outer.position.x - (PL.V * (Math.exp(-kk * born) - Math.exp(-kk * se)) / kk), zb = pc.outer.position.z;
          const vin = PL.V * Math.exp(-kk * born); if (vin < 1.2) continue;
          const th = (HR(i, 152) - 0.5) * 2.6, vh = (1 + HR(i, 153) * 4) * Math.min(1, vin / 8), vy = (2 + HR(i, 154) * 7) * Math.min(1, vin / 10);
          const y = Math.max(0.15, vy * age - 4.9 * age * age), mud = HR(i, 155) < 0.45;
          SMOKE.add(xb + vin * 0.25 * age + Math.cos(th) * vh * age * 0.4, y, zb + Math.sin(th) * vh * age, 0.6 + u * 2.2, mud ? 0.42 : 0.78, mud ? 0.38 : 0.82, mud ? 0.3 : 0.84, 0.5 * (1 - u));
        }
        for (let i = 0; i < 140; i++) { // sparks where metal tears, only in the first second
          const pc = PL.pieces[i % PL.pieces.length], age = se - HR(i, 161) * 0.8; if (age < 0 || age > 0.5) continue; const u = age / 0.5;
          FLAME.add(pc.outer.position.x + (HR(i, 162) - 0.5) * 6, pc.outer.position.y + 0.5 + age * 4 * HR(i, 163), pc.outer.position.z + (HR(i, 164) - 0.5) * 4, 0.18, 1, 0.75, 0.4, 0.9 * (1 - u));
        }
      }
    } else if (fx.type === 'flood' && flood) {
      if (se > 0) {
        shake = Math.max(shake, 0.12 * Math.exp(-se * 0.6));
        for (let i = 0; i < 500; i++) { // spray at the front
          const L = 1.2, age = (((se + HR(i, 71) * 10 * L) % L) + L) % L, u = age / L; const x = (HR(i, 72) - 0.5) * 70;
          let z; if (flood.src === 'hero') { const a = HR(i, 73) * 6.283; const R = hero.R + flood.speed * 0.85 * se; z = Math.cos(a) * R; const xx = Math.sin(a) * R; if (se > 4) continue; SMOKE.add(xx, flood.h(xx, z, se) + u * 2, z, 1.2 + u * 2, 0.55, 0.45, 0.35, 0.25 * (1 - u)); continue; }
          const fx2 = -(hero.R + 14) + flood.speed * se; z = (HR(i, 72) - 0.5) * 70; const hh = flood.h(fx2, z, se);
          SMOKE.add(fx2 + u * 1.5, hh + u * 3 * HR(i, 74), z, 1.5 + u * 3, 0.85, 0.9, 0.92, (floodFx.liquid === 'snow' ? 0.24 : 0.35) * (1 - u));
        }
      }
    }
  }
  hero.update(s, F); if (rammer) rammer.update(s); crowd.update(s);
  if (CYC) { const c = cyc.update(s); flash = Math.max(flash, c.flash); shake = Math.max(shake, c.shake); cyc.light.intensity = c.flash * 9; }
  if (flood) flood.update(s - floodFx.at);
  waterNormal.offset.set(s * 0.004, s * 0.006);
  // sea bob
  if (scene.userData.sea) { const sg = scene.userData.sea.geometry, a = sg.attributes.position.array; for (let i = 0; i < a.length; i += 3) a[i + 2] = seaH(a[i], -a[i + 1], s); sg.attributes.position.needsUpdate = true; sg.computeVertexNormals(); }
  if (ROUGH) for (let i = 0; i < 420; i++) { // wind-blown spray and whitecaps on the swell crests
    const L = 2.2, age = (((s + HR(i, 141) * 10 * L) % L) + L) % L, u = age / L; const x0 = (HR(i, 142) - 0.5) * 120, z0 = (HR(i, 143) - 0.5) * 110 - 10;
    const x = x0 + u * 9, z = z0 + u * 2, h = seaH(x, z, s); if (h < 0.5) continue;
    SMOKE.add(x, h + 0.2 + u * 1.2, z, 0.8 + u * 2.2, 0.86, 0.9, 0.92, 0.32 * Math.sin(Math.PI * u));
  }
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
  // never let a crowd figure fill the lens: hide figures right in front of the camera
  const wp = new THREE.Vector3(); for (const p of crowd.people) { if (!p.g.visible) continue; p.g.getWorldPosition(wp); wp.y += 1; if (wp.distanceTo(camera.position) < (spec.crowd?.hide_dist ?? 4.5)) p.g.visible = false; }
  for (const p of cyc.palms) { const d = Math.hypot(p.root.position.x - camera.position.x, p.root.position.z - camera.position.z); p.root.visible = d > 7; }
}
const composer = new EffectComposer(renderer); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), TIME === 'day' ? 0.22 : 0.38, 0.4, 1.05));
composer.addPass(new OutputPass());
function render3D(filter) { composer.render(); ctx.save(); if (filter) ctx.filter = filter; ctx.drawImage(renderer.domElement, 0, 0); ctx.restore(); if (spec.world?.rain) rain(); if (spec.world?.snowfall) snowfall(); }
// world.rain: true (added 2026-12-18): wind-driven rain streaks over the 3D view
function rain() {
  ctx.save(); ctx.strokeStyle = 'rgba(210,222,230,0.28)'; ctx.lineWidth = 2; ctx.beginPath();
  for (let i = 0; i < 260; i++) { const sp = 1900 + HR(i, 151) * 900, len = 40 + HR(i, 152) * 60; const y = ((HR(i, 153) * H + sp * IDLE_T) % (H + 200)) - 100, x = ((HR(i, 154) * (W + 600) - y * 0.35) % (W + 600) + W + 600) % (W + 600) - 300; ctx.moveTo(x, y); ctx.lineTo(x - len * 0.35, y + len); }
  ctx.stroke(); ctx.restore();
}

// world.snowfall: true (added 2026-12-22): wind-driven snowflakes over the 3D view (winter nights, blizzards). Pairs with ground: snow.
function snowfall() {
  ctx.save(); ctx.fillStyle = 'rgba(236,242,248,0.75)';
  for (let i = 0; i < 320; i++) { const sp = 140 + HR(i, 161) * 160, r = 1.6 + HR(i, 162) * 3.2; const y = ((HR(i, 163) * (H + 100) + sp * IDLE_T) % (H + 100)) - 50; const x = ((HR(i, 164) * (W + 400) + IDLE_T * (90 + 60 * HR(i, 165)) + Math.sin(IDLE_T * 1.3 + i) * 14) % (W + 400)) - 200; ctx.globalAlpha = 0.45 + 0.55 * HR(i, 166); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); }
  ctx.restore();
}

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
// cover moment (spec.cover = { text, sub?, line: hook line index to sync to, offset, hold }): the hook freezes on its most
// dramatic instant and a huge headline slams in, inside the center 3:4 safe area. window.COVER.t = best thumbnail time.
const COV = spec.cover ? { ...spec.cover, hold: spec.cover.hold ?? 0.6 } : null;
if (COV) { COV.t = (lineT.hook[COV.line ?? 0]?.t ?? 0.9) + (COV.offset ?? 0); const nx = lineT.hook[(COV.line ?? 0) + 1]?.t; COV.end = Math.max(COV.t + COV.hold + 0.25, nx !== undefined ? nx - 0.08 : COV.t + 1.2); }
const hookS = t => !COV ? hookS0 + t : hookS0 + (t < COV.t ? t : t < COV.t + COV.hold ? COV.t : t - COV.hold);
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
const FX_CUE = { crash: ['burst', 'roar'], cyclone: ['roar', 'creak'], fire: ['ignite', 'crackle'], explosion: ['burst', 'roar'], collapse: ['burst', 'roar'], flood: ['burst', 'roar'], lahar: ['roar', 'burst'], gale: ['creak', 'roar'], strike: ['burst', 'creak', 'roar'], sink: ['roar', 'creak'], ram: ['burst', 'creak'] };
function fxCues(name, s0, dur) {
  for (const fx of EFFECTS) {
    const tAt = fx.at - s0; const types = FX_CUE[fx.type] || [];
    if (tAt >= 0 && tAt < dur) types.forEach(ty => cue(name, tAt, ty, { len: dur - tAt }));
    else if (tAt < 0 && fx.type === 'fire') cue(name, 0, 'crackle', { len: dur });
    else if (tAt < 0) cue(name, 0, 'roar', { len: dur });
  }
}
fxCues('hook', hookS0, SD.hook.dur);
if (hero.plane) { // jet engine bed (hero.type plane): calm scenes quiet, hook/impact until the crash
  for (const n of ['setup', 'detail', 'buildup']) cue(n, 0, 'jet', { len: SD[n].dur, quiet: true });
  const ta = (s0, sp) => Math.max(0, (hero.plane.CAT - s0) / sp); cue('hook', 0, 'jet', { len: Math.min(SD.hook.dur, ta(hookS0, 1)) }); cue('impact', 0, 'jet', { len: Math.min(SD.impact.dur, ta(impactS0, impactSpeed)) });
} lineT.hook.forEach(l => cue('hook', l.t, 'hit')); cue('hook', SD.hook.dur - 0.4, 'engulf');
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
  crowdScene('hook', hookS);
  crowdScene('impact', t => impactS0 + Math.max(0, t + impactS0) * (impactSpeed - 1) + t);
  for (const n of ['setup', 'detail', 'buildup']) if (calm !== 'none') cue(n, 0, 'crowd', { kind: calm, len: SD[n].dur, quiet: n === 'buildup' });
}

// ---------- cameras ----------
const R = HS.type === 'ship' ? hero.R * 0.62 : hero.R, Hh = hero.Hh;
const camFloor = flood ? flood.Hgt + 1.8 : 0;
const farFlood = flood && flood.src === 'far';
const CAM = {
  // spec.hook_cam = { dist, look, height }: optional multipliers to pull the hook back so the street and crowd show
  hook: (t, sh) => { const HC = spec.hook_cam || {}; return { pos: [R * 0.12 + sh * Math.sin(t * 61), Math.max(0.8, camFloor, (Hh * 0.25 + 0.6) * (HC.height ?? 1)) + sh * Math.sin(t * 47), (R * 2.9 + 9) * (HC.dist ?? 1) - t * 0.4], look: [0, Hh * 0.85 * (HC.look ?? 1) + sh * 2 * Math.sin(t * 37), 0], fov: 54 }; },
  setup: t => { const a = -0.28 + t * 0.05, r = R * 2.4 + 10; return { pos: [Math.sin(a) * r, Hh * 1.1 + 5 - t * 0.25, Math.cos(a) * r], look: [0, Hh * 0.45, 0], fov: 50 }; },
  detail: t => { const a = 0.5 - t * 0.04, r = R * 1.7 + 7 - t * 0.3; return { pos: [Math.sin(a) * r, Hh * 0.35 + 1.2, Math.cos(a) * r], look: [0, Hh * 0.6, 0], fov: 46 }; },
  buildup: t => { const a = -0.42 + t * 0.03, r = R * 1.5 + 5; return { pos: [Math.sin(a) * r, 1.3 + t * 0.15, Math.cos(a) * r], look: [0, Hh * 0.7, 0], fov: 48 }; },
  // spec.impact_cam = { dist, height } (added 2027-01-02, default heroes): multipliers that pull the impact camera back/up so a spreading flood and the crowd stay readable
  impact: (t, sh) => { const IC = spec.impact_cam || {}; const a = 0.18 + t * 0.02, r = (R * 2.8 + 14) * (IC.dist ?? 1) - t * 0.5; return { pos: [Math.sin(a) * r + sh * Math.sin(t * 50), (Hh * 1.5 + 8) * (IC.height ?? 1) - t * 0.4, Math.cos(a) * r], look: [farFlood ? -6 : 0, Hh * 0.35, 0], fov: 54 }; },
};
if (hero.bridge) { // bridge: cameras from the near (-x) bank, the collapse starts on the far side
  const B = hero.bridge, cy = x => { const ax = Math.abs(x); if (ax <= B.TX) return B.DY + 2 + (B.TH - 2) * (ax / B.TX) ** 2; const u = (ax - B.TX) / (B.AX - B.TX); return lerp(B.DY + B.TH, B.DY + 0.8, u) - 3.2 * Math.sin(Math.PI * u); };
  const cx = B.startSide * (B.TX + 4), ck = [cx, cy(cx), B.BW / 2 + 0.5];
  const ang = Math.atan2(cy(cx + 2) - cy(cx - 2), 4), mr = 2 / Math.cos(ang) - 0.75, mk = [cx + Math.cos(ang) * mr, cy(cx) + Math.sin(ang) * mr, ck[2]];
  Object.assign(CAM, {
    hook: (t, sh) => { const HC = spec.hook_cam || {}; return { pos: [-B.RIVER - 22 + sh * Math.sin(t * 61), 4 * (HC.height ?? 1) + sh * Math.sin(t * 47), 44 * (HC.dist ?? 1) - t * 0.4], look: [6, 14 * (HC.look ?? 1) + sh * 2 * Math.sin(t * 37), 0], fov: 54 }; },
    setup: t => ({ pos: [-70 + t * 1.2, 34 - t * 0.3, 72], look: [0, 12, 0], fov: 50 }),
    detail: t => ({ pos: [mk[0] + 0.6 - t * 0.15, mk[1] + 0.6, mk[2] + 9 - t * 0.7], look: [mk[0] - 0.4, mk[1] + 1.1, mk[2]], fov: 40 }),
    buildup: t => ({ pos: [-B.AX - 4 + t * 1.5, B.DY + 5, 0.2], look: [10, B.DY + 4, 0], fov: 50 }),
    impact: (t, sh) => ({ pos: [-B.RIVER - 22 + sh * Math.sin(t * 50), 7 - t * 0.15, 46 - t * 0.5], look: [2, 12, 0], fov: 50 }),
  });
}
if (hero.bridge?.rail) { // rail bridge (lahar): cameras from the near (-x) bank downstream, a volcano shot for the detail
  const B = hero.bridge;
  Object.assign(CAM, {
    hook: (t, sh) => { const HC = spec.hook_cam || {}; return { pos: [-B.RIVER - 26 + t * 0.5 + sh * Math.sin(t * 61), 4.5 * (HC.height ?? 1) + sh * Math.sin(t * 47), 31 * (HC.dist ?? 1) - t * 0.3], look: [2, 8 * (HC.look ?? 1) + sh * 2 * Math.sin(t * 37), -2], fov: 36 }; },
    setup: t => ({ pos: [-75 + t * 1.2, 32 - t * 0.3, 70], look: [0, 12, -40], fov: 50 }),
    detail: t => ({ pos: [-20 + t * 0.3, 6, 40 - t * 0.6], look: [spec.hero.volcano_x ?? -60, 120 * (spec.hero.volcano_scale ?? 1), spec.hero.volcano_z ?? -330], fov: 46 }),
    buildup: t => ({ pos: [-B.AX - 6 + t * 1.0, B.DY + 2.2, 2.4], look: [30, B.DY + 1.5, 0], fov: 48 }),
    impact: (t, sh) => ({ pos: [-58 + t * 0.6 + sh * Math.sin(t * 50), 10 - t * 0.2, 26 - t * 0.3], look: [4, 2, -2], fov: 44 }),
  });
}
if (hero.bridge?.girders) { // high girders (gale): cameras from the north shore behind the watchers, a pier close-up, inside the trusses
  const B = hero.bridge, HC = spec.hook_cam || {};
  Object.assign(CAM, {
    hook: (t, sh) => ({ pos: [-B.NS - 16 + t * 0.3 + sh * Math.sin(t * 61), 3.4 * (HC.height ?? 1) + sh * Math.sin(t * 47), 36 * (HC.dist ?? 1) - t * 0.2], look: [HC.look_x ?? 6, 13 * (HC.look ?? 1) + sh * 2 * Math.sin(t * 37), 0], fov: HC.fov ?? 44 }),
    setup: t => ({ pos: [-B.NS + t * 1.2, 22 - t * 0.3, 52], look: [10, 8, 0], fov: 50 }),
    detail: t => ({ pos: [-B.HG - 3.2 + t * 0.15, B.DY * 0.5 + 0.5, 6.5 - t * 0.25], look: [-B.HG, B.DY * 0.5, 0], fov: 46 }),
    buildup: t => ({ pos: [-B.HG - 7 + t * 0.9, B.DY + 2.3, 0.3], look: [40, B.DY + 1.6, 0], fov: 50 }),
    impact: (t, sh) => ({ pos: [-B.NS - 19 + t * 0.4 + sh * Math.sin(t * 50), 2.8 + sh * Math.sin(t * 41), 40 - t * 0.3], look: [4, 11.5, 0], fov: 38 }),
  });
}
if (hero.bridge?.road) { // road bridge (strike): hook/impact from the headland downstream; impact cuts to the broken edge behind the first stopped car
  const B = hero.bridge, HC = spec.hook_cam || {}, IC = spec.impact_cam || {}, SH = B.ship;
  const cutT = spec.impact_cut ?? ((lineT.impact?.[spec.impact_cut_line ?? 1]?.t ?? 3.5) - 0.12);
  Object.assign(CAM, {
    hook: (t, sh) => ({ pos: [(HC.pos?.[0] ?? 50) - t * 0.3 + sh * Math.sin(t * 61), (HC.pos?.[1] ?? 9) + sh * Math.sin(t * 47), (HC.pos?.[2] ?? 56) - t * 0.3], look: [...(HC.look_at || [22, 4.5, -1])].map((v, i) => v + (i === 1 ? sh * 2 * Math.sin(t * 37) : 0)), fov: HC.fov ?? 40 }),
    setup: t => ({ pos: [75 - t * 1.4, 36 - t * 0.3, 82], look: [0, 6, -10], fov: 50 }),
    detail: t => { const p = SH.position; return { pos: [p.x + 7 - t * 0.2, 4.2, p.z - 15 + t * 0.4], look: [p.x - 1, 3.5, p.z + 14], fov: 46 }; },
    buildup: t => ({ pos: [-24 + t * 1.3, B.deckY(-24 + t * 1.3) + 1.1, -0.9], look: [30, B.deckY(30) + 0.4, -0.9], fov: 50 }),
    impact: (t, sh) => { if (t < cutT) return { pos: [(IC.pos?.[0] ?? 44) - t * 0.3 + sh * Math.sin(t * 50), (IC.pos?.[1] ?? 6.5) + sh * Math.sin(t * 41), (IC.pos?.[2] ?? 42) - t * 0.4], look: IC.look_at || [23, 4, -1], fov: IC.fov ?? 50 };
      const u = t - cutT, ex = B.E1 - (IC.edge_back ?? 3.6); return { pos: [ex + u * 0.1 + 0.3 * sh * Math.sin(t * 50), B.deckY(ex) + (IC.edge_up ?? 2.2), IC.edge_z ?? -2.7], look: [B.E1 + (IC.edge_ahead ?? 12), B.deckY(B.E1) - (IC.edge_down ?? 3.6), 0.3], fov: IC.edge_fov ?? 52 }; },
  });
}
if (hero.plane) { // plane (crash): hook from ahead of the slide with the airboat in front, calm shots around the plane at altitude
  const PL = hero.plane, P = PL.P_CALM, L = PL.L, HC = spec.hook_cam || {}, IC = spec.impact_cam || {};
  const pos = (s) => { const p = PL.pieces[1].outer.position; return p; };
  Object.assign(CAM, {
    hook: (t, sh) => ({ pos: [...(HC.pos || [72, 3, 26]).map((v, i) => v + (i === 0 ? -t * 0.4 : 0) + (i < 2 ? sh * Math.sin(t * (i ? 47 : 61)) : 0))], look: [...(HC.look_at || [5, 14, -6])].map((v, i) => v + (i === 1 ? sh * 2 * Math.sin(t * 37) : 0)), fov: HC.fov ?? 54 }),
    setup: t => ({ pos: [P.x + 44 - t * 1.2, P.y + 3 + t * 0.2, P.z + 46 - t * 0.6], look: [P.x - 2, P.y - 1, P.z], fov: 50 }),
    detail: t => ({ pos: [P.x + L * 0.9 - t * 0.3, P.y - 0.4, P.z + 10 - t * 0.35], look: [P.x + L * 0.36, P.y + 1.6, P.z], fov: 44 }),
    buildup: t => ({ pos: [P.x - L * 1.3 + t * 0.6, P.y + 14 - t * 0.3, P.z + 20], look: [P.x + L * 0.3, P.y - 6, P.z - 2], fov: 50 }),
    impact: (t, sh) => { const c = IC.pos || [30, 6, 50]; const tr = pos(); const lx = clamp(tr.x, -40, 40) + (IC.lead ?? 6), ly = clamp(tr.y, 2, 30) + (IC.up ?? 4); return { pos: [c[0] + sh * Math.sin(t * 50), c[1] + sh * Math.sin(t * 41), c[2] - t * 0.3], look: [lx, ly, tr.z], fov: IC.fov ?? 54 }; },
  });
}
if (HS.type === 'ship' && (spec.hook_cam?.pos || spec.impact_cam?.pos)) { // ship hook_cam/impact_cam { pos, look_at, fov } (added 2027-01-01): place the camera freely, e.g. behind watchers on a shore
  const HC = spec.hook_cam || {}, IC = spec.impact_cam || {};
  if (HC.pos) CAM.hook = (t, sh) => ({ pos: [HC.pos[0] + t * (HC.drift ?? 0.3) + sh * Math.sin(t * 61), HC.pos[1] + sh * Math.sin(t * 47), HC.pos[2] - t * 0.3], look: [...(HC.look_at || [0, 3, 0])].map((v, i) => v + (i === 1 ? sh * 2 * Math.sin(t * 37) : 0)), fov: HC.fov ?? 50 });
  if (IC.pos) CAM.impact = (t, sh) => ({ pos: [IC.pos[0] + t * 0.3 + sh * Math.sin(t * 50), IC.pos[1] + sh * Math.sin(t * 41), IC.pos[2] - t * 0.4], look: IC.look_at || [0, 2, 0], fov: IC.fov ?? 50 });
}
const GRADE = { hook: 'contrast(1.1) saturate(1.0)', setup: 'contrast(1.06) saturate(0.92)', detail: 'contrast(1.08) saturate(0.95)', buildup: 'contrast(1.1) saturate(0.7) brightness(0.55) sepia(0.3)', impact: 'contrast(1.1) saturate(1.0)' };
const ACCENT_BG = { crash: ['#0b1016', '#020305'], cyclone: ['#0a1319', '#020406'], fire: ['#1c0703', '#050101'], explosion: ['#1a0c03', '#050201'], flood: ['#03121a', '#010407'], lahar: ['#140f0a', '#040302'], gale: ['#0a1016', '#020406'], strike: ['#04101a', '#010306'], collapse: ['#141414', '#040404'], sink: ['#04101a', '#010306'], ram: ['#04101a', '#010306'] }[mainFx] || ['#1a0a03', '#050201'];

function drawCover(t) {
  if (!COV || t < COV.t || t > COV.end) return;
  const dt = t - COV.t, out = 1 - smooth(COV.end - 0.1, COV.end, t);
  ctx.save(); const v = ctx.createRadialGradient(W / 2, 900, 200, W / 2, 900, 1000); v.addColorStop(0, 'rgba(0,0,0,0.15)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
  ctx.globalAlpha = smooth(0, 0.08, dt) * out; ctx.fillStyle = v; ctx.fillRect(0, 0, W, H); ctx.restore();
  if (dt < 0.1) { ctx.fillStyle = `rgba(255,245,225,${0.55 * (1 - dt / 0.1)})`; ctx.fillRect(0, 0, W, H); }
  const k = 1 + 0.5 * (1 - easeOut(clamp(dt / 0.14)));
  const rows = COV.text.split(' / ');
  ctx.save(); ctx.translate(W / 2, 880); ctx.scale(k, k); ctx.rotate(-0.035); ctx.translate(-W / 2, -880); ctx.globalAlpha = out;
  rows.forEach((r, i) => { const hl = r.includes('*'); bigText(r.replace(/\*/g, ''), 880 + (i - (rows.length - 1) / 2) * 200, 190, out, hl ? AMBER : '#fff'); });
  ctx.restore();
  if (COV.sub) { const sy = 880 + rows.length * 100 + 60, sa = smooth(0.08, 0.2, dt) * out; ctx.save(); ctx.font = '400 72px Anton'; const sw = ctx.measureText(COV.sub).width;
    ctx.globalAlpha = sa * 0.85; ctx.fillStyle = '#0a0503'; ctx.beginPath(); ctx.roundRect(W / 2 - sw / 2 - 36, sy - 52, sw + 72, 104, 14); ctx.fill(); ctx.restore();
    label(COV.sub, W / 2, sy, 72, sa, AMBER, 'Anton', 400); }
}
// location pin + date stamp (spec.pin = { place, date }): small, top of the safe area, first seconds of the hook
function drawPin(t, until) {
  const a = smooth(0.05, 0.25, t) * (1 - smooth(until - 0.15, until, t)); if (a <= 0) return;
  const P = spec.pin; ctx.save(); ctx.globalAlpha = a; ctx.font = '800 50px Inter'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(P.place).width, x0 = W / 2 - (tw + 64) / 2, y = 318;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.roundRect(x0 - 28, y - 44, tw + 64 + 56, 88, 44); ctx.fill();
  const px = x0 + 14, py = y - 12; ctx.fillStyle = AMBER; ctx.beginPath(); ctx.arc(px, py, 17, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(px, py + 34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(px, py, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText(P.place, x0 + 52, y + 2);
  ctx.restore();
  if (P.date) label(P.date, W / 2, 412, 40, a, '#e9e4da', 'Inter', 800);
}
function hookFrame(t, fno, rewind = false) {
  const s = hookS(t); const st = setWorld(s);
  setCam(CAM.hook(t, st.shake)); render3D(rewind ? 'saturate(0.35) contrast(1.15) brightness(0.95) hue-rotate(-8deg)' : GRADE.hook);
  if (st.flash > 0.02) { ctx.fillStyle = `rgba(255,240,215,${st.flash * 0.85})`; ctx.fillRect(0, 0, W, H); }
}
function frame(si, t, fno) {
  ctx.clearRect(0, 0, W, H); const sc = SCENES[si].name, D = SCENES[si].dur; IDLE_T = SCENES[si].start + t;
  if (sc === 'hook') {
    hookFrame(t, fno);
    if (spec.pin) drawPin(t, D - 0.3);
    else if (spec.hook_label) caption(spec.hook_label, 330, 64, t, 0.05, { until: D - 0.3, noPop: true, color: '#e9e4da' });
    if (!COV || t < COV.t || t > COV.end) drawLines('hook', t, 820, 130, 170);
    drawCover(t);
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
    ctx.save(); for (let i = 0; i < 90; i++) { const sp = 40 + HR(i, 81) * 90, x = (HR(i, 82) * W + Math.sin(t * 0.8 + i) * 20), y = ((HR(i, 83) * H + (['flood', 'lahar', 'sink', 'ram', 'strike'].includes(mainFx) ? -1 : 1) * sp * t) % H + H) % H; ctx.globalAlpha = 0.15 + 0.35 * HR(i, 84); ctx.fillStyle = mainFx === 'fire' || mainFx === 'explosion' ? (HR(i, 85) < 0.3 ? '#ff8a3a' : '#9a8f86') : '#9fb6c2'; ctx.beginPath(); ctx.arc(x, y, 2 + HR(i, 86) * 4, 0, 7); ctx.fill(); } ctx.restore();
    const ctaT = D - CTA;
    if (t < ctaT) {
      const T = SC.toll; const n = Math.round((T.number || 0) * easeOut(clamp((t - 0.2) / 1.0)));
      if (T.number !== undefined) bigText((T.prefix || '') + n.toLocaleString('en-US') + (T.suffix || ''), 700, 400, smooth(0.15, 0.3, t));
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
window.CUES = cues; window.COVER = COV ? { t: +(COV.t + COV.hold / 2).toFixed(3), start: COV.t, hold: COV.hold } : null; window.LINES = lineT;
window.renderFrame = (si, t, fno) => frame(si, t, fno);
window.READY = true;
