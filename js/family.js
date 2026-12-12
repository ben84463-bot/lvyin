// 三代同堂：全家體力節奏表、長輩安心卡、孩子投票
import { dist } from './geo.js';

export const PACE = {
  adult: { label: '一般成人', icon: '🚶', hours: 9, km: 10 },
  elder: { label: '長輩', icon: '🧓', hours: 5.5, km: 4 },
  kid: { label: '學齡孩童', icon: '🧒', hours: 7, km: 6 },
  toddler: { label: '幼兒', icon: '👶', hours: 5, km: 2.5 },
  stroller: { label: '推嬰兒車', icon: '👶', hours: 7, km: 6 },
  wheelchair: { label: '輪椅', icon: '♿', hours: 6, km: 4 }
};
export const STAY = { whs: 120, tw: 120, city: 180, poi: 90, food: 60, place: 60 };
const WALK_IN = { whs: 1.0, tw: 1.0, city: .9, poi: .8, food: .1, place: .5 }; // 景點內每小時步行公里
export const stayOf = s => s.stay || STAY[s.type] || 60;

// 兩點之間：1.2 公里內步行，其餘搭車（含進出站步行）
export function leg(a, b) {
  const d = dist(a, b) * 1.3;
  if (d <= 1.2) return { min: d / 4 * 60, walk: d, mode: '步行' };
  if (d > 80) return { min: d / 80 * 60 + 25, walk: .5, mode: '長程交通' };
  return { min: 15 + d / 28 * 60, walk: .4, mode: '大眾運輸' };
}
export function dayLoad(spots) {
  let min = 0, walk = 0;
  spots.forEach((s, i) => {
    const st = stayOf(s); min += st; walk += st / 60 * (WALK_IN[s.type] ?? .5);
    if (i) { const l = leg(spots[i - 1], s); min += l.min; walk += l.walk; }
  });
  return { hours: min / 60, km: walk };
}
export function memberLoad(load, pace) {
  const p = PACE[pace] || PACE.adult;
  return Math.round(Math.max(load.hours / p.hours, load.km / p.km) * 100);
}
export function daySuggest(load, members) {
  const out = [];
  const over = members.map(m => ({ m, pct: memberLoad(load, m.pace) })).filter(x => x.pct > 100).sort((a, b) => b.pct - a.pct);
  if (over.length) out.push(`${over.map(x => x.m.name).join('、')}這天可能太累（約 ${load.hours.toFixed(1)} 小時、步行 ${load.km.toFixed(1)} 公里），建議減少一個地點或安排午休。`);
  const rests = Math.floor(load.hours / 2);
  if (rests && members.some(m => ['elder', 'toddler', 'kid', 'stroller', 'wheelchair'].includes(m.pace))) out.push(`建議安排 ${rests} 次休息，每到一個地點先找廁所。`);
  if (members.some(m => m.pace === 'stroller' || m.pace === 'wheelchair')) out.push('有推車或輪椅同行：出發前先確認車站電梯與景點無障礙路線。');
  return out;
}

