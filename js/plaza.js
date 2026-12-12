// 行程廣場：大家分享的行程。後台（Supabase 或 Firebase）尚未開通前，只顯示示範行程，發布會先存成草稿。
export const BACKEND = null; // 開通後在這裡接上後台設定

export const TAGS = ['親子', '三代同堂', '長輩同行', '推車友善', '年輕人', '國內'];

// 示範行程：地點都是真實地點，心得為示範文字
export const SAMPLES = [
  {
    id: 'demo-kyoto', sample: true, title: '京都奈良 5 天親子慢遊', days: 5, tags: ['親子', '三代同堂'], author: '旅印示範',
    tips: '每天只排 2 到 3 個點，中午回飯店休息。奈良公園的鹿會搶地圖和紙袋，零食收進包包。清水寺一早去人比較少。',
    spots: [
      { name: '古都京都文化財', lat: 34.9949, lng: 135.7850, type: 'whs', ref: 688, cat: 'c', day: 1 },
      { name: '伏見稻荷大社', lat: 34.9671, lng: 135.7727, type: 'poi', cat: 'c', day: 1 },
      { name: '嵐山竹林小徑', lat: 35.0170, lng: 135.6713, type: 'poi', cat: 'n', day: 2 },
      { name: '古都奈良文化財', lat: 34.6851, lng: 135.8398, type: 'whs', ref: 870, cat: 'c', day: 3 },
      { name: '奈良公園', lat: 34.6851, lng: 135.8430, type: 'poi', cat: 'n', day: 3 },
      { name: '法隆寺地區佛教建築', lat: 34.6142, lng: 135.7342, type: 'whs', ref: 660, cat: 'c', day: 4 },
      { name: '姬路城', lat: 34.8394, lng: 134.6939, type: 'whs', ref: 661, cat: 'c', day: 5 }
    ]
  },
  {
    id: 'demo-korea', sample: true, title: '首爾慶州 6 天長輩也能走', days: 6, tags: ['長輩同行', '三代同堂'], author: '旅印示範',
    tips: '昌德宮後苑要預約導覽。慶州景點分散，建議包車或搭計程車，長輩比較不累。',
    spots: [
      { name: '昌德宮', lat: 37.5794, lng: 126.9910, type: 'whs', ref: 816, cat: 'c', day: 1 },
      { name: '宗廟', lat: 37.5744, lng: 126.9941, type: 'whs', ref: 738, cat: 'c', day: 1 },
      { name: '水原華城', lat: 37.2871, lng: 127.0119, type: 'whs', ref: 817, cat: 'c', day: 2 },
      { name: '慶州歷史區', lat: 35.8350, lng: 129.2190, type: 'whs', ref: 976, cat: 'c', day: 4 },
      { name: '石窟庵與佛國寺', lat: 35.7900, lng: 129.3320, type: 'whs', ref: 736, cat: 'c', day: 5 }
    ]
  },
  {
    id: 'demo-east-tw', sample: true, title: '花東世遺潛力點 4 天', days: 4, tags: ['親子', '國內'], author: '旅印示範',
    tips: '太魯閣步道開放狀況出發前要先查。卑南遺址公園有親子考古體驗，記得帶帽子。',
    spots: [
      { name: '太魯閣國家公園', lat: 24.16, lng: 121.62, type: 'tw', ref: 'tw2', cat: 'n', day: 1 },
      { name: '卑南遺址與都蘭山', lat: 22.79, lng: 121.11, type: 'tw', ref: 'tw5', cat: 'c', day: 3 },
      { name: '蘭嶼聚落與自然景觀', lat: 22.04, lng: 121.55, type: 'tw', ref: 'tw11', cat: 'm', day: 4 }
    ]
  }
];

// 發布前清理：只留景點與第幾天，不含日期、家人、照片位置
export function toPublic(trip, { tips, tags, title }) {
  return {
    title: title || trip.title, days: Math.max(1, ...trip.spots.map(s => s.day || 1)), tags, tips,
    spots: trip.spots.map(s => ({ name: s.name, lat: +s.lat.toFixed(4), lng: +s.lng.toFixed(4), type: s.type, ref: s.ref ?? null, cat: s.cat, day: s.day || 1 }))
  };
}
// 照片去除拍攝資訊：重新繪製成新圖片（不帶 EXIF）
export async function cleanPhoto(blob, max = 1280) {
  const img = await createImageBitmap(blob); const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .82));
}
