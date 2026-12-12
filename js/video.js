// 在手機上把旅程合成 MP4（WebCodecs H.264 + mp4-muxer）；不支援時改用即時錄製
import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.js';

const C = { sea: '#0F2A3F', land: '#34566E', line: '#4A6C83', gold: '#F2B544', seal: '#D2453A', aqua: '#6CC4C9', paper: '#EEF2F3' };
const SERIF = "'Noto Serif TC','Songti TC','Source Han Serif TC','PMingLiU',serif";
const SANS = "system-ui,-apple-system,'PingFang TC','Noto Sans TC',sans-serif";
const ease = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

function sealBox(g, x, y, s, text) {
  g.save(); g.fillStyle = C.seal; g.beginPath(); g.roundRect(x, y, s, s, s * 0.12); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = s * 0.04; g.beginPath(); g.roundRect(x + s * .07, y + s * .07, s * .86, s * .86, s * .08); g.stroke();
  g.fillStyle = '#fff'; g.font = `900 ${s * 0.34}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text[0], x + s / 2, y + s * 0.31); g.fillText(text[1], x + s / 2, y + s * 0.69); g.restore();
}
function wrap(g, text, x, y, maxW, lh) {
  let line = '', yy = y;
  for (const ch of text) { if (g.measureText(line + ch).width > maxW && line) { g.fillText(line, x, yy); line = ch; yy += lh; } else line += ch; }
  g.fillText(line, x, yy); return yy;
}
function cover(g, img, W, H, zoom, panX, panY) {
  const k = Math.max(W / img.width, H / img.height) * zoom, w = img.width * k, h = img.height * k;
  g.drawImage(img, (W - w) / 2 + panX * (w - W) / 2, (H - h) / 2 + panY * (h - H) / 2, w, h);
}

// 建立場景清單；每個場景 {dur, draw(g,t)}，t 為 0..1
export async function buildScenes(opts) {
  try { await document.fonts.load(`40px BenSign`); } catch (e) {}
  const { trips, W, H, feats, visitedSet, getPhotoBlob, totals } = opts;
  const scenes = [];
  const unit = Math.min(W, H) / 1080;
  scenes.push({
    dur: 2.4, draw(g, t) {
      g.fillStyle = C.sea; g.fillRect(0, 0, W, H);
      const s = 220 * unit * (t < .25 ? 1.4 - .4 * ease(t / .25) : 1);
      g.globalAlpha = Math.min(1, t * 4); sealBox(g, W / 2 - s / 2, H * .36 - s / 2, s, '旅印');
      g.fillStyle = C.gold; g.font = `900 ${84 * unit}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.fillText(opts.title || '我們的家庭足跡', W / 2, H * .36 + 230 * unit);
      g.fillStyle = '#B8C8D3'; g.font = `500 ${40 * unit}px ${SANS}`;
      g.fillText(`${totals.countries} 個國家｜${totals.whs} 處世界遺產｜${trips.length} 趟旅程`, W / 2, H * .36 + 310 * unit);
      g.globalAlpha = 1;
    }
  });
  for (const trip of trips) {
    const spots = trip.spots.filter(s => s.lat != null);
    scenes.push(mapScene(trip, spots, W, H, unit, feats, visitedSet));
    const picks = (trip.photos || []).filter(p => p.pick).sort((a, b) => a.time - b.time).slice(0, 15);
    for (let i = 0; i < picks.length; i++) {
      const p = picks[i]; const blob = await getPhotoBlob(p.id); if (!blob) continue;
      const img = await createImageBitmap(blob);
      const spot = trip.spots.find(s => s.id === p.spotId);
      const dir = i % 2 ? -1 : 1;
      scenes.push({
        dur: 2.8, xfade: 0.45, draw(g, t) {
          g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
          cover(g, img, W, H, 1.02 + 0.08 * t, dir * (t - .5) * .5, -.1 * t);
          const grd = g.createLinearGradient(0, H * .62, 0, H); grd.addColorStop(0, 'rgba(15,42,63,0)'); grd.addColorStop(1, 'rgba(15,42,63,.88)');
          g.fillStyle = grd; g.fillRect(0, H * .62, W, H * .38);
          g.globalAlpha = Math.min(1, t * 5); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
          g.fillStyle = '#fff'; g.font = `900 ${60 * unit}px ${SERIF}`;
          wrap(g, spot ? spot.name : trip.title, 64 * unit, H - 170 * unit, W - 128 * unit, 70 * unit);
          g.fillStyle = C.gold; g.font = `600 ${34 * unit}px ${SANS}`;
          g.fillText(new Date(p.time).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' }), 64 * unit, H - 90 * unit);
          g.globalAlpha = 1;
        }
      });
    }
  }
  scenes.push({
    dur: 2.6, draw(g, t) {
      g.fillStyle = C.sea; g.fillRect(0, 0, W, H); g.globalAlpha = Math.min(1, t * 3);
      sealBox(g, W / 2 - 90 * unit, H * .4 - 90 * unit, 180 * unit, '待續');
      g.fillStyle = '#E6EEF2'; g.font = `900 ${56 * unit}px ${SERIF}`; g.textAlign = 'center';
      g.fillText('下一站，一起去', W / 2, H * .4 + 190 * unit);
      g.save(); g.translate(W / 2, H * .4 + 330 * unit); g.rotate(-0.07); g.fillStyle = C.gold; g.font = `${70 * unit}px 'BenSign', cursive`; g.fillText('Made by Ben', 0, 0); g.restore();
      if (opts.ver) { g.fillStyle = '#B8C8D3'; g.font = `500 ${26 * unit}px ${SANS}`; g.fillText(`旅印 ${opts.ver}`, W / 2, H * .4 + 390 * unit); }
      g.globalAlpha = 1;
    }
  });
  return scenes;
}
function mapScene(trip, spots, W, H, unit, feats, visitedSet) {
  let minLa = 90, maxLa = -90, minLo = 180, maxLo = -180;
  for (const s of spots) { minLa = Math.min(minLa, s.lat); maxLa = Math.max(maxLa, s.lat); minLo = Math.min(minLo, s.lng); maxLo = Math.max(maxLo, s.lng); }
  if (!spots.length) { minLa = -50; maxLa = 70; minLo = -170; maxLo = 170; }
  const midLa = (minLa + maxLa) / 2, cos = Math.cos(midLa * Math.PI / 180);
  let spanLo = Math.max(1.2, (maxLo - minLo) * 1.6), spanLa = Math.max(1.2, (maxLa - minLa) * 1.6);
  const aspect = W / H;
  if (spanLo * cos / spanLa > aspect) spanLa = spanLo * cos / aspect; else spanLo = spanLa * aspect / cos;
  const cLo = (minLo + maxLo) / 2, cLa = midLa;
  const P = (lo, la) => [(lo - cLo) / spanLo * W + W / 2, (cLa - la) / spanLa * H + H / 2];
  // 預先畫好底圖
  const base = document.createElement('canvas'); base.width = W; base.height = H; const b = base.getContext('2d');
  b.fillStyle = C.sea; b.fillRect(0, 0, W, H);
  b.lineWidth = 1.2 * unit; b.strokeStyle = C.line;
  for (const f of feats) {
    const polys = f.geometry ? (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) : [];
    b.fillStyle = visitedSet.has(f.a2) ? '#8E6A22' : C.land;
    for (const poly of polys) {
      b.beginPath();
      for (const ring of poly) ring.forEach(([lo, la], i) => { const [x, y] = P(lo, la); i ? b.lineTo(x, y) : b.moveTo(x, y); });
      b.fill('evenodd'); b.stroke();
    }
  }
  const pts = spots.map(s => P(s.lng, s.lat));
  return {
    dur: 3.6, draw(g, t) {
      g.drawImage(base, 0, 0);
      const prog = ease(Math.min(1, t / .8)) * Math.max(0, pts.length - 1);
      g.strokeStyle = C.gold; g.lineWidth = 6 * unit; g.lineCap = 'round'; g.setLineDash([2 * unit, 14 * unit]);
      g.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i > prog + 1) break;
        let [x, y] = pts[i];
        if (i > prog) { const [x0, y0] = pts[i - 1], k = prog - (i - 1); x = x0 + (x - x0) * k; y = y0 + (y - y0) * k; }
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke(); g.setLineDash([]);
      pts.forEach(([x, y], i) => {
        if (i > prog + .01) return;
        g.fillStyle = C.seal; g.beginPath(); g.arc(x, y, 14 * unit, 0, 7); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 4 * unit; g.stroke();
      });
      g.fillStyle = 'rgba(11,33,51,.82)'; g.fillRect(0, 0, W, 210 * unit);
      g.fillStyle = C.gold; g.font = `900 ${64 * unit}px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillText(trip.title, 64 * unit, 110 * unit);
      g.fillStyle = '#B8C8D3'; g.font = `500 ${34 * unit}px ${SANS}`;
      g.fillText(`${trip.start || ''}${trip.end ? ' 至 ' + trip.end : ''}｜${spots.length} 個地點`, 64 * unit, 168 * unit);
    }
  };
}
function drawAt(g, scenes, time, W, H) {
  let acc = 0;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (time < acc + s.dur || i === scenes.length - 1) {
      const t = Math.min(1, (time - acc) / s.dur);
      s.draw(g, t);
      const nx = scenes[i + 1];
      if (nx && nx.xfade && time > acc + s.dur - nx.xfade) {
        g.globalAlpha = (time - (acc + s.dur - nx.xfade)) / nx.xfade; nx.draw(g, 0); g.globalAlpha = 1;
      }
      return;
    }
    acc += s.dur;
  }
}
export const totalDur = scenes => scenes.reduce((a, s) => a + s.dur, 0);

export async function render(scenes, W, H, onProgress) {
  const fps = 30, dur = totalDur(scenes), N = Math.ceil(dur * fps);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  if ('VideoEncoder' in window) {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42002a']) {
      const cfg = { codec, width: W, height: H, bitrate: 8e6, framerate: fps };
      try { const sup = await VideoEncoder.isConfigSupported(cfg); if (!sup.supported) continue; } catch (e) { continue; }
      const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
      let err = null;
      const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { err = e; } });
      enc.configure(cfg);
      for (let i = 0; i < N; i++) {
        if (err) break;
        drawAt(g, scenes, i / fps, W, H);
        const fr = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(fr, { keyFrame: i % 60 === 0 }); fr.close();
        while (enc.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 5));
        if (i % 10 === 0) { onProgress && onProgress(i / N); await new Promise(r => setTimeout(r, 0)); }
      }
      if (err) continue;
      await enc.flush(); muxer.finalize();
      onProgress && onProgress(1);
      return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
    }
  }
  // 備援：即時錄製（需等同影片長度的時間）
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const type = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('這個瀏覽器不支援輸出影片，請改用最新版 Chrome 或 Safari。');
  const stream = cv.captureStream(fps); const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  rec.start(500); const t0 = performance.now();
  await new Promise(res => {
    const step = () => {
      const t = (performance.now() - t0) / 1000; drawAt(g, scenes, Math.min(t, dur), W, H); onProgress && onProgress(Math.min(1, t / dur));
      if (t >= dur) res(); else requestAnimationFrame(step);
    }; step();
  });
  rec.stop(); await done;
  const mp4 = type.startsWith('video/mp4');
  return { blob: new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm' };
}
