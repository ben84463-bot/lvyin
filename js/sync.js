// 家人共享：家庭同步檔（產生檔案、合併檔案）。不經過任何伺服器。
import * as db from './db.js';

const blobTo64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
const from64 = async s => (await fetch(s)).blob();

// ---------- 合併（同步檔與雲端共用） ----------
export async function getDeleted() { return (await db.kvGet('deleted')) || []; }
export async function markDeleted(id) { const d = await getDeleted(); d.push({ id, at: Date.now() }); await db.kvSet('deleted', d.slice(-500)); }

// data: { members, trips, deleted, photos:[{...meta, blob, thumb}] }，photos 的 blob 可以是 Blob 或 dataURL
export async function mergeData(data, S) {
  const r = { tripsNew: 0, tripsUpd: 0, tripsDel: 0, photosNew: 0, membersNew: 0 };
  const idMap = {};
  for (const m of data.members || []) {
    if (S.members.some(x => x.id === m.id)) continue;
    const same = S.members.find(x => x.name === m.name);
    if (same) { idMap[m.id] = same.id; continue; }
    S.members.push(m); r.membersNew++;
  }
  if (r.membersNew) await db.kvSet('members', S.members);
  const localDel = await getDeleted();
  for (const del of data.deleted || []) {
    const t = S.trips.find(x => x.id === del.id);
    if (t && del.at > (t.updated || 0)) {
      for (const p of t.photos || []) await db.delPhoto(p.id);
      await db.delTrip(t.id); S.trips = S.trips.filter(x => x.id !== t.id); r.tripsDel++;
    }
    if (!localDel.some(x => x.id === del.id)) localDel.push(del);
  }
  await db.kvSet('deleted', localDel.slice(-500));
  for (const inc of data.trips || []) {
    const t = { ...inc, members: (inc.members || []).map(id => idMap[id] || id) };
    delete t.photos;
    if (localDel.some(x => x.id === t.id && x.at >= (t.updated || 0))) continue;
    const cur = S.trips.find(x => x.id === t.id);
    if (!cur) { await db.putTrip(t); S.trips.push({ ...t, photos: [] }); r.tripsNew++; }
    else if ((t.updated || 0) > (cur.updated || 0)) { await db.putTrip(t); Object.assign(cur, t); r.tripsUpd++; }
  }
  for (const p of data.photos || []) {
    const t = S.trips.find(x => x.id === p.tripId); if (!t) continue;
    const have = (t.photos || []).find(x => x.id === p.id);
    if (have) {
      if ((p.updated || 0) > (have.updated || 0)) { const full = await db.getPhoto(p.id); if (full) { Object.assign(full, { pick: p.pick, spotId: p.spotId, updated: p.updated }); await db.putPhoto(full); Object.assign(have, { pick: p.pick, spotId: p.spotId, updated: p.updated }); } }
      continue;
    }
    const blob = typeof p.blob === 'string' ? await from64(p.blob) : p.blob;
    const thumb = typeof p.thumb === 'string' ? await from64(p.thumb) : p.thumb;
    if (!blob) continue;
    const full = { ...p, blob, thumb: thumb || blob };
    await db.putPhoto(full); t.photos = t.photos || []; t.photos.push({ ...full, blob: undefined }); r.photosNew++;
  }
  return r;
}

// ---------- 同步檔 ----------
export async function buildSyncFile(S, onProgress) {
  const photos = []; const all = await db.allPhotos(); let i = 0;
  for (const p of all) { photos.push({ ...p, blob: await blobTo64(p.blob), thumb: await blobTo64(p.thumb) }); onProgress && onProgress(++i, all.length); }
  const data = { app: 'lvyin', kind: 'sync', v: 1, at: new Date().toISOString(), members: S.members, trips: S.trips.map(({ photos, ...t }) => t), deleted: await getDeleted(), photos };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