// 當地語言的求助句（以第一個地點所在國家決定）
const PHRASE = {
  JP: ['この住所まで連れて行ってください。', '道に迷いました。家族に連絡してください。'],
  KR: ['이 주소로 데려다 주세요.', '길을 잃었어요. 가족에게 연락해 주세요.'],
  TH: ['กรุณาพาฉันไปที่อยู่นี้', 'ฉันหลงทาง กรุณาติดต่อครอบครัวของฉัน'],
  VN: ['Vui lòng đưa tôi đến địa chỉ này.', 'Tôi bị lạc. Vui lòng liên lạc với gia đình tôi.'],
  FR: ["Pouvez-vous m'emmener à cette adresse, s'il vous plaît ?", 'Je suis perdu. Pouvez-vous appeler ma famille ?'],
  DE: ['Bitte bringen Sie mich zu dieser Adresse.', 'Ich habe mich verlaufen. Bitte rufen Sie meine Familie an.'],
  ES: ['Por favor, lléveme a esta dirección.', 'Estoy perdido. Por favor, llame a mi familia.'],
  IT: ['Per favore, mi porti a questo indirizzo.', 'Mi sono perso. Per favore, chiami la mia famiglia.'],
  PT: ['Por favor, leve-me a este endereço.', 'Estou perdido. Por favor, ligue para a minha família.'],
  ID: ['Tolong antar saya ke alamat ini.', 'Saya tersesat. Tolong hubungi keluarga saya.'],
  ZH: ['請帶我到這個地址。', '我迷路了，請幫我聯絡家人。'],
  EN: ['Please take me to this address.', 'I am lost. Please call my family.']
};
const LANG = { JP: 'JP', KR: 'KR', TH: 'TH', VN: 'VN', FR: 'FR', BE: 'FR', MC: 'FR', DE: 'DE', AT: 'DE', CH: 'DE', ES: 'ES', MX: 'ES', AR: 'ES', CL: 'ES', PE: 'ES', CO: 'ES', IT: 'IT', PT: 'PT', BR: 'PT', ID: 'ID', MY: 'ID', TW: 'ZH', CN: 'ZH', HK: 'ZH', MO: 'ZH', SG: 'ZH' };
export const phraseFor = cc => PHRASE[LANG[cc] || 'EN'];

