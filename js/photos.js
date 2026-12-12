// 照片：在手機上讀取拍攝時間/位置、壓縮、評分。全部在本機完成。
import exifr from '../vendor/exifr.js';
import { dist } from './geo.js';

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode(); return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}
function toBlob(src, max, q) {
  const w0 = src.width, h0 = src.height, k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(b => r({ blob: b, w: c.width, h: c.height }), 'image/jpeg', q));
}
// 畫質特徵：清晰度（拉普拉斯變異數）、曝光、色彩豐富度
function features(src) {
  const S = 160, k = S / Math.max(src.width, src.height);
  const w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  let sum = 0, clip = 0, rgS = 0, ybS = 0, rgQ = 0, ybQ = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], l = (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
    L[p] = l; sum += l; if (l < 0.03 || l > 0.97) clip++;
    const rg = r - gg, yb = 0.5 * (r + gg) - b; rgS += rg; ybS += yb; rgQ += rg * rg; ybQ += yb * yb;
  }
  const n = w * h, mean = sum / n;
  let lv = 0, lm = 0, cnt = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x, v = 4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w]; lm += v; lv += v * v; cnt++;
  }
  lm /= cnt; const lap = lv / cnt - lm * lm;
  const mrg = rgS / n, myb = ybS / n, srg = Math.sqrt(Math.max(0, rgQ / n - mrg * mrg)), syb = Math.sqrt(Math.max(0, ybQ / n - myb * myb));
  const colorful = Math.sqrt(srg * srg + syb * syb) + 0.3 * Math.sqrt(mrg * mrg + myb * myb);
  return {
    sharp: Math.max(0, Math.min(1, (Math.log10(lap * 1e4 + 1) - 0.5) / 2.2)),
    expo: Math.max(0, 1 - Math.abs(mean - 0.5) / 0.35) * (1 - Math.min(1, clip / n * 3)),
    color: Math.min(1, colorful / 90)
  };
}
export async function importFiles(files, trip, onProgress) {
  const out = [];
  let i = 0;
  for (const f of files) {
    i++; onProgress && onProgress(i, files.length);
    try {
      let meta = {};
      try { meta = await exifr.parse(f, { tiff: true, exif: true, gps: true, xmp: false, icc: false, iptc: false, jfif: false, ihdr: false }) || {}; } catch (e) {}
      const img = await decode(f);
      const full = await toBlob(img, 1600, 0.84), th = await toBlob(img, 360, 0.75);
      const ft = features(img); if (img.close) img.close();
      const time = (meta.DateTimeOriginal || meta.CreateDate || new Date(f.lastModified)).valueOf();
      const p = { id: uid(), tripId: trip.id, blob: full.blob, thumb: th.blob, w: full.w, h: full.h, time, lat: meta.latitude ?? null, lng: meta.longitude ?? null, f: ft, pick: false, name: f.name };
      matchSpot(p, trip); scoreOne(p);
      out.push(p);
    } catch (e) { console.warn('skip', f.name, e); }
  }
  return out;
}
export function matchSpot(p, trip) {
  p.spotId = null; p.spotD = null;
  if (p.lat == null) return;
  // 世界遺產常由多處組成、代表座標可能離市區較遠，所以放寬到 15 公里；一般地點 3 公里
  let best = null, br = 1, bd = null;
  for (const s of trip.spots) {
    const lim = (s.type === 'whs' || s.type === 'tw') ? 15 : 3, d = dist(p, s), r = d / lim;
    if (r < br) { br = r; best = s; bd = d; }
  }
  if (best) { p.spotId = best.id; p.spotD = bd; }
}
export function scoreOne(p) {
  const near = p.spotD == null ? 0 : Math.max(0, 1 - p.spotD / 15);
  const land = p.w >= p.h ? 1 : 0.85;
  p.score = +(0.4 * p.f.sharp + 0.25 * p.f.expo + 0.25 * p.f.color + 0.1 * near).toFixed(4) * land;
}
// 自動精選：先依時間分群（間隔 > 20 分鐘為不同時段），每群取最好的一張，再讓不同景點輪流入選
export function autoPick(photos, n = 12) {
  const ps = [...photos].sort((a, b) => a.time - b.time);
  const groups = []; let cur = [];
  for (const p of ps) {
    if (cur.length && p.time - cur[cur.length - 1].time > 20 * 60e3) { groups.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) groups.push(cur);
  const bests = groups.map(g => g.reduce((a, b) => b.score > a.score ? b : a)).filter(p => p.f.sharp > 0.15);
  const bySpot = new Map();
  for (const p of bests.sort((a, b) => b.score - a.score)) { const k = p.spotId || 'x'; if (!bySpot.has(k)) bySpot.set(k, []); bySpot.get(k).push(p); }
  const pick = []; const lists = [...bySpot.values()];
  while (pick.length < n && lists.some(l => l.length)) for (const l of lists) { if (l.length && pick.length < n) pick.push(l.shift()); }
  if (pick.length < n) for (const p of ps.sort((a, b) => b.score - a.score)) { if (pick.length >= n) break; if (!pick.includes(p)) pick.push(p); }
  const ids = new Set(pick.map(p => p.id));
  for (const p of photos) p.pick = ids.has(p.id);
  return pick.sort((a, b) => a.time - b.time);
}
