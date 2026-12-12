import * as db from './db.js';
import * as G from './geo.js';
import { importFiles, autoPick, matchSpot, scoreOne } from './photos.js';
import { buildScenes, render, totalDur } from './video.js';
import { yearReview, medalCard } from './cards.js';
import * as F from './family.js';
import * as P from './plaza.js';
import * as A from './alt.js';
import * as SY from './sync.js';

const VERSION = 'v1.11.0｜2026-12-12';
const SIG = `<div class="sig"><span class="sig-m">Made by Ben</span><span class="sig-v">旅印 ${VERSION}</span></div>`;
// 在 Claude 裡直接開啟時（點連結即用），瀏覽器安全規則不允許對外連網，所以搜尋全世界、天氣、附近、詳細底圖改為完整版才有
const IN_CLAUDE = !!window.claude || /claude/i.test(location.hostname) || /[?&]inclaude\b/.test(location.search);
const ONLINE = !IN_CLAUDE;
let DL = null;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const today = () => new Date().toISOString().slice(0, 10);

const TYPE = { whs: '世界遺產', tw: '臺灣潛力點', city: '宜居城市', place: '自訂地點', food: '餐廳', poi: '景點' };
const CAT = { c: '文化遺產', n: '自然遺產', m: '複合遺產' };
const CONT = [['AS', '亞洲'], ['EU', '歐洲'], ['AF', '非洲'], ['NA', '北美'], ['SA', '南美'], ['OC', '大洋洲'], ['AN', '南極']];
const TASKS = {
  c: ['找出這裡看起來最古老的東西，全家一起猜它幾歲', '數一數這裡有幾個屋頂、塔或拱門', '學一句當地話的「謝謝」，對一位當地人說', '在這裡找到一個動物圖案或雕像', '跟這座建築比同一個姿勢拍照'],
  n: ['找到三種不同顏色的葉子、花或石頭（只看不摘）', '閉上眼睛聽 30 秒，說出聽到幾種聲音', '找一個長得像動物的雲、石頭或樹', '畫下這裡最大的一棵樹或一座山', '用三個形容詞說說這裡的風景'],
  city: ['找一個寫著當地文字的招牌，猜猜它的意思', '搭一次當地的大眾運輸', '吃一樣第一次吃到的當地食物', '找一個和臺灣不一樣的紅綠燈或路標', '幫全家拍一張不看鏡頭的合照']
};
const QUICK = [['爺爺', '👴', 'elder'], ['奶奶', '👵', 'elder'], ['外公', '👴', 'elder'], ['外婆', '👵', 'elder'], ['寶寶', '👶', 'toddler']];
const DEFAULT_CHECK = ['護照（效期 6 個月以上）', '簽證或電子入境許可', '機票與住宿確認信', '旅遊平安險', '外幣與信用卡', '網卡或漫遊', '充電器與轉接頭', '常備藥品', '孩子的外套與換洗衣物', '行動電源'];

const S = { members: [], settings: { tiles: true, minRating: 4, minCount: 1000 }, trips: [], whs: [], whsById: new Map(), tw: [], cities: [], feats: [], regions: {}, tab: 'map', tripSeg: 'plan', badgeMember: 'all', layers: { mine: true, plan: true, whs: false, tw: false, city: false } };
let L_labels, map, countryLayer, tileLayer = null, L_whs, L_tw, L_city, L_mine, L_plan, miniMap;

// ---------- 共用 UI ----------
function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
function openSheet(html, onMount) {
  $('#sheetBody').innerHTML = html; $('#sheetWrap').hidden = false; $('#sheet').scrollTop = 0;
  onMount && onMount($('#sheetBody'));
}
function askConfirm(msg, okText = '確定') {
  return new Promise(res => {
    openSheet(`<h2>${esc(msg)}</h2><div class="row" style="margin-top:16px"><button class="btn seal-btn grow" id="cfY">${esc(okText)}</button><button class="btn ghost grow" id="cfN">取消</button></div>`, el => {
      $('#cfY', el).onclick = () => { closeSheet(); res(true); };
      $('#cfN', el).onclick = () => { closeSheet(); res(false); };
    });
  });
}
function closeSheet() { $('#sheetWrap').hidden = true; $('#sheetBody').innerHTML = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const f = $('.elder.full'); if (f) return f.classList.remove('full'); if (!$('#sheetWrap').hidden) closeSheet(); else if (S.picking) endPick(true); else if (S.tab !== 'map') setTab('map'); } });
$('#sheetWrap').addEventListener('click', e => { if (e.target.closest('[data-close]')) { closeSheet(); if (S.tab === 'trips' && S.openTrip && S.dirty) { S.dirty = false; openTrip(S.openTrip); } } });
const fmtDate = d => d ? d.replaceAll('-', '/') : '';
const wName = w => w.zh || w.name;
const tripDays = t => (t.start && t.end) ? Math.max(1, Math.round((new Date(t.end) - new Date(t.start)) / 864e5) + 1) : Math.max(1, Math.ceil(t.spots.length / 4));
const thumbURL = new Map();
function urlOf(p) { if (!thumbURL.has(p.id)) thumbURL.set(p.id, URL.createObjectURL(p.thumb)); return thumbURL.get(p.id); }

// ---------- 資料 ----------
async function load() {
  const [whs, cur, topo, num2a2, regions, zh] = await Promise.all(['data/whs.json', 'data/curated.json', 'data/countries.json', 'data/num2a2.json', 'data/regions.json', 'data/whs_zh.json'].map(u => fetch(u).then(r => r.json())));
  S.whs = whs.map(([id, name, ccs, cat, year, lat, lng, danger]) => ({ id, name, ccs, cat, year, lat, lng, danger, zh: zh[id] || null }));
  S.whs.forEach(w => S.whsById.set(w.id, w));
  S.tw = cur.tw; S.cities = cur.cities; S.regions = regions;
  const geo = topojson.feature(topo, topo.objects.countries);
  // 跨越國際換日線的國家（俄羅斯、斐濟等）：把經度接續起來，避免地圖出現橫條
  for (const f of geo.features) {
    const g = f.geometry; if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) for (const ring of poly) {
      let jump = false; for (let i = 1; i < ring.length; i++) if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) { jump = true; break; }
      if (jump) for (const p of ring) if (p[0] < 0) p[0] += 360;
    }
  }
  S.feats = geo.features.map(f => ({ ...f, a2: num2a2[f.id] || null }));
  G.setCountryFeatures(geo.features, num2a2);
  S.members = (await db.kvGet('members')) || [{ id: 'm1', name: '爸爸', emoji: '🧔', color: '#4E8FC7', pace: 'adult' }, { id: 'm2', name: '媽媽', emoji: '👩', color: '#D9739B', pace: 'adult' }, { id: 'm3', name: '孩子', emoji: '🧒', color: '#E0A526', pace: 'kid' }];
  S.members.forEach(m => { if (!m.pace) m.pace = /孩|寶|兒|子/.test(m.name) ? 'kid' : /爺|奶|公|婆|阿嬤|阿公/.test(m.name) ? 'elder' : 'adult'; });
  S.drafts = (await db.kvGet('plazaDrafts')) || [];
  S.settings = { ...S.settings, ...((await db.kvGet('settings')) || {}) };
  if (IN_CLAUDE) S.settings.tiles = false;
  S.trips = (await db.getTrips()) || [];
  for (const t of S.trips) t.photos = (await db.photosOfTrip(t.id)).map(p => ({ ...p, blob: undefined }));
}
const saveMembers = () => db.kvSet('members', S.members);
const saveSettings = () => db.kvSet('settings', S.settings);
async function saveTrip(t) { t.updated = Date.now(); const { photos, ...rest } = t; await db.putTrip(rest); }

// ---------- 足跡統計 ----------
function visitedSpots(memberId = 'all') {
  const out = [];
  for (const t of S.trips) {
    if (memberId !== 'all' && !(t.members || []).includes(memberId)) continue;
    for (const s of t.spots) if (s.visited) out.push({ ...s, trip: t });
  }
  return out;
}
function whsOfSpot(s) {
  if (s.type === 'whs') return s.ref;
  let best = null, bd = 1.0;
  for (const w of S.whs) { if (Math.abs(w.lat - s.lat) > .05 || Math.abs(w.lng - s.lng) > .08) continue; const d = G.dist(s, w); if (d < bd) { bd = d; best = w.id; } }
  return best;
}
function stats(memberId = 'all') {
  const vs = visitedSpots(memberId);
  const countries = new Set(vs.map(s => s.cc).filter(Boolean));
  const whs = new Set(vs.map(whsOfSpot).filter(Boolean));
  const tw = new Set(vs.filter(s => s.type === 'tw').map(s => s.ref));
  for (const s of vs) if (s.type !== 'tw') for (const t of S.tw) if (G.dist(s, t) < 3) tw.add(t.id);
  const cities = new Set(vs.filter(s => s.type === 'city').map(s => s.ref));
  for (const s of vs) if (s.type !== 'city') for (const c of S.cities) if (G.dist(s, c) < 15) cities.add(c.id);
  const conts = new Set([...countries].map(c => S.regions[c]).filter(Boolean));
  const trips = S.trips.filter(t => t.status === 'done' && (memberId === 'all' || (t.members || []).includes(memberId)));
  const stamps = S.trips.filter(t => memberId === 'all' || (t.members || []).includes(memberId)).reduce((a, t) => a + t.spots.filter(s => s.stamp).length, 0);
  const south = vs.some(s => s.lat < 0);
  return { vs, countries, whs, tw, cities, conts, trips, stamps, south };
}
function refreshStats() {
  const st = stats();
  $('#stCountries').textContent = st.countries.size; $('#stWhs').textContent = st.whs.size; $('#stTrips').textContent = st.trips.length;
  return st;
}

// ---------- 地圖 ----------
// 造訪次數：每個國家算「去過幾趟」，地圖依次數由淺金到深琥珀
const RAMP = [[1, '#F6E3B0', '1 次'], [2, '#F2C766', '2 次'], [3, '#E9A83A', '3 次'], [4, '#D9852A', '4–5 次'], [6, '#B3581A', '6 次以上']];
const rampOf = n => { let c = null; for (const r of RAMP) if (n >= r[0]) c = r[1]; return c; };
function visitIndex(memberId = 'all') {
  const cc = new Map(), place = new Map();
  for (const t of S.trips) {
    if (memberId !== 'all' && !(t.members || []).includes(memberId)) continue;
    const yr = (t.start || '').slice(0, 4);
    for (const s of t.spots) {
      if (!s.visited) continue;
      if (s.cc) { if (!cc.has(s.cc)) cc.set(s.cc, new Map()); cc.get(s.cc).set(t.id, { title: t.title, year: yr, start: t.start || '' }); }
      const k = s.ref ? `r${s.ref}` : `${s.lat.toFixed(2)},${s.lng.toFixed(2)}`;
      if (!place.has(k)) place.set(k, { s, t, trips: new Set() }); place.get(k).trips.add(t.id);
    }
  }
  return { cc, place };
}
function countryStyle(visited, planned) {
  return f => {
    const v = visited.has(f.properties._a2), p = planned.has(f.properties._a2), z = map ? map.getZoom() : 2, detail = S.settings.tiles && z >= 5;
    const n = S.vIdx?.cc.get(f.properties._a2)?.size || 0;
    return { color: p && !v ? '#6CC4C9' : '#4A6C83', weight: p && !v ? 1.6 : 0.6, fillColor: v ? (rampOf(n) || '#F2B544') : '#34566E', fillOpacity: detail ? (tileLayer ? (v ? .32 : 0) : (v ? .45 : .3)) : (v ? .95 : 1), opacity: detail ? (tileLayer ? .35 : .6) : 1 };
  };
}
function initMap() {
  map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2, maxZoom: 18, preferCanvas: true, attributionControl: true, zoomSnap: .5 }).setView([28, 121], 2.5);
  map.attributionControl.setPrefix(false);
  S.feats.forEach(f => { f.properties = { ...(f.properties || {}), _a2: f.a2 }; });
  countryLayer = L.geoJSON({ type: 'FeatureCollection', features: S.feats }, { style: countryStyle(new Set(), new Set()), interactive: true, onEachFeature: (f, l) => l.on('click', e => { if (!S.picking && map.getZoom() < 5) countrySheet(f.a2); }) }).addTo(map);
  L_labels = L.layerGroup().addTo(map);
  const cr = L.canvas({ padding: .5, tolerance: 14 });
  L_whs = L.layerGroup(S.whs.map(w => L.circleMarker([w.lat, w.lng], { renderer: cr, radius: 4, color: '#7F98A8', weight: 1.5, fillColor: '#E9EEF1', fillOpacity: 1 }).on('click', () => (S.hitAt = Date.now()) && S.picking ? pickCand({ name: wName(w), sub: '世界遺產｜' + w.ccs.map(G.ccName).join('、'), lat: w.lat, lng: w.lng, type: 'whs', ref: w.id, cat: w.cat }) : whsSheet(w))));
  L_tw = L.layerGroup(S.tw.map(t => L.circleMarker([t.lat, t.lng], { renderer: cr, radius: 7, color: '#0F2A3F', weight: 2, fillColor: '#7FD18B', fillOpacity: 1 }).on('click', () => (S.hitAt = Date.now()) && S.picking ? pickCand({ name: t.name, sub: '臺灣潛力點', lat: t.lat, lng: t.lng, type: 'tw', ref: t.id, cat: t.cat }) : curatedSheet(t, 'tw'))));
  L_city = L.layerGroup(S.cities.map(c => L.circleMarker([c.lat, c.lng], { renderer: cr, radius: 7, color: '#0F2A3F', weight: 2, fillColor: '#B79CFF', fillOpacity: 1 }).on('click', () => (S.hitAt = Date.now()) && S.picking ? pickCand({ name: c.name, sub: '宜居城市', lat: c.lat, lng: c.lng, type: 'city', ref: c.id, cat: 'city' }) : curatedSheet(c, 'city'))));
  L_mine = L.layerGroup(); L_plan = L.layerGroup();
  map.on('zoomend', applyDetail); map.on('moveend', drawLabels); map.on('click', onMapPick);
  applyLayers(); drawMine();
}
function applyDetail() {
  const z = map.getZoom(), on = S.settings.tiles && z >= 5;
  if (on && !tileLayer) makeBasemap().then(l => { if (l) { tileLayer = l; applyDetail(); } });
  if (on && tileLayer && !map.hasLayer(tileLayer)) tileLayer.addTo(map);
  if (!on && tileLayer && map.hasLayer(tileLayer)) map.removeLayer(tileLayer);
  map.getContainer().classList.toggle('z6', z >= 6);
  const rw = z >= 8 ? 8 : z >= 6 ? 6 : 4;
  if (S.rw !== rw) { S.rw = rw; L_whs.eachLayer(l => l.setRadius(rw)); L_tw.eachLayer(l => l.setRadius(rw + 2)); L_city.eachLayer(l => l.setRadius(rw + 2)); }
  // 放大時自動顯示附近世界遺產與臺灣潛力點
  const auto = z >= 6;
  if (auto && !S.layers.whs && !map.hasLayer(L_whs)) { L_whs.addTo(map); S.autoWhs = true; }
  if (!auto && S.autoWhs && !S.layers.whs && map.hasLayer(L_whs)) { map.removeLayer(L_whs); S.autoWhs = false; }
  if (auto && !S.layers.tw && !map.hasLayer(L_tw)) { L_tw.addTo(map); S.autoTw = true; }
  if (!auto && S.autoTw && !S.layers.tw && map.hasLayer(L_tw)) { map.removeLayer(L_tw); S.autoTw = false; }
  drawLabels();
  drawCountries();
}
function drawCountries() {
  const st = stats(); const planned = new Set();
  for (const t of S.trips) if (t.status !== 'done') for (const s of t.spots) if (s.cc) planned.add(s.cc);
  countryLayer.setStyle(countryStyle(st.countries, planned));
}
const flagIcon = L.divIcon({ className: 'pin flag-done', iconSize: [30, 30], iconAnchor: [5, 28], html: '<svg viewBox="0 0 30 30"><path d="M5 28V3" stroke="#F4F7F8" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4h17l-4 5 4 5H6z" fill="#F2B544"/></svg>' });
function flagN(n) {
  if (n < 2) return flagIcon;
  const c = rampOf(n);
  return L.divIcon({ className: 'pin flag-done', iconSize: [30, 30], iconAnchor: [5, 28], html: `<svg viewBox="0 0 30 30"><path d="M5 28V3" stroke="#F4F7F8" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4h17l-4 5 4 5H6z" fill="${c}"/></svg><span class="fcount">${n}</span>` });
}
function drawMine() {
  L_mine.clearLayers(); L_plan.clearLayers();
  S.vIdx = visitIndex();
  for (const v of S.vIdx.place.values()) L.marker([v.s.lat, v.s.lng], { icon: flagN(v.trips.size) }).bindTooltip(esc(v.s.name), { permanent: true, direction: 'right', offset: [18, -14], className: 'plabel', interactive: true }).on('click', () => (S.hitAt = Date.now()) && S.picking ? pickCand({ name: v.s.name, sub: '去過的地方', lat: v.s.lat, lng: v.s.lng, type: v.s.type, ref: v.s.ref, cat: v.s.cat }) : v.trips.size > 1 ? placeSheet(v) : spotSheet(v.t, v.s)).addTo(L_mine);
  for (const t of S.trips) for (const s of t.spots) {
    if (s.visited) continue;
    else if (t.status !== 'done') L.circleMarker([s.lat, s.lng], s.main ? { radius: 9, color: '#F2B544', weight: 3, fillColor: '#6CC4C9', fillOpacity: 1 } : { radius: 7, color: '#F4F7F8', weight: 2, fillColor: '#6CC4C9', fillOpacity: 1 }).bindTooltip((s.main ? '★ ' : '') + esc(s.name), { permanent: true, direction: 'right', offset: [8, 0], className: 'plabel plan' + (s.main ? ' main' : ''), interactive: true }).on('click', () => (S.hitAt = Date.now()) && S.picking ? pickExisting(t, s) : spotSheet(t, s)).addTo(L_plan);
  }
  drawCountries(); refreshStats(); drawLegend();
}
function drawLegend() {
  const max = Math.max(0, ...[...S.vIdx.cc.values()].map(m => m.size));
  const el = $('#legend'); if (!el) return;
  el.hidden = max < 2 || S.tab !== 'map';
  el.innerHTML = `<b>去過幾次</b>${RAMP.filter(r => r[0] <= Math.max(max, 2)).map(r => `<span><i style="background:${r[1]}"></i>${r[2]}</span>`).join('')}`;
}
function placeSheet(v) {
  const ts = [...v.trips].map(id => S.trips.find(t => t.id === id)).filter(Boolean).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  openSheet(`<h2>${esc(v.s.name)}</h2><p class="sub">去過 ${ts.length} 次</p>
    ${ts.map(t => `<button class="res" style="width:100%;text-align:left" data-t="${t.id}"><span><span class="t">${esc(t.title)}</span><br><span class="small muted">${fmtDate(t.start) || '日期未填'}</span></span><span class="muted">›</span></button>`).join('')}`,
    el => el.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { closeSheet(); setTab('trips'); openTrip(b.dataset.t); } }));
}
function applyLayers() {
  const m = { mine: L_mine, plan: L_plan, whs: L_whs, tw: L_tw, city: L_city };
  for (const k in m) { if (S.layers[k] && !map.hasLayer(m[k])) m[k].addTo(map); if (!S.layers[k] && map.hasLayer(m[k])) map.removeLayer(m[k]); }
  $$('#layers button').forEach(b => b.classList.toggle('on', !!S.layers[b.dataset.layer]));
}
$('#layers').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = b.dataset.layer; S.layers[k] = !S.layers[k]; applyLayers();
  if (k === 'tw' && S.layers.tw) map.flyTo([23.7, 120.9], 7, { duration: 1 });
  if (k === 'whs' && S.layers.whs) toast(`共 ${S.whs.length} 處世界遺產，點圓點看介紹`);
});

// ---------- 詳情面板 ----------
function countrySheet(cc) {
  if (!cc) return;
  const st = stats(); const list = S.whs.filter(w => w.ccs.includes(cc));
  const seen = list.filter(w => st.whs.has(w.id)).length;
  const vis = [...(S.vIdx?.cc.get(cc)?.values() || [])].sort((a, b) => a.start.localeCompare(b.start));
  openSheet(`<h2>${esc(G.ccName(cc))}</h2>
    <p class="sub">${vis.length ? `去過 ${vis.length} 次` : '還沒去過'}｜世界遺產 ${list.length} 處，已造訪 ${seen} 處</p>
    ${vis.length ? `<div class="visits">${vis.map(v => `<span><b>${esc(v.year || '—')}</b>${esc(v.title)}</span>`).join('')}</div>` : ''}
    <div style="margin-top:10px">${list.slice(0, 80).map(w => `<button class="res" style="width:100%;text-align:left" data-w="${w.id}"><span><span class="t">${esc(wName(w))}</span><br><span class="small muted">${CAT[w.cat]}｜${w.year} 年列入${st.whs.has(w.id) ? '｜✔ 去過' : ''}</span></span><span class="muted">›</span></button>`).join('') || '<p class="muted">這個國家目前沒有世界遺產。</p>'}</div>`,
    el => el.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) whsSheet(S.whsById.get(+b.dataset.w)); }));
}
function whsSheet(w) {
  const st = stats();
  openSheet(`<h2>${esc(wName(w))}</h2>${w.zh ? `<p class="sub" style="margin:0">${esc(w.name)}</p>` : ''}
    <div class="kv"><span class="badge">${CAT[w.cat]}</span><span class="badge">${w.year} 年列入</span>${w.danger ? '<span class="badge active">瀕危名錄</span>' : ''}${st.whs.has(w.id) ? '<span class="badge done">去過</span>' : ''}</div>
    <p class="sub">${w.ccs.map(G.ccName).map(esc).join('、')}</p>
    <div class="row" style="margin-top:14px">
      <button class="btn seal-btn grow" id="addIt">加入行程</button>
      <a class="btn ghost" href="https://whc.unesco.org/en/list/${w.id}" target="_blank" rel="noopener noreferrer">UNESCO 介紹</a>
    </div>
    <p class="note">${w.zh ? '中文為本 App 的參考譯名，正式名稱以 UNESCO 英文為準。' : '目前只有 UNESCO 官方英文名稱。'}資料為 2026 年第 48 屆世界遺產委員會後的 ${S.whs.length} 處清單。</p>`,
    el => { $('#addIt', el).onclick = () => pickTrip({ name: wName(w), lat: w.lat, lng: w.lng, type: 'whs', ref: w.id, cat: w.cat }); map.flyTo([w.lat, w.lng], Math.max(map.getZoom(), 6), { duration: 1 }); });
}
function curatedSheet(c, type) {
  const sub = type === 'tw' ? `文化部臺灣世界遺產潛力點｜${CAT[c.cat]}（標示位置為約略位置）` : `EIU 2026 全球宜居城市第 ${c.rank} 名${c.score ? `（${c.score} 分）` : ''}｜${G.ccName(c.cc)}`;
  openSheet(`<h2>${esc(c.name)}</h2><p class="sub">${esc(sub)}</p>
    <div class="row" style="margin-top:14px"><button class="btn seal-btn grow" id="addIt">加入行程</button>
    <a class="btn ghost" href="${G.gmapsSearch(c.name, c)}" target="_blank" rel="noopener noreferrer">Google 地圖</a></div>`,
    el => $('#addIt', el).onclick = () => pickTrip({ name: c.name, lat: c.lat, lng: c.lng, type, ref: c.id, cat: type === 'tw' ? c.cat : 'city' }));
}
function spotSheet(t, s) {
  openSheet(`<h2>${esc(s.name)}</h2><p class="sub">${esc(t.title)}｜${TYPE[s.type] || ''}${s.cc ? '｜' + esc(G.ccName(s.cc)) : ''}</p>
    <div class="row" style="margin-top:14px"><button class="btn grow" id="goTrip">打開這趟行程</button>
    <button class="btn ghost" id="near">附近推薦</button></div>`,
    el => { $('#goTrip', el).onclick = () => { closeSheet(); setTab('trips'); openTrip(t.id); }; $('#near', el).onclick = () => nearbySheet(t, s); });
}

