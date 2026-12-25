import L from 'leaflet';

const CRS = L.CRS.EPSG3857;
// 縮放級別 0 時整個世界的寬度（px）。圖磚左右無限重複，點也跟著畫在看得到的每一份世界上。
const WORLD = CRS.scale(0);
// 點的直徑（CSS px）：看得到整個國家時 3，放大到街道後逐級變大，看得清、點得到。
const dotSize = (zoom) => Math.min(Math.max(3, zoom - 9), 10);
// 點擊時，離點多近算點到（CSS px）。
const REACH = 12;

// 一個圓點的像素：[離中心幾行、幾列, 顏色（一個 32 位元整數，最高 8 位是不透明度）]，不含全透明的。
const dotPixels = (color, size) => {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  context.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
  context.fill();
  const pixels = new Uint32Array(context.getImageData(0, 0, size, size).data.buffer);
  const middle = size >> 1;
  return [...pixels]
    .map((value, index) => [Math.floor(index / size) - middle, (index % size) - middle, value])
    .filter(([, , value]) => value);
};

/**
 * 把幾十萬個點畫在一張 canvas 上的 Leaflet 圖層（一點一個 DOM 標記畫不動）。
 * 拖動和縮放動畫由 L.Renderer 搬動整張 canvas，停下來或離開畫好的範圍才重畫。
 * new DotsLayer([{ color, points: [[緯度, 經度, …], …] }, …])：後面的組畫在上面。
 */
const DotsLayer = L.Renderer.extend({
  // 畫面外多畫的範圍（相對地圖大小），拖動時邊緣不會馬上露出空白。
  options: { padding: 0.25 },

  initialize(groups, options) {
    L.Renderer.prototype.initialize.call(this, options);
    // 投影只算一次：縮放級別 0 的像素座標，重畫時只要乘上倍率。
    this._groups = groups.map(({ color, points }) => {
      const at = new Float64Array(points.length * 2);
      points.forEach(([latitude, longitude], index) => {
        const { x, y } = CRS.latLngToPoint(L.latLng(latitude, longitude), 0);
        at[index * 2] = x;
        at[index * 2 + 1] = y;
      });
      return { color, points, at };
    });
  },

  /** 離這個座標最近、點得到的那一點（一樣近時取畫在上面的）；沒有就是 undefined。 */
  nearest(latlng) {
    const { x, y } = CRS.latLngToPoint(latlng, 0);
    let best = (REACH / 2 ** this._map.getZoom()) ** 2;
    let found;
    this._groups.forEach(({ points, at }) => {
      for (let i = 0; i < at.length; i += 2) {
        const across = Math.abs(at[i] - x) % WORLD;
        const distance = Math.min(across, WORLD - across) ** 2 + (at[i + 1] - y) ** 2;
        if (distance <= best) {
          best = distance;
          found = points[i / 2];
        }
      }
    });
    return found;
  },

  /** 現在畫的點的直徑（CSS px）。 */
  dotSize() {
    return dotSize(this._map.getZoom());
  },

  getEvents() {
    return { ...L.Renderer.prototype.getEvents.call(this), move: this._onMove };
  },

  // 長距離拖動或滑行時，畫面一離開畫好的範圍就重畫，不等停下來。
  _onMove() {
    const view = this._map;
    const shown = L.bounds([[0, 0], view.getSize()].map((corner) => view.containerPointToLayerPoint(corner)));
    if (this._zoom === view.getZoom() && !this._bounds.contains(shown)) this._update();
  },

  _initContainer() {
    this._container = document.createElement('canvas');
  },

  _destroyContainer() {
    this._container.remove();
    delete this._container;
  },

  _update() {
    if (this._map._animatingZoom && this._bounds) return;
    L.Renderer.prototype._update.call(this);
    const canvas = this._container;
    const ratio = window.devicePixelRatio;
    const { min } = this._bounds;
    const size = this._bounds.getSize();
    const width = Math.round(size.x * ratio);
    const height = Math.round(size.y * ratio);
    // 地圖沒有大小（被隱藏）時沒有東西可畫；大小回來後 Leaflet 會再呼叫一次。
    if (!width || !height) return;
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;
    L.DomUtil.setPosition(canvas, min);

    const context = canvas.getContext('2d');
    const zoom = this._map.getZoom();
    const scale = 2 ** zoom * ratio;
    const world = WORLD * scale;
    const origin = this._map.getPixelOrigin().add(min).multiplyBy(ratio);
    const dot = Math.round(dotSize(zoom) * ratio);
    // 直接寫像素：畫面上有九萬多個點時，逐點 drawImage 實測多花一倍以上的時間。
    const frame = context.createImageData(width, height);
    const screen = new Uint32Array(frame.data.buffer);
    this._groups.forEach(({ color, at }) => {
      const pixels = dotPixels(color, dot).map(([row, column, value]) => [row * width + column, value]);
      // 同一組落在同一個像素的點只畫一次：縮小時大多數的點是重疊的。
      const drawn = new Uint8Array(width * height);
      for (let i = 0; i < at.length; i += 2) {
        const y = Math.round(at[i + 1] * scale - origin.y);
        // 圓點會超出 canvas 的不畫：那裡在 padding 裡，畫面上看不到。
        if (y < dot || y >= height - dot) continue;
        // 從畫面最左邊的那一份世界開始，每一份畫一次。
        const left = at[i] * scale - origin.x;
        for (let x = left - Math.floor((left - dot) / world) * world; x < width - dot - 1; x += world) {
          const center = y * width + Math.round(x);
          if (drawn[center]) continue;
          drawn[center] = 1;
          for (const [offset, value] of pixels) {
            // 圓點邊緣是半透明的，不蓋掉已經畫好的實心部分。
            if (value >>> 24 >= screen[center + offset] >>> 24) screen[center + offset] = value;
          }
        }
      }
    });
    context.putImageData(frame, 0, 0);
  },
});

export default DotsLayer;
