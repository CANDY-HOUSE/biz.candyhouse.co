import { useCallback, useEffect, useRef, useState } from 'react';

const text = JSON.stringify;

/* 第一頁換新（雲端推來的、換了連線重讀的）：新的第一頁放最上面，畫面上已經往下接的舊紀錄留著。
   新的第一頁的最後一筆在畫面上找得到，就從那一筆後面接著留，往下接的位置（lastKey）不變；
   找不到，或雲端說整份只有這一頁（lastKey 為空），就只留新的第一頁、從它往下接：畫面上比它舊的紀錄和它之間可能隔了沒讀過的，
   留著會是一個看不出來的洞；畫面上沒有比它舊的（例如第一頁裡一筆被隱藏、舊的遞補進來）就沒有洞，同樣是整份換成新的第一頁。
   新的第一頁是空的：沒有可以接的那一筆，也沒有新紀錄要放上去，畫面上已經讀到的原樣留著。 */
export const withFirstPage = (shown, items, lastKey) => {
  if (!items.length) return shown;
  const tail = text(items[items.length - 1]);
  const at = lastKey ? shown.items.findIndex((item) => text(item) === tail) : -1;
  return at === -1 ? { items, lastKey } : { items: [...items, ...shown.items.slice(at + 1)], lastKey: shown.lastKey };
};

/* 分頁清單的狀態（由新到舊；Hub3 Pro 的診斷事件、裝置履歷共用）。
   query(lastKey, cb) 發一次請求：lastKey 為空是第一頁，常駐讀取（hooks/useCallbacks 的 read），
   回傳 release，之後資料變了雲端推來的新第一頁也交給同一個 cb；有 lastKey 的是往下接的舊紀錄，雲端只答一次。
   回包的 data 是 { items, lastKey }，lastKey 為空表示後面沒有了。
   onFailure(reply)：請求失敗時呼叫（要自己提示的畫面用；不給就由請求層照標準格式提示）。
   回傳 { items, lastKey, loading, load, remove }：
   load(lastKey, done)：lastKey 為空從頭重讀，否則往下接一頁；done(failed) 在這一次請求有結果時呼叫。
   remove(item)：把一筆從畫面拿掉（使用者隱藏了它）。 */
export const usePagedLog = (query, onFailure) => {
  const [shown, setShown] = useState({ items: [], lastKey: null });
  const [loading, setLoading] = useState(false);
  // 畫面上現在這一份。回包來的當下照它算下一份，往下接的那一頁才知道自己接的位置還在不在
  const latest = useRef(shown);
  const change = useCallback((next) => {
    latest.current = next(latest.current);
    setShown(latest.current);
  }, []);
  // 每次請求遞增。往下接的那一頁只收最後一次請求的回包；第一頁的回包（含推送）收到清單從頭重讀為止。
  // 無回應由請求層按逾時回一個失敗回包
  const reqIdRef = useRef(0);
  const firstIdRef = useRef(0);
  const releaseRef = useRef();

  useEffect(() => () => releaseRef.current?.(), []);

  const load = useCallback(
    (key, done) => {
      const reqId = ++reqIdRef.current;
      if (!key) {
        firstIdRef.current = reqId;
        releaseRef.current?.();
        change(() => ({ items: [], lastKey: null }));
      }
      setLoading(true);
      const release = query(key || undefined, (resp) => {
        if (reqId !== (key ? reqIdRef : firstIdRef).current) return;
        if (reqId === reqIdRef.current) setLoading(false);
        if (resp?.success === false) {
          onFailure?.(resp);
          done?.(true);
          return;
        }
        const payload = resp?.data && !Array.isArray(resp.data) ? resp.data : resp || {};
        const list = Array.isArray(payload.items) ? payload.items : [];
        const next = payload.lastKey || null;
        // 往下接的那一頁在路上時，推來的新第一頁和畫面上的接不起來、清單換成只有新的第一頁：這一頁接的位置已經不在，不收
        change((prev) => {
          if (!key) return withFirstPage(prev, list, next);
          return prev.lastKey === key ? { items: [...prev.items, ...list], lastKey: next } : prev;
        });
        done?.(false);
      });
      if (!key) releaseRef.current = release;
    },
    [change, onFailure, query]
  );

  const remove = useCallback(
    (item) => change((prev) => ({ ...prev, items: prev.items.filter((each) => text(each) !== text(item)) })),
    [change]
  );

  return { ...shown, loading, load, remove };
};