const SERIF = "'Noto Serif TC','Songti TC','Source Han Serif TC','PMingLiU',serif";
const SANS = "system-ui,-apple-system,'PingFang TC','Noto Sans TC',sans-serif";
function wrap(g, text, x, y, maxW, lh) {
  let line = '', yy = y;
  for (const ch of text) { if (g.measureText(line + ch).width > maxW && line) { g.fillText(line, x, yy); line = ch; yy += lh; } else line += ch; }
  if (line) g.fillText(line, x, yy); return yy + lh;
}
// 長輩安心卡圖片：1080×1920，大字、高對比
export function elderCardImage({ title, dayNo, date, spots, hotel, contact, cc }) {
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#0F2A3F'; g.fillRect(0, 0, W, 250);
  g.fillStyle = '#F2B544'; g.font = `900 92px ${SERIF}`; g.textBaseline = 'alphabetic'; g.fillText(`第 ${dayNo} 天`, 60, 130);
  g.fillStyle = '#fff'; g.font = `600 44px ${SANS}`; g.fillText(`${title}${date ? '｜' + date : ''}`.slice(0, 26), 60, 205);
  let y = 340;
  spots.slice(0, 7).forEach((s, i) => {
    g.fillStyle = '#D2453A'; g.beginPath(); g.arc(104, y - 30, 46, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = `900 52px ${SANS}`; g.textAlign = 'center'; g.fillText(String(i + 1), 104, y - 12); g.textAlign = 'left';
    g.fillStyle = '#13283A'; g.font = `800 72px ${SANS}`;
    y = wrap(g, s.name, 180, y, W - 240, 84) + 40;
  });
  const top = Math.max(y + 10, 820);
  g.fillStyle = '#FFF4D6'; g.beginPath(); g.roundRect(40, top, W - 80, H - top - 40, 28); g.fill();
  g.strokeStyle = '#C98A12'; g.lineWidth = 6; g.stroke();
  const [p1, p2] = phraseFor(cc);
  g.fillStyle = '#7A5200'; g.font = `700 44px ${SANS}`; g.fillText('住宿地址（給司機或路人看）', 80, top + 80);
  g.fillStyle = '#13283A'; g.font = `800 58px ${SANS}`;
  let yy = wrap(g, p1, 80, top + 160, W - 160, 72);
  g.font = `900 70px ${SANS}`; yy = wrap(g, hotel.name || '（請在行程中填寫住宿名稱）', 80, yy + 20, W - 160, 84);
  g.font = `800 56px ${SANS}`; yy = wrap(g, hotel.address || '（請填寫住宿地址，最好用當地文字）', 80, yy, W - 160, 70);
  if (hotel.phone) { g.fillText('☎ ' + hotel.phone, 80, yy + 6); yy += 80; }
  g.fillStyle = '#B0352B'; g.font = `800 52px ${SANS}`; yy = wrap(g, p2, 80, yy + 30, W - 160, 66);
  if (contact.name || contact.phone) { g.fillStyle = '#13283A'; g.font = `900 60px ${SANS}`; wrap(g, `${contact.name || ''} ${contact.phone || ''}`.trim(), 80, yy + 16, W - 160, 72); }
  return new Promise(r => cv.toBlob(r, 'image/png'));
}

// ---------- 自動時刻表 ----------
export const RULE_DEFAULT = {
  adult: { out: '08:30', back: '21:00', nap: '' },
  elder: { out: '09:00', back: '19:30', nap: '' },
  kid: { out: '08:30', back: '20:30', nap: '' },
  toddler: { out: '09:00', back: '19:00', nap: '12:30-14:30' },
  stroller: { out: '09:00', back: '19:30', nap: '12:30-14:00' },
  wheelchair: { out: '09:00', back: '19:30', nap: '' }
};
export const ruleOf = m => ({ ...RULE_DEFAULT[m.pace || 'adult'], ...(m.rule || {}) });
export const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const hhmm = n => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(Math.round(n % 60)).padStart(2, '0')}`;
const napOf = r => { if (!r.nap) return null; const [a, b] = r.nap.split('-'); return a && b ? [toMin(a), toMin(b)] : null; };

// 依家人時段排出一天的時刻表；回傳項目與提醒
export function schedule(spots, members, startStr) {
  const rules = members.map(m => ({ m, r: ruleOf(m) }));
  const earliest = Math.max(...rules.map(x => toMin(x.r.out)), 0);
  const backBy = Math.min(...rules.map(x => toMin(x.r.back)), 24 * 60);
  const naps = rules.map(x => ({ m: x.m, n: napOf(x.r) })).filter(x => x.n);
  const restEvery = members.some(m => ['elder', 'toddler', 'stroller', 'wheelchair'].includes(m.pace)) ? 120 : 0;
  let t = Math.max(toMin(startStr || hhmm(earliest)), 0);
  const items = [], warn = [];
  if (startStr && toMin(startStr) < earliest) warn.push(`出發時間早於 ${rules.filter(x => toMin(x.r.out) > toMin(startStr)).map(x => x.m.name).join('、')} 習慣的 ${hhmm(earliest)}。`);
  let lunch = false, dinner = false, napDone = false, sinceRest = 0;
  const push = (type, min, label, extra = {}) => { items.push({ type, start: t, end: t + min, label, ...extra }); t += min; };
  spots.forEach((s, i) => {
    if (i) { const l = leg(spots[i - 1], s); push('go', Math.round(l.min / 5) * 5 || 5, `${l.mode}約 ${Math.round(l.min)} 分`); sinceRest += l.min; }
    if (!lunch && t >= 11 * 60 + 30) { push('meal', 60, '午餐'); lunch = true; sinceRest = 0; }
    if (!napDone && naps.length) {
      const [a, b] = naps[0].n;
      if (t >= a - 15) { push('nap', Math.max(30, b - Math.max(a, t)), `${naps.map(x => x.m.name).join('、')}午睡：回住宿或找室內安靜處休息`); napDone = true; sinceRest = 0; }
    }
    if (restEvery && sinceRest >= restEvery) { push('rest', 20, '休息、上廁所'); sinceRest = 0; }
    if (!dinner && t >= 17 * 60 + 30) { push('meal', 75, '晚餐'); dinner = true; }
    const st = stayOf(s); push('stay', st, s.name, { spot: s }); sinceRest += st;
  });
  if (spots.length && !lunch && t > 12 * 60) warn.push('這天沒有空出午餐時間，可以減少一個地點。');
  if (t > backBy) warn.push(`預計 ${hhmm(t)} 結束，晚於 ${rules.filter(x => toMin(x.r.back) < t).map(x => x.m.name).join('、')} 希望的 ${hhmm(backBy)} 回住宿。`);
  return { items, warn, end: t, start: items[0]?.start ?? t };
}
