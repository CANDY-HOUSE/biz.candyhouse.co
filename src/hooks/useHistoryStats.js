import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';

const DAYS = 30;

// 當地某一天的 0 點：at 那一天往後 offset 天（負的往前）。照年月日重建，不沿用時刻：有的時區日光節約時間換日那天沒有 0 點
const dayStart = (at, offset) => {
  const day = new Date(at);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset).getTime();
};

// 各段期間的門／人照 key 併成一份、次數相加，多的在前
const sumByKey = (entries) => {
  const byKey = new Map();
  entries.forEach((entry) => {
    const had = byKey.get(entry.key);
    byKey.set(entry.key, had ? { ...had, total: had.total + entry.total } : entry);
  });
  // 同次數時照 key 排：每讀一段，顏色不會無故對調
  return [...byKey.values()].sort((a, b) => b.total - a.total || (a.key < b.key ? -1 : 1));
};

/* 每天的操作次數（履歷的分析，components/HistoryAnalytics）。targets 與履歷清單的相同；次數由雲端數好（api/useManageGroup 的 getHistoryStats）。
   與清單、電池曲線一樣一段一段讀：先問最近 30 個當地日（到明天 0 點為止），loadEarlier(done) 再問更早的 30 天接在前面，done(failed)，沒有天數上限。
   targets 或語言換了就重問。
   回傳 { stats, loadEarlier }：stats 是 { from, hasEarlier, days, devices, people }，第一個回包還沒到是 undefined，失敗是 null；
   hasEarlier 是雲端說更早還有沒有紀錄（沒有時按鈕不能按）。 */
export function useHistoryStats(targets) {
  const { getHistoryStats } = useContext(GlobalStateContext).gManageGroup;
  const { language } = useTranslation().i18n;
  const text = JSON.stringify(targets);
  const [stats, setStats] = useState();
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
          const { days, devices, people, hasEarlier } = resp.data;
          setStats((prev) => ({
            from,
            hasEarlier,
            days: [...days, ...(prev?.days ?? [])],
            devices: sumByKey([...devices, ...(prev?.devices ?? [])]),
            people: sumByKey([...people, ...(prev?.people ?? [])]),
          }));
        } else {
          console.error('[history stats]', resp);
          setStats((prev) => prev ?? null);
        }
        return done?.(!resp.success);
      });
    },
    [text, getHistoryStats]
  );

  useEffect(() => {
    run.current += 1;
    setStats(undefined);
    if (text !== '[]') ask(dayStart(Date.now(), 1));
  }, [ask, language]);

  return { stats, loadEarlier: (done) => ask(stats.from, done) };
}
