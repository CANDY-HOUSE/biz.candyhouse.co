import { useCallback, useContext, useEffect, useState, useRef } from 'react';
import { ACTION_TYPES } from '@constants/messageConstants';
import { modelNameByProductType } from '@/constants/sesameDeviceModel';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';

// 客服世界地圖唯一的資料來源：四個操作（openWorldMap、getWorldMapDevices、getWorldMapStats、closeWorldMap）和一個推播（pubDeviceOperated），
// 都走 Biz 的 WebSocket；地圖和卡片不另外呼叫別的 API（詳情面板的請求和自己的裝置相同）。

// 後端每小時整理一次全部座標；頁面一直開著時，也每小時重讀一次，新裝置才會出現。
const REFRESH_INTERVAL = 60 * 60 * 1000;

// 上一次離開頁面送出的 closeWorldMap 有回覆了沒。後端同時處理一條連線上的多個訊息，
// 馬上再進頁面時要等退訂完成才訂閱，不然退訂可能後到，把新的訂閱刪掉。
let closed = Promise.resolve();

const LOADING = { os2: [], os1: [], userCounts: null, loaded: false, failed: null };

const readSnapshot = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} ${await response.text()}`);
  return response.json();
};

/**
 * 全部裝置的座標和使用者數，打開頁面才讀，離開頁面就放掉。
 * os2：[[緯度, 經度, 裝置 ID（大寫）, 裝置型號的編號（可能是 null）], …]；os1：[[緯度, 經度, 裝置 ID（大寫）], …]；
 * userCounts：{ os1, os2 }。
 */
export default function useWorldMap() {
  const { requestWorldMap } = useContext(GlobalStateContext).gManageEmployee;
  const [data, setData] = useState(LOADING);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let snapshot;
    // openWorldMap 同時訂閱這條連線的即時通知。換了連線要再送一次，座標已經在讀就不重讀。
    // 每小時重讀時畫面留著原來的點，讀到新的才換上；重讀失敗只記下原因，點留著。
    const fail = (failed) => setData((shown) => (shown.loaded ? { ...shown, failed } : { ...LOADING, failed }));
    const open = async () => {
      await closed;
      if (!current) return;
      requestWorldMap('openWorldMap', (reply) => {
        if (!current || snapshot) return;
        if (!reply.success) return fail(reply);
        const { url, userCounts } = reply.data;
        snapshot = readSnapshot(url).then(
          ({ os2, os1 }) => current && setData({ os2, os1, userCounts, loaded: true, failed: null }),
          (failed) => current && fail(failed)
        );
      });
    };
    setData(LOADING);
    open();
    const offConnection = WebSocketManager.onConnectionIdChange(open);
    const refresh = setInterval(() => {
      snapshot = null;
      open();
    }, REFRESH_INTERVAL);
    return () => {
      current = false;
      clearInterval(refresh);
      offConnection();
    };
  }, [attempt, requestWorldMap]);
  // 離開頁面就退訂；連線已經斷了，訂閱也跟著沒了。
  useEffect(
    () => () => {
      if (WebSocketManager.getStatus() === WS_STATUS.CONNECTED)
        closed = new Promise((resolve) => requestWorldMap('closeWorldMap', resolve));
    },
    [requestWorldMap]
  );
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...data, retry };
}

// 裝置一頁這麼多台（與雲端的一頁相同）。
const DEVICE_PAGE = 20;

// 回覆裡的一台裝置換成 Biz 裝置的形狀（裝置清單的卡片讀的那一種），頁面拿到就交給同一張卡片。
// 沒有名稱的裝置用裝置 ID 當名稱。型號在持有人的那一行上；沒有人持有時用 device_gps 的型號編號（productType）對出來。
// 讀不到狀態的裝置（SESAME OS1、沒有人持有的）沒有 stateInfo。
const toDevice = ({ deviceID, deviceName, deviceModel, productType, ...device }) => ({
  ...device,
  deviceUUID: deviceID,
  deviceName: deviceName || deviceID,
  deviceModel: deviceModel || modelNameByProductType[productType],
});

/**
 * 卡片和搜尋共用的查詢：裝置名稱、型號、狀態、位置（持有人由詳情面板自己讀），SESAME OS1 和 OS2 / OS3 都是這一支。一頁 DEVICE_PAGE 台，loadMore() 把下一頁接在後面。
 * @param {{ deviceIDs: string[] } | { keyword: string } | null} query null 就是不查；deviceIDs 給全部，這裡一頁一頁送
 * @returns {{ devices?: object[], more?: boolean, loadMore: () => void, failed?: object, retry: () => void }} 還沒有回覆時 devices 和 failed 都沒有；
 *   more：還有下一頁。devices 的每一台：{ deviceUUID, deviceName, deviceModel, stateInfo?, latitude?, longitude? }
 */
export function useWorldMapDevices(query) {
  const { getWorldMapDevices } = useContext(GlobalStateContext).gManageEmployee;
  const key = query && JSON.stringify(query);
  const [answer, setAnswer] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // 正在讀哪一個查詢的下一頁：哨兵一直在畫面上時不重複問
  const loading = useRef(null);
  // 從第 from 台起讀一頁，接在 had 後面。deviceIDs：這裡切出一頁送，回覆的 next 是那一頁裡的位置；keyword：雲端從 from 起找，next 是全部裡的位置
  const ask = useCallback(
    (key, from, had) => {
      const { deviceIDs, keyword } = JSON.parse(key);
      const ids = deviceIDs?.slice(from, from + DEVICE_PAGE);
      loading.current = key;
      getWorldMapDevices(ids ? { deviceIDs: ids } : { keyword, from }, (reply) => {
        loading.current = null;
        if (!reply.success) return setAnswer({ key, failed: reply });
        const next = ids ? from + (reply.data.next ?? ids.length) : reply.data.next;
        // 同一台設備可能被不同的搜尋頁各給一次（雲端每頁各自找人）：已經接上的 deviceID 不再接
        const hadIDs = new Set(had.map((device) => device.deviceUUID));
        setAnswer({
          key,
          devices: [...had, ...reply.data.devices.map(toDevice).filter((device) => !hadIDs.has(device.deviceUUID))],
          next,
          more: ids ? next < deviceIDs.length : next !== undefined,
        });
      });
    },
    [getWorldMapDevices]
  );
  useEffect(() => {
    if (key) ask(key, 0, []);
  }, [key, attempt, ask]);
  const current = answer?.key === key ? answer : null;
  const loadMore = useCallback(() => {
    if (current?.more && loading.current !== key) ask(key, current.next, current.devices);
  }, [current, key, ask]);
  const retry = useCallback(() => {
    setAnswer(null);
    setAttempt((count) => count + 1);
  }, []);
  return { ...current, loadMore, retry };
}

/**
 * 「分析」的數（components/WorldMapStats）：雲端每小時數好一次。on：分析打開了沒有，第一次打開才問，問到的留著（卡片換成裝置再換回來不重問）。
 * @returns {{ stats?: object, failed?: object, retry: () => void, loadMore: (list: string) => void }} loadMore(list)：把那一份排名（users、devices、usedUsers、usedDevices）
 *   的下一頁接在後面，還有沒有下一頁看 stats.ranked[list]（一共幾名）。stats：{ at, totals: { users, devices, keys }, buckets: [[最少台數, 最多台數, 人數], …],
 *   models: [[型號, 台數], …], users: [{ subUUID, name, email, keys }], devices: [{ deviceID, deviceName, deviceModel, keys }] }，
 *   keys 是 [オーナー, マネージャー, ゲスト] 各幾把；operations（最近幾天誰用得多）：{ from, to, total, hours: [日本時間 0～23 點各幾次], methods: [[操作方法, 次數], …],
 *   users、devices 同上面兩份排名，keys 是 [次數] }。還沒有回覆時 stats 和 failed 都沒有
 */
// 四份排名（users、devices、usedUsers、usedDevices）在 stats 裡的位置；不是排名的看法（分布、型號…）沒有
const LIST_FIELDS = { users: 'users', devices: 'devices', usedUsers: 'users', usedDevices: 'devices' };
export const rankingOf = (stats, list) =>
  LIST_FIELDS[list] && (list.startsWith('used') ? stats.operations : stats)[LIST_FIELDS[list]];

export function useWorldMapStats(on) {
  const { getWorldMapStats } = useContext(GlobalStateContext).gManageEmployee;
  const [answer, setAnswer] = useState({});
  const [attempt, setAttempt] = useState(0);
  const asked = on || Boolean(answer.stats);
  useEffect(() => {
    if (!asked) return;
    setAnswer({});
    getWorldMapStats(undefined, (reply) => setAnswer(reply.success ? { stats: reply.data } : { failed: reply }));
  }, [asked, attempt, getWorldMapStats]);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  // 正在讀下一頁的排名：哨兵一直在畫面上時不重複問
  const loading = useRef(new Set());
  const loadMore = useCallback(
    (list) => {
      if (loading.current.has(list)) return;
      loading.current.add(list);
      getWorldMapStats({ list, from: rankingOf(answer.stats, list).length }, (reply) => {
        loading.current.delete(list);
        if (!reply.success) return setAnswer({ failed: reply });
        setAnswer(({ stats }) => {
          // 統計檔每小時換一份，名次可能挪動：已經有的那幾名不重複接
          const had = new Set(rankingOf(stats, list).map((row) => row.subUUID ?? row.deviceID));
          const rows = [
            ...rankingOf(stats, list),
            ...reply.data.rows.filter((row) => !had.has(row.subUUID ?? row.deviceID)),
          ];
          const field = { [LIST_FIELDS[list]]: rows };
          return {
            stats: list.startsWith('used')
              ? { ...stats, operations: { ...stats.operations, ...field } }
              : { ...stats, ...field },
          };
        });
      });
    },
    [answer.stats, getWorldMapStats]
  );
  return { ...answer, retry, loadMore };
}

/** 裝置被操作時，逐台呼叫 callback(裝置 ID)。 */
export function useDeviceOperated(callback) {
  const receive = useCallback(
    ({ op, data }) => {
      if (op === 'pubDeviceOperated') data.deviceIDs.forEach(callback);
    },
    [callback]
  );
  useWebSocket(ACTION_TYPES.BIZ3_MANAGE_EMPLOYEE, receive);
}
