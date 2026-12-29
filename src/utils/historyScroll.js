/* 履歷清單換了內容之後捲到哪裡（清單最新的在最下面）。before：換之前的 { height, top, client, newest }，after：換之後的 { height, newest }，
   newest 認得出最新一筆。回傳新的 scrollTop，不用動回 null。
   上面接了舊紀錄（最新一筆沒變、變高了）：畫面上原本那幾筆留在原位，露出半列新接的。
   下面多了新紀錄：原本就在最下面的跟著到最下面，往上捲著看舊紀錄的留在原位。 */
export const scrollTopAfter = (before, after, rowHeight) => {
  const grown = after.height - before.height;
  if (after.newest === before.newest) return grown > 0 ? before.top + grown - rowHeight / 2 : null;
  return before.height - before.top - before.client <= rowHeight / 2 ? after.height : null;
};