// ---------- 搜尋 ----------
$('#searchBtn').onclick = () => searchSheet();
function searchSheet(trip) {
  openSheet(`<h2>${trip ? '加入地點到「' + esc(trip.title) + '」' : '搜尋地點'}</h2>
    <input class="inp" id="q" placeholder="例如：京都、Angkor、太魯閣、哥本哈根" autocomplete="off">
    ${trip ? `<button class="mappick" id="mp">🗺️ 在地圖上點選地點<small>放大地圖，點世界遺產圓點或任何位置，直接加入</small></button>
    <label class="check mainck"><input type="checkbox" id="asMain" ${trip.spots.some(x => x.main) ? '' : 'checked'}><span>加入時設為「主要地點」（之後以它為中心規劃周邊）</span></label>` : ''}
    <div id="qr" style="margin-top:8px"></div>
    ${ONLINE ? `<button class="btn ghost" id="osm" style="width:100%;margin-top:10px">搜尋全世界任何地點（連網）</button>
    <p class="small muted">上方結果來自內建的世界遺產與精選清單，不需連網；按下「搜尋全世界」才會把關鍵字送到 OpenStreetMap。</p>` : `<p class="small muted">可搜尋內建的 ${S.whs.length} 處世界遺產、18 處臺灣潛力點、10 座宜居城市（英文或中文國名都可以）。</p>
    ${trip ? '' : '<button class="btn ghost" id="pinIt" style="width:100%;margin-top:6px">在地圖上點選位置，自己加地點</button>'}`}`, el => {
    const q = $('#q', el), qr = $('#qr', el);
    const local = () => {
      const k = q.value.trim().toLowerCase(); if (!k) { qr.innerHTML = ''; return; }
      const a = [
        ...S.tw.filter(t => t.name.includes(k)).map(t => ({ name: t.name, sub: '臺灣潛力點', lat: t.lat, lng: t.lng, type: 'tw', ref: t.id, cat: t.cat })),
        ...S.cities.filter(c => c.name.includes(k)).map(c => ({ name: c.name, sub: '宜居城市', lat: c.lat, lng: c.lng, type: 'city', ref: c.id, cat: 'city' })),
        ...S.whs.map(w => { const n = w.name.toLowerCase(), z = w.zh || '', zi = z.indexOf(k), i = zi >= 0 ? zi : n.indexOf(k); const sc = i < 0 ? (w.ccs.some(c => G.ccName(c).includes(k)) ? 50 : -1) : (i === 0 ? 0 : /[\s(\-,'’]/.test(n[i - 1]) ? 10 : 30) + n.length / 200; return [sc, w]; }).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 40).map(w => ({ name: wName(w), sub: (w.zh ? w.name.slice(0, 40) + '｜' : '世界遺產｜') + w.ccs.map(G.ccName).join('、'), lat: w.lat, lng: w.lng, type: 'whs', ref: w.id, cat: w.cat }))
      ];
      qr.innerHTML = a.map((r, i) => resRow(r, i)).join('') || '<p class="small muted">內建清單找不到，試試「搜尋全世界」。</p>';
      qr._data = a;
    };
    q.oninput = local; setTimeout(() => q.focus(), 120);
    if ($('#pinIt', el)) $('#pinIt', el).onclick = () => pinMode(trip);
    if ($('#mp', el)) $('#mp', el).onclick = () => mapPick(trip, { main: $('#asMain', el).checked });
    if ($('#osm', el)) $('#osm', el).onclick = async () => {
      if (!q.value.trim()) return toast('先輸入地名');
      qr.innerHTML = '<p class="muted small">搜尋中…</p>';
      try {
        const a = (await G.searchPlaces(q.value.trim())).map(r => ({ name: r.name, sub: r.full, lat: r.lat, lng: r.lng, type: 'place', cat: 'city' }));
        qr._data = a; qr.innerHTML = a.map((r, i) => resRow(r, i)).join('') || '<p class="small muted">找不到這個地點，換個寫法試試。</p>';
      } catch (e) { qr.innerHTML = '<p class="small muted">連不上搜尋服務，請確認網路後再試一次。</p>'; }
    };
    qr.addEventListener('click', e => {
      const b = e.target.closest('[data-i]'); if (!b) return; const r = qr._data[+b.dataset.i];
      if (b.dataset.act === 'see') { closeSheet(); setTab('map'); map.flyTo([r.lat, r.lng], 9, { duration: 1.2 }); return; }
      const spot = { name: r.name, lat: r.lat, lng: r.lng, type: r.type, ref: r.ref, cat: r.cat };
      if (trip && $('#asMain', el)?.checked) spot.main = true;
      trip ? addSpot(trip, spot) : pickTrip(spot);
    });
  });
}
// 在地圖上點一下，自己加地點（不需連網）
function pinMode(trip) {
  closeSheet(); setTab('map');
  toast('在地圖上點一下想去的位置（可先放大）', 5000);
  map.getContainer().style.cursor = 'crosshair';
  map.once('click', e => {
    map.getContainer().style.cursor = '';
    const { lat, lng } = e.latlng.wrap();
    const cc = G.countryAt(lat, lng);
    openSheet(`<h2>這個地點叫什麼？</h2><p class="sub">${cc ? esc(G.ccName(cc)) + '｜' : ''}${lat.toFixed(4)}, ${lng.toFixed(4)}</p>
      <input class="inp" id="pn" placeholder="例如：嵐山竹林、阿嬤推薦的拉麵店">
      <button class="btn seal-btn" id="pa" style="width:100%;margin-top:12px">加入行程</button>`, el => {
      setTimeout(() => $('#pn', el).focus(), 100);
      $('#pa', el).onclick = () => {
        const sp = { name: $('#pn', el).value.trim() || '我的地點', lat, lng, type: 'place', cat: 'city' };
        trip ? addSpot(trip, sp).then(() => { setTab('trips'); openTrip(trip.id); }) : pickTrip(sp);
      };
    });
  });
}
// ---------- 地圖點選：先選主要地點，再點周邊 ----------
let pickMarker = null, pickCircle = null;
function mapPick(t, o = {}) {
  closeSheet(); setTab('map');
  S.picking = { t, main: !!o.main, around: o.around || null, n: 0 };
  if (!S.layers.plan) { S.layers.plan = true; applyLayers(); }
  if (o.around) {
    const a = o.around; map.flyTo([a.lat, a.lng], 14, { duration: 1.2 });
    pickCircle = L.circle([a.lat, a.lng], { radius: 3000, color: '#F2B544', weight: 1.5, dashArray: '4 6', fill: false, interactive: false }).addTo(map);
  } else if (t.spots.length) map.flyToBounds(t.spots.map(s => [s.lat, s.lng]), { padding: [60, 60], maxZoom: 12, duration: 1.2 });
  else if (map.getZoom() < 4) map.flyTo([23.7, 121], 6, { duration: 1 });
  let bar = $('#pickbar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'pickbar'; bar.className = 'pickbar'; document.body.appendChild(bar); }
  bar.hidden = false; pickBar();
}
function pickBar() {
  const p = S.picking, bar = $('#pickbar'); if (!p || !bar) return;
  const what = p.around ? `「${p.around.name}」周邊` : p.main ? '主要地點' : '地點';
  bar.innerHTML = `<span class="grow"><b>點地圖選${esc(what)}</b><small>${p.n ? `已加入 ${p.n} 個｜` : ''}放大後點圓點或任何位置</small></span>
    ${p.around ? '' : `<button class="pk-mode" id="pkm">${p.main ? '★ 主要' : '一般'}</button>`}<button class="btn gold small" id="pkd">完成</button>`;
  $('#pkd', bar).onclick = () => endPick(true);
  if ($('#pkm', bar)) $('#pkm', bar).onclick = () => { p.main = !p.main; pickBar(); };
}
function endPick(back) {
  const p = S.picking; if (!p) return;
  S.picking = null; $('#pickbar') && ($('#pickbar').hidden = true);
  if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
  if (pickCircle) { map.removeLayer(pickCircle); pickCircle = null; }
  closeSheet();
  if (!back) return;
  setTab('trips'); openTrip(p.t.id);
  if (!p.around && p.n && p.t.spots.some(s => s.main)) setTimeout(() => aroundSheet(p.t), 250);
}
// 手指點不準：找畫面上手指附近（約 1 公分內）最近的景點
function nearestAt(latlng, px = 36) {
  const pt = map.latLngToContainerPoint(latlng), b = map.getBounds().pad(.05), out = [];
  const push = (lat, lng, k) => { if (!b.contains([lat, lng])) return; const d = map.latLngToContainerPoint([lat, lng]).distanceTo(pt); if (d < px) out.push([d, k]); };
  if (map.hasLayer(L_plan)) for (const t of S.trips) if (t.status !== 'done') for (const s of t.spots) if (!s.visited) push(s.lat, s.lng, { kind: 'plan', t, s });
  if (map.hasLayer(L_mine) && S.vIdx) for (const v of S.vIdx.place.values()) push(v.s.lat, v.s.lng, { kind: 'mine', v });
  if (map.hasLayer(L_whs)) for (const w of S.whs) push(w.lat, w.lng, { kind: 'whs', w });
  if (map.hasLayer(L_tw)) for (const x of S.tw) push(x.lat, x.lng, { kind: 'tw', x });
  if (map.hasLayer(L_city)) for (const c of S.cities) push(c.lat, c.lng, { kind: 'city', c });
  out.sort((a, b) => a[0] - b[0]); return out[0]?.[1] || null;
}
function openHit(h) {
  if (S.picking) {
    if (h.kind === 'plan') return pickExisting(h.t, h.s);
    const o = h.kind === 'whs' ? { name: wName(h.w), sub: '世界遺產｜' + h.w.ccs.map(G.ccName).join('、'), lat: h.w.lat, lng: h.w.lng, type: 'whs', ref: h.w.id, cat: h.w.cat }
      : h.kind === 'tw' ? { name: h.x.name, sub: '臺灣潛力點', lat: h.x.lat, lng: h.x.lng, type: 'tw', ref: h.x.id, cat: h.x.cat }
      : h.kind === 'city' ? { name: h.c.name, sub: '宜居城市', lat: h.c.lat, lng: h.c.lng, type: 'city', ref: h.c.id, cat: 'city' }
      : { name: h.v.s.name, sub: '去過的地方', lat: h.v.s.lat, lng: h.v.s.lng, type: h.v.s.type, ref: h.v.s.ref, cat: h.v.s.cat };
    return pickCand(o);
  }
  if (h.kind === 'plan') return spotSheet(h.t, h.s);
  if (h.kind === 'mine') return h.v.trips.size > 1 ? placeSheet(h.v) : spotSheet(h.v.t, h.v.s);
  if (h.kind === 'whs') return whsSheet(h.w);
  if (h.kind === 'tw') return curatedSheet(h.x, 'tw');
  if (h.kind === 'city') return curatedSheet(h.c, 'city');
}
function onMapPick(e) {
  if (Date.now() - (S.hitAt || 0) < 400 || Date.now() - (S.pickHitAt || 0) < 400) return;
  if (!S.picking && map.getZoom() < 5) return;
  const h = nearestAt(e.latlng, S.picking ? 30 : 40);
  if (h) return openHit(h);
  if (!S.picking) return;
  const { lat, lng } = e.latlng.wrap();
  pickCand({ name: '', sub: '', lat, lng, type: 'place', cat: 'city', look: true });
}
function pickCand(c) {
  const p = S.picking; if (!p) return;
  S.pickHitAt = Date.now();
  if (pickMarker) map.removeLayer(pickMarker);
  pickMarker = L.marker([c.lat, c.lng], { icon: L.divIcon({ className: '', iconSize: [26, 34], iconAnchor: [13, 32], html: '<div class="pickpin"></div>' }), interactive: false }).addTo(map);
  const cc = G.countryAt(c.lat, c.lng);
  const dist = p.around ? G.fmtKm(G.dist(p.around, c)) : '';
  openSheet(`<h2>${p.around ? '加入周邊地點' : p.main ? '設為主要地點' : '加入這個地點'}</h2>
    <p class="sub" id="pcs">${esc([c.sub, cc && G.ccName(cc), dist && `離${p.around.name} ${dist}`].filter(Boolean).join('｜'))}</p>
    <label class="f" for="pcn">地點名稱</label>
    <input class="inp" id="pcn" value="${esc(c.name)}" placeholder="${c.look && ONLINE ? '查詢地名中…' : '例如：嵐山竹林、阿嬤推薦的拉麵店'}">
    ${c.look && ONLINE ? '<p class="small muted" id="pch">名稱由 OpenStreetMap 依座標查出，可以自己改；只送出座標，不含你的其他資料。</p>' : ''}
    ${p.around ? `<button class="btn seal-btn" id="pcA" style="width:100%;margin-top:12px">加入「${esc(p.around.name)}」周邊</button>`
      : `<div class="row" style="margin-top:12px"><button class="btn ${p.main ? 'seal-btn' : 'ghost'} grow" id="pcM">★ 主要地點</button><button class="btn ${p.main ? 'ghost' : 'seal-btn'} grow" id="pcN">一般地點</button></div>`}
    <p class="small muted" style="margin-top:10px">加入後可以繼續點下一個；全部選完按上方「完成」。</p>`, async el => {
    const add = async main => {
      const sp = { name: $('#pcn', el).value.trim() || '我的地點', lat: c.lat, lng: c.lng, type: c.type, ref: c.ref, cat: c.cat };
      if (main) sp.main = true;
      const before = p.t.spots.length;
      const ok = p.around ? await addAround(p.t, p.around, sp) : await addSpot(p.t, sp);
      if (ok !== false) { p.n++; pickBar(); }
      if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
      const ns = p.t.spots.length > before ? p.t.spots.find(x => x.main && x.lat === sp.lat && x.lng === sp.lng) : null;
      if (main && ns) openSheet(`<h2>★ ${esc(ns.name)}</h2><p class="sub">已設為主要地點。要接著找它附近的高評價景點、餐廳嗎？</p>
        <button class="btn seal-btn" id="fa" style="width:100%;margin-top:12px">⭐ 找附近高評價地點</button>
        <button class="btn ghost" id="fc" style="width:100%;margin-top:8px">繼續在地圖上點選主要地點</button>`, el2 => {
        $('#fa', el2).onclick = () => { endPick(false); aroundSheet(p.t, ns.id); };
        $('#fc', el2).onclick = () => closeSheet();
      });
      if (main && ns) $('#toast')?.classList.remove('show');
    };
    if ($('#pcA', el)) $('#pcA', el).onclick = () => add(false);
    if ($('#pcM', el)) { $('#pcM', el).onclick = () => add(true); $('#pcN', el).onclick = () => add(false); }
    if (c.look && ONLINE) {
      try {
        const r = await G.reverse(c.lat, c.lng); const inp = $('#pcn', el);
        if (inp && !inp.value) inp.value = r.name; inp && (inp.placeholder = '幫這個地點取個名字');
        const sub = $('#pcs', el); if (sub && r.area) sub.textContent = [r.area, sub.textContent].filter(Boolean).join('｜');
      } catch (e) { const i = $('#pcn', el); if (i) i.placeholder = '查不到地名，請自己輸入'; }
    }
  });
}
function pickExisting(t, s) {
  S.pickHitAt = Date.now();
  const p = S.picking;
  if (t !== p.t) return pickCand({ name: s.name, sub: `已在「${t.title}」`, lat: s.lat, lng: s.lng, type: s.type, ref: s.ref, cat: s.cat });
  openSheet(`<h2>${esc(s.name)}</h2><p class="sub">已在這趟行程${s.main ? '｜★ 主要地點' : ''}</p>
    <div class="row" style="margin-top:12px"><button class="btn ${s.main ? 'ghost' : 'seal-btn'} grow" id="tm">${s.main ? '取消主要地點' : '★ 設為主要地點'}</button>
    ${s.main ? '<button class="btn grow" id="ar">點選它的周邊</button>' : ''}</div>`, el => {
    $('#tm', el).onclick = async () => { s.main = !s.main; await saveTrip(t); drawMine(); closeSheet(); toast(s.main ? '已設為主要地點' : '已取消主要地點'); if (s.main) { p.n++; pickBar(); } };
    if ($('#ar', el)) $('#ar', el).onclick = () => { endPick(false); mapPick(t, { around: s }); };
  });
}
// 周邊地點：排在主要地點同一天、緊接在它後面
async function addAround(t, m, sp) {
  if (t.spots.some(s => Math.abs(s.lat - sp.lat) < 1e-4 && Math.abs(s.lng - sp.lng) < 1e-4)) { toast('這個地點已經在行程裡了'); return false; }
  const s = { id: uid(), visited: false, stamp: false, ...sp, day: m.day || 1, plan: m.plan || 'A', near: m.id, cc: G.countryAt(sp.lat, sp.lng) };
  let i = t.spots.indexOf(m); while (i + 1 < t.spots.length && t.spots[i + 1].near === m.id) i++;
  t.spots.splice(i + 1, 0, s); await saveTrip(t); drawMine(); closeSheet();
  toast(`已加入「${m.name}」周邊`); return true;
}
const FAMOUS_K = new Set(['poi', 'kids', 'park', 'indoor']);
const fmtViews = v => v >= 10000 ? (v / 10000).toFixed(v >= 100000 ? 0 : 1) + ' 萬人次' : v.toLocaleString() + ' 人次';
const AROUND = [
  ['poi', '🏞️ 景點', ['tourist_attraction'], 'poi', '景點', 90],
  ['food', '🍜 餐廳', ['restaurant'], 'food', '餐廳', 60],
  ['kids', '🛝 親子', ['amusement_park', 'zoo', 'aquarium', 'playground'], 'playground', '親子景點', 60],
  ['park', '🌳 公園', ['park'], 'park', '公園', 60],
  ['indoor', '🏛️ 室內', ['museum', 'art_gallery', 'aquarium'], 'indoor', '博物館', 90],
  ['cafe', '☕ 咖啡', ['cafe'], 'cafe', '咖啡廳', 40]
];
function goKey() {
  endPick(false); closeSheet(); setTab('settings');
  setTimeout(() => { const k = $('#gk'); if (k) { k.scrollIntoView({ block: 'center' }); k.focus(); } }, 200);
}
function aroundSheet(t, mid) {
  const mains = t.spots.filter(s => s.main);
  if (!mains.length) return openSheet(`<h2>先選主要地點</h2><p class="sub">主要地點是這趟一定要去的地方（例如世界遺產、主題樂園）。選好後，再以它為中心找周邊的景點、餐廳和公園。</p>
    <button class="btn seal-btn" id="go" style="width:100%;margin-top:12px">🗺️ 到地圖上點選主要地點</button>`, el => $('#go', el).onclick = () => mapPick(t, { main: true }));
  const o = S.aroundOpt = S.aroundOpt || { km: 5, kind: 'poi' };
  const m = mains.find(s => s.id === mid) || mains[0];
  const kd = AROUND.find(k => k[0] === o.kind);
  const st = S.settings, inTrip = x => t.spots.some(s => Math.abs(s.lat - x.lat) < 1e-4 && Math.abs(s.lng - x.lng) < 1e-4);
  const built = [...S.whs.map(w => ({ name: wName(w), sub: '世界遺產', lat: w.lat, lng: w.lng, type: 'whs', ref: w.id, cat: w.cat })), ...S.tw.map(x => ({ name: x.name, sub: '臺灣潛力點', lat: x.lat, lng: x.lng, type: 'tw', ref: x.id, cat: x.cat })), ...S.cities.map(c => ({ name: c.name, sub: '宜居城市', lat: c.lat, lng: c.lng, type: 'city', ref: c.id, cat: 'city' }))]
    .map(x => ({ ...x, d: G.dist(m, x) })).filter(x => x.d > 0.05 && x.d <= Math.max(o.km, 30) && !inTrip(x)).sort((a, b) => a.d - b.d).slice(0, 6);
  const kids = t.spots.filter(s => s.near === m.id);
  openSheet(`<h2>規劃周邊地點</h2><p class="sub">以主要地點為中心，找附近值得順遊的地方；加入後會排在同一天、緊接在主要地點後面。</p>
    <label class="f">主要地點</label><div class="chips" id="am">${mains.map(s => `<button class="chip ${s === m ? 'on' : ''}" data-m="${s.id}">★ ${esc(s.name.slice(0, 14))}</button>`).join('')}</div>
    ${kids.length ? `<p class="small muted" style="margin:6px 0 0">已排的周邊：${kids.map(k => esc(k.name)).join('、')}</p>` : ''}
    <button class="mappick" id="amp">🗺️ 在地圖上點選「${esc(m.name.slice(0, 14))}」周邊<small>地圖會放大到它附近，點任何位置就能加入</small></button>
    ${built.length ? `<h3>附近的世界遺產與精選地點</h3>${built.map((x, i) => `<div class="res"><span class="grow"><span class="t">${esc(x.name)}</span><br><span class="small muted">${esc(x.sub)}｜距離 ${G.fmtKm(x.d)}</span></span><button class="btn small seal-btn" data-b="${i}">加入</button></div>`).join('')}` : ''}
    <h3>找附近的</h3>
    <div class="chips" id="ak">${AROUND.map(k => `<button class="chip ${k[0] === o.kind ? 'on' : ''}" data-k="${k[0]}">${k[1]}</button>`).join('')}</div>
    <div class="chips" id="ar" style="margin-top:6px">${[1, 3, 5, 10].map(v => `<button class="chip ${o.km === v ? 'on' : ''}" data-r="${v}">${v} 公里內</button>`).join('')}</div>
    ${ONLINE ? (st.gkey ? `<p class="small muted">Google 評價：只列出 ${st.minRating} 星以上、${st.minCount.toLocaleString()} 則以上評價，依星等排序。</p>
      <button class="btn seal-btn" id="af" style="width:100%">重新搜尋${esc(kd[4])}</button>`
      : FAMOUS_K.has(kd[0]) ? `<p class="small muted">依<b>知名度</b>排序：只列有維基百科條目的地點，用過去一年每月有多少人在維基百科查它來排名（這不是星等評價）。</p>
      <button class="btn ghost" id="af" style="width:100%">重新整理知名${esc(kd[4])}</button>`
      : `<div class="keynote"><b>${esc(kd[4])}多半沒有維基百科條目，沒辦法用知名度排序</b><span>按下面按鈕，用 Google 地圖看附近${esc(kd[4])}的星等與評論數，挑好後回來用「在地圖上點選」加入。</span></div>`)
      : `<div class="keynote"><b>⭐ 這個「點開即用版」不能連網，無法查評價</b><span>請用放在 GitHub 的完整版，並設定 Google 金鑰，就會自動列出 4 星以上、千則評價的地點。現在可先到 Google 地圖看評價，再用上面的「在地圖上點選」加入。</span></div>`}
    <a class="btn ${ONLINE && !st.gkey && !FAMOUS_K.has(kd[0]) ? 'seal-btn' : 'ghost small'}" style="width:100%;margin-top:8px" href="${G.gmapsSearch(kd[4], m)}" target="_blank" rel="noopener noreferrer">在 Google 地圖看附近${esc(kd[4])}評價</a>
    <div id="al" style="margin-top:8px"></div>
    ${ONLINE && !st.gkey ? '<button class="keyhint">想直接看到星等？可以設定 Google 金鑰（選用）</button>' : ''}`, el => {
    const re = () => aroundSheet(t, m.id);
    $('#am', el).onclick = e => { const b = e.target.closest('[data-m]'); if (b) aroundSheet(t, b.dataset.m); };
    $('#ak', el).onclick = e => { const b = e.target.closest('[data-k]'); if (b) { o.kind = b.dataset.k; re(); } };
    $('#ar', el).onclick = e => { const b = e.target.closest('[data-r]'); if (b) { o.km = +b.dataset.r; re(); } };
    $('#amp', el).onclick = () => mapPick(t, { around: m });
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-b]'); if (b) { const x = built[+b.dataset.b]; if (await addAround(t, m, { name: x.name, lat: x.lat, lng: x.lng, type: x.type, ref: x.ref, cat: x.cat }) !== false) re(); return; }
      const f = e.target.closest('[data-f]'); if (f) { const x = el._res[+f.dataset.f]; if (await addAround(t, m, { name: x.name, lat: x.lat, lng: x.lng, type: 'place', cat: 'city', stay: kd[5], rating: x.rating || undefined }) !== false) re(); }
    });
    if ($('#af', el)) $('#af', el).onclick = async () => {
      const al = $('#al', el); al.innerHTML = '<p class="small muted">搜尋中…</p>';
      try {
        if (!st.gkey) al.innerHTML = '<p class="small muted">查詢知名度中…（OpenStreetMap、維基百科，只送出座標與地點名稱）</p>';
        const r = st.gkey ? await G.googleNearby(st.gkey, m, o.km * 1000, kd[2], st.minRating, st.minCount) : await G.famousNearby(m, o.km * 1000, kd[0]);
        const list = r.filter(x => !inTrip(x)).slice(0, 20); el._res = list;
        const fame = x => x.views ? `🔥 每月約 ${fmtViews(x.views)}查詢｜` : '';
        al.innerHTML = list.map((x, i) => `<div class="res"><span class="rank">${i + 1}</span><span class="grow"><span class="t">${esc(x.name)}</span><br><span class="small muted">${x.rating ? `★ ${x.rating}（${x.count.toLocaleString()} 則）｜` : fame(x)}${x.langs ? `${x.langs} 種語言介紹｜` : ''}距離 ${G.fmtKm(x.d)}</span></span>
          <span class="row" style="flex-wrap:nowrap"><a class="btn ghost small" href="${x.url || G.gmapsSearch(x.name, x)}" target="_blank" rel="noopener noreferrer" title="在 Google 地圖看評價">評價</a><button class="btn small seal-btn" data-f="${i}">加入</button></span></div>`).join('')
          + (list.length && !st.gkey ? '<p class="small muted">「評價」會打開 Google 地圖，可以看到這個地點的星等與評論數。</p>' : '')
          || `<p class="small muted">${o.km} 公里內沒有${st.gkey ? '符合條件' : '有維基百科條目'}的${esc(kd[4])}，試試放大距離${st.gkey ? '，或到設定調低評價門檻' : ''}。</p>`;
      } catch (err) { al.innerHTML = `<p class="small muted">查詢失敗${st.gkey ? `（${esc(String(err.message || '').slice(0, 60))}）。請確認金鑰已啟用 Places API (New)、已綁定帳單，且網站限制有加入 ${esc(location.origin)}/*` : `（${esc(String(err.message || '').slice(0, 40))}）。OpenStreetMap 查詢服務偶爾忙碌，請過一分鐘再按「重新整理」`}。</p>`; }
    };
    if ($('#gokey', el)) $('#gokey', el).onclick = goKey;
    if (ONLINE && $('#af', el)) $('#af', el).click();
    if (!st.gkey && ONLINE) { const k = el.querySelector('.keyhint'); if (k) k.onclick = goKey; }
  });
}
const resRow = (r, i) => `<div class="res"><span class="grow"><span class="t">${esc(r.name)}</span><br><span class="small muted">${esc((r.sub || '').slice(0, 70))}</span></span>
  <span class="row" style="flex-wrap:nowrap"><button class="btn ghost small" data-i="${i}" data-act="see">看</button><button class="btn small seal-btn" data-i="${i}" data-act="add">加入</button></span></div>`;

// ---------- 行程 ----------
function pickTrip(spot) {
  const open = S.trips.filter(t => t.status !== 'done');
  openSheet(`<h2>加入哪一趟行程？</h2><p class="sub">${esc(spot.name)}</p>
    <div style="margin-top:10px">${open.map(t => `<button class="res" style="width:100%;text-align:left" data-t="${t.id}"><span><span class="t">${esc(t.title)}</span><br><span class="small muted">${fmtDate(t.start)}｜${t.spots.length} 個地點</span></span><span>＋</span></button>`).join('')}</div>
    <button class="btn seal-btn" id="nt" style="width:100%;margin-top:12px">建立新行程並加入</button>`, el => {
    el.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) addSpot(S.trips.find(t => t.id === b.dataset.t), spot); });
    $('#nt', el).onclick = () => tripForm(null, t => addSpot(t, spot));
  });
}
async function addSpot(t, sp) {
  if (t.spots.some(s => Math.abs(s.lat - sp.lat) < 1e-4 && Math.abs(s.lng - sp.lng) < 1e-4)) { toast('這個地點已經在行程裡了'); return; }
  const s = { id: uid(), visited: t.status === 'done', stamp: false, day: null, ...sp, cc: G.countryAt(sp.lat, sp.lng) };
  t.spots.push(s); await saveTrip(t); drawMine(); closeSheet();
  toast(`已加入「${t.title}」`);
  if (S.tab === 'trips') openTrip(t.id);
}
function tripForm(t, after) {
  const isNew = !t; t = t || { id: uid(), title: '', start: '', end: '', status: 'plan', members: S.members.map(m => m.id), spots: [], checklist: DEFAULT_CHECK.map(x => ({ t: x, done: false })), photos: [], created: Date.now() };
  openSheet(`<h2>${isNew ? '新增行程' : '編輯行程'}</h2>
    <label class="f" for="tt">行程名稱</label><input class="inp" id="tt" value="${esc(t.title)}" placeholder="例如：2027 春假 京都奈良">
    <div class="row"><div class="grow"><label class="f" for="ts">出發日</label><input class="inp" type="date" id="ts" value="${t.start}"></div>
    <div class="grow"><label class="f" for="te">回程日</label><input class="inp" type="date" id="te" value="${t.end}"></div></div>
    <label class="f" for="hn">住宿名稱（長輩安心卡用，可之後再填）</label><input class="inp" id="hn" value="${esc(t.hotel?.name || '')}" placeholder="例如：京都站前飯店">
    <label class="f" for="ha">住宿地址（建議用當地文字，可從訂房確認信複製）</label><input class="inp" id="ha" value="${esc(t.hotel?.address || '')}">
    <div class="row"><div class="grow"><label class="f" for="hp">住宿電話</label><input class="inp" id="hp" value="${esc(t.hotel?.phone || '')}" inputmode="tel"></div>
    <div class="grow"><label class="f" for="ec">緊急聯絡人與電話</label><input class="inp" id="ec" value="${esc(t.contact?.name || '')}" placeholder="例如：兒子 0912…"></div></div>
    <label class="f">一起去的家人</label><div class="chips" id="tm">${S.members.map(m => `<button class="chip ${t.members.includes(m.id) ? 'on' : ''}" data-m="${m.id}">${m.emoji} ${esc(m.name)}</button>`).join('')}</div>
    <p class="small muted" style="margin:8px 0 4px">還有誰同行？點一下加入（會一起存進家人名單）</p>
    <div class="chips" id="qadd">${QUICK.filter(q => !S.members.some(m => m.name === q[0])).map(q => `<button class="chip add" data-q="${q[0]}">＋ ${q[1]} ${q[0]}</button>`).join('')}<button class="chip add" id="qcus">＋ 自行輸入</button></div>
    <div id="qform" class="qform" hidden>
      <div class="row"><input class="inp grow" id="qn" placeholder="稱呼，例如：外婆、小姑、阿明" maxlength="12"><select class="inp" id="qp" style="width:auto">${Object.entries(F.PACE).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
      <button class="btn small" id="qok" style="margin-top:8px">加入</button>
    </div>
    <div class="row" style="margin-top:18px"><button class="btn seal-btn grow" id="sv">${isNew ? '建立行程' : '儲存'}</button>${isNew ? '' : '<button class="btn ghost" id="del">刪除</button>'}</div>`, el => {
    $('#tm', el).onclick = e => { const b = e.target.closest('[data-m]'); if (b) b.classList.toggle('on'); };
    const addMember = async (name, pace, emoji) => {
      if (!name) return toast('請輸入稱呼');
      let m = S.members.find(x => x.name === name);
      if (!m) { m = { id: uid(), name, emoji: emoji || ({ adult: '🧑', elder: '🧓', kid: '🧒', toddler: '👶', stroller: '👶', wheelchair: '🧑‍🦽' })[pace] || '🧑', color: COLORS[S.members.length % COLORS.length], pace }; S.members.push(m); await saveMembers(); }
      $('#tm', el).insertAdjacentHTML('beforeend', `<button class="chip on" data-m="${m.id}">${m.emoji} ${esc(m.name)}</button>`);
      toast(`已加入 ${name}，可在「家人與設定」調整體力與時段`);
    };
    $('#qadd', el).onclick = e => {
      const b = e.target.closest('[data-q]');
      if (b) { const q = QUICK.find(x => x[0] === b.dataset.q); addMember(q[0], q[2], q[1]); b.remove(); return; }
      if (e.target.closest('#qcus')) { $('#qform', el).hidden = false; $('#qn', el).focus(); }
    };
    $('#qok', el).onclick = () => { const n = $('#qn', el).value.trim(); addMember(n, $('#qp', el).value); $('#qn', el).value = ''; $('#qform', el).hidden = true; };
    $('#sv', el).onclick = async () => {
      t.title = $('#tt', el).value.trim() || '未命名的旅程'; t.start = $('#ts', el).value; t.end = $('#te', el).value;
      if (t.start && t.end && t.end < t.start) return toast('回程日不能早於出發日');
      t.members = $$('#tm .on', el).map(b => b.dataset.m);
      t.hotel = { name: $('#hn', el).value.trim(), address: $('#ha', el).value.trim(), phone: $('#hp', el).value.trim() };
      t.contact = { name: $('#ec', el).value.trim() };
      if (isNew) S.trips.push(t);
      await saveTrip(t); closeSheet(); drawMine();
      after ? after(t) : (setTab('trips'), openTrip(t.id));
    };
    if (!isNew) $('#del', el).onclick = async () => {
      if (!(await askConfirm(`刪除「${t.title}」？這趟的照片也會一起刪除，無法復原。`, '刪除'))) return;
      for (const p of t.photos || []) await db.delPhoto(p.id);
      await db.delTrip(t.id); await SY.markDeleted(t.id); S.trips = S.trips.filter(x => x.id !== t.id); closeSheet(); drawMine(); renderTrips();
    };
  });
}
const PRIVACY_HTML = `<div class="privacy">
  <b>🔒 你的資料只存在你的手機</b>
  <ul>
    <li>行程、照片、家人資料都只存在這支手機的瀏覽器裡，不會上傳到這個連結或任何伺服器。</li>
    <li>別人打開同一個連結，看到的是一份空白的旅印，看不到你的任何內容。</li>
    <li>你可以隨時在「成就 → 家人與設定」匯出備份檔，自己下載保存；換手機時再匯入即可。</li>
    <li>清除瀏覽器資料或刪除主畫面的旅印，紀錄會一起消失，請定期備份。</li>
    <li>只有你自己存出去的影片、圖片、備份檔、家庭同步檔，以及你主動分享到行程廣場的行程，才會離開這支手機。</li>
  </ul></div>`;
const STATUS = { plan: '規劃中', go: '旅途中', done: '已完成' };

function coverOf(t) { const ps = t.photos || []; return ps.find(p => p.pick) || ps[0] || null; }
function renderTrips() {
  const pg = $('#page-trips'); S.openTrip = null; killMini();
  const seg = S.tripSeg, list = S.trips.filter(t => t.status === seg).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  pg.innerHTML = `<div class="page-head"><div><h1>行程</h1><p class="sub">先規劃，出發時打勾，回來就完成插旗</p></div><button class="btn seal-btn" id="newT">＋ 新行程</button></div>
    <button class="backfill" id="bfT">📷 補登以前的旅程<small>輸入去過的地方、上傳幾張照片，直接插旗</small></button>
    <div class="seg">${['plan', 'go', 'done'].map(k => `<button data-s="${k}" class="${seg === k ? 'on' : ''}">${STATUS[k]}（${S.trips.filter(t => t.status === k).length}）</button>`).join('')}</div>
    <div class="tcards">${list.map(t => {
    const c = coverOf(t); const ccs = [...new Set(t.spots.map(s => s.cc).filter(Boolean))].map(G.ccName);
    const done = t.spots.filter(s => s.visited).length;
    return `<button class="tcard ${c ? 'has' : ''}" data-id="${t.id}" ${c ? `style="--bg:url(${urlOf(c)})"` : ''}>
      ${c ? '' : `<span class="tc-map">${esc(ccs[0] || t.title.slice(0, 2))}</span>`}
      <span class="tc-body"><span class="badge ${t.status}">${STATUS[t.status]}</span>
      <b>${esc(t.title)}</b>
      <span class="tc-meta">${t.start ? fmtDate(t.start) + (t.end ? ' 至 ' + fmtDate(t.end) : '') : '還沒設定日期'}｜${t.spots.length} 個地點${ccs.length ? '｜' + esc(ccs.slice(0, 3).join('、')) : ''}</span>
      ${t.status !== 'plan' && t.spots.length ? `<span class="tc-bar"><i style="width:${done / t.spots.length * 100}%"></i></span>` : ''}</span></button>`;
  }).join('')}</div>
    ${list.length ? '' : `<div class="empty"><div class="seal">旅<br>印</div>${seg === 'plan' ? '還沒有規劃中的行程。按「新行程」開始，或到「廣場」看看別人怎麼玩。' : seg === 'go' ? '出發當天，在行程裡按「出發」，就會出現在這裡。' : '完成的旅程會插上金色旗子，出現在這裡。'}</div>`}`;
  $('#newT', pg).onclick = () => tripForm();
  $('#bfT', pg).onclick = () => backfillSheet();
  pg.querySelector('.seg').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { S.tripSeg = b.dataset.s; renderTrips(); } };
  $$('.tcard', pg).forEach(b => b.onclick = () => openTrip(b.dataset.id));
}
function openTrip(id) {
  const t = S.trips.find(x => x.id === id); if (!t) return renderTrips();
  S.openTrip = id; killMini(); const pg = $('#page-trips');
  const nDays = Math.max(1, ...t.spots.map(s => s.day || 1));
  const days = []; for (let d = 1; d <= nDays; d++) days.push(activeSpots(t, d));
  const photos = t.photos || [];
  const mem = S.members.filter(m => t.members.includes(m.id));
  const fav = kidFavs(t);
  pg.innerHTML = `<button class="back" id="bk">‹ 全部行程</button>
    <div class="page-head"><div><h1>${esc(t.title)}</h1><p class="sub">${t.start ? fmtDate(t.start) + (t.end ? ' 至 ' + fmtDate(t.end) : '') : '還沒設定日期'}｜${mem.map(m => m.emoji).join('')}</p></div>
    <button class="btn ghost small" id="ed">編輯</button></div>
    <span class="badge ${t.status}">${STATUS[t.status]}</span>
    <div class="minimap" id="mini"></div>
    ${t.status !== 'done' ? `<div class="flow">
      <button id="fl1"><b>1</b><span>選主要地點<small>${t.spots.filter(s => s.main).length ? `已選 ${t.spots.filter(s => s.main).length} 個` : '在地圖上點選'}</small></span></button>
      <button id="fl2"><b>2</b><span>規劃周邊<small>${t.spots.filter(s => s.near).length ? `已排 ${t.spots.filter(s => s.near).length} 個` : '景點、餐廳、公園'}</small></span></button>
      <button id="fl3" ${t.spots.length < 2 ? 'disabled' : ''}><b>3</b><span>排路線<small>分天、算順序</small></span></button>
    </div>` : ''}
    <div class="tools">
      <button id="vote"><span>🗳️</span>孩子投票</button>
      <button id="elder"><span>🪪</span>長輩安心卡</button>
      <button id="share"><span>🌏</span>分享到廣場</button>
    </div>
    <div class="row">
      <button class="btn grow" id="addS">＋ 加入地點</button>
      <button class="btn ghost" id="opt" ${t.spots.length < 2 ? 'disabled' : ''}>自動排路線</button>
    </div>
    ${days.map((ds, i) => dayHTML(t, i + 1, ds, mem, fav)).join('')}
    ${t.spots.length ? '' : '<div class="empty">先加入想去的地點，可以從地圖上點世界遺產，或用搜尋。</div>'}
    <div class="row" style="margin-top:18px">
      ${t.status === 'plan' ? '<button class="btn seal-btn grow" id="go">出發！</button>' : ''}
      ${t.status !== 'done' ? '<button class="btn gold grow" id="fin">完成旅程，插上旗子</button>' : '<button class="btn ghost grow" id="reopen">改回規劃中</button>'}
    </div>
    <h2>照片</h2>
    <div class="panel"><div class="row"><span class="grow">${photos.length} 張照片${photos.length ? `，精選 ${photos.filter(p => p.pick).length} 張` : ''}</span>
      <label class="btn small" for="pf">匯入照片</label><input type="file" id="pf" accept="image/*" multiple hidden></div>
      ${photos.length ? `<div class="row" style="margin-top:10px"><button class="btn ghost small grow" id="pick">自動挑精選照片</button><button class="btn ghost small grow" id="alb">看這趟相簿</button></div>` : '<p class="small muted">照片只存在這支手機。有拍攝地點的照片會自動對到最近的景點。</p>'}
      <div class="progress" id="pp" hidden><i></i></div></div>
    ${ONLINE ? `<h2>天氣</h2>
    <div class="panel" id="wx"><p class="small muted">${t.start && t.spots.length ? '按下後查詢第一個地點在旅行期間的天氣（連網，只送出座標與日期）。' : '設定出發日並加入地點後即可查詢。'}</p>
      ${t.start && t.spots.length ? '<button class="btn ghost small" id="wxb">查天氣</button>' : ''}</div>` : (t.spots.length ? `<h2>天氣</h2><div class="panel"><a class="btn ghost small" href="https://www.google.com/search?q=${encodeURIComponent(t.spots[0].name + ' 天氣')}" target="_blank" rel="noopener noreferrer">到 Google 查 ${esc(t.spots[0].name.slice(0, 24))} 的天氣</a></div>` : '')}
    <h2>行前清單</h2>
    <div class="panel" id="ck">${t.checklist.map((c, i) => `<label class="check ${c.done ? 'done' : ''}"><input type="checkbox" data-c="${i}" ${c.done ? 'checked' : ''}><span class="grow">${esc(c.t)}</span><button class="kebab" data-x="${i}" aria-label="刪除">×</button></label>`).join('')}
      <div class="row" style="margin-top:8px"><input class="inp grow" id="ckn" placeholder="新增項目"><button class="btn small" id="cka">加入</button></div>
      <p class="small muted" style="margin-bottom:0">已完成 ${t.checklist.filter(c => c.done).length}／${t.checklist.length}</p></div>`;
  $('#bk', pg).onclick = renderTrips;
  $('#ed', pg).onclick = () => tripForm(t);
  $('#addS', pg).onclick = () => searchSheet(t);
  $('#opt', pg).onclick = () => optimizeSheet(t);
  if ($('#fl1', pg)) { $('#fl1', pg).onclick = () => mapPick(t, { main: true }); $('#fl2', pg).onclick = () => aroundSheet(t); $('#fl3', pg).onclick = () => optimizeSheet(t); }
  $('#vote', pg).onclick = () => voteSheet(t);
  $('#elder', pg).onclick = () => elderSheet(t);
  $('#share', pg).onclick = () => publishSheet(t);
  pg.querySelectorAll('.kebab[data-s]').forEach(b => b.onclick = () => spotMenu(t, t.spots.find(s => s.id === b.dataset.s)));
  pg.querySelectorAll('.dayact [data-act]').forEach(b => b.onclick = () => ({ gen3: gen3Sheet, sch: scheduleSheet, near: nearSheet, plan: planSheet, split: splitSheet, alt: (t, d) => { const ds = activeSpots(t, d); if (!ds.length) return toast('這天還沒有地點'); altSheet(t, ds[0], true); } })[b.dataset.act](t, +b.dataset.d));
  if ($('#go', pg)) $('#go', pg).onclick = async () => { t.status = 'go'; await saveTrip(t); toast('一路順風！在景點按 ⋯ 可以打勾、蓋章'); openTrip(t.id); };
  if ($('#fin', pg)) $('#fin', pg).onclick = () => finishTrip(t);
  if ($('#reopen', pg)) $('#reopen', pg).onclick = async () => { t.status = 'plan'; await saveTrip(t); drawMine(); openTrip(t.id); };
  $('#pf', pg).onchange = e => addPhotos(t, [...e.target.files]);
  if ($('#pick', pg)) $('#pick', pg).onclick = async () => { await doPick(t); openTrip(t.id); toast('已挑好精選照片，可在相簿調整'); };
  if ($('#alb', pg)) $('#alb', pg).onclick = () => { setTab('album'); tripAlbum(t.id); };
  if ($('#wxb', pg)) $('#wxb', pg).onclick = () => loadWeather(t);
  $('#ck', pg).addEventListener('change', async e => { const i = e.target.dataset.c; if (i != null) { t.checklist[i].done = e.target.checked; await saveTrip(t); e.target.closest('.check').classList.toggle('done', e.target.checked); } });
  $('#ck', pg).addEventListener('click', async e => { const b = e.target.closest('[data-x]'); if (b) { e.preventDefault(); t.checklist.splice(+b.dataset.x, 1); await saveTrip(t); openTrip(t.id); } });
  $('#cka', pg).onclick = async () => { const v = $('#ckn', pg).value.trim(); if (!v) return; t.checklist.push({ t: v, done: false }); await saveTrip(t); openTrip(t.id); };
  drawMini(t, days);
}
// ---------- 每天的設定：備案、分頭行動 ----------
const dayCfg = (t, d) => { t.dayCfg = t.dayCfg || {}; return (t.dayCfg[d] = t.dayCfg[d] || { mode: 'A', start: '', split: null }); };
function activeSpots(t, d) { const c = dayCfg(t, d); return t.spots.filter(s => (s.day || 1) === d && (s.plan || 'A') === c.mode); }
const GROUP = (c, g) => g === 'a' ? (c.split?.aLabel || '長輩線') : g === 'b' ? (c.split?.bLabel || '親子線') : '全員';
function groupSpots(ds, g) { return ds.filter(s => !s.group || s.group === 'all' || s.group === g); }
function groupMembers(t, c, g) { const ids = g === 'a' ? c.split.a : c.split.b; return S.members.filter(m => ids.includes(m.id)); }
function paceHTML(ds, mem) {
  if (!ds.length || !mem.length) return '';
  const ld = F.dayLoad(ds); const tips = F.daySuggest(ld, mem);
  return `<div class="pace" aria-label="全家體力">${mem.map(m => { const pc = F.memberLoad(ld, m.pace); return `<span class="pc ${pc > 100 ? 'over' : pc > 80 ? 'warn' : ''}" title="${esc(m.name)}：${pc}%"><em>${m.emoji}</em><i><b style="width:${Math.min(100, pc)}%"></b></i><small>${pc}%</small></span>`; }).join('')}</div>
    <p class="pace-sum">約 ${ld.hours.toFixed(1)} 小時｜步行約 ${ld.km.toFixed(1)} 公里</p>${tips.map(x => `<p class="pace-tip">${esc(x)}</p>`).join('')}`;
}
function dayHTML(t, d, ds, mem, fav) {
  const c = dayCfg(t, d);
  const bCount = t.spots.filter(s => (s.day || 1) === d && (s.plan || 'A') !== c.mode).length;
  const sp = c.split?.on;
  if (t.status === 'done') return `<div class="day"><b>第 ${d} 天</b></div>` + (ds.map((s, j) => `<div class="spot v"><span class="n">✓</span>
    <span><span class="t">${esc(s.name)}</span><br><span class="m">${TYPE[s.type] || ''}${s.cc ? '｜' + esc(G.ccName(s.cc)) : ''}</span></span>
    <button class="kebab" data-s="${s.id}" aria-label="更多">⋯</button></div>`).join('') || '<p class="small muted">這天沒有地點。</p>');
  const head = `<div class="day"><b>第 ${d} 天${c.mode === 'B' ? ' <span class="planb">備案</span>' : ''}</b>${ds.length ? `<a class="btn ghost small" href="${G.gmapsDir(ds)}" target="_blank" rel="noopener noreferrer">Google 導航</a>` : ''}</div>
    <div class="dayact"><button data-act="gen3" data-d="${d}" class="gen3">👪 三代同堂</button><button data-act="sch" data-d="${d}">🕘 時刻表</button><button data-act="near" data-d="${d}">📍 周邊找</button><button data-act="plan" data-d="${d}" class="${c.mode === 'B' ? 'on' : ''}">🌧️ ${c.mode === 'B' ? '用備案中' : bCount ? `備案 ${bCount}` : '備案'}</button><button data-act="split" data-d="${d}" class="${sp ? 'on' : ''}">👥 ${sp ? '分頭中' : '分頭行動'}</button><button data-act="alt" data-d="${d}">🌿 輕鬆替代</button></div>`;
  const pace = sp ? ['a', 'b'].map(g => `<p class="grp-h">${esc(GROUP(c, g))}</p>${paceHTML(groupSpots(ds, g), groupMembers(t, c, g))}`).join('') + (c.split.meetTime || c.split.meetPlace ? `<p class="meet">🤝 會合：${esc(c.split.meetTime || '')} ${esc(c.split.meetPlace || '')}</p>` : '') : paceHTML(ds, mem);
  const list = ds.map((s, j) => `${j ? `<div class="leg">↓ 直線約 ${G.fmtKm(G.dist(ds[j - 1], s))}</div>` : ''}<div class="spot ${s.visited ? 'v' : ''} ${s.main ? 'main' : ''} ${s.near ? 'sub' : ''}"><span class="n">${s.visited ? '✓' : j + 1}</span>
    <span>${s.near ? `<span class="nearof">↳ ${esc(t.spots.find(x => x.id === s.near)?.name || '主要地點')} 周邊</span>` : ''}<span class="t">${s.main ? '<span class="star">★</span>' : ''}${esc(s.name)}${fav.has(s.id) ? ' <span class="fav">孩子最愛</span>' : ''}${sp && s.group && s.group !== 'all' ? ` <span class="grp g-${s.group}">${esc(GROUP(c, s.group))}</span>` : ''}</span><br><span class="m">${TYPE[s.type] || ''}${s.cc ? '｜' + esc(G.ccName(s.cc)) : ''}｜停留 ${Math.round(F.stayOf(s) / 6) / 10} 小時${s.rating ? `｜★ ${s.rating}` : ''}</span></span>
    <button class="kebab" data-s="${s.id}" aria-label="更多">⋯</button></div>`).join('') || `<p class="small muted">${c.mode === 'B' ? '備案還沒有地點，按「周邊找」加入。' : '這天還沒有地點。'}</p>`;
  return head + pace + list;
}
function scheduleSheet(t, d) {
  const c = dayCfg(t, d), ds = activeSpots(t, d);
  const mem = S.members.filter(m => t.members.includes(m.id));
  const icon = { go: '🚌', stay: '📍', meal: '🍱', nap: '😴', rest: '🚻' };
  const block = (spots, members, label) => {
    const r = F.schedule(spots, members, c.start);
    return `${label ? `<h3 style="margin-top:14px">${esc(label)}</h3>` : ''}${r.warn.map(w => `<p class="pace-tip">${esc(w)}</p>`).join('')}
      <ol class="sched">${r.items.map(it => `<li class="k-${it.type}"><time>${F.hhmm(it.start)}</time><span>${icon[it.type]} ${esc(it.label)}</span></li>`).join('')}<li class="k-end"><time>${F.hhmm(r.end)}</time><span>🏨 回住宿</span></li></ol>`;
  };
  const sp = c.split?.on;
  openSheet(`<h2>第 ${d} 天時刻表${c.mode === 'B' ? '（備案）' : ''}</h2>
    <p class="sub">依每位家人的出門、回住宿、午睡時段自動排出；交通時間是估算，出發前請再用導航確認。</p>
    <label class="f" for="st0">出發時間</label><input class="inp" type="time" id="st0" value="${esc(c.start || F.hhmm(Math.max(...mem.map(m => F.toMin(F.ruleOf(m).out)), 510)))}">
    <div id="schb">${ds.length ? (sp ? ['a', 'b'].map(g => block(groupSpots(ds, g), groupMembers(t, c, g), GROUP(c, g))).join('') + (c.split.meetTime ? `<p class="meet">🤝 ${esc(c.split.meetTime)} 在 ${esc(c.split.meetPlace || '約定地點')} 會合</p>` : '') : block(ds, mem)) : '<p class="muted">這天還沒有地點。</p>'}</div>
    <p class="small muted">家人的時段可以在「成就 → 家人與設定」裡調整。</p>`, el => {
    $('#st0', el).onchange = async e => { c.start = e.target.value; await saveTrip(t); scheduleSheet(t, d); };
  });
}
const NEAR = [['playground', '🛝 遊戲場', '遊戲場'], ['park', '🌳 公園', '公園'], ['indoor', '🏛️ 室內景點', '博物館'], ['cafe', '☕ 咖啡廳', '咖啡廳'], ['toilets', '🚻 廁所', '廁所'], ['access', '♿ 無障礙', '無障礙廁所'], ['food', '🍜 餐廳', '餐廳']];
const NEAR_STAY = { playground: 45, park: 60, indoor: 90, cafe: 40, toilets: 10, access: 15, food: 60 };
function nearSheet(t, d, target) {
  const c = dayCfg(t, d); const all = t.spots.filter(s => (s.day || 1) === d);
  const anchors = all.length ? all : t.spots;
  if (!anchors.length) return toast('先加入地點，才能找周邊');
  let kind = 'playground', anchor = anchors[0], plan = target || c.mode, group = 'all';
  openSheet(`<h2>第 ${d} 天周邊找</h2><p class="sub">替長輩或孩子找附近能休息、放電的地方，挑了就插進行程。</p>
    <label class="f">要找什麼</label><div class="chips" id="nk">${NEAR.map(([k, l]) => `<button class="chip ${k === kind ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <label class="f" for="na">在哪個地點附近</label><select class="inp" id="na">${anchors.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select>
    <label class="f">加到</label><div class="chips" id="np"><button class="chip ${plan === 'A' ? 'on' : ''}" data-p="A">主行程</button><button class="chip ${plan === 'B' ? 'on' : ''}" data-p="B">雨天／太累備案</button></div>
    ${c.split?.on ? `<div class="chips" id="ng" style="margin-top:6px">${['all', 'a', 'b'].map(g => `<button class="chip ${g === group ? 'on' : ''}" data-g="${g}">${esc(GROUP(c, g))}</button>`).join('')}</div>` : ''}
    ${ONLINE ? `<label class="f" for="nr">距離：<b id="nrv">0.8</b> 公里內</label><input type="range" id="nr" min="0.2" max="3" step="0.1" value="0.8" style="width:100%">
    <button class="btn seal-btn" id="ngo" style="width:100%;margin-top:8px">搜尋（OpenStreetMap，連網）</button>` : `<div class="row" style="margin-top:12px"><a class="btn seal-btn grow" id="ngl" target="_blank" rel="noopener noreferrer">在 Google 地圖找</a></div>
    <p class="note">點開即用版不能連網，請在 Google 地圖找好後，用「加入地點 → 在地圖上點選位置」加入。完整版可直接在這裡搜尋並加入。</p>`}
    <div id="nl2" style="margin-top:8px"></div>`, el => {
    const gl = () => { const a = $('#ngl', el); if (a) a.href = G.gmapsSearch(NEAR.find(x => x[0] === kind)[2], anchor); };
    gl();
    $('#nk', el).onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; $$('#nk .chip', el).forEach(x => x.classList.toggle('on', x === b)); gl(); };
    $('#na', el).onchange = e => { anchor = anchors[+e.target.value]; gl(); };
    $('#np', el).onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; plan = b.dataset.p; $$('#np .chip', el).forEach(x => x.classList.toggle('on', x === b)); };
    if ($('#ng', el)) $('#ng', el).onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; group = b.dataset.g; $$('#ng .chip', el).forEach(x => x.classList.toggle('on', x === b)); };
    if ($('#nr', el)) $('#nr', el).oninput = e => $('#nrv', el).textContent = e.target.value;
    if ($('#ngo', el)) $('#ngo', el).onclick = async () => {
      const box = $('#nl2', el); box.innerHTML = '<p class="small muted">搜尋中…</p>';
      try {
        const list = await G.overpassNearby(anchor, +$('#nr', el).value * 1000, kind); box._d = list;
        box.innerHTML = list.map((p, i) => `<div class="res"><span class="grow"><span class="t">${esc(p.name)}</span><br><span class="small muted">${G.fmtKm(p.d)}${p.wheel ? '｜♿ 無障礙' : ''}</span></span><button class="btn small seal-btn" data-i="${i}">加入</button></div>`).join('') || '<p class="small muted">這個範圍內找不到，把距離拉大試試。</p>';
      } catch (e) { box.innerHTML = '<p class="small muted">連不上 OpenStreetMap，請稍後再試。</p>'; }
    };
    $('#nl2', el).onclick = async e => {
      const b = e.target.closest('[data-i]'); if (!b) return; const p = $('#nl2', el)._d[+b.dataset.i];
      const sp = { id: uid(), visited: false, stamp: false, name: p.name, lat: p.lat, lng: p.lng, type: kind === 'food' ? 'food' : 'poi', cat: kind === 'park' ? 'n' : 'city', day: d, plan, group, stay: NEAR_STAY[kind], cc: G.countryAt(p.lat, p.lng) };
      const ai = t.spots.indexOf(anchor); t.spots.splice(ai >= 0 ? ai + 1 : t.spots.length, 0, sp);
      await saveTrip(t); drawMine(); S.dirty = true; b.disabled = true; b.textContent = '已加入'; toast(`已加入第 ${d} 天${plan === 'B' ? '備案' : ''}`);
    };
  });
}
function planSheet(t, d) {
  const c = dayCfg(t, d); const bs = t.spots.filter(s => (s.day || 1) === d && s.plan === 'B'); const as = t.spots.filter(s => (s.day || 1) === d && (s.plan || 'A') === 'A');
  openSheet(`<h2>第 ${d} 天備案</h2><p class="sub">下雨或大家太累時，一鍵換成備案；時刻表和體力條會跟著重算。</p>
    <div class="seg" id="pm"><button data-m="A" class="${c.mode === 'A' ? 'on' : ''}">主行程（${as.length}）</button><button data-m="B" class="${c.mode === 'B' ? 'on' : ''}">備案（${bs.length}）</button></div>
    <h3>備案地點</h3>${bs.map(s => `<div class="res"><span class="grow">${esc(s.name)}</span><button class="btn ghost small" data-mv="${s.id}">移回主行程</button></div>`).join('') || '<p class="small muted">還沒有備案地點。</p>'}
    <div class="row" style="margin-top:12px"><button class="btn seal-btn grow" id="pn">找室內備案（周邊找）</button></div>
    <p class="small muted">也可以在主行程地點的「⋯」選單，把它移到備案。</p>`, el => {
    $('#pm', el).onclick = async e => { const b = e.target.closest('[data-m]'); if (!b) return; c.mode = b.dataset.m; await saveTrip(t); closeSheet(); openTrip(t.id); toast(c.mode === 'B' ? `第 ${d} 天改用備案` : `第 ${d} 天改回主行程`); };
    el.addEventListener('click', async e => { const b = e.target.closest('[data-mv]'); if (!b) return; t.spots.find(s => s.id === b.dataset.mv).plan = 'A'; await saveTrip(t); planSheet(t, d); });
    $('#pn', el).onclick = () => nearSheet(t, d, 'B');
  });
}
function splitSheet(t, d) {
  const c = dayCfg(t, d); const mem = S.members.filter(m => t.members.includes(m.id));
  const cur = c.split || { on: false, aLabel: '長輩線', bLabel: '親子線', a: mem.filter(m => m.pace === 'elder').map(m => m.id), b: mem.filter(m => m.pace !== 'elder').map(m => m.id), meetTime: '15:00', meetPlace: '' };
  const ds = activeSpots(t, d);
  openSheet(`<h2>第 ${d} 天分頭行動</h2><p class="sub">長輩慢慢逛、孩子去放電，約好時間地點再會合。各線的體力和時刻表會分開算。</p>
    <div class="g3box"><b>👪 三代同堂快速設定</b><div class="chips" id="g3p">${G3P.map((x, i) => `<button class="chip" data-i="${i}">${x.label}</button>`).join('')}</div><p class="small muted" style="margin:6px 0 0">選一個會自動分好兩條線和成員，可以再微調。</p></div>
    <label class="check"><input type="checkbox" id="son" ${cur.on ? 'checked' : ''}><span>這天要分頭行動</span></label>
    <div class="row"><div class="grow"><label class="f" for="sa">第一線名稱</label><input class="inp" id="sa" value="${esc(cur.aLabel)}"></div><div class="grow"><label class="f" for="sb">第二線名稱</label><input class="inp" id="sb" value="${esc(cur.bLabel)}"></div></div>
    <label class="f">誰走哪一線（點一下切換）</label><div class="chips" id="sm2">${mem.map(m => `<button class="chip" data-m="${m.id}" data-g="${cur.a.includes(m.id) ? 'a' : 'b'}">${m.emoji} ${esc(m.name)}：<b>${cur.a.includes(m.id) ? esc(cur.aLabel) : esc(cur.bLabel)}</b></button>`).join('')}</div>
    <div class="row"><div class="grow"><label class="f" for="mt">會合時間</label><input class="inp" type="time" id="mt" value="${esc(cur.meetTime || '')}"></div>
    <div class="grow"><label class="f" for="mp">會合地點</label><input class="inp" id="mp" list="mpl" value="${esc(cur.meetPlace || '')}" placeholder="例如：車站大門"><datalist id="mpl">${ds.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div></div>
    <p class="small muted">設定後，在地點的「⋯」選單選這個地點屬於哪一線；沒指定的地點算全員一起。</p>
    <button class="btn seal-btn" id="ssv" style="width:100%;margin-top:12px">儲存</button>`, el => {
    $('#g3p', el).onclick = e => {
      const b = e.target.closest('[data-i]'); if (!b) return; const x = G3P[+b.dataset.i];
      $$('#g3p .chip', el).forEach(y => y.classList.toggle('on', y === b));
      $('#son', el).checked = true; $('#sa', el).value = x.a; $('#sb', el).value = x.b;
      $$('#sm2 .chip', el).forEach(ch => { const m = S.members.find(q => q.id === ch.dataset.m); const g = x.who(m) ? 'a' : 'b'; ch.dataset.g = g; ch.querySelector('b').textContent = g === 'a' ? x.a : x.b; });
    };
    $('#sm2', el).onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; b.dataset.g = b.dataset.g === 'a' ? 'b' : 'a'; b.querySelector('b').textContent = b.dataset.g === 'a' ? $('#sa', el).value : $('#sb', el).value; };
    $('#ssv', el).onclick = async () => {
      const chips = $$('#sm2 .chip', el);
      c.split = { on: $('#son', el).checked, aLabel: $('#sa', el).value.trim() || '長輩線', bLabel: $('#sb', el).value.trim() || '親子線', a: chips.filter(b => b.dataset.g === 'a').map(b => b.dataset.m), b: chips.filter(b => b.dataset.g === 'b').map(b => b.dataset.m), meetTime: $('#mt', el).value, meetPlace: $('#mp', el).value.trim() };
      await saveTrip(t);
      if (c.split.on) {
        openSheet(`<h2>已設定分頭行動</h2><p class="sub">要替「${esc(c.split.aLabel)}」找附近比較輕鬆的去處，排成同步進行的舒緩路線嗎？</p>
          <div class="row" style="margin-top:12px"><button class="btn seal-btn grow" id="g3alt">找舒緩路線地點</button><button class="btn ghost grow" id="g3no">先不用</button></div>`, el2 => {
          $('#g3alt', el2).onclick = () => { const ds2 = activeSpots(t, d); if (!ds2.length) { closeSheet(); return openTrip(t.id); } altSheet(t, ds2[0], true, 'a'); };
          $('#g3no', el2).onclick = () => { closeSheet(); openTrip(t.id); };
        });
      } else { closeSheet(); openTrip(t.id); }
    };
  });
}

// ---------- 較輕鬆的替代景點 ----------
function altSheet(t, anchor, pickAnchor, groupTarget) {
  const st = S.settings;
  const o = S.altOpt = S.altOpt || { hours: 2, kinds: ['cafe', 'indoor', 'park'], minRating: st.minRating ?? 4, minCount: st.minCount ?? 1000 };
  const day = anchor.day || 1, ds = activeSpots(t, day);
  const useG = ONLINE && st.gkey;
  openSheet(`<h2>${groupTarget ? `替「${esc(GROUP(dayCfg(t, day), groupTarget))}」找舒緩地點` : '找較輕鬆的替代景點'}</h2>
    <p class="sub">依你們有的時間，找附近比較不累的去處，並算出前後路程和建議停留時間。</p>
    ${pickAnchor ? `<label class="f" for="aa">要替換或接在哪個地點附近</label><select class="inp" id="aa">${ds.map(x => `<option value="${x.id}" ${x.id === anchor.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : `<p class="note" style="margin-top:8px">要替換：<b>${esc(anchor.name)}</b>（第 ${day} 天）</p>`}
    <label class="f">這一段你們有多少時間（去程＋停留）</label>
    <div class="chips" id="ah">${A.PRESETS.map(([h, l]) => `<button class="chip ${o.hours === h ? 'on' : ''}" data-h="${h}">${l}</button>`).join('')}
      <span class="row" style="flex-wrap:nowrap;gap:4px"><input class="inp" id="ahx" type="number" min="0.5" max="12" step="0.5" value="${o.hours}" style="width:84px;padding:6px 10px"><span class="small muted">小時</span></span></div>
    <label class="f">想要的類型（可複選）</label>
    <div class="chips" id="ak">${Object.entries(A.KINDS).map(([k, v]) => `<button class="chip ${o.kinds.includes(k) ? 'on' : ''}" data-k="${k}">${v.label}</button>`).join('')}</div>
    <label class="f">評價門檻（依你們的需求）</label>
    <div class="row"><select class="inp grow" id="amr">${[3.5, 4, 4.2, 4.5].map(v => `<option value="${v}" ${o.minRating == v ? 'selected' : ''}>${v} 星以上</option>`).join('')}</select>
    <select class="inp grow" id="amc">${[100, 500, 1000, 3000].map(v => `<option value="${v}" ${o.minCount == v ? 'selected' : ''}>${v.toLocaleString()} 則以上評價</option>`).join('')}</select></div>
    ${useG ? '' : `<p class="note">${ONLINE ? '還沒設定 Google 金鑰，評價門檻無法自動篩選：會先列出 OpenStreetMap 與內建世界遺產的地點（沒有評價資料），每一筆都可以點「看評價」到 Google 地圖確認。金鑰可在「家人與設定」填寫。' : '點開即用版不能連網：只會列出內建的世界遺產與臺灣潛力點；其他類型請用下方按鈕到 Google 地圖看評價。'}</p>`}
    <button class="btn seal-btn" id="ago" style="width:100%;margin-top:10px">找替代景點</button>
    <div id="alist" style="margin-top:10px"></div>`, el => {
    const setH = h => { o.hours = h; $('#ahx', el).value = h; $$('#ah .chip', el).forEach(x => x.classList.toggle('on', +x.dataset.h === h)); };
    $('#ah', el).onclick = e => { const b = e.target.closest('[data-h]'); if (b) setH(+b.dataset.h); };
    $('#ahx', el).onchange = e => setH(Math.max(.5, +e.target.value || 2));
    $('#ak', el).onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; b.classList.toggle('on'); o.kinds = $$('#ak .on', el).map(x => x.dataset.k); };
    $('#amr', el).onchange = e => o.minRating = +e.target.value;
    $('#amc', el).onchange = e => o.minCount = +e.target.value;
    if ($('#aa', el)) $('#aa', el).onchange = e => { anchor = t.spots.find(x => x.id === e.target.value); };
    $('#ago', el).onclick = async () => {
      if (!o.kinds.length) return toast('至少選一種類型');
      const box = $('#alist', el); box.innerHTML = '<p class="small muted">搜尋中…</p>';
      const list = activeSpots(t, anchor.day || 1), i = list.indexOf(anchor);
      const prev = list[i - 1] || null, next = list[i + 1] || null;
      const origin = prev || anchor, R = A.radiusFor(o.hours);
      let cands = [], fails = 0;
      // 內建資料：世界遺產、臺灣潛力點（不需連網）
      if (o.kinds.includes('sight') || !ONLINE) {
        for (const w of S.whs) if (Math.abs(w.lat - anchor.lat) < .3 && Math.abs(w.lng - anchor.lng) < .4 && G.dist(w, anchor) * 1000 <= R && w.id !== anchor.ref) cands.push({ name: wName(w), lat: w.lat, lng: w.lng, kind: 'sight', src: '世界遺產', type: 'whs', ref: w.id, cat: w.cat });
        for (const w of S.tw) if (G.dist(w, anchor) * 1000 <= R && w.id !== anchor.ref) cands.push({ name: w.name, lat: w.lat, lng: w.lng, kind: 'sight', src: '臺灣潛力點', type: 'tw', ref: w.id, cat: w.cat });
      }
      if (ONLINE) for (const k of o.kinds) {
        try {
          const r = useG ? await G.googleNearby(st.gkey, anchor, R, A.KINDS[k].g, o.minRating, o.minCount) : await G.overpassNearby(anchor, Math.min(R, 3000), A.KINDS[k].osm);
          for (const c of r.slice(0, 12)) cands.push({ ...c, kind: k, src: useG ? (c.type || '') : 'OpenStreetMap', type: 'poi', cat: k === 'park' ? 'n' : 'city' });
        } catch (e) { fails++; }
      }
      const seen = new Set();
      cands = cands.filter(c => c.name && !t.spots.some(x => G.dist(x, c) < .05) && !seen.has(c.name) && seen.add(c.name))
        .map(c => ({ ...c, ev: A.evaluate(c, c.kind, origin === anchor ? anchor : prev, next, o.hours, { ...anchor, stay: F.stayOf(anchor) }) })).sort((a, b) => b.ev.score - a.ev.score).slice(0, 24);
      box._d = cands;
      const leaf = n => '🌿'.repeat(n) + '<span class="dim">' + '🌿'.repeat(5 - n) + '</span>';
      const fromTxt = prev ? `從「${esc(prev.name.slice(0, 10))}」` : `從「${esc(anchor.name.slice(0, 10))}」附近`;
      box.innerHTML = (fails ? `<p class="pace-tip">有 ${fails} 個類型查詢失敗${useG ? '，請確認金鑰已啟用 Places API (New)' : '，請稍後再試'}。</p>` : '')
        + (cands.length ? cands.map((c, n) => `<div class="alt ${c.ev.fit ? '' : 'over'}">
          <div class="alt-h"><b>${esc(c.name)}</b><span class="fitb">${c.ev.fit ? '時間內' : `超出 ${c.ev.total - o.hours * 60} 分`}</span></div>
          <p class="alt-m">${c.rating ? `<span class="star">★ ${c.rating}</span>（${c.count.toLocaleString()} 則）｜` : '<span class="muted">無評價資料</span>｜'}${esc(A.KINDS[c.kind]?.label.replace(/^\S+\s/, '') || '')}${c.src ? '｜' + esc(c.src) : ''}</p>
          <p class="alt-c">輕鬆度 ${leaf(c.ev.calm)}</p>
          <div class="alt-t"><span>${fromTxt}<br><b>${c.ev.goMode || '—'} ${c.ev.go} 分</b></span><span>建議停留<br><b>${c.ev.stay} 分</b></span><span>${next ? `到「${esc(next.name.slice(0, 8))}」` : '之後'}<br><b>${next ? `${c.ev.backMode} ${c.ev.back} 分` : '—'}</b></span><span>去程＋停留<br><b>${c.ev.total >= 60 ? Math.floor(c.ev.total / 60) + ' 時 ' : ''}${c.ev.total % 60} 分</b></span></div>
          ${c.ev.delta != null ? `<p class="alt-m">${c.ev.delta <= 0 ? `比原本的「${esc(anchor.name.slice(0, 10))}」整段省下約 <b class="ok">${-c.ev.delta} 分</b>` : `比原本整段多約 ${c.ev.delta} 分`}</p>` : ''}
          <div class="row" style="margin-top:8px">${dayCfg(t, anchor.day || 1).split?.on ? `<button class="btn small seal-btn grow" data-i="${n}" data-a="ga">加入${esc(GROUP(dayCfg(t, anchor.day || 1), 'a'))}</button>` : ''}<button class="btn small ${dayCfg(t, anchor.day || 1).split?.on ? 'ghost' : 'seal-btn'} grow" data-i="${n}" data-a="rep">取代原景點</button><button class="btn small ghost grow" data-i="${n}" data-a="b">加入備案</button>
          <a class="btn small ghost" href="${c.url && /^https:\/\//.test(c.url) ? c.url : G.gmapsSearch(c.name, c)}" target="_blank" rel="noopener noreferrer">看評價</a></div></div>`).join('')
          : '<p class="small muted">這個時間範圍內沒找到符合的地點，可以拉長時間、放寬評價門檻或多選幾種類型。</p>')
        + (useG ? '' : `<div class="row" style="margin-top:10px">${o.kinds.map(k => `<a class="btn small ghost" href="${G.gmapsSearch(A.KINDS[k].q, anchor)}" target="_blank" rel="noopener noreferrer">Google 地圖：${esc(A.KINDS[k].label.replace(/^\S+\s/, ''))}</a>`).join('')}</div>`)
        + '<p class="small muted">「時間內」指去程加停留不超過你們設定的時間；到下一站的路程另外列出。路程依直線距離估算，實際請以導航為準。</p>';
    };
    $('#alist', el).onclick = async e => {
      const b = e.target.closest('[data-i]'); if (!b) return; const c = $('#alist', el)._d[+b.dataset.i];
      const sp = { id: uid(), visited: false, stamp: false, name: c.name, lat: c.lat, lng: c.lng, type: c.type, ref: c.ref ?? null, cat: c.cat, day: anchor.day || 1, group: anchor.group, stay: c.ev.stay, cc: G.countryAt(c.lat, c.lng), rating: c.rating || null, count: c.count || null };
      if (b.dataset.a === 'ga') {
        sp.plan = anchor.plan || 'A'; sp.group = 'a';
        const cfgD = dayCfg(t, anchor.day || 1), moved = !anchor.group || anchor.group === 'all';
        if (moved) anchor.group = 'b';
        const idx = t.spots.indexOf(anchor); t.spots.splice(idx + 1, 0, sp);
        await saveTrip(t); drawMine(); S.dirty = true; b.disabled = true; b.textContent = '已加入';
        toast(`「${c.name}」已排進${GROUP(cfgD, 'a')}${moved ? `；「${anchor.name}」改由${GROUP(cfgD, 'b')}前往` : ''}`, 4500);
        return;
      }
      if (b.dataset.a === 'rep') {
        sp.plan = anchor.plan || 'A';
        const idx = t.spots.indexOf(anchor); t.spots.splice(idx, 0, sp); anchor.plan = 'B';
        await saveTrip(t); drawMine(); closeSheet(); openTrip(t.id); toast(`已換成「${c.name}」，原本的「${anchor.name}」移到備案`, 3800);
      } else {
        sp.plan = 'B'; t.spots.push(sp); await saveTrip(t); drawMine(); S.dirty = true; b.disabled = true; b.textContent = '已加入備案';
      }
    };
  });
}

// ---------- 補登以前的旅程 ----------
function countryCenter(a2) {
  const f = S.feats.find(x => x.a2 === a2); if (!f || !f.geometry) return null;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let best = null, area = -1;
  for (const poly of polys) {
    const r = poly[0]; let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const ar = (x1 - x0) * (y1 - y0); if (ar > area) { area = ar; best = r; }
  }
  let sx = 0, sy = 0; for (const [x, y] of best) { sx += x; sy += y; }
  let lng = sx / best.length, lat = sy / best.length; if (lng > 180) lng -= 360;
  return { lat, lng };
}
function namePlace(lat, lng) {
  const p = { lat, lng };
  let w = null, bd = 3; for (const x of S.whs) { if (Math.abs(x.lat - lat) > .05 || Math.abs(x.lng - lng) > .07) continue; const d = G.dist(p, x); if (d < bd) { bd = d; w = x; } }
  if (w) return { name: wName(w), type: 'whs', ref: w.id, cat: w.cat };
  for (const x of S.tw) if (G.dist(p, x) < 4) return { name: x.name, type: 'tw', ref: x.id, cat: x.cat };
  for (const x of S.cities) if (G.dist(p, x) < 15) return { name: x.name, type: 'city', ref: x.id, cat: 'city' };
  return null;
}
function backfillSheet() {
  const picked = []; let files = [];
  openSheet(`<h2>補登以前的旅程</h2>
    <p class="sub">把以前去過的地方放上地圖。資料一樣只存在這支手機。</p>
    <label class="f" for="bt">旅程名稱</label><input class="inp" id="bt" placeholder="例如：2019 暑假 北海道">
    <div class="row"><div class="grow"><label class="f" for="bs">出發日</label><input class="inp" type="date" id="bs"></div><div class="grow"><label class="f" for="be">回程日</label><input class="inp" type="date" id="be"></div></div>
    <p class="small muted" style="margin:4px 0 0">不記得日期也沒關係：上傳照片時會用拍攝日期自動帶入。</p>
    <label class="f">一起去的家人</label><div class="chips" id="bm">${S.members.map(m => `<button class="chip on" data-m="${m.id}">${m.emoji} ${esc(m.name)}</button>`).join('')}</div>
    <label class="f">照片（可選幾張）</label>
    <label class="btn ghost" for="bp" style="width:100%">📷 選照片</label><input type="file" id="bp" accept="image/*" multiple hidden>
    <p class="small muted" id="bpi" style="margin:6px 0 0">有拍攝地點的照片，會自動在地圖上插旗並認出附近的世界遺產。</p>
    <label class="check"><input type="checkbox" id="bauto" checked><span>用照片的拍攝地點自動加入地點</span></label>
    <label class="f" for="bq">去了哪裡（城市、景點或國家）</label>
    <div class="row"><input class="inp grow" id="bq" placeholder="例如：京都、富士山、法國" autocomplete="off">${ONLINE ? '<button class="btn small ghost" id="bos">全世界搜尋</button>' : ''}</div>
    <div id="bres"></div>
    <div class="chips" id="bsel" style="margin-top:8px"></div>
    <button class="btn seal-btn" id="bgo" style="width:100%;margin-top:16px">完成補登，插上旗子</button>
    <div class="progress" id="bpp" hidden><i></i></div>`, el => {
    const q = $('#bq', el), res = $('#bres', el);
    const drawSel = () => { $('#bsel', el).innerHTML = picked.map((p, i) => `<button class="chip on" data-x="${i}">🚩 ${esc(p.name)} ✕</button>`).join(''); };
    const show = list => { res._d = list; res.innerHTML = list.slice(0, 8).map((r, i) => `<button class="res" style="width:100%;text-align:left" data-i="${i}"><span><span class="t">${esc(r.name)}</span><br><span class="small muted">${esc((r.sub || '').slice(0, 60))}</span></span><span>＋</span></button>`).join(''); };
    q.oninput = () => {
      const k = q.value.trim().toLowerCase(); if (!k) return show([]);
      const AL = { '韓國': 'KR', '南韓': 'KR', '北韓': 'KP', '中國': 'CN', '大陸': 'CN', '美國': 'US', '英國': 'GB', '澳洲': 'AU', '紐西蘭': 'NZ', '荷蘭': 'NL', '捷克': 'CZ', '土耳其': 'TR', '香港': 'HK', '澳門': 'MO', '台灣': 'TW', '臺灣': 'TW' };
      const cc = S.feats.filter(f => f.a2 && (G.ccName(f.a2).toLowerCase().includes(k) || AL[k] === f.a2)).slice(0, 3).map(f => ({ ...countryCenter(f.a2), name: G.ccName(f.a2), sub: '整個國家', type: 'place', cat: 'city', country: true }));
      const tw = S.tw.filter(x => x.name.includes(k)).map(x => ({ name: x.name, sub: '臺灣潛力點', lat: x.lat, lng: x.lng, type: 'tw', ref: x.id, cat: x.cat }));
      const ct = S.cities.filter(x => x.name.includes(k)).map(x => ({ name: x.name, sub: '城市', lat: x.lat, lng: x.lng, type: 'city', ref: x.id, cat: 'city' }));
      const wh = S.whs.filter(w => (w.zh || '').includes(k) || w.name.toLowerCase().includes(k)).slice(0, 6).map(w => ({ name: wName(w), sub: '世界遺產｜' + w.ccs.map(G.ccName).join('、'), lat: w.lat, lng: w.lng, type: 'whs', ref: w.id, cat: w.cat }));
      show([...cc.filter(x => x.lat != null), ...tw, ...ct, ...wh]);
    };
    if ($('#bos', el)) $('#bos', el).onclick = async () => {
      if (!q.value.trim()) return toast('先輸入地名');
      res.innerHTML = '<p class="small muted">搜尋中…</p>';
      try { show((await G.searchPlaces(q.value.trim())).map(r => ({ name: r.name, sub: r.full, lat: r.lat, lng: r.lng, type: 'place', cat: 'city' }))); }
      catch (e) { res.innerHTML = '<p class="small muted">連不上搜尋服務，請稍後再試。</p>'; }
    };
    res.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; picked.push(res._d[+b.dataset.i]); drawSel(); q.value = ''; show([]); };
    $('#bsel', el).onclick = e => { const b = e.target.closest('[data-x]'); if (b) { picked.splice(+b.dataset.x, 1); drawSel(); } };
    $('#bm', el).onclick = e => { const b = e.target.closest('[data-m]'); if (b) b.classList.toggle('on'); };
    $('#bp', el).onchange = e => { files = [...e.target.files]; $('#bpi', el).textContent = `已選 ${files.length} 張照片。`; };
    $('#bgo', el).onclick = async () => {
      if (!picked.length && !files.length) return toast('請至少加入一個地點或幾張照片');
      const btn = $('#bgo', el); btn.disabled = true; btn.textContent = '處理中…';
      const t = { id: uid(), title: $('#bt', el).value.trim() || '以前的旅程', start: $('#bs', el).value, end: $('#be', el).value, status: 'done', finished: Date.now(), backfill: true,
        members: $$('#bm .on', el).map(b => b.dataset.m), checklist: [], photos: [], created: Date.now(),
        spots: picked.map(p => ({ id: uid(), visited: true, stamp: false, day: 1, name: p.name, lat: p.lat, lng: p.lng, type: p.type, ref: p.ref ?? null, cat: p.cat, cc: G.countryAt(p.lat, p.lng) || null })) };
      let ps = [];
      if (files.length) {
        const pp = $('#bpp', el); pp.hidden = false;
        ps = await importFiles(files, t, (i, n) => pp.firstElementChild.style.width = (i / n * 100) + '%');
        const times = ps.map(p => p.time).filter(Boolean).sort((a, b) => a - b);
        const iso = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
        if (!t.start && times.length) t.start = iso(times[0]);
        if (!t.end && times.length) t.end = iso(times[times.length - 1]);
        if ($('#bauto', el).checked) {
          // 照片地點分群：2 公里內算同一處
          const loose = ps.filter(p => p.lat != null && !p.spotId); const groups = [];
          for (const p of loose) { const g = groups.find(g => G.dist(g, p) < 2); if (g) { g.n++; g.lat += (p.lat - g.lat) / g.n; g.lng += (p.lng - g.lng) / g.n; g.t = Math.min(g.t, p.time); } else groups.push({ lat: p.lat, lng: p.lng, n: 1, t: p.time }); }
          groups.sort((a, b) => a.t - b.t).forEach((g, i) => {
            const nm = namePlace(g.lat, g.lng);
            t.spots.push({ id: uid(), visited: true, stamp: false, day: 1, lat: +g.lat.toFixed(5), lng: +g.lng.toFixed(5), cc: G.countryAt(g.lat, g.lng) || null, t0: g.t,
              ...(nm || { name: `照片地點 ${i + 1}（可改名）`, type: 'place', cat: 'city' }) });
          });
          ps.forEach(p => { matchSpot(p, t); scoreOne(p); });
        }
      }
      // 依日期排天數
      if (t.start) { const s0 = new Date(t.start); t.spots.forEach(s => { const pt = s.t0 || ps.filter(p => p.spotId === s.id).map(p => p.time).sort((a, b) => a - b)[0]; if (pt) s.day = Math.max(1, Math.floor((pt - s0) / 864e5) + 1); delete s.t0; }); }
      t.spots.sort((a, b) => (a.day || 1) - (b.day || 1));
      for (const p of ps) { await db.putPhoto(p); t.photos.push({ ...p, blob: undefined }); }
      if (t.photos.length) autoPick(t.photos, Math.min(15, Math.max(4, Math.round(t.photos.length / 4))));
      for (const p of ps) { p.pick = t.photos.find(x => x.id === p.id).pick; await db.putPhoto(p); }
      S.trips.push(t); await saveTrip(t); drawMine();
      const ccs = [...new Set(t.spots.map(s => s.cc).filter(Boolean))].map(G.ccName);
      const noGps = ps.filter(p => p.lat == null).length;
      openSheet(`<div style="text-align:center"><div class="stamp" style="display:inline-block;background:none;min-height:0;width:120px;height:110px"><span class="mark thump" style="width:100px;height:100px;font-size:18px;right:10px">補登<br>完成</span></div>
        <h2>${esc(t.title)}</h2><p class="sub">插上 ${t.spots.length} 面旗子${ccs.length ? '｜' + esc(ccs.join('、')) : ''}${ps.length ? `｜${ps.length} 張照片` : ''}</p>
        ${noGps ? `<p class="small muted">有 ${noGps} 張照片沒有拍攝地點，已放進這趟相簿，但沒有對到地點。</p>` : ''}
        ${t.spots.some(s => /可改名/.test(s.name)) ? '<p class="small muted">「照片地點」可以在行程裡按「⋯」改成正確名稱。</p>' : ''}
        <div class="row" style="margin-top:14px"><button class="btn seal-btn grow" id="bdone">看地圖</button><button class="btn ghost grow" id="bmore">再補登一趟</button></div></div>`, el2 => {
        $('#bdone', el2).onclick = () => { closeSheet(); setTab('map'); const pts = t.spots.map(s => [s.lat, s.lng]); if (pts.length) map.flyToBounds(pts, { padding: [60, 60], maxZoom: 7, duration: 1.2 }); };
        $('#bmore', el2).onclick = () => backfillSheet();
      });
      if (S.tab === 'trips') { S.tripSeg = 'done'; renderTrips(); } else if (S.tab === 'album') renderAlbum();
    };
  });
}

// ---------- 和家人共享 ----------
async function mergeFile(file) {
  if (!file) return;
  try {
    const d = JSON.parse(await file.text()); if (d.app !== 'lvyin') throw new Error('不是旅印的檔案');
    const incoming = (d.trips || []).length, ph = (d.photos || []).length;
    if (!(await askConfirm(`合併這個檔案？裡面有 ${incoming} 趟旅程、${ph} 張照片。新的會蓋掉舊的，雙方各自新增的都會保留。`, '合併'))) return;
    toast('合併中…', 8000);
    const r = await SY.mergeData(d, S);
    drawMine(); toast(`合併完成：新增 ${r.tripsNew} 趟、更新 ${r.tripsUpd} 趟、新增 ${r.photosNew} 張照片${r.membersNew ? `、${r.membersNew} 位家人` : ''}`, 5000);
    if (S.tab === 'settings') renderSettings();
  } catch (e) { toast('合併失敗：' + e.message, 4000); }
}
// ---------- 三代同堂選單 ----------
const isElder = m => m && ['elder', 'wheelchair'].includes(m.pace);
const isSmall = m => m && ['toddler', 'stroller'].includes(m.pace);
const G3P = [
  { label: '🧓 長輩舒緩線＋原路線', a: '長輩舒緩線', b: '原路線', who: m => isElder(m) },
  { label: '👶 長輩與幼兒休息線＋大人小孩線', a: '休息線', b: '原路線', who: m => isElder(m) || isSmall(m) },
  { label: '🛝 長輩慢遊線＋孩子放電線', a: '長輩慢遊線', b: '孩子放電線', who: m => isElder(m) }
];
function gen3Sheet(t, d) {
  const mem = S.members.filter(m => t.members.includes(m.id));
  const elders = mem.filter(isElder), smalls = mem.filter(isSmall);
  const c = dayCfg(t, d);
  openSheet(`<h2>第 ${d} 天・三代同堂</h2>
    <p class="sub">${elders.length || smalls.length ? `這趟有${[elders.length ? `長輩 ${elders.map(m => m.name).join('、')}` : '', smalls.length ? `幼兒 ${smalls.map(m => m.name).join('、')}` : ''].filter(Boolean).join('，')}。選一種安排方式：` : '這趟還沒有設定長輩或幼兒；可在「編輯」行程加入爺爺、奶奶、外公、外婆或寶寶。'}</p>
    <div class="g3list">
      <button data-g="sync"><span>🔀</span><b>同步舒緩路線</b><small>長輩走比較輕鬆的路線，其他人照原計畫，約好時間地點會合${c.split?.on ? '（已設定，可再調整）' : ''}</small></button>
      <button data-g="alt"><span>🌿</span><b>找輕鬆替代地點</b><small>依可用時間與評價，找附近較不累的景點、咖啡廳、公園</small></button>
      <button data-g="sch"><span>🕘</span><b>看全家時刻表</b><small>自動排入午餐、午睡、休息與上廁所時間，太晚回住宿會提醒</small></button>
      <button data-g="near"><span>📍</span><b>周邊找休息點</b><small>附近的廁所、無障礙設施、咖啡廳、遊戲場</small></button>
      <button data-g="plan"><span>🌧️</span><b>雨天或太累的備案</b><small>存一組室內備案，臨時一鍵切換</small></button>
      <button data-g="elder"><span>🪪</span><b>長輩安心卡</b><small>大字行程與當地語言的住宿地址卡</small></button>
      <button data-g="vote"><span>🗳️</span><b>孩子投票</b><small>讓孩子選想去的地點</small></button>
    </div>`, el => {
    el.querySelector('.g3list').onclick = e => {
      const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g;
      const ds = activeSpots(t, d);
      if (g === 'sync') return splitSheet(t, d);
      if (g === 'alt') { if (!ds.length) return toast('這天還沒有地點'); return altSheet(t, ds[0], true, c.split?.on ? 'a' : undefined); }
      if (g === 'sch') return scheduleSheet(t, d);
      if (g === 'near') return nearSheet(t, d);
      if (g === 'plan') return planSheet(t, d);
      if (g === 'elder') return elderSheet(t);
      if (g === 'vote') return voteSheet(t);
    };
  });
}

// ---------- 詳細底圖：OpenFreeMap 向量地圖，改成旅印的深藍配色與中文地名 ----------
let _glLoad = null, _style = null, _baseFail = false;
function loadGL() {
  if (_glLoad) return _glLoad;
  const add = (tag, attrs) => new Promise((res, rej) => { const e = document.createElement(tag); Object.assign(e, attrs); e.onload = res; e.onerror = rej; document.head.appendChild(e); });
  _glLoad = Promise.all([add('link', { rel: 'stylesheet', href: 'vendor/maplibre-gl.css' }), add('script', { src: 'vendor/maplibre-gl.js' })])
    .then(() => add('script', { src: 'vendor/leaflet-maplibre-gl.js' }));
  return _glLoad;
}
function darkStyle(st) {
  const zh = ['coalesce', ['get', 'name:zh-Hant'], ['get', 'name:zh'], ['get', 'name']];
  for (const l of st.layers) {
    const id = l.id.toLowerCase(), p = l.paint = l.paint || {};
    if (l.type === 'background') p['background-color'] = '#1B3449';
    else if (l.type === 'fill') {
      p['fill-color'] = /water|ocean|lake|river/.test(id) ? '#0F2A3F' : /park|wood|grass|forest|landcover|green/.test(id) ? '#1D3D3A' : /building/.test(id) ? '#24425A' : '#1E3A50';
      if ('fill-outline-color' in p) p['fill-outline-color'] = '#2A4A62';
      if (/building/.test(id)) p['fill-opacity'] = .6;
    } else if (l.type === 'fill-extrusion') { l.layout = { ...(l.layout || {}), visibility: 'none' }; }
    else if (l.type === 'line') {
      p['line-color'] = /water|river|stream|canal/.test(id) ? '#16384F' : /boundary|admin/.test(id) ? '#7E9AAD' : /rail/.test(id) ? '#33536A' : /motorway|trunk|primary|major/.test(id) ? '#56788F' : '#3A5A70';
      if (/casing/.test(id)) p['line-color'] = '#132B3E';
    } else if (l.type === 'symbol') {
      if (l.layout && 'text-field' in l.layout) l.layout['text-field'] = zh;
      p['text-color'] = /water|ocean|sea|lake/.test(id) ? '#7FA7C2' : /place|country|state|city|town|village/.test(id) ? '#E6EEF2' : '#B8C8D3';
      p['text-halo-color'] = '#0B2133'; p['text-halo-width'] = 1.3;
      if (/poi|shield|road_shield/.test(id)) l.layout = { ...(l.layout || {}), visibility: 'none' };
    }
  }
  return st;
}
async function makeBasemap() {
  if (!ONLINE || !S.settings.tiles || _baseFail) return null;
  try {
    await loadGL();
    if (!_style) _style = darkStyle(await (await fetch('https://tiles.openfreemap.org/styles/positron', { referrerPolicy: 'no-referrer', credentials: 'omit' })).json());
    return L.maplibreGL({ style: JSON.parse(JSON.stringify(_style)), interactive: false, attributionControl: false, localIdeographFontFamily: "'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif",
      attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © OpenMapTiles © OpenStreetMap' });
  } catch (e) { _baseFail = true; toast('詳細底圖暫時載入不了，請稍後再試', 3500); return null; }
}
// 放大到 8 級以上，直接在地圖上標出世界遺產與潛力點的名稱
function drawLabels() {
  if (!L_labels) return;
  L_labels.clearLayers();
  if (!map || map.getZoom() < 8) return;
  const b = map.getBounds().pad(.1); let n = 0;
  const lab = (lat, lng, name, cls, h) => { if (n++ > 80) return; L.marker([lat, lng], { interactive: true, keyboard: false, icon: L.divIcon({ className: 'wlabel ' + cls, html: esc(name), iconSize: null, iconAnchor: [-4, 14] }) }).on('click', () => { S.hitAt = Date.now(); openHit(h); }).addTo(L_labels); };
  if (map.hasLayer(L_whs)) for (const w of S.whs) if (b.contains([w.lat, w.lng])) lab(w.lat, w.lng, wName(w), 'w', { kind: 'whs', w });
  if (map.hasLayer(L_tw)) for (const x of S.tw) if (b.contains([x.lat, x.lng])) lab(x.lat, x.lng, x.name, 't', { kind: 'tw', x });
}

const DAYC = ['#D2453A', '#2E86AB', '#E0A526', '#3BA55C', '#8E6AC8', '#E86A92', '#1A9E8F'];
function drawMini(t, days) {
  killMini();
  const el = $('#mini'); if (!el) return;
  const all0 = t.spots.map(s => [s.lat, s.lng]);
  miniMap = L.map(el, { zoomControl: false, attributionControl: true, worldCopyJump: true });
  if (all0.length) miniMap.fitBounds(all0, { padding: [28, 28], maxZoom: 13 }); else miniMap.setView([28, 121], 2);
  miniMap.attributionControl.setPrefix(false);
  miniMap._landLayer = L.geoJSON({ type: 'FeatureCollection', features: S.feats }, { style: { color: '#4A6C83', weight: .6, fillColor: '#34566E', fillOpacity: 1 }, interactive: false }).addTo(miniMap);
  if (ONLINE && S.settings.tiles) {
    const mm = miniMap, land = mm._landLayer;
    makeBasemap().then(tl => {
      if (!tl || mm !== miniMap) return;
      const upd = () => { const on = mm.getZoom() >= 5; if (on && !mm.hasLayer(tl)) tl.addTo(mm); if (!on && mm.hasLayer(tl)) mm.removeLayer(tl); land && land.setStyle({ fillOpacity: on ? 0 : 1, opacity: on ? .3 : 1 }); };
      mm.on('zoomend', upd); upd();
    });
  }
  const all = [];
  days.forEach((ds, i) => {
    const c = DAYC[i % DAYC.length];
    if (ds.length > 1) L.polyline(ds.map(s => [s.lat, s.lng]), { color: c, weight: 3, dashArray: '2 8', lineCap: 'round' }).addTo(miniMap);
    ds.forEach((s, j) => {
      all.push([s.lat, s.lng]);
      L.marker([s.lat, s.lng], { icon: L.divIcon({ className: '', iconSize: [24, 24], html: `<div style="width:24px;height:24px;border-radius:50%;background:${s.visited ? '#F2B544' : c};color:${s.visited ? '#13283A' : '#fff'};display:grid;place-items:center;font:700 12px system-ui;border:2px solid #fff">${s.visited ? '✓' : j + 1}</div>` }) }).addTo(miniMap);
    });
  });
}
function killMini() { if (miniMap) { try { miniMap.remove(); } catch (e) {} miniMap = null; } }
function optimizeSheet(t) {
  const n = tripDays(t);
  openSheet(`<h2>自動排路線</h2><p class="sub">依地點遠近排出最順的順序，再分成幾天。距離為直線距離，實際交通請用每天的「Google 導航」。</p>
    <label class="f" for="nd">分成幾天</label><input class="inp" type="number" id="nd" min="1" max="${t.spots.length}" value="${Math.min(n, t.spots.length)}">
    <label class="f" for="st">從哪裡出發</label><select class="inp" id="st">${t.spots.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select>
    <button class="btn seal-btn" id="go" style="width:100%;margin-top:16px">排好路線</button>`, el => {
    $('#go', el).onclick = async () => {
      const startSpot = t.spots[+$('#st', el).value];
      const main = t.spots.filter(s => (s.plan || 'A') === 'A'), alt = t.spots.filter(s => s.plan === 'B');
      const ord = G.optimizeOrder(main, Math.max(0, main.indexOf(startSpot)));
      const ordered = ord.map(i => main[i]);
      const dd = G.splitDays(ordered, +$('#nd', el).value || 1);
      ordered.forEach((s, i) => s.day = dd[i]);
      t.spots = [...ordered, ...alt]; await saveTrip(t); closeSheet(); drawMine(); openTrip(t.id); toast('路線排好了');
    };
  });
}
function spotMenu(t, s) {
  const nDays = Math.max(tripDays(t), ...t.spots.map(x => x.day || 1));
  openSheet(`<h2>${esc(s.name)}</h2><p class="sub">${TYPE[s.type] || ''}${s.cc ? '｜' + esc(G.ccName(s.cc)) : ''}</p>
    <div class="row" style="margin-top:8px"><input class="inp grow" id="rn" value="${esc(s.name)}" aria-label="地點名稱"><button class="btn small ghost" id="rnb">改名</button></div>
    <div class="row" style="margin-top:12px">
      <button class="btn ${s.visited ? 'ghost' : 'gold'} grow" id="vis">${s.visited ? '取消「去過」' : '標記去過'}</button>
      <button class="btn ghost grow" id="nr">附近推薦</button></div>
    <div class="row" style="margin-top:8px"><button class="btn ${s.main ? 'gold' : 'ghost'} grow" id="mn">${s.main ? '★ 主要地點（點一下取消）' : '☆ 設為主要地點'}</button>${s.main ? '<button class="btn ghost" id="arn">規劃周邊</button>' : ''}</div>
    <button class="btn ghost" id="alt" style="width:100%;margin-top:8px">🌿 找較輕鬆的替代景點</button>
    <label class="f">預計停留</label><div class="chips" id="sty">${[30, 60, 90, 120, 180, 240].map(m => `<button class="chip ${F.stayOf(s) === m ? 'on' : ''}" data-m="${m}">${m < 60 ? m + ' 分' : m / 60 + ' 小時'}</button>`).join('')}</div>
    <label class="f">放在</label><div class="chips" id="spl"><button class="chip ${(s.plan || 'A') === 'A' ? 'on' : ''}" data-p="A">主行程</button><button class="chip ${s.plan === 'B' ? 'on' : ''}" data-p="B">雨天／太累備案</button></div>
    ${dayCfg(t, s.day || 1).split?.on ? `<label class="f">屬於哪一線</label><div class="chips" id="sgr">${['all', 'a', 'b'].map(g => `<button class="chip ${(s.group || 'all') === g ? 'on' : ''}" data-g="${g}">${esc(GROUP(dayCfg(t, s.day || 1), g))}</button>`).join('')}</div>` : ''}
    <label class="f">排到第幾天</label><div class="chips" id="dy">${Array.from({ length: nDays }, (_, i) => `<button class="chip ${(s.day || 1) === i + 1 ? 'on' : ''}" data-d="${i + 1}">第 ${i + 1} 天</button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn ghost small" id="up">上移</button><button class="btn ghost small" id="dn">下移</button>
      <a class="btn ghost small" href="${G.gmapsSearch(s.name, s)}" target="_blank" rel="noopener noreferrer">Google 地圖</a>
      <button class="btn ghost small" id="rm" style="color:#B0352B">移除</button></div>`, el => {
    const done = async () => { await saveTrip(t); drawMine(); closeSheet(); openTrip(t.id); };
    $('#vis', el).onclick = () => { s.visited = !s.visited; done(); };
    $('#rnb', el).onclick = () => { const v = $('#rn', el).value.trim(); if (v) { s.name = v; done(); } };
    $('#nr', el).onclick = () => nearbySheet(t, s);
    $('#alt', el).onclick = () => altSheet(t, s);
    $('#mn', el).onclick = () => { s.main = !s.main; done(); };
    if ($('#arn', el)) $('#arn', el).onclick = () => aroundSheet(t, s.id);
    $('#spl', el).onclick = e => { const b = e.target.closest('[data-p]'); if (b) { s.plan = b.dataset.p; done(); } };
    if ($('#sgr', el)) $('#sgr', el).onclick = e => { const b = e.target.closest('[data-g]'); if (b) { s.group = b.dataset.g; done(); } };
    $('#sty', el).onclick = e => { const b = e.target.closest('[data-m]'); if (b) { s.stay = +b.dataset.m; done(); } };
    $('#dy', el).onclick = e => { const b = e.target.closest('[data-d]'); if (b) { s.day = +b.dataset.d; t.spots = [...t.spots.filter(x => x !== s), s]; done(); } };
    const mv = k => { const same = t.spots.filter(x => (x.day || 1) === (s.day || 1)); const i = same.indexOf(s), j = i + k; if (j < 0 || j >= same.length) return; const a = t.spots.indexOf(same[i]), b = t.spots.indexOf(same[j]); [t.spots[a], t.spots[b]] = [t.spots[b], t.spots[a]]; done(); };
    $('#up', el).onclick = () => mv(-1); $('#dn', el).onclick = () => mv(1);
    $('#rm', el).onclick = () => { t.spots = t.spots.filter(x => x !== s); t.spots.forEach(x => { if (x.near === s.id) delete x.near; }); done(); };
  });
}
function nearbySheet(t, s) {
  const st = S.settings;
  if (!ONLINE) return openSheet(`<h2>${esc(s.name)} 附近</h2>
    <p class="sub">在 Google 地圖上看附近的評價與星等，找到喜歡的再回來用「搜尋」或「在地圖上點選位置」加入行程。</p>
    <div class="row" style="margin-top:12px"><a class="btn seal-btn grow" href="${G.gmapsSearch('餐廳', s)}" target="_blank" rel="noopener noreferrer">附近餐廳</a>
    <a class="btn grow" href="${G.gmapsSearch('景點', s)}" target="_blank" rel="noopener noreferrer">附近景點</a></div>
    <p class="note">「千則以上評價、4 星以上」自動篩選需要連網查 Google，放到 GitHub 的完整版才能使用。</p>`);
  openSheet(`<h2>${esc(s.name)} 附近</h2>
    <div class="seg" id="kd"><button class="on" data-k="food">餐廳</button><button data-k="poi">景點</button></div>
    <label class="f" for="rd">距離：<b id="rdv">1</b> 公里內</label><input type="range" id="rd" min="0.3" max="10" step="0.1" value="1" style="width:100%">
    <p class="small muted">${st.gkey ? `使用你的 Google 金鑰：只列出 ${st.minRating} 星以上、${st.minCount} 則以上評價。` : '尚未設定 Google 金鑰，無法依評價篩選。目前用 OpenStreetMap 列出附近名稱（無評價），並提供 Google 地圖一鍵搜尋。可在「家人」頁設定金鑰。'}</p>
    <button class="btn seal-btn" id="fd" style="width:100%">搜尋附近（連網）</button>
    <div class="row" style="margin-top:8px"><a class="btn ghost small grow" id="gg" target="_blank" rel="noopener noreferrer">在 Google 地圖看評價</a></div>
    <div id="nl" style="margin-top:8px"></div>`, el => {
    let kind = 'food';
    const gl = () => $('#gg', el).href = G.gmapsSearch(kind === 'food' ? '餐廳' : '景點', s);
    gl();
    $('#kd', el).onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; $$('#kd button', el).forEach(x => x.classList.toggle('on', x === b)); gl(); };
    $('#rd', el).oninput = e => $('#rdv', el).textContent = e.target.value;
    $('#fd', el).onclick = async () => {
      const r = +$('#rd', el).value * 1000, nl = $('#nl', el); nl.innerHTML = '<p class="small muted">搜尋中…</p>';
      try {
        const list = st.gkey ? await G.googleNearby(st.gkey, s, r, kind, st.minRating, st.minCount) : await G.overpassNearby(s, r, kind);
        nl._d = list;
        nl.innerHTML = list.map((p, i) => `<div class="res"><span class="grow"><span class="t">${esc(p.name)}</span><br><span class="small muted">${p.rating ? `<span class="star">★ ${p.rating}</span>（${p.count.toLocaleString()} 則）｜` : ''}${esc(p.type || '')} ${G.fmtKm(p.d)}</span></span>
          <span class="row" style="flex-wrap:nowrap">${p.url ? `<a class="btn ghost small" href="${p.url}" target="_blank" rel="noopener noreferrer">看</a>` : ''}<button class="btn small seal-btn" data-i="${i}">加入</button></span></div>`).join('')
          || `<p class="small muted">這個範圍內沒有符合條件的${kind === 'food' ? '餐廳' : '景點'}，把距離拉大試試。</p>`;
      } catch (e) { nl.innerHTML = `<p class="small muted">查詢失敗（${esc(e.message)}）。${st.gkey ? '請確認金鑰已啟用 Places API (New)。' : '請稍後再試。'}</p>`; }
    };
    $('#nl', el).onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const p = $('#nl', el)._d[+b.dataset.i]; addSpot(t, { name: p.name, lat: p.lat, lng: p.lng, type: kind, cat: 'city', day: s.day || 1 }); };
  });
}
async function loadWeather(t) {
  const box = $('#wx'); box.innerHTML = '<p class="small muted">查詢中…</p>';
  try {
    const s = t.spots[0]; const w = await G.weather(s, t.start, t.end); const d = w.d;
    box.innerHTML = `<p class="small muted" style="margin-top:0">${esc(s.name)}｜${w.kind}</p><div class="wx">${d.time.map((x, i) => `<div>${x.slice(5).replace('-', '/')}<b>${G.wxIcon(d.weather_code[i])}</b>${Math.round(d.temperature_2m_min[i])}–${Math.round(d.temperature_2m_max[i])}°<br><span class="muted">${(d.precipitation_sum[i] ?? 0).toFixed(0)} mm</span></div>`).join('')}</div>`;
  } catch (e) { box.innerHTML = '<p class="small muted">連不上天氣服務，請確認網路後再試一次。</p>'; }
}
async function finishTrip(t) {
  if (!t.spots.length) return toast('先加入至少一個地點');
  if (S.importing) return toast('照片還在匯入，完成後再按一次');
  const before = medalList(stats()).filter(m => m.on).map(m => m.k);
  const anyMarked = t.spots.some(s => s.visited);
  if (!anyMarked) t.spots.forEach(s => s.visited = true);
  t.status = 'done'; t.finished = Date.now();
  if ((t.photos || []).length && !(t.photos || []).some(p => p.pick)) await doPick(t);
  await saveTrip(t); drawMine();
  const after = medalList(stats()).filter(m => m.on && !before.includes(m.k));
  const ccs = [...new Set(t.spots.filter(s => s.visited).map(s => s.cc).filter(Boolean))].map(G.ccName);
  openSheet(`<div style="text-align:center;padding:10px 0 4px"><div class="stamp" style="display:inline-block;background:none;min-height:0;width:120px;height:110px"><span class="mark thump" style="width:100px;height:100px;font-size:18px;right:10px">旅程<br>完成</span></div>
    <h2>${esc(t.title)}</h2><p class="sub">插上 ${t.spots.filter(s => s.visited).length} 面旗子${ccs.length ? '｜' + esc(ccs.join('、')) : ''}</p>
    ${!anyMarked ? '<p class="small muted">沒有逐一打勾的地點，已全部標為去過；可在行程中個別取消。</p>' : '<p class="small muted">只有打勾的地點會插旗。</p>'}
    ${after.length ? `<h2>解鎖新徽章</h2><div class="medals">${after.map(m => `<div class="medal on"><div class="m">${m.icon}</div>${esc(m.name)}</div>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:16px"><button class="btn seal-btn grow" id="sm">回地圖看足跡</button></div></div>`, el => $('#sm', el).onclick = () => { closeSheet(); setTab('map'); const pts = t.spots.filter(s => s.visited).map(s => [s.lat, s.lng]); if (pts.length) map.flyToBounds(pts, { padding: [60, 60], maxZoom: 7, duration: 1.2 }); });
}

// ---------- 照片 ----------
async function addPhotos(t, files) {
  if (!files.length) return;
  const pp = $('#pp'); pp.hidden = false; S.importing = true;
  const ps = await importFiles(files, t, (i, n) => pp.firstElementChild.style.width = (i / n * 100) + '%');
  for (const p of ps) { await db.putPhoto(p); t.photos.push({ ...p, blob: undefined }); }
  S.importing = false;
  const noGps = ps.filter(p => p.lat == null).length;
  pp.hidden = true; openTrip(t.id);
  toast(`匯入 ${ps.length} 張${files.length - ps.length ? `，${files.length - ps.length} 張格式無法讀取` : ''}${noGps ? `；${noGps} 張沒有拍攝地點` : ''}`, 4200);
}
async function doPick(t) {
  const n = Math.min(15, Math.max(6, Math.round(t.photos.length / 6)));
  autoPick(t.photos, n);
  const now = Date.now();
  for (const p of t.photos) { const full = await db.getPhoto(p.id); if (full && full.pick !== p.pick) { full.pick = p.pick; full.updated = p.updated = now; await db.putPhoto(full); } }
}
function renderAlbum() {
  const pg = $('#page-album'); const done = S.trips.filter(t => t.status === 'done' || (t.photos || []).length).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const years = {}; for (const t of done) { const y = (t.start || '').slice(0, 4) || '未設定日期'; (years[y] = years[y] || []).push(t); }
  pg.innerHTML = `<div class="page-head"><div><h1>旅人足跡</h1><p class="sub">一年一年，全家走過的路</p></div><button class="btn seal-btn" id="mv">輸出影片</button></div>
    <button class="backfill" id="bfA">📷 補登以前的旅程<small>把以前去過的地方和照片放進來</small></button>
    ${done.length ? Object.keys(years).sort().reverse().map(y => {
    const ts = years[y]; const ccs = new Set(ts.flatMap(t => t.spots.filter(s => s.visited).map(s => s.cc)).filter(Boolean));
    return `<section class="yr"><div class="yr-head"><span class="yr-n">${esc(y)}</span><span class="yr-s">${ts.length} 趟旅程<br>${ccs.size} 個國家</span>
      ${/^\d{4}$/.test(y) ? `<button class="btn gold small" data-y="${y}">年度回顧</button>` : ''}</div>
      ${ts.map(t => {
      const picks = (t.photos || []).filter(p => p.pick); const show = (picks.length ? picks : (t.photos || [])).slice(0, 8); const c = coverOf(t);
      const tccs = [...new Set(t.spots.map(s => s.cc).filter(Boolean))];
      return `<article class="jr"><button class="jr-cover ${c ? '' : 'nophoto'}" data-t="${t.id}" ${c ? `style="--bg:url(${urlOf(c)})"` : ''}>
        <span class="stampmark"><b>${esc((G.ccName(tccs[0]) || '旅').slice(0, 4))}</b><small>${esc((t.start || '').slice(0, 7).replace('-', '.'))}</small></span>
        <span class="jr-t"><b>${esc(t.title)}</b><small>${t.spots.filter(s => s.visited).length} 面旗子｜${(t.photos || []).length} 張照片</small></span></button>
        ${show.length > 1 ? `<div class="tl-strip">${show.slice(1).map(p => `<img src="${urlOf(p)}" alt="" loading="lazy">`).join('')}</div>` : ''}</article>`;
    }).join('')}</section>`;
  }).join('') : '<div class="empty"><div class="seal">旅<br>印</div>完成第一趟旅程、匯入照片後，這裡會長出全家的旅人足跡。</div>'}`;
  pg.insertAdjacentHTML('beforeend', `<p class="lockline">🔒 照片與紀錄只存在這支手機，不會上傳。<button id="toBk">匯出備份</button></p>${SIG}`);
  $('#toBk', pg).onclick = exportBackup;
  $('#mv', pg).onclick = videoSheet;
  $('#bfA', pg).onclick = () => backfillSheet();
  $$('[data-t]', pg).forEach(b => b.onclick = () => tripAlbum(b.dataset.t));
  $$('[data-y]', pg).forEach(b => b.onclick = () => yearSheet(+b.dataset.y));
}
async function yearSheet(year) {
  openSheet('<h2>年度旅行回顧</h2><p class="sub">正在畫圖…</p>');
  const ts = S.trips.filter(t => t.status === 'done' && (t.start || '').startsWith(String(year)));
  const vs = ts.flatMap(t => t.spots.filter(s => s.visited));
  const countries = new Set(vs.map(s => s.cc).filter(Boolean)), whs = new Set(vs.map(whsOfSpot).filter(Boolean));
  const photos = [];
  for (const t of ts) for (const p of (t.photos || []).filter(p => p.pick).sort((a, b) => b.score - a.score).slice(0, 2)) { const f = await db.getPhoto(p.id); if (f) photos.push(f.blob); }
  const blob = await yearReview({ year, family: (await db.kvGet('familyName')) || '我們家', stats: { countries, whs, trips: ts.length, flags: vs.length }, feats: S.feats, photos, ccNames: [...countries].map(G.ccName), ver: VERSION });
  showImage(blob, `旅印_${year}年度回顧.png`, `${year} 年度旅行回顧`);
}
function showImage(blob, name, title) {
  const url = URL.createObjectURL(blob);
  openSheet(`<h2>${esc(title)}</h2><img src="${url}" alt="${esc(title)}" style="width:100%;border-radius:14px;display:block;margin-top:8px">
    <div class="row" style="margin-top:12px"><button class="btn gold grow" id="svI">儲存圖片</button>${IN_CLAUDE ? '' : '<button class="btn ghost grow" id="shI">分享</button>'}</div>`, el => {
    $('#svI', el).onclick = () => saveFile(blob, name);
    if ($('#shI', el)) $('#shI', el).onclick = async () => { const f = new File([blob], name, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) {} } else toast('這個瀏覽器不支援分享，請用儲存圖片'); };
  });
}
function tripAlbum(id) {
  const t = S.trips.find(x => x.id === id); const pg = $('#page-album');
  const ps = [...(t.photos || [])].sort((a, b) => a.time - b.time);
  pg.innerHTML = `<button class="back" id="bkA">‹ 旅人足跡</button><div class="page-head"><div><h1>${esc(t.title)}</h1><p class="sub">點照片可加入或取消精選；精選照片會放進影片</p></div></div>
    <div class="row" style="margin-bottom:12px"><label class="btn small" for="pf2">匯入照片</label><input type="file" id="pf2" accept="image/*" multiple hidden>
    <button class="btn ghost small" id="ap" ${ps.length ? '' : 'disabled'}>重新自動精選</button><span class="small muted grow" style="text-align:right">精選 ${ps.filter(p => p.pick).length}／${ps.length}</span></div>
    <div class="grid">${ps.map(p => `<button class="ph ${p.pick ? 'pick' : ''}" data-p="${p.id}" style="background-image:url(${urlOf(p)})" aria-label="照片"></button>`).join('')}</div>
    ${ps.length ? '' : '<div class="empty">還沒有照片。</div>'}
    <p class="note">自動精選怎麼挑：在手機上分析每張照片的清晰度、曝光、色彩，加上離景點的距離；同一個時段只留最好的一張，並讓不同景點輪流入選。這是影像條件的判斷，不是 AI 辨識內容，挑完可以自己調整。</p>`;
  $('#bkA', pg).onclick = renderAlbum;
  $('#pf2', pg).onchange = async e => { const files = [...e.target.files]; const ps2 = await importFiles(files, t); for (const p of ps2) { await db.putPhoto(p); t.photos.push({ ...p, blob: undefined }); } toast(`匯入 ${ps2.length} 張`); tripAlbum(id); };
  $('#ap', pg).onclick = async () => { await doPick(t); tripAlbum(id); };
  pg.querySelector('.grid').onclick = e => { const b = e.target.closest('[data-p]'); if (b) photoSheet(t, t.photos.find(p => p.id === b.dataset.p)); };
}
async function photoSheet(t, p) {
  const full = await db.getPhoto(p.id); const url = URL.createObjectURL(full.blob);
  const spot = t.spots.find(s => s.id === p.spotId);
  openSheet(`<img src="${url}" alt="" style="width:100%;border-radius:12px;display:block">
    <p class="sub">${new Date(p.time).toLocaleString('zh-TW')}${spot ? '｜' + esc(spot.name) : (p.lat != null ? '' : '｜沒有拍攝地點')}｜畫質分數 ${Math.round(p.score * 100)}</p>
    <label class="f" for="ps">屬於哪個景點</label><select class="inp" id="ps"><option value="">（不指定）</option>${t.spots.map(s => `<option value="${s.id}" ${s.id === p.spotId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    <div class="row" style="margin-top:12px"><button class="btn ${p.pick ? 'ghost' : 'gold'} grow" id="pk">${p.pick ? '取消精選' : '設為精選'}</button><button class="btn ghost" id="dl" style="color:#B0352B">刪除</button></div>`, el => {
    const save = async () => { p.updated = Date.now(); Object.assign(full, { pick: p.pick, spotId: p.spotId, updated: p.updated }); await db.putPhoto(full); };
    $('#pk', el).onclick = async () => { p.pick = !p.pick; await save(); closeSheet(); URL.revokeObjectURL(url); tripAlbum(t.id); };
    $('#ps', el).onchange = async e => { p.spotId = e.target.value || null; await save(); toast('已更新'); };
    $('#dl', el).onclick = async () => { if (!(await askConfirm('刪除這張照片？', '刪除'))) return; await db.delPhoto(p.id); t.photos = t.photos.filter(x => x.id !== p.id); closeSheet(); tripAlbum(t.id); };
  });
}
function videoSheet() {
  const avail = S.trips.filter(t => (t.photos || []).some(p => p.pick) || t.status === 'done');
  if (!avail.length) return toast('先完成一趟旅程或挑好精選照片');
  openSheet(`<h2>輸出旅遊影片</h2><p class="sub">選擇要放進影片的旅程，影片在手機上直接合成，不會上傳。</p>
    <label class="f">要放哪些旅程</label><div class="chips" id="vt">${avail.map(t => `<button class="chip on" data-t="${t.id}">${esc(t.title)}（${(t.photos || []).filter(p => p.pick).length} 張）</button>`).join('')}</div>
    <label class="f">畫面方向</label><div class="chips" id="vo"><button class="chip on" data-o="v">直式（手機 9:16）</button><button class="chip" data-o="h">橫式（電視 16:9）</button></div>
    <label class="f" for="vtt">片頭標題</label><input class="inp" id="vtt" value="我們的家庭足跡">
    <button class="btn seal-btn" id="vg" style="width:100%;margin-top:16px">開始製作 MP4</button>
    <div id="vout"></div>`, el => {
    $('#vt', el).onclick = e => { const b = e.target.closest('[data-t]'); if (b) b.classList.toggle('on'); };
    $('#vo', el).onclick = e => { const b = e.target.closest('[data-o]'); if (b) $$('#vo .chip', el).forEach(x => x.classList.toggle('on', x === b)); };
    $('#vg', el).onclick = async () => {
      const ids = $$('#vt .on', el).map(b => b.dataset.t); if (!ids.length) return toast('至少選一趟旅程');
      const trips = S.trips.filter(t => ids.includes(t.id)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      const vert = $('#vo .on', el).dataset.o === 'v'; const W = vert ? 1080 : 1920, H = vert ? 1920 : 1080;
      const out = $('#vout', el); const btn = $('#vg', el); btn.disabled = true;
      out.innerHTML = '<div class="progress"><i></i></div><p class="small muted" id="vs">準備照片中…</p>';
      try {
        const st = stats();
        const scenes = await buildScenes({ trips, W, H, feats: S.feats, visitedSet: st.countries, title: $('#vtt', el).value.trim(), getPhotoBlob: async id => (await db.getPhoto(id))?.blob, totals: { countries: st.countries.size, whs: st.whs.size }, ver: VERSION });
        $('#vs', el).textContent = `合成中，影片長約 ${Math.round(totalDur(scenes))} 秒；請保持畫面開啟…`;
        const res = await render(scenes, W, H, p => { const i = out.querySelector('.progress i'); if (i) i.style.width = (p * 100) + '%'; });
        const url = URL.createObjectURL(res.blob), name = `旅印_${today()}.${res.ext}`;
        out.innerHTML = `<video src="${url}" controls playsinline style="width:100%;border-radius:12px;margin-top:12px;background:#000"></video>
          <div class="row" style="margin-top:10px"><button class="btn gold grow" id="dlv">儲存 ${res.ext.toUpperCase()}</button>${IN_CLAUDE ? '' : '<button class="btn ghost grow" id="shr">分享或存到相簿</button>'}</div>
          ${res.ext !== 'mp4' ? '<p class="small muted">這個瀏覽器不支援直接編碼 MP4，已輸出為 WebM。用最新版 Chrome 或 Safari 可得到 MP4。</p>' : ''}`;
        $('#dlv', out).onclick = () => saveFile(res.blob, name);
        if ($('#shr', out)) $('#shr', out).onclick = async () => {
          const f = new File([res.blob], name, { type: res.blob.type });
          if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: '旅印' }); } catch (e) {} } else toast('這個瀏覽器不支援分享檔案，請用下載');
        };
      } catch (e) { out.innerHTML = `<p class="small muted">影片製作失敗：${esc(e.message)}</p>`; }
      btn.disabled = false;
    };
  });
}

// ---------- 成就 ----------
function medalList(st) {
  const d = [
    ['t1', '初次出航', '完成第一趟旅程', st.trips.length >= 1, '航'],
    ['c3', '三國旅人', '去過 3 個國家', st.countries.size >= 3, '3'], ['c10', '十國護照', '去過 10 個國家', st.countries.size >= 10, '10'], ['c25', '環球家族', '去過 25 個國家', st.countries.size >= 25, '25'],
    ['w1', '世遺初見', '造訪第 1 處世界遺產', st.whs.size >= 1, '遺'], ['w10', '世遺十處', '造訪 10 處世界遺產', st.whs.size >= 10, '十'], ['w50', '世遺達人', '造訪 50 處世界遺產', st.whs.size >= 50, '50'],
    ['k3', '三大洲', '踏上 3 個大洲', st.conts.size >= 3, '洲'], ['k5', '五大洲', '踏上 5 個大洲', st.conts.size >= 5, '五'],
    ['tw3', '寶島瑰寶', '去過 3 處臺灣世遺潛力點', st.tw.size >= 3, '臺'], ['tw18', '寶島制霸', '18 處潛力點全部去過', st.tw.size >= 18, '18'],
    ['ct1', '宜居城市', '去過一座全球宜居前十城市', st.cities.size >= 1, '城'], ['sh', '南半球', '去過赤道以南', st.south, '南'],
    ['s10', '集章小達人', '蓋滿 10 個任務章', st.stamps >= 10, '章'], ['s50', '集章大師', '蓋滿 50 個任務章', st.stamps >= 50, '印']
  ];
  return d.map(([k, name, desc, on, icon]) => ({ k, name, desc, on, icon }));
}
function taskOf(s) { const k = s.cat === 'n' ? 'n' : (s.cat === 'c' || s.cat === 'm') ? 'c' : 'city'; const L = TASKS[k]; return L[hash(s.id) % L.length]; }
function renderBadges() {
  const pg = $('#page-badges'); const mid = S.badgeMember; const st = stats(mid);
  const ms = medalList(st);
  const stampSpots = S.trips.filter(t => t.status !== 'plan' && (mid === 'all' || (t.members || []).includes(mid))).flatMap(t => t.spots.map(s => ({ s, t })));
  pg.innerHTML = `<div class="page-head"><div><h1>成就</h1><p class="sub">全家一起，或每個人自己的足跡</p></div><button class="btn ghost small" id="toSet">家人與設定</button></div>
    <div class="member-tabs" id="mt"><button data-m="all" class="${mid === 'all' ? 'on' : ''}"><span class="avatar" style="background:#F2B544">🏠</span>全家</button>
      ${S.members.map(m => `<button data-m="${m.id}" class="${mid === m.id ? 'on' : ''}"><span class="avatar" style="background:${m.color}">${m.emoji}</span>${esc(m.name)}</button>`).join('')}</div>
    <div class="nums"><div><b>${st.countries.size}</b><span>個國家</span></div><div><b>${st.whs.size}</b><span>處世界遺產</span></div><div><b>${st.trips.length}</b><span>趟旅程</span></div></div>
    <div class="conts">${CONT.map(([k, n]) => `<span class="${st.conts.has(k) ? 'on' : ''}">${n}</span>`).join('')}</div>
    <p class="small muted">世界遺產 ${st.whs.size}／${S.whs.length}（${(st.whs.size / S.whs.length * 100).toFixed(1)}%）｜臺灣潛力點 ${st.tw.size}／18｜宜居前十城市 ${st.cities.size}／10</p>
    ${st.countries.size ? `<p class="small">${[...st.countries].map(G.ccName).map(esc).join('、')}</p>` : ''}
    ${(() => { const vi = visitIndex(mid); const top = [...vi.cc.entries()].map(([c, m]) => [c, m.size]).sort((a, b) => b[1] - a[1]).slice(0, 6); const mx = top[0]?.[1] || 1;
      return top.length ? `<h2>最常去的地方</h2><div class="topc">${top.map(([c, n]) => `<div><span>${esc(G.ccName(c))}</span><i><b style="width:${n / mx * 100}%;background:${rampOf(n)}"></b></i><em>${n} 次</em></div>`).join('')}</div>` : ''; })()}
    <h2>徽章 ${ms.filter(m => m.on).length}／${ms.length}</h2>
    <p class="small muted" style="margin-top:-4px">點已解鎖的徽章，可以做成分享卡。</p>
    <div class="medals">${ms.map(m => `<button class="medal ${m.on ? 'on' : ''}" data-k="${m.k}" ${m.on ? '' : 'disabled'}><div class="m">${m.icon}</div><b>${esc(m.name)}</b><br>${esc(m.desc)}</button>`).join('')}</div>
    <h2>親子集章本</h2><p class="sub" style="margin-bottom:10px">每個景點有一個小任務，完成後點一下蓋章。行程按下「出發」後就會出現在這裡。</p>
    <div class="stampbook">${stampSpots.map(({ s, t }) => `<button class="stamp" data-t="${t.id}" data-s="${s.id}"><b>${esc(s.name)}</b><div class="task">${esc(taskOf(s))}</div>
      <span class="mark ${s.stamp ? '' : 'empty'}">${s.stamp ? '完成' : '蓋章'}</span></button>`).join('') || '<p class="muted small">還沒有出發中或完成的行程。</p>'}</div>
    ${SIG}`;
  $('#mt', pg).onclick = e => { const b = e.target.closest('[data-m]'); if (b) { S.badgeMember = b.dataset.m; renderBadges(); } };
  $('#toSet', pg).onclick = () => setTab('settings');
  pg.querySelector('.medals').onclick = async e => {
    const b = e.target.closest('.medal.on'); if (!b) return; const m = ms.find(x => x.k === b.dataset.k);
    const who = mid === 'all' ? '全家' : (S.members.find(x => x.id === mid)?.name || '');
    const blob = await medalCard({ medal: m, who, family: (await db.kvGet('familyName')) || '我們家', date: new Date().toLocaleDateString('zh-TW'), stats: { countries: st.countries.size, whs: st.whs.size }, ver: VERSION });
    showImage(blob, `旅印_${m.name}.png`, m.name);
  };
  pg.querySelector('.stampbook').onclick = async e => {
    const b = e.target.closest('.stamp'); if (!b) return;
    const t = S.trips.find(x => x.id === b.dataset.t), s = t.spots.find(x => x.id === b.dataset.s);
    s.stamp = !s.stamp; await saveTrip(t);
    const mk = b.querySelector('.mark'); mk.classList.toggle('empty', !s.stamp); mk.textContent = s.stamp ? '完成' : '蓋章';
    if (s.stamp) { mk.classList.remove('thump'); void mk.offsetWidth; mk.classList.add('thump'); if (navigator.vibrate) navigator.vibrate(30); }
  };
}

// ---------- 家人與設定 ----------
const EMOJI = ['🧔', '👩', '🧒', '👧', '👦', '👶', '👴', '👵', '🧑', '🐶', '🧓'];
const COLORS = ['#4E8FC7', '#D9739B', '#E0A526', '#3BA55C', '#8E6AC8', '#E86A92', '#1A9E8F'];
async function renderSettings() {
  const pg = $('#page-settings'); const st = S.settings;
  let est = ''; try { const e = await navigator.storage.estimate(); est = `目前使用約 ${(e.usage / 1048576).toFixed(1)} MB`; } catch (e) {}
  pg.innerHTML = `<button class="back" id="bkS">‹ 成就</button><div class="page-head"><div><h1>家人與設定</h1><p class="sub">每個人會有自己的足跡、徽章與體力設定</p></div><button class="btn seal-btn" id="am">＋ 家人</button></div>
    <label class="f" for="fam">家庭名稱（顯示在年度回顧與分享卡）</label><div class="row"><input class="inp grow" id="fam" value="${esc((await db.kvGet('familyName')) || '')}" placeholder="例如：小林家"><button class="btn small" id="famS">儲存</button></div>
    ${S.members.map(m => `<button class="res" style="width:100%;text-align:left" data-m="${m.id}"><span class="row" style="flex-wrap:nowrap"><span class="avatar" style="background:${m.color}">${m.emoji}</span><span><span class="t">${esc(m.name)}</span><br><span class="small muted">${F.PACE[m.pace]?.label || ''}</span></span></span><span class="muted">編輯 ›</span></button>`).join('')}
    <h2>隱私與備份</h2>
    ${PRIVACY_HTML}
    <div class="panel small">
      <p style="margin-top:0">${IN_CLAUDE ? '點開即用版完全不對外連網。' : '只有在你按下以下功能時才會連網，而且只送出關鍵字或座標，不會送出你的行程或照片：搜尋全世界地點（OpenStreetMap）、查天氣（Open-Meteo）、附近推薦與周邊找（OpenStreetMap、維基百科的知名度資料，或你自己的 Google 金鑰）、放大地圖時的詳細底圖（OpenFreeMap）。'}</p>
      <p style="margin-bottom:0">沒有帳號、沒有追蹤或統計程式。${est}</p>
    </div>
    ${ONLINE ? `<label class="check"><input type="checkbox" id="tl" ${st.tiles ? 'checked' : ''}><span>放大地圖時載入詳細底圖（連網）</span></label>` : '<p class="note">你現在用的是「點開即用版」：完全不連網。搜尋全世界、天氣、附近評價篩選、詳細底圖這四項，要放到 GitHub 的完整版才能用。</p>'}
    ${ONLINE ? `<h2>附近推薦（Google）</h2>
    <div class="panel">
      <p class="small muted" style="margin-top:0">要依「4 星以上、1000 則以上評價」篩選，需要你自己的 Google Maps Platform 金鑰，並啟用 Places API (New)。金鑰只存在這支手機。建議在 Google Cloud 設定金鑰只允許你的網站網址使用。</p>
      <ol class="keysteps"><li>到 console.cloud.google.com 建立專案，並綁定帳單（需要信用卡；Google 每月有免費額度）。</li><li>在「API 和服務」啟用 <b>Places API (New)</b>。</li><li>到「憑證」建立 API 金鑰，在「應用程式限制」選「網站」，加入 <b>${esc(location.origin)}/*</b>；「API 限制」只勾 Places API (New)。</li><li>複製金鑰貼到下面，按儲存。</li></ol>
      <label class="f" for="gk">API 金鑰</label><input class="inp" id="gk" type="password" value="${esc(st.gkey || '')}" placeholder="尚未設定" autocomplete="off">
      <div class="row"><div class="grow"><label class="f" for="mr">最低星等</label><input class="inp" id="mr" type="number" step="0.1" min="0" max="5" value="${st.minRating}"></div>
      <div class="grow"><label class="f" for="mc">最少評價數</label><input class="inp" id="mc" type="number" step="100" min="0" value="${st.minCount}"></div></div>
      <button class="btn small" id="sk" style="margin-top:10px">儲存</button>
    </div>` : ''}
    <h2>和家人共享同一張地圖</h2>
    <div class="panel share">
      <h3>家庭同步檔</h3>
      <p class="small muted" style="margin-top:0">產生一個檔案，用 LINE、AirDrop 或 Email 傳給家人；家人按「合併」，雙方的旅程、照片就會合在一起（新的蓋舊的，各自新增的都保留）。不需要伺服器。</p>
      <div class="row"><button class="btn grow" id="sy1">產生同步檔</button><label class="btn ghost grow" for="sy2">合併家人的同步檔</label><input type="file" id="sy2" accept=".json,application/json" hidden></div>
      <div class="progress" id="syp" hidden><i></i></div>
    </div>
    <h2>備份</h2>
    <div class="row"><button class="btn grow" id="ex">匯出備份檔</button><label class="btn ghost grow" for="im">匯入備份檔</label><input type="file" id="im" accept=".json,application/json" hidden></div>
    <p class="small muted">備份檔含照片，可能很大。換手機時，在新手機匯入即可。備份不含 Google 金鑰。</p>
    <button class="btn ghost" id="wipe" style="width:100%;margin-top:14px;color:#B0352B">清除這支手機上的所有資料</button>
    <p class="note">資料來源：世界遺產 ${S.whs.length} 處（UNESCO 2026 年第 48 屆委員會後清單，名稱為官方英文）；臺灣世界遺產潛力點 18 處（文化部，位置為約略標示）；宜居城市為 EIU 2026 全球宜居指數前十名。國界：Natural Earth。</p>
    ${SIG}`;
  $('#am', pg).onclick = () => memberForm();
  $('#bkS', pg).onclick = () => setTab('badges');
  $('#famS', pg).onclick = async () => { await db.kvSet('familyName', $('#fam', pg).value.trim()); toast('已儲存'); };
  $$('[data-m]', pg).forEach(b => b.onclick = () => memberForm(S.members.find(m => m.id === b.dataset.m)));
  if ($('#tl', pg)) $('#tl', pg).onchange = async e => { st.tiles = e.target.checked; await saveSettings(); applyDetail(); };
  if ($('#sk', pg)) $('#sk', pg).onclick = async () => { st.gkey = $('#gk', pg).value.trim(); st.minRating = +$('#mr', pg).value || 0; st.minCount = +$('#mc', pg).value || 0; await saveSettings(); toast('已儲存在這支手機'); };
  $('#ex', pg).onclick = exportBackup;
  $('#sy1', pg).onclick = async () => {
    const pp = $('#syp', pg); pp.hidden = false;
    const blob = await SY.buildSyncFile(S, (i, n) => pp.firstElementChild.style.width = (i / n * 100) + '%');
    pp.hidden = true; await saveFile(blob, `旅印家庭同步_${today()}.json`);
  };
  $('#sy2', pg).onchange = e => mergeFile(e.target.files[0]);
  $('#im', pg).onchange = e => importBackup(e.target.files[0]);
  $('#wipe', pg).onclick = async () => { if (!(await askConfirm('清除這支手機上所有行程、照片與家人資料？此動作無法復原。', '全部清除'))) return; await db.wipeAll(); location.reload(); };
}
function memberForm(m) {
  const isNew = !m; m = m || { id: uid(), name: '', emoji: EMOJI[S.members.length % EMOJI.length], color: COLORS[S.members.length % COLORS.length], pace: 'adult' };
  openSheet(`<h2>${isNew ? '新增家人' : '編輯家人'}</h2>
    <label class="f" for="mn">稱呼</label><input class="inp" id="mn" value="${esc(m.name)}" placeholder="例如：小寶">
    <label class="f">頭像</label><div class="chips" id="me">${EMOJI.map(e => `<button class="chip ${e === m.emoji ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
    <label class="f">體力與行動（用來估算每天會不會太累）</label><div class="chips" id="mpace">${Object.entries(F.PACE).map(([k, v]) => `<button class="chip ${m.pace === k ? 'on' : ''}" data-p="${k}">${v.icon} ${v.label}</button>`).join('')}</div>
    <label class="f">習慣的時段（用來排時刻表；選了體力類型會帶入建議值）</label>
    <div class="row"><div class="grow"><label class="f" for="mo">最早出門</label><input class="inp" type="time" id="mo" value="${esc(F.ruleOf(m).out)}"></div><div class="grow"><label class="f" for="mb">最晚回住宿</label><input class="inp" type="time" id="mb" value="${esc(F.ruleOf(m).back)}"></div></div>
    <div class="row"><div class="grow"><label class="f" for="mn1">午睡開始</label><input class="inp" type="time" id="mn1" value="${esc((F.ruleOf(m).nap || '').split('-')[0] || '')}"></div><div class="grow"><label class="f" for="mn2">午睡結束</label><input class="inp" type="time" id="mn2" value="${esc((F.ruleOf(m).nap || '').split('-')[1] || '')}"></div></div>
    <label class="f">顏色</label><div class="chips" id="mcol">${COLORS.map(c => `<button class="chip ${c === m.color ? 'on' : ''}" data-c="${c}" style="background:${c};width:36px;height:36px" aria-label="顏色"></button>`).join('')}</div>
    <div class="row" style="margin-top:16px"><button class="btn seal-btn grow" id="sv">儲存</button>${isNew ? '' : '<button class="btn ghost" id="dl" style="color:#B0352B">移除</button>'}</div>`, el => {
    $('#me', el).onclick = e => { const b = e.target.closest('[data-e]'); if (b) { m.emoji = b.dataset.e; $$('#me .chip', el).forEach(x => x.classList.toggle('on', x === b)); } };
    $('#mpace', el).onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; m.pace = b.dataset.p; $$('#mpace .chip', el).forEach(x => x.classList.toggle('on', x === b));
      const r = F.RULE_DEFAULT[m.pace]; $('#mo', el).value = r.out; $('#mb', el).value = r.back; const [n1, n2] = (r.nap || '-').split('-'); $('#mn1', el).value = n1 || ''; $('#mn2', el).value = n2 || ''; };
    $('#mcol', el).onclick = e => { const b = e.target.closest('[data-c]'); if (b) { m.color = b.dataset.c; $$('#mcol .chip', el).forEach(x => x.classList.toggle('on', x === b)); } };
    $('#sv', el).onclick = async () => { m.name = $('#mn', el).value.trim() || '家人';
      const n1 = $('#mn1', el).value, n2 = $('#mn2', el).value; m.rule = { out: $('#mo', el).value || '08:30', back: $('#mb', el).value || '21:00', nap: n1 && n2 ? `${n1}-${n2}` : '' }; if (isNew) S.members.push(m); await saveMembers(); closeSheet(); renderSettings(); };
    if (!isNew) $('#dl', el).onclick = async () => { S.members = S.members.filter(x => x.id !== m.id); await saveMembers(); closeSheet(); renderSettings(); };
  });
}
const b64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
const unb64 = async s => (await fetch(s)).blob();
async function exportBackup() {
  toast('正在打包備份…', 6000);
  const { gkey, ...settings } = S.settings;
  const photos = [];
  for (const p of await db.allPhotos()) photos.push({ ...p, blob: await b64(p.blob), thumb: await b64(p.thumb) });
  const data = { app: 'lvyin', v: 1, at: new Date().toISOString(), members: S.members, settings, trips: S.trips.map(({ photos, ...t }) => t), photos };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' }), name = `旅印備份_${today()}.json`;
  await saveFile(blob, name);
}
async function saveFile(blob, name) {
  if (IN_CLAUDE) {
    const d = DL || await window.claude?.use?.('downloads').catch(() => null);
    if (!d) return toast('這個畫面無法儲存檔案，請改用瀏覽器開啟', 4000);
    try { await d.save({ filename: name, data: blob }); toast('已儲存'); }
    catch (e) { const c = e && e.code; toast(c === 'declined' ? '已取消儲存' : c === 'host_unavailable' ? '這個 App 無法存檔，請改用瀏覽器開啟這個頁面' : c === 'rate_limited' ? '請稍等一下再按一次' : '儲存失敗，請再試一次', 4000); }
    return;
  }
  const f = new File([blob], name, { type: blob.type });
  if (/\.json$/.test(name) && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) {} }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
async function importBackup(file) {
  if (!file) return;
  try {
    const d = JSON.parse(await file.text()); if (d.app !== 'lvyin') throw new Error('不是旅印的備份檔');
    if (!(await askConfirm(`匯入 ${d.trips.length} 趟旅程、${d.photos.length} 張照片？相同的資料會被覆蓋。`, '匯入'))) return;
    await db.kvSet('members', d.members); await db.kvSet('settings', { ...d.settings, gkey: S.settings.gkey });
    for (const t of d.trips) await db.putTrip(t);
    for (const p of d.photos) await db.putPhoto({ ...p, blob: await unb64(p.blob), thumb: await unb64(p.thumb) });
    toast('匯入完成'); setTimeout(() => location.reload(), 800);
  } catch (e) { toast('匯入失敗：' + e.message, 4000); }
}

// ---------- 分頁 ----------
// ---------- 孩子投票 ----------
function kidFavs(t) {
  const sc = {}; for (const v of Object.values(t.votes || {})) for (const [sid, n] of Object.entries(v)) sc[sid] = (sc[sid] || 0) + n;
  const top = Object.entries(sc).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  return new Set(top);
}
function voteSheet(t) {
  if (!t.spots.length) return toast('先加入幾個地點，再讓孩子投票');
  const voters = S.members.filter(m => t.members.includes(m.id));
  const kids = voters.filter(m => ['kid', 'toddler'].includes(m.pace));
  openSheet(`<h2>孩子投票選景點</h2><p class="sub">把手機交給孩子，一張一張選。得票最多的會標上「孩子最愛」。</p>
    <label class="f">誰要投票？</label><div class="chips" id="vw">${(kids.length ? kids : voters).map(m => `<button class="chip" data-m="${m.id}">${m.emoji} ${esc(m.name)}${t.votes?.[m.id] ? '（已投）' : ''}</button>`).join('')}</div>
    <div id="vres" style="margin-top:14px">${voteResult(t)}</div>`, el => {
    $('#vw', el).onclick = e => { const b = e.target.closest('[data-m]'); if (b) voteRun(t, S.members.find(m => m.id === b.dataset.m), 0, {}); };
  });
}
function voteResult(t) {
  const sc = {}; for (const v of Object.values(t.votes || {})) for (const [sid, n] of Object.entries(v)) sc[sid] = (sc[sid] || 0) + n;
  const list = t.spots.map(s => ({ s, n: sc[s.id] || 0 })).sort((a, b) => b.n - a.n);
  if (!Object.keys(t.votes || {}).length) return '<p class="small muted">還沒有人投票。</p>';
  return `<h3>目前票數</h3>${list.map(x => `<div class="res"><span class="grow">${esc(x.s.name)}</span><span class="hearts">${'❤️'.repeat(Math.min(6, Math.round(x.n / 2)))}${x.n % 2 ? '🤍' : ''} ${x.n}</span></div>`).join('')}`;
}
function voteRun(t, m, i, acc) {
  const s = t.spots[i];
  if (!s) {
    t.votes = { ...(t.votes || {}), [m.id]: acc }; saveTrip(t);
    return openSheet(`<div style="text-align:center"><div class="stamp" style="display:inline-block;background:none;min-height:0;width:120px;height:110px"><span class="mark thump" style="width:100px;height:100px;font-size:18px;right:10px">投票<br>完成</span></div>
      <h2>謝謝 ${esc(m.name)}！</h2></div>${voteResult(t)}<button class="btn seal-btn" style="width:100%;margin-top:14px" id="vb">回到行程</button>`, el => $('#vb', el).onclick = () => { closeSheet(); openTrip(t.id); });
  }
  openSheet(`<p class="sub" style="text-align:center">${m.emoji} ${esc(m.name)} 投票中｜${i + 1}／${t.spots.length}</p>
    <div class="vcard"><span class="vtype">${TYPE[s.type] || ''}${s.cc ? '｜' + esc(G.ccName(s.cc)) : ''}</span><b>${esc(s.name)}</b><p>到了這裡的任務：${esc(taskOf(s))}</p></div>
    <div class="vbtns"><button data-v="0">🙅<span>不想去</span></button><button data-v="1">👌<span>可以</span></button><button data-v="2">❤️<span>超想去</span></button></div>`, el => {
    el.querySelector('.vbtns').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; acc[s.id] = +b.dataset.v; voteRun(t, m, i + 1, acc); };
  });
}

// ---------- 長輩安心卡 ----------
function elderSheet(t) {
  const nDays = Math.max(1, ...t.spots.map(s => s.day || 1));
  const days = []; for (let d = 1; d <= nDays; d++) days.push(activeSpots(t, d));
  const h = t.hotel || {}, c = t.contact || {};
  const cc = t.spots[0]?.cc; const [p1, p2] = F.phraseFor(cc);
  const date = d => { if (!t.start) return ''; const x = new Date(t.start); x.setDate(x.getDate() + d - 1); return `${x.getMonth() + 1}/${x.getDate()}`; };
  openSheet(`<h2>長輩安心卡</h2><p class="sub">大字行程加上當地語言的地址卡。迷路時把畫面拿給司機或路人看。</p>
    ${h.address ? '' : '<p class="note">還沒填住宿地址。按右上「編輯」行程就能填，地址卡才完整。</p>'}
    <div class="chips" id="ed">${days.map((_, i) => `<button class="chip ${i ? '' : 'on'}" data-d="${i + 1}">第 ${i + 1} 天${date(i + 1) ? ' ' + date(i + 1) : ''}</button>`).join('')}</div>
    <div class="elder" id="ecard"></div>
    <div class="row" style="margin-top:12px"><button class="btn gold grow" id="esv">存成圖片</button><button class="btn ghost grow" id="efs">全螢幕顯示</button></div>`, el => {
    let cur = 1;
    const draw = () => {
      const ds = days[cur - 1];
      $('#ecard', el).innerHTML = `<div class="e-day">第 ${cur} 天${date(cur) ? '｜' + date(cur) : ''}</div>
        <ol>${ds.map(s => `<li>${esc(s.name)}</li>`).join('') || '<li>這天還沒有安排</li>'}</ol>
        <div class="e-addr"><small>住宿地址（給司機或路人看）</small><p class="e-ph">${esc(p1)}</p><b>${esc(h.name || '（住宿名稱）')}</b><p>${esc(h.address || '（住宿地址）')}</p>${h.phone ? `<p>☎ ${esc(h.phone)}</p>` : ''}
        <p class="e-help">${esc(p2)}</p>${c.name ? `<b>${esc(c.name)}</b>` : ''}</div><span class="full-x" aria-hidden="true">✕</span>`;
    };
    draw();
    $('#ed', el).onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; cur = +b.dataset.d; $$('#ed .chip', el).forEach(x => x.classList.toggle('on', x === b)); draw(); };
    $('#esv', el).onclick = async () => { const blob = await F.elderCardImage({ title: t.title, dayNo: cur, date: date(cur), spots: days[cur - 1], hotel: h, contact: c, cc }); saveFile(blob, `安心卡_第${cur}天.png`); };
    $('#efs', el).onclick = () => { $('#ecard', el).classList.add('full'); toast('點畫面任一處或右上 ✕ 結束全螢幕'); };
    $('#ecard', el).onclick = () => $('#ecard', el).classList.remove('full');
  });
}

// ---------- 行程廣場 ----------
function renderPlaza() {
  const pg = $('#page-plaza'); const tag = S.plazaTag || '';
  const list = P.SAMPLES.filter(x => !tag || x.tags.includes(tag));
  pg.innerHTML = `<div class="page-head"><div><h1>行程廣場</h1><p class="sub">看看別的家庭怎麼玩，喜歡就一鍵加入</p></div></div>
    ${P.BACKEND ? '' : `<p class="note">廣場後台還沒開通，下面是示範行程（地點真實，心得為示範文字）。開通後，大家分享的行程會出現在這裡。${S.drafts.length ? `你有 ${S.drafts.length} 份待送出的分享。` : ''}</p>`}
    <div class="chips" id="ptag" style="margin-bottom:12px"><button class="chip ${tag ? '' : 'on'}" data-t="">全部</button>${P.TAGS.map(x => `<button class="chip ${tag === x ? 'on' : ''}" data-t="${x}">${x}</button>`).join('')}</div>
    <div class="pcards">${list.map(x => {
    const ccs = [...new Set(x.spots.map(s => G.countryAt(s.lat, s.lng)).filter(Boolean))].map(G.ccName);
    return `<button class="pcard" data-id="${x.id}"><span class="pc-top"><span class="pc-days">${x.days}<small>天</small></span><span class="pc-cc">${esc(ccs.join('、'))}</span></span>
      <b>${esc(x.title)}</b><span class="pc-route">${x.spots.slice(0, 4).map(s => esc(s.name)).join(' → ')}${x.spots.length > 4 ? ' …' : ''}</span>
      <span class="pc-tags">${x.tags.map(t => `<i>${esc(t)}</i>`).join('')}${x.sample ? '<i class="demo">示範</i>' : ''}</span></button>`;
  }).join('') || '<div class="empty">這個標籤還沒有行程。</div>'}</div>`;
  $('#ptag', pg).onclick = e => { const b = e.target.closest('[data-t]'); if (b) { S.plazaTag = b.dataset.t; renderPlaza(); } };
  $$('.pcard', pg).forEach(b => b.onclick = () => plazaDetail(P.SAMPLES.find(x => x.id === b.dataset.id)));
}
function plazaDetail(x) {
  const days = []; for (let d = 1; d <= x.days; d++) days.push(x.spots.filter(s => s.day === d));
  openSheet(`<h2>${esc(x.title)}</h2><p class="sub">${esc(x.author)}${x.sample ? '｜示範行程' : ''}｜${x.tags.map(esc).join('、')}</p>
    <div class="minimap" id="pmini" style="height:180px"></div>
    ${days.map((ds, i) => ds.length ? `<div class="day"><b>第 ${i + 1} 天</b></div>${ds.map((s, j) => `<div class="spot"><span class="n">${j + 1}</span><span><span class="t">${esc(s.name)}</span><br><span class="m">${TYPE[s.type] || ''}</span></span><span></span></div>`).join('')}` : '').join('')}
    ${x.tips ? `<h3 style="margin-top:16px">作者的小技巧</h3><p>${esc(x.tips)}</p>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn seal-btn grow" id="cp">加入我的行程</button><button class="btn ghost" id="rp">檢舉</button></div>`, el => {
    setTimeout(() => {
      const mm = L.map($('#pmini', el), { zoomControl: false, attributionControl: false });
      mm.fitBounds(x.spots.map(s => [s.lat, s.lng]), { padding: [24, 24], maxZoom: 11 });
      L.geoJSON({ type: 'FeatureCollection', features: S.feats }, { style: { color: '#4A6C83', weight: .6, fillColor: '#34566E', fillOpacity: 1 }, interactive: false }).addTo(mm);
      days.forEach((ds, i) => { if (ds.length > 1) L.polyline(ds.map(s => [s.lat, s.lng]), { color: DAYC[i % DAYC.length], weight: 3, dashArray: '2 8' }).addTo(mm); ds.forEach(s => L.circleMarker([s.lat, s.lng], { radius: 6, color: '#fff', weight: 2, fillColor: DAYC[i % DAYC.length], fillOpacity: 1 }).addTo(mm)); });
    }, 60);
    $('#cp', el).onclick = async () => {
      const t = { id: uid(), title: x.title, start: '', end: '', status: 'plan', members: S.members.map(m => m.id), checklist: DEFAULT_CHECK.map(c => ({ t: c, done: false })), photos: [], created: Date.now(), from: x.id,
        spots: x.spots.map(s => ({ id: uid(), visited: false, stamp: false, ...s, cc: G.countryAt(s.lat, s.lng) })) };
      S.trips.push(t); await saveTrip(t); drawMine(); closeSheet(); S.tripSeg = 'plan'; setTab('trips'); openTrip(t.id); toast('已加入你的行程，記得設定日期');
    };
    $('#rp', el).onclick = () => toast(P.BACKEND ? '已送出檢舉' : '廣場後台開通後才能檢舉');
  });
}
async function publishSheet(t) {
  if (!t.spots.length) return toast('先加入地點，才能分享');
  const picks = (t.photos || []).filter(p => p.pick).slice(0, 12);
  openSheet(`<h2>分享到行程廣場</h2>
    <p class="note">會公開：地點、每天的路線、你寫的小技巧、你選的照片。<br>不會公開：日期、家人資料、照片的拍攝地點與時間。</p>
    <label class="f" for="pt">標題</label><input class="inp" id="pt" value="${esc(t.title)}">
    <label class="f">適合誰</label><div class="chips" id="ptg">${P.TAGS.map(x => `<button class="chip" data-t="${x}">${x}</button>`).join('')}</div>
    <label class="f" for="ptp">給其他家庭的小技巧</label><textarea class="inp" id="ptp" rows="4" placeholder="例如：帶小孩建議早上去，下午人很多"></textarea>
    ${picks.length ? `<label class="f">選幾張照片（最多 6 張）</label><div class="grid" id="pph">${picks.map(p => `<button class="ph" data-p="${p.id}" style="background-image:url(${urlOf(p)})" aria-label="照片"></button>`).join('')}</div>` : '<p class="small muted">挑好精選照片後，可以一起分享照片。</p>'}
    <button class="btn seal-btn" id="pgo" style="width:100%;margin-top:14px">${P.BACKEND ? '發布' : '存成待送出的分享'}</button>
    ${P.BACKEND ? '' : '<p class="small muted">廣場後台還沒開通，先存在這支手機，開通後一鍵送出。</p>'}`, el => {
    $('#ptg', el).onclick = e => { const b = e.target.closest('[data-t]'); if (b) b.classList.toggle('on'); };
    if ($('#pph', el)) $('#pph', el).onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; if (!b.classList.contains('pick') && $$('#pph .pick', el).length >= 6) return toast('最多 6 張'); b.classList.toggle('pick'); };
    $('#pgo', el).onclick = async () => {
      const pub = P.toPublic(t, { title: $('#pt', el).value.trim(), tags: $$('#ptg .on', el).map(b => b.dataset.t), tips: $('#ptp', el).value.trim() });
      pub.photoIds = $$('#pph .pick', el).map(b => b.dataset.p); pub.tripId = t.id; pub.at = Date.now();
      S.drafts = [...S.drafts.filter(d => d.tripId !== t.id), pub]; await db.kvSet('plazaDrafts', S.drafts);
      closeSheet(); toast(P.BACKEND ? '已發布' : '已存成待送出的分享');
    };
  });
}

// ---------- 開場：去過的國家逐一亮起 ----------
function introAnim() {
  const st = stats(); const order = []; const seen = new Set();
  for (const t of [...S.trips].filter(t => t.status === 'done').sort((a, b) => (a.start || '').localeCompare(b.start || ''))) for (const s of t.spots) if (s.visited && s.cc && !seen.has(s.cc)) { seen.add(s.cc); order.push(s.cc); }
  if (!order.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layers = {}; countryLayer.eachLayer(l => { const a = l.feature.properties._a2; if (seen.has(a)) (layers[a] = layers[a] || []).push(l); });
  order.forEach(a => (layers[a] || []).forEach(l => l.setStyle({ fillColor: '#34566E' })));
  const nums = { c: $('#stCountries'), w: $('#stWhs') }; nums.c.textContent = 0;
  order.forEach((a, i) => setTimeout(() => {
    (layers[a] || []).forEach(l => l.setStyle({ fillColor: '#FFF3D0' }));
    setTimeout(() => (layers[a] || []).forEach(l => l.setStyle({ fillColor: rampOf(S.vIdx.cc.get(a)?.size || 1) })), 260);
    nums.c.textContent = i + 1;
  }, 500 + i * Math.max(120, 900 / order.length)));
}

function setTab(tab) {
  if (S.picking && tab !== 'map') endPick(false);
  S.tab = tab;
  $$('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab || (tab === 'settings' && b.dataset.tab === 'badges')));
  for (const k of ['trips', 'plaza', 'album', 'badges', 'settings']) $('#page-' + k).hidden = k !== tab;
  const onMap = tab === 'map'; $('.topbar').hidden = !onMap; $('#layers').hidden = !onMap; if (S.vIdx) drawLegend();
  if (tab === 'trips') S.openTrip ? openTrip(S.openTrip) : renderTrips();
  if (tab === 'plaza') renderPlaza();
  if (tab === 'album') renderAlbum();
  if (tab === 'badges') renderBadges();
  if (tab === 'settings') renderSettings();
  if (onMap) setTimeout(() => map.invalidateSize(), 50);
  const pg = $('#page-' + tab); if (pg) pg.scrollTop = 0;
}
// 每一頁右上角都有 ✕，點了回到地圖（頁面重畫後自動補上）
for (const k of ['trips', 'plaza', 'album', 'badges', 'settings']) {
  const pg = $('#page-' + k);
  const put = () => { if (!pg.querySelector(':scope > .page-x')) pg.insertAdjacentHTML('afterbegin', '<button class="page-x" aria-label="關閉，回到地圖">✕</button>'); };
  new MutationObserver(put).observe(pg, { childList: true }); put();
  pg.addEventListener('click', e => { if (e.target.closest('.page-x')) setTab('map'); });
}
$('#tabbar').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); };
$('#statsBtn').onclick = () => setTab('badges');
// ---------- 啟動 ----------
(async () => {
  try {
    await load(); initMap(); db.persist(); introAnim();
    if (!S.trips.length && !(await db.kvGet('welcomed'))) {
      await db.kvSet('welcomed', true);
      openSheet(`<div style="text-align:center"><div class="seal" style="margin:6px auto 12px;width:72px;height:72px;font-size:22px">旅<br>印</div>
        <h2>把全家去過的地方，插成一張世界地圖</h2>
        <p class="sub">在地圖上點世界遺產或搜尋地點，加入行程；出發後打勾、讓孩子蓋章；回來按「完成旅程」，就會插上金色旗子。</p>
        ${PRIVACY_HTML}
        <p class="small muted" style="text-align:left">${IN_CLAUDE ? '' : '用瀏覽器選單「加入主畫面」，就能像 App 一樣離線開啟。'}</p>
        <button class="btn seal-btn" style="width:100%" data-close>開始</button>${SIG}</div>`);
    }
  } catch (e) { document.body.insertAdjacentHTML('beforeend', `<div class="toast show">啟動失敗：${esc(e.message)}</div>`); console.error(e); }
  if (IN_CLAUDE) { window.claude?.use?.('downloads').then(d => DL = d).catch(() => {}); }
  else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
