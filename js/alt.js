// 較輕鬆的替代景點：依可用時間、路程與停留時間、評價門檻排序
import { dist } from './geo.js';
import { leg } from './family.js';

// 類型：Google Places 類型、OpenStreetMap 條件、建議停留（分）、輕鬆度（1–5）
export const KINDS = {
  cafe:   { label: '☕ 咖啡甜點', g: ['cafe', 'bakery'], osm: 'cafe', stay: 45, calm: 5, q: '咖啡廳' },
  indoor: { label: '🏛️ 博物館美術館', g: ['museum', 'art_gallery'], osm: 'indoor', stay: 90, calm: 4, q: '博物館' },
  park:   { label: '🌳 公園綠地', g: ['park'], osm: 'park', stay: 60, calm: 4, q: '公園' },
  aqua:   { label: '🐠 水族館動物園', g: ['aquarium', 'zoo'], osm: 'indoor', stay: 120, calm: 3, q: '水族館' },
  mall:   { label: '🛍️ 商場室內逛', g: ['shopping_mall'], osm: 'indoor', stay: 90, calm: 4, q: '購物中心' },
  sight:  { label: '📸 景點地標', g: ['tourist_attraction'], osm: 'poi', stay: 60, calm: 3, q: '景點' }
};
export const PRESETS = [[1, '1 小時'], [2, '2 小時'], [3, '3 小時'], [4, '半天'], [8, '一天']];

// 依可用時間推算搜尋半徑（單程交通最多佔 25%）
export function radiusFor(hours) {
  const oneWay = hours * 60 * 0.25;
  const km = oneWay <= 18 ? oneWay / 60 * 4 / 1.3 : (oneWay - 15) / 60 * 28 / 1.3;
  return Math.round(Math.max(.8, Math.min(20, km)) * 1000);
}
// 估算：前一站→候選→下一站，停留時間配合剩餘時間
export function evaluate(c, kind, prev, next, hours, orig) {
  const k = KINDS[kind] || KINDS.sight;
  const a = prev ? leg(prev, c) : { min: 0, walk: 0, mode: '' };
  const b = next ? leg(c, next) : { min: 0, walk: 0, mode: '' };
  // 可用時間＝去程＋停留（到下一站的路程另列，因為原本就要走）
  const budget = hours * 60;
  const stay = Math.max(30, Math.min(k.stay, budget - a.min));
  const total = Math.round(a.min + stay);
  const fit = total <= budget;
  let delta = null;
  if (orig) {
    const oa = prev ? leg(prev, orig).min : 0, ob = next ? leg(orig, next).min : 0;
    delta = Math.round((a.min + stay + b.min) - (oa + (orig.stay || 120) + ob));
  }
  const travel = a.min + b.min;
  const walk = a.walk + b.walk + stay / 60 * (kind === 'park' || kind === 'sight' ? .8 : .3);
  const calm = Math.max(1, Math.min(5, k.calm - (walk > 3 ? 1 : 0) + (walk < 1 ? 1 : 0)));
  const ratingScore = c.rating ? (c.rating - 3.5) * 2 + Math.log10(Math.max(10, c.count)) : 0;
  const score = (fit ? 10 : 0) + calm * 1.2 + ratingScore - travel / 30;
  return { go: Math.round(a.min), goMode: a.mode, back: Math.round(b.min), backMode: b.mode, stay, total, fit, walk, calm, score, delta };
}
export const near = (p, s, km) => dist(p, s) <= km;
