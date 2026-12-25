// Raster tile source for map pages. Kept in one place so the provider can change without touching pages.
// tile.openstreetmap.org has no SLA and may block heavy commercial use; move to a contracted
// OSM provider (Stadia、MapTiler) before traffic grows.
export const mapTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  // Shortest form the OSMF attribution guidelines accept, linked to the licence page.
  // 瀏覽器在新分頁開啟，不離開 Biz；APP 內由 MapView 攔下，在 APP 內開啟。
  attribution:
    '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">&copy; OpenStreetMap</a>',
  // 圖磚最細到 19；再放大就把 19 的圖磚拉大來用，讓靠得很近的標記分得開。
  maxNativeZoom: 19,
  maxZoom: 22,
};
