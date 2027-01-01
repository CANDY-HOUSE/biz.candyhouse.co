import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';

const DAYS = 30;

// 當地某一天的 0 點：at 那一天往後 offset 天（負的往前）。照年月日重建，不沿用時刻：有的時區日光節約時間換日那天沒有 0 點
const dayStart = (at, offset) => {
  const day = new Date(at);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset).getTime();
};

// 回包的一格是短陣列 [次數, 台數, 最晚一行, 最早開鎖, 開著]（時刻是當天 0 點起算的秒數、沒有是 null，開著是秒），
// key 是它在那一份名單（devices / people / methods）裡的位置：換成 { key: { count, doors, last, firstUnlock, open } }，
// 各段期間的名單順序不同，換成 key 之後才接得起來
const cellOf = ([count, doors, last, firstUnlock, open]) => ({ count, doors, last, firstUnlock, open });
const keyed = (cells, list) =>
  Object.fromEntries(Object.entries(cells).map(([at, cell]) => [list[at].key, cellOf(cell)]));
const readDays = ({ days, devices, people, methods }) =>
  days.map(({ day, from, to, by }) => ({
    day,
    from,
    to,
    by: {
      door: keyed(by.door, devices),
      person: keyed(by.person, people),
      method: keyed(by.method, methods),
    },
  }));

// 各段期間的門／人／方式照 key 併成一份：次數 total、開著的秒數 open 各自相加。哪幾個畫在前面由圖照看的那個數排
const sumByKey = (entries) => {
  const byKey = new Map();
  entries.forEach((entry) => {
    const had = byKey.get(entry.key);
    byKey.set(entry.key, had ? { ...had, total: had.total + entry.total, open: had.open + entry.open } : entry);
  });
  return [...byKey.values()];
};

/* 履歷按天的統計（履歷的分析，components/HistoryAnalytics）。targets 與履歷清單的相同；每一天的數由雲端算好（api/useManageGroup 的 getHistoryStats）。
   與清單、電池曲線一樣一段一段讀：先問最近 30 個當地日（到明天 0 點為止），loadEarlier(done) 再問更早的 30 天接在前面，done(failed)，沒有天數上限。
   targets 或語言換了就重問。
   回傳 { stats, failed, retry, loadEarlier }：stats 是 { from, hasEarlier, days, devices, people, methods }（days 的每一天帶 by：各種分法的每個 key 那一天的一格），第一個回包還沒到是 undefined；
   failed 是最近一次回包失敗時的那一筆（原因給畫面顯示；之後問到了就清掉），retry() 從頭重問；
   hasEarlier 是雲端說更早還有沒有紀錄（沒有時按鈕不能按）。 */
export function useHistoryStats(targets) {
  const { getHistoryStats } = useContext(GlobalStateContext).gManageGroup;
  const { language } = useTranslation().i18n;
  const text = JSON.stringify(targets);
  const [stats, setStats] = useState();
  const [failed, setFailed] = useState();
  // targets、語言換了就加一：之前問的回包不收
  const run = useRef(0);

  const ask = useCallback(
    (to, done) => {
      const asked = run.current;
      const from = dayStart(to, -DAYS);
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      getHistoryStats({ list: JSON.parse(text), from, to, tz }, (resp) => {
        if (asked !== run.current) return done?.(true);
        if (resp.success) {
          const { devices, people, methods, hasEarlier } = resp.data;
          setFailed(undefined);
          setStats((prev) => ({
            from,
            hasEarlier,
            days: [...readDays(resp.data), ...(prev?.days ?? [])],
            devices: sumByKey([...devices, ...(prev?.devices ?? [])]),
            people: sumByKey([...people, ...(prev?.people ?? [])]),
            methods: sumByKey([...methods, ...(prev?.methods ?? [])]),
          }));
        } else {
          console.error('[history stats]', resp);
          setFailed(resp);
        }
        return done?.(!resp.success);
      });
    },
    [text, getHistoryStats]
  );

  const retry = useCallback(() => {
    run.current += 1;
    setStats(undefined);
    setFailed(undefined);
    if (text !== '[]') ask(dayStart(Date.now(), 1));
  }, [text, ask]);
  useEffect(retry, [retry, language]);

  return { stats, failed, retry, loadEarlier: (done) => ask(stats.from, done) };
}
