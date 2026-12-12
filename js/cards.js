// 可分享的圖片卡：年度旅行回顧、成就卡（全部在手機上畫，不上傳）
const C = { sea: '#0F2A3F', sea2: '#0B2133', land: '#34566E', line: '#4A6C83', gold: '#F2B544', goldDeep: '#C98A12', seal: '#D2453A', paper: '#F4F7F8', ink: '#13283A', mist: '#B8C8D3' };
const SERIF = "'Noto Serif TC','Songti TC','Source Han Serif TC','PMingLiU',serif";
const SANS = "system-ui,-apple-system,'PingFang TC','Noto Sans TC',sans-serif";

function seal(g, x, y, s, t) {
  g.save(); g.fillStyle = C.seal; g.beginPath(); g.roundRect(x, y, s, s, s * .12); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = s * .04; g.beginPath(); g.roundRect(x + s * .07, y + s * .07, s * .86, s * .86, s * .08); g.stroke();
  g.fillStyle = '#fff'; g.font = `900 ${s * .34}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(t[0], x + s / 2, y + s * .31); g.fillText(t[1], x + s / 2, y + s * .69); g.restore();
}
function worldMap(g, x, y, w, h, feats, visited) {
  // 等距圓柱投影，裁掉南極
  const P = (lo, la) => [x + (lo + 180) / 360 * w, y + (84 - la) / 144 * h];
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  for (const f of feats) {
    const polys = f.geometry ? (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) : [];
    const v = visited.has(f.a2);
    g.fillStyle = v ? C.gold : C.land;
    for (const poly of polys) {
      g.beginPath();
      for (const ring of poly) ring.forEach(([lo, la], i) => { const [px, py] = P(lo > 180 ? lo - 360 : lo, la); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.fill('evenodd');
    }
  }
  g.restore();
}
function cover(g, img, x, y, w, h, r) {
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip();
  const k = Math.max(w / img.width, h / img.height), iw = img.width * k, ih = img.height * k;
  g.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); g.restore();
}
function big(g, n, label, x, y, size) {
  g.textAlign = 'left'; g.fillStyle = C.gold; g.font = `900 ${size}px ${SERIF}`; g.fillText(String(n), x, y);
  const w = g.measureText(String(n)).width;
  g.fillStyle = C.mist; g.font = `600 ${size * .3}px ${SANS}`; g.fillText(label, x + w + 14, y);
}
export const SIGN = "'BenSign', cursive";
async function fontReady() { try { await document.fonts.load(`40px BenSign`); } catch (e) {} }
function sign(g, x, y, size, ver) {
  g.save(); g.translate(x, y); g.rotate(-0.07); g.textAlign = 'center'; g.fillStyle = C.gold; g.font = `${size}px ${SIGN}`; g.fillText('Made by Ben', 0, 0); g.restore();
  if (ver) { g.save(); g.textAlign = 'center'; g.fillStyle = C.mist; g.font = `500 ${size * .36}px ${SANS}`; g.fillText(ver, x, y + size * .62); g.restore(); }
}
const toBlob = cv => new Promise(r => cv.toBlob(r, 'image/png'));

// 年度旅行回顧：1080×1920 直式，適合手機與限時動態
export async function yearReview({ year, family, stats, feats, photos, ccNames, ver }) {
  await fontReady();
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, C.sea); grd.addColorStop(1, C.sea2); g.fillStyle = grd; g.fillRect(0, 0, W, H);
  seal(g, 72, 84, 120, '旅印');
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = C.mist; g.font = `600 36px ${SANS}`; g.fillText(`${family}的年度旅行回顧`, 220, 136);
  g.fillStyle = '#fff'; g.font = `900 260px ${SERIF}`; g.fillText(String(year), 64, 430);
  worldMap(g, 0, 480, W, 430, feats, stats.countries);
  big(g, stats.countries.size, '個國家', 72, 1040, 120);
  big(g, stats.whs.size, '處世界遺產', 72, 1180, 120);
  big(g, stats.trips, '趟旅程', 580, 1040, 120);
  big(g, stats.flags, '面旗子', 580, 1180, 120);
  g.fillStyle = '#E6EEF2'; g.font = `600 34px ${SANS}`;
  const names = ccNames.slice(0, 12).join('、') + (ccNames.length > 12 ? ` 等 ${ccNames.length} 國` : '');
  let line = '', yy = 1260;
  for (const ch of names) { if (g.measureText(line + ch).width > W - 144) { g.fillText(line, 72, yy); line = ch; yy += 48; } else line += ch; }
  if (line) g.fillText(line, 72, yy);
  const imgs = [];
  for (const b of photos.slice(0, 4)) { try { imgs.push(await createImageBitmap(b)); } catch (e) {} }
  const top = 1400, gh = 400, gw = (W - 144 - 16 * (Math.max(1, imgs.length) - 1)) / Math.max(1, imgs.length);
  imgs.forEach((im, i) => cover(g, im, 72 + i * (gw + 16), top, gw, gh, 20));
  if (!imgs.length) { g.strokeStyle = C.line; g.setLineDash([10, 10]); g.lineWidth = 3; g.beginPath(); g.roundRect(72, top, W - 144, gh, 20); g.stroke(); g.setLineDash([]); g.fillStyle = C.mist; g.textAlign = 'center'; g.fillText('匯入照片後，這裡會放上今年最好的照片', W / 2, top + gh / 2); }
  sign(g, W - 190, 1876, 54, '');
  g.textAlign = 'left'; g.fillStyle = C.mist; g.font = `500 26px ${SANS}`; g.fillText(`旅印 ${ver || ''}`, 72, 1872);
  return toBlob(cv);
}

// 成就卡：1080×1350（社群貼文比例）
export async function medalCard({ medal, who, family, date, stats, ver }) {
  await fontReady();
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  g.fillStyle = C.sea; g.fillRect(0, 0, W, H);
  // 放射光
  g.save(); g.translate(W / 2, 560);
  for (let i = 0; i < 24; i++) { g.rotate(Math.PI / 12); g.fillStyle = i % 2 ? 'rgba(242,181,68,.07)' : 'rgba(242,181,68,.02)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-80, -900); g.lineTo(80, -900); g.fill(); }
  g.restore();
  const r = 230, cx = W / 2, cy = 560;
  const rg = g.createRadialGradient(cx - 70, cy - 80, 20, cx, cy, r); rg.addColorStop(0, '#FFE2A0'); rg.addColorStop(.6, C.gold); rg.addColorStop(1, C.goldDeep);
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 14; g.stroke();
  g.strokeStyle = 'rgba(19,40,58,.25)'; g.lineWidth = 4; g.setLineDash([6, 12]); g.beginPath(); g.arc(cx, cy, r - 34, 0, 7); g.stroke(); g.setLineDash([]);
  g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${medal.icon.length > 1 ? 150 : 190}px ${SERIF}`; g.fillText(medal.icon, cx, cy + 6);
  g.textBaseline = 'alphabetic';
  g.fillStyle = C.mist; g.font = `600 38px ${SANS}`; g.fillText('解鎖成就', cx, 180);
  g.fillStyle = '#fff'; g.font = `900 96px ${SERIF}`; g.fillText(medal.name, cx, 920);
  g.fillStyle = C.gold; g.font = `600 44px ${SANS}`; g.fillText(medal.desc, cx, 990);
  g.fillStyle = '#E6EEF2'; g.font = `500 36px ${SANS}`; g.fillText(`${who}｜${date}`, cx, 1070);
  g.fillStyle = C.mist; g.font = `500 32px ${SANS}`; g.fillText(`${family}目前去過 ${stats.countries} 個國家、${stats.whs} 處世界遺產`, cx, 1130);
  seal(g, 72, 1190, 110, '旅印');
  sign(g, W - 220, 1262, 62, ver ? `旅印 ${ver}` : '');
  return toBlob(cv);
}
