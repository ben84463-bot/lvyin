// 地理計算與（使用者按下時才發生的）對外查詢
export const R = 6371;
export function dist(a, b) {
  const t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const fmtKm = d => d < 1 ? Math.round(d * 1000) + ' 公尺' : (d < 10 ? d.toFixed(1) : Math.round(d)) + ' 公里';

// 路線排序：最近鄰 + 2-opt。start 為起點索引（預設第一個）。
export function optimizeOrder(pts, start = 0) {
  const n = pts.length; if (n < 3) return pts.map((_, i) => i);
  const used = new Array(n).fill(false), ord = [start]; used[start] = true;
  for (let k = 1; k < n; k++) {
    const last = pts[ord[ord.length - 1]]; let bi = -1, bd = Infinity;
    for (let i = 0; i < n; i++) if (!used[i]) { const d = dist(last, pts[i]); if (d < bd) { bd = d; bi = i; } }
    used[bi] = true; ord.push(bi);
  }
  let improved = true, guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    for (let i = 1; i < n - 2; i++) for (let j = i + 1; j < n - 1; j++) {
      const a = pts[ord[i - 1]], b = pts[ord[i]], c = pts[ord[j]], d = pts[ord[j + 1]];
      if (dist(a, c) + dist(b, d) < dist(a, b) + dist(c, d) - 1e-9) {
        ord.splice(i, j - i + 1, ...ord.slice(i, j + 1).reverse()); improved = true;
      }
    }
  }
  return ord;
}
// 依路線順序切成 days 天：在相鄰距離最大的地方切開，並讓每天景點數接近
export function splitDays(ordered, days) {
  const n = ordered.length; days = Math.max(1, Math.min(days, n));
  if (days === 1) return ordered.map(() => 1);
  const gaps = [];
  for (let i = 1; i < n; i++) gaps.push({ i, d: dist(ordered[i - 1], ordered[i]) });
  const target = n / days; const cuts = [];
  // 在每個理想切點附近 ±1/2 天的範圍內，挑距離最大的空檔
  for (let k = 1; k < days; k++) {
    const ideal = Math.round(k * target), lo = Math.max(1, Math.round(ideal - target / 2)), hi = Math.min(n - 1, Math.round(ideal + target / 2));
    let best = null;
    for (const g of gaps) if (g.i >= lo && g.i <= hi && !cuts.includes(g.i) && (!cuts.length || g.i > cuts[cuts.length - 1])) if (!best || g.d > best.d) best = g;
    if (best) cuts.push(best.i);
  }
  const out = []; let day = 1;
  for (let i = 0; i < n; i++) { if (cuts.includes(i)) day++; out.push(day); }
  return out;
}
export function gmapsDir(spots) {
  if (!spots.length) return '#';
  const p = s => `${s.lat},${s.lng}`;
  if (spots.length === 1) return `https://www.google.com/maps/search/?api=1&query=${p(spots[0])}`;
  const o = spots[0], d = spots[spots.length - 1], w = spots.slice(1, -1).slice(0, 9).map(p).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${p(o)}&destination=${p(d)}${w ? '&waypoints=' + encodeURIComponent(w) : ''}`;
}
export const gmapsSearch = (q, s) => `https://www.google.com/maps/search/${encodeURIComponent(q)}/@${s.lat},${s.lng},15z`;

// 國家判定（點在多邊形內）
let FEATS = null;
export function setCountryFeatures(feats, num2a2) {
  FEATS = feats.map(f => {
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    const polys = f.geometry ? (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) : [];
    for (const poly of polys) for (const [x, y] of poly[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    return { a2: num2a2[f.id] || null, polys, bb: [minX, minY, maxX, maxY] };
  });
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function countryAt(lat, lng) {
  if (!FEATS) return null;
  const r = countryAt0(lat, lng); if (r || lng >= 0) return r;
  return countryAt0(lat, lng + 360);
}
function countryAt0(lat, lng) {
  for (const f of FEATS) {
    if (!f.a2 || lng < f.bb[0] || lng > f.bb[2] || lat < f.bb[1] || lat > f.bb[3]) continue;
    for (const poly of f.polys) if (inRing(lng, lat, poly[0])) return f.a2;
  }
  // 海岸邊緣的點：找 0.3 度內最近的國家
  let best = null, bd = 0.3;
  for (const f of FEATS) {
    if (!f.a2 || lng < f.bb[0] - bd || lng > f.bb[2] + bd || lat < f.bb[1] - bd || lat > f.bb[3] + bd) continue;
    for (const poly of f.polys) for (const [x, y] of poly[0]) { const d = Math.hypot(x - lng, y - lat); if (d < bd) { bd = d; best = f.a2; } }
  }
  return best;
}
const dn = (() => { try { return new Intl.DisplayNames(['zh-Hant-TW'], { type: 'region' }); } catch (e) { return null; } })();
export const ccName = cc => cc === 'XJ' ? '耶路撒冷' : (dn && cc ? (dn.of(cc) || cc) : (cc || ''));

// ---------- 對外查詢（只在使用者按下時呼叫；只送出關鍵字或座標） ----------
async function getJSON(url, opt) {
  const r = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit', ...opt });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
export async function searchPlaces(q) {
  const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
  const j = await getJSON(u);
  return j.map(x => ({ name: x.name || x.display_name.split(',')[0], full: x.display_name, lat: +x.lat, lng: +x.lon }));
}
// 地圖點選：用座標反查地名（連網，只送出座標）
export async function reverse(lat, lng) {
  const j = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=zh-TW&lat=${lat}&lon=${lng}`);
  const a = j.address || {};
  const name = j.name || a.tourism || a.attraction || a.amenity || a.leisure || a.road || a.suburb || a.village || a.town || a.city || (j.display_name || '').split(',')[0];
  const area = [a.suburb || a.village || a.town, a.city || a.county, a.state].filter(Boolean).filter((v, i, x) => x.indexOf(v) === i).join('、');
  return { name: name || '', area, full: j.display_name || '' };
}
export async function overpassNearby(s, radiusM, kind) {
  const F = {
    food: ['["amenity"~"^(restaurant|cafe)$"]["name"]'],
    poi: ['["tourism"~"^(attraction|museum|viewpoint|gallery|theme_park|zoo|aquarium)$"]["name"]'],
    playground: ['["leisure"="playground"]'],
    park: ['["leisure"="park"]["name"]'],
    indoor: ['["tourism"~"^(museum|aquarium|gallery)$"]["name"]', '["amenity"~"^(library|community_centre)$"]["name"]'],
    cafe: ['["amenity"="cafe"]["name"]'],
    toilets: ['["amenity"="toilets"]'],
    access: ['["amenity"="toilets"]["wheelchair"="yes"]', '["wheelchair"="yes"]["tourism"]["name"]']
  }[kind] || [];
  const body = F.map(f => `nwr(around:${radiusM},${s.lat},${s.lng})${f};`).join('');
  const q = `[out:json][timeout:20];(${body});out center 60;`;
  const j = await getJSON('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const fallback = { playground: '遊戲場', toilets: '公共廁所', access: '無障礙廁所', park: '公園' }[kind];
  return j.elements.map(e => ({ name: e.tags['name:zh-Hant'] || e.tags['name:zh'] || e.tags.name || fallback, lat: e.lat || e.center?.lat, lng: e.lon || e.center?.lon, wheel: e.tags.wheelchair === 'yes' }))
    .filter(x => x.name && x.lat).map(x => ({ ...x, d: dist(s, x) })).sort((a, b) => a.d - b.d).slice(0, 30);
}
// Google Places API (New)：需要使用者自己的金鑰；金鑰只存在本機
export async function googleNearby(key, s, radiusM, kind, minRating, minCount) {
  const body = {
    includedTypes: Array.isArray(kind) ? kind : kind === 'food' ? ['restaurant'] : ['tourist_attraction'], maxResultCount: 20, rankPreference: 'POPULARITY', languageCode: 'zh-TW',
    locationRestriction: { circle: { center: { latitude: s.lat, longitude: s.lng }, radius: Math.min(50000, radiusM) } }
  };
  const j = await getJSON('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST', body: JSON.stringify(body), referrerPolicy: 'origin', headers: {
      'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.displayName,places.rating,places.userRatingCount,places.location,places.googleMapsUri,places.primaryTypeDisplayName,places.primaryType'
    }
  });
  return (j.places || []).map(p => ({ name: p.displayName?.text, rating: p.rating || 0, count: p.userRatingCount || 0, lat: p.location.latitude, lng: p.location.longitude, url: p.googleMapsUri, type: p.primaryTypeDisplayName?.text || '', gtype: p.primaryType || '' }))
    .filter(p => p.rating >= minRating && p.count >= minCount).map(p => ({ ...p, d: dist(s, p) })).sort((a, b) => b.rating - a.rating || b.count - a.count);
}
// 天氣：Open-Meteo（免金鑰）。16 天內用預報；更遠則用去年同期實際天氣作參考
export async function weather(s, start, end) {
  const day = 864e5, now = new Date(); now.setHours(0, 0, 0, 0);
  const sd = new Date(start), ed = new Date(end || start);
  const span = Math.min(14, Math.round((ed - sd) / day) + 1);
  const f = d => d.toISOString().slice(0, 10);
  const vars = 'daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=auto';
  if (sd - now <= 15 * day && sd >= now) {
    const e2 = new Date(Math.min(+sd + (span - 1) * day, +now + 15 * day));
    const j = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lng}&${vars}&start_date=${f(sd)}&end_date=${f(e2)}`);
    return { kind: '預報', d: j.daily };
  }
  const ly = new Date(sd); ly.setFullYear(ly.getFullYear() - 1);
  while (ly > now - 5 * day) ly.setFullYear(ly.getFullYear() - 1);
  const le = new Date(+ly + (span - 1) * day);
  const j = await getJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${s.lat}&longitude=${s.lng}&${vars}&start_date=${f(ly)}&end_date=${f(le)}`);
  return { kind: `${ly.getFullYear()} 年同期實際天氣（參考）`, d: j.daily };
}
export const wxIcon = c => c == null ? '' : c <= 1 ? '☀️' : c <= 3 ? '⛅' : c <= 48 ? '🌫️' : c <= 67 ? '🌧️' : c <= 77 ? '❄️' : c <= 82 ? '🌦️' : c <= 86 ? '🌨️' : '⛈️';

// ---------- 知名度（不需金鑰）：OpenStreetMap 有維基百科條目的地點 × 維基百科瀏覽人次 ----------
const FAMOUS = {
  poi: ['["tourism"~"^(attraction|museum|viewpoint|gallery|theme_park|zoo|aquarium)$"]', '["historic"~"^(castle|monument|memorial|archaeological_site|ruins|fort|palace)$"]', '["amenity"="place_of_worship"]["tourism"]', '["building"~"^(temple|shrine|cathedral|church)$"]["tourism"]'],
  park: ['["leisure"~"^(park|garden|nature_reserve)$"]', '["boundary"="national_park"]', '["natural"~"^(peak|waterfall|beach|volcano|cave_entrance)$"]'],
  indoor: ['["tourism"~"^(museum|gallery|aquarium)$"]'],
  kids: ['["tourism"~"^(theme_park|zoo|aquarium)$"]', '["leisure"="water_park"]']
};
const wdCache = new Map(), pvCache = new Map();
function months() {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  const end = d.toISOString().slice(0, 7).replace('-', '') + '01';
  d.setUTCMonth(d.getUTCMonth() - 11);
  return [d.toISOString().slice(0, 7).replace('-', '') + '01', end];
}
async function monthlyViews(wiki, title) {
  const k = wiki + ':' + title; if (pvCache.has(k)) return pvCache.get(k);
  const [a, b] = months();
  let v = 0;
  try {
    const j = await getJSON(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${wiki}.wikipedia/all-access/user/${encodeURIComponent(title.replace(/ /g, '_'))}/monthly/${a}/${b}`);
    const it = j.items || []; v = it.length ? Math.round(it.reduce((s, x) => s + x.views, 0) / it.length) : 0;
  } catch (e) { v = 0; }
  pvCache.set(k, v); return v;
}
export async function famousNearby(s, radiusM, kind) {
  const F = FAMOUS[kind] || FAMOUS.poi;
  const body = F.map(f => `nwr(around:${radiusM},${s.lat},${s.lng})${f}["wikidata"];`).join('');
  const j = await getJSON('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(`[out:json][timeout:25];(${body});out center tags 120;`), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const seen = new Map();
  for (const e of j.elements) {
    const q = e.tags?.wikidata, lat = e.lat || e.center?.lat, lng = e.lon || e.center?.lon;
    if (!q || !lat || seen.has(q)) continue;
    seen.set(q, { q, lat, lng, osmName: e.tags['name:zh-Hant'] || e.tags['name:zh-TW'] || e.tags['name:zh'] || e.tags.name || '' });
  }
  const ids = [...seen.keys()];
  // 一次最多 50 筆：取中文名稱與有幾種語言的維基百科介紹
  for (let i = 0; i < ids.length; i += 50) {
    const need = ids.slice(i, i + 50).filter(q => !wdCache.has(q)); if (!need.length) continue;
    const w = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*&props=sitelinks|labels&languages=zh-tw|zh-hant|zh|en&ids=${need.join('|')}`);
    for (const [q, en] of Object.entries(w.entities || {})) {
      const sl = en.sitelinks || {}, lb = en.labels || {};
      const wikis = Object.keys(sl).filter(k => /wiki$/.test(k) && !/^(commons|species|wikidata|meta)wiki$/.test(k) && !/(voyage|quote|source|books|news|versity|tionary)$/.test(k));
      wdCache.set(q, { zh: (lb['zh-tw'] || lb['zh-hant'] || lb.zh)?.value || '', en: lb.en?.value || '', langs: wikis.length, enT: sl.enwiki?.title || '', zhT: sl.zhwiki?.title || '' });
    }
  }
  let list = ids.map(q => ({ ...seen.get(q), ...(wdCache.get(q) || { langs: 0 }) })).map(x => ({ q: x.q, lat: x.lat, lng: x.lng, name: x.zh || x.osmName || x.en, en: x.en, langs: x.langs, enT: x.enT, zhT: x.zhT, d: dist(s, x) }))
    .filter(x => x.name && x.langs > 0).sort((a, b) => b.langs - a.langs).slice(0, 25);
  // 前 25 名查過去 12 個月的英文維基百科平均每月瀏覽人次（沒有英文條目就用中文）
  await Promise.all(list.map(async x => { x.views = x.enT ? await monthlyViews('en', x.enT) : x.zhT ? await monthlyViews('zh', x.zhT) : 0; x.vwiki = x.enT ? 'en' : x.zhT ? 'zh' : ''; }));
  list.sort((a, b) => (b.views - a.views) || (b.langs - a.langs));
  return list;
}
export const wikiUrl = x => x.zhT ? `https://zh.wikipedia.org/zh-tw/${encodeURIComponent(x.zhT)}` : x.enT ? `https://en.wikipedia.org/wiki/${encodeURIComponent(x.enT)}` : `https://www.wikidata.org/wiki/${x.q}`;
