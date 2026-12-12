# 旅印｜家庭旅遊世界地圖

v1.9.0｜2026-12-12

把全家去過的地方插成一張世界地圖：行前規劃、自動排路線、出發打勾與親子集章、完成插旗、精選照片、輸出 MP4。

## 隱私原則

- 照片、行程、家人資料只存在手機瀏覽器的本機資料庫（IndexedDB）。沒有帳號、沒有伺服器、沒有追蹤或統計程式。
- 只有使用者按下以下功能時才會連網，送出的只有關鍵字或座標：
  - 搜尋全世界地點：OpenStreetMap Nominatim
  - 查天氣：Open-Meteo
  - 附近推薦與周邊知名度：OpenStreetMap Overpass + Wikidata + Wikimedia 瀏覽人次（只送出座標與地點名稱），或使用者自己的 Google Places API (New) 金鑰
  - 放大地圖時的詳細底圖：OpenFreeMap（可在「家人與設定」關閉）
- 世界遺產、臺灣潛力點、宜居城市、國界資料都內建在 `data/`，第一次開啟後可離線使用。

## 放到 GitHub Pages

1. 在 GitHub 的 `ben84463-bot.github.io` repo 建一個資料夾，例如 `lvyin/`。
2. 把這個資料夾裡的所有檔案（含 `data/`、`js/`、`vendor/`、`icons/`）上傳進去。
3. 開啟 `https://ben84463-bot.github.io/lvyin/`。
4. 手機上：iPhone 用 Safari「分享 → 加入主畫面」；Android 用 Chrome「⋮ → 加到主畫面／安裝應用程式」。

## 和家人共享

### 家庭同步檔（不需伺服器）
「成就 → 家人與設定 → 產生同步檔」，用 LINE、AirDrop 或 Email 傳給家人；家人按「合併家人的同步檔」。新的蓋舊的，雙方各自新增的都保留，含全部照片。

## Google 附近推薦（選用）

1. 在 Google Cloud 建立專案，啟用 **Places API (New)**，建立 API 金鑰。
2. 金鑰限制：應用程式限制選「網站」，加入 `https://ben84463-bot.github.io/*`；API 限制只勾 Places API (New)。
3. 在 App「家人」頁貼上金鑰。金鑰只存在該手機。

## 資料來源

- 世界遺產 1,273 處：UNESCO 世界遺產名錄（2026 年第 48 屆委員會後），取自 npm 套件 `@worldwideview/wwv-plugin-unesco-sites` 的 2026-08-23 快照。名稱為官方英文。
- 臺灣世界遺產潛力點 18 處：文化部名單；座標為約略標示。
- 宜居城市：EIU Global Liveability Index 2026 前十名。
- 國界：Natural Earth（world-atlas 50m）。

## 使用的開源元件

Leaflet、topojson-client、exifr、mp4-muxer、world-atlas（皆為 MIT 或 ISC 授權），署名字型 Great Vibes（SIL OFL 1.1，見 vendor/sign-OFL.txt），地圖引擎 MapLibre GL JS（BSD-3，見 vendor/maplibre-LICENSE.txt）與 maplibre-gl-leaflet。詳細底圖來自 OpenFreeMap（© OpenMapTiles © OpenStreetMap）。
