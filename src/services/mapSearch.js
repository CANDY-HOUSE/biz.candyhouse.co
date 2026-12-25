// 地圖搜尋框裡的座標：「緯度, 經度」兩個十進位數，逗號或空白分開，全形數字和符號也算。
// 兩個數都要有小數點：「10 20」這種文字是在找裝置名稱，不是座標。
const PAIR = /^([+-]?\d+\.\d+)°?\s*[,、\s]\s*([+-]?\d+\.\d+)°?$/;

/** @returns {{ latitude: number, longitude: number } | null} 不是座標，或超出範圍，就是 null */
export function parseCoordinates(text) {
  const [, latitude, longitude] = PAIR.exec(text.normalize('NFKC').trim())?.map(Number) ?? [];
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}
