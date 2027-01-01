import { useCallback, useContext, useEffect, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { usePagedLog } from './usePagedLog';

/* 履歷的回包 → 分頁清單的一頁 { items, lastKey }，lastKey 是每台裝置往下接的位置 { 裝置: 時間 }。
   單台的 data 是陣列，沒說後面還有沒有：這一頁有紀錄就從最後一筆往下接；全部裝置的是 { items, deviceLastKeys, hasMore }。 */
const pageOf = (data, [{ deviceUUID }]) => {
  if (!Array.isArray(data)) return { items: data?.items, lastKey: data?.hasMore ? data.deviceLastKeys : null };
  return { items: data, lastKey: data.length ? { [deviceUUID]: data[data.length - 1].timestamp } : null };
};

/* 履歷清單（單台履歷畫面、全部裝置的履歷頁共用）。targets：要看的裝置，單台 [{ deviceUUID }]、全部裝置 [{ deviceId }, …]。
   第一頁是常駐讀取：別處開關鎖多了一筆、紀錄被隱藏、卡片改了名，雲端把新的第一頁推過來，已經往下接的舊紀錄留著（hooks/usePagedLog）。
   startAt（可不給）：從這個時間點往舊的看（在履歷的分析長按某一天並確認了）。第一頁改成只問一次的舊頁（每台裝置的 lastKey 都是 startAt），不常駐。
   回傳 { items, loaded, failed, retry, hasMore, loadMore, hide }：loaded 是第一頁答過了；failed 是第一頁失敗的回包（成功是 null），retry() 重讀第一頁；loadMore(done) 往下接一頁舊紀錄，done(failed)；
   hide(item) 請雲端把一筆隱藏，成功了從畫面拿掉。 */
export function useDeviceHistory(targets, startAt) {
  const { watchDeviceHistory, getDeviceHistory, makeInvisibleHistory } = useContext(GlobalStateContext).gManageGroup;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(null);
  const text = JSON.stringify(targets);

  const query = useCallback(
    (lastKey, cb) => {
      const list = JSON.parse(text);
      const got = (resp) => {
        // 第一頁的回包（含推送）：失敗的留著給畫面顯示原因
        if (!lastKey) setFailed(resp.success ? null : resp);
        cb(resp.success ? { ...resp, data: pageOf(resp.data, list) } : resp);
      };
      if (!lastKey && !startAt) return watchDeviceHistory(list, got);
      const from = (target) => ({
        ...target,
        lastKey: lastKey ? lastKey[target.deviceUUID ?? target.deviceId] || null : startAt,
      });
      return getDeviceHistory(list.map(from), got);
    },
    [text, startAt, watchDeviceHistory, getDeviceHistory]
  );
  const { items, lastKey, load, remove } = usePagedLog(query);

  // 換了起點就是另一份清單：它的第一頁答了才算讀到
  const readFirst = useCallback(() => {
    setLoaded(false);
    setFailed(null);
    load(null, () => setLoaded(true));
  }, [load]);
  useEffect(() => {
    if (text !== '[]') readFirst();
  }, [text, readFirst]);

  const hide = useCallback(
    (item) =>
      makeInvisibleHistory({ deviceUUID: item.device_id, timestamp: item.timestamp }, (resp) => {
        if (resp.success) remove(item);
      }),
    [makeInvisibleHistory, remove]
  );

  return {
    items,
    loaded,
    failed,
    retry: readFirst,
    hasMore: Boolean(lastKey),
    loadMore: (done) => load(lastKey, done),
    hide,
  };
}
