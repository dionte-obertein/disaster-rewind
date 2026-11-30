// Globe fly-in: spinning Earth -> zoom down to the exact place -> pin drops. Pure function of t.
// Map data: Natural Earth (public domain) via pipeline/geo.py -> stories/<slug>/build/geo.json
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const D2R = Math.PI / 180;
export const GLOBE_D = 3.1; // seconds the globe owns the screen (then crossfades to the 3D scene)

export function drawGlobe(ctx, t, geo, lat, lon, place, W, H) {
  if (!geo || t > GLOBE_D + 0.4) return;
  const fade = 1 - clamp((t - GLOBE_D) / 0.4);
  const spin = ease(t / 1.5), zoom = ease((t - 0.9) / 1.9);
  const lam0 = (lon + lerp(85, 0, spin)) * D2R, phi0 = (lat + lerp(-28, 0, spin)) * D2R;
  const R = 430 * Math.pow(90, zoom) + (t < 0.9 ? t * 40 : 36); // px per radian
  const cx = W / 2, cy = H * 0.47 + lerp(40, 0, zoom);
  const sp0 = Math.sin(phi0), cp0 = Math.cos(phi0);
  const proj = (lo, la) => { const l = lo * D2R - lam0, p = la * D2R, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l);
    let x = R * cp * Math.sin(l), y = -R * (cp0 * sp - sp0 * cp * cl); const vis = sp0 * sp + cp0 * cp * cl;
    if (vis < 0) { const k = R / Math.max(1e-6, Math.hypot(x, y)); x *= k; y *= k; } return [cx + x, cy + y, vis]; };
  ctx.save(); ctx.globalAlpha = fade;
  // ocean
  const big = R > 2200;
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, big ? 1400 : R * 1.25); bg.addColorStop(0, '#13324a'); bg.addColorStop(1, '#05101a');
  ctx.fillStyle = big ? bg : '#020407'; ctx.fillRect(0, 0, W, H);
  if (!big) {
    // stars
    for (let i = 0; i < 160; i++) { const sx = (Math.sin(i * 91.7) * 0.5 + 0.5) * W, sy = (Math.sin(i * 37.3 + 1) * 0.5 + 0.5) * H; ctx.fillStyle = `rgba(255,255,255,${0.2 + 0.5 * ((i * 13) % 7) / 7})`; ctx.fillRect(sx, sy, 2, 2); }
    const atm = ctx.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 1.12); atm.addColorStop(0, 'rgba(120,170,255,0.45)'); atm.addColorStop(1, 'rgba(120,170,255,0)'); ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R * 1.12, 0, 7); ctx.fill();
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip();
  } else ctx.save();
  // graticule (fades as we zoom)
  const ga = clamp(1 - zoom * 1.6) * 0.18; if (ga > 0) { ctx.strokeStyle = `rgba(160,200,255,${ga})`; ctx.lineWidth = 1.2;
    for (let lo = -180; lo < 180; lo += 15) { ctx.beginPath(); let pen = false; for (let la = -90; la <= 90; la += 3) { const [x, y, v] = proj(lo, la); if (v < 0) { pen = false; continue; } pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } ctx.stroke(); }
    for (let la = -75; la <= 75; la += 15) { ctx.beginPath(); let pen = false; for (let lo = -180; lo <= 180; lo += 3) { const [x, y, v] = proj(lo, la); if (v < 0) { pen = false; continue; } pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } ctx.stroke(); } }
  // land: world rings while far out, detailed coast once zoomed
  const useNear = R > 1800;
  const rings = useNear ? geo.near : geo.world;
  const land = ctx.createLinearGradient(0, cy - R, 0, cy + R); land.addColorStop(0, '#e3d3ad'); land.addColorStop(1, '#b9a378');
  ctx.beginPath();
  for (const r of rings) { let first = true; for (const p of r) { const [x, y] = proj(p[0], p[1]); first ? ctx.moveTo(x, y) : ctx.lineTo(x, y); first = false; } ctx.closePath(); }
  ctx.fillStyle = land; ctx.fill('evenodd');
  ctx.shadowColor = 'rgba(255,178,62,0.8)'; ctx.shadowBlur = 14; ctx.strokeStyle = '#ffb23e'; ctx.lineWidth = useNear ? 3 : 1.6; ctx.stroke(); ctx.shadowBlur = 0;
  ctx.restore();
  if (!big) { const sh = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R); sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(0.7, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.45)'); ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill(); }
  // pin drops on the exact spot, with a pulse
  const pk = clamp((t - 1.9) / 0.35);
  if (pk > 0) {
    const [px, py] = proj(lon, lat); const drop = (1 - ease(pk)) * 160;
    for (let i = 0; i < 2; i++) { const pu = ((t - 2.1) * 1.1 + i * 0.5) % 1; if (t < 2.1) break; ctx.strokeStyle = `rgba(255,178,62,${0.8 * (1 - pu)})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(px, py, 30 + pu * 110, (30 + pu * 110) * 0.45, 0, 0, 7); ctx.stroke(); }
    ctx.save(); ctx.translate(px, py - drop); ctx.globalAlpha = fade * clamp(pk * 3);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, drop + 4, 18, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffb23e'; ctx.beginPath(); ctx.arc(0, -78, 34, Math.PI * 0.82, Math.PI * 2.18); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1a0f05'; ctx.beginPath(); ctx.arc(0, -78, 13, 0, 7); ctx.fill(); ctx.restore();
    if (place) { const la = clamp((t - 2.2) / 0.25); ctx.save(); ctx.globalAlpha = fade * la; ctx.font = '400 78px Anton'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const tw = ctx.measureText(place).width; ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.beginPath(); ctx.roundRect(px - tw / 2 - 34, py + 40, tw + 68, 104, 16); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(place, px, py + 94); ctx.restore(); }
  }
  ctx.restore();
}
