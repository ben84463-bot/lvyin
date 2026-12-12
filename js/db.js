// 本機資料庫：所有資料只存在這台裝置的瀏覽器（IndexedDB），不會上傳。
const DB_NAME = 'lvyin', VER = 1;
let _db;
function open() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('trips')) d.createObjectStore('trips', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('photos')) {
        const s = d.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('trip', 'tripId');
      }
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const kvGet = k => tx('kv', 'readonly', s => req(s.get(k)));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => { s.put(v, k); });
export const getTrips = () => tx('trips', 'readonly', s => req(s.getAll()));
export const putTrip = t => tx('trips', 'readwrite', s => { s.put(t); });
export const delTrip = id => tx('trips', 'readwrite', s => { s.delete(id); });
export const putPhoto = p => tx('photos', 'readwrite', s => { s.put(p); });
export const getPhoto = id => tx('photos', 'readonly', s => req(s.get(id)));
export const delPhoto = id => tx('photos', 'readwrite', s => { s.delete(id); });
export const photosOfTrip = tid => tx('photos', 'readonly', s => req(s.index('trip').getAll(tid)));
export const allPhotos = () => tx('photos', 'readonly', s => req(s.getAll()));
export async function wipeAll() {
  const d = await open(); d.close(); _db = null;
  await req(indexedDB.deleteDatabase(DB_NAME));
}
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
  return false;
}
