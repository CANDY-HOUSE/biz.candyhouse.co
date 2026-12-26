import { useCallback, useEffect, useRef } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { inBackground } from '@hooks/useCallbacks.js';

/* 雲端「資料變了」的唯一接收處。
   任何功能在雲端存檔成功後，雲端只發一種訊息：action 'biz3Changed'，data 為 { kind, scope, id, payload }
   （hub3_report_op_result 的 publishChange）。scope 是 device / user / organization，id 是對應的那一個。
   這裡不帶資料內容：收到後由用到這類資料的地方自己重讀。
   用法：useCloudChange(kind, id, reload)。掛著的時候才收，所以只會重讀已經在用的資料；
   整個 APP 都掛著的資料層（src/api）自己判斷：清單還沒讀過就不讀，裝置的通知只認清單裡有的裝置。
   reload 裡發出的請求是背景請求，失敗不提示。 */
const listeners = new Set();
/* 成員群組與裝置群組互相綁定：一邊變了，另一邊列出的綁定也跟著變 */
export const GROUP_KINDS = ['memberGroups', 'deviceGroups'];
export const sameId = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

/** kind 這類資料變了就呼叫 reload(data)；kind 可以是陣列（其中任一類變了都算）。
    id 給了只收那一個（裝置 UUID 等，不分大小寫），不給則這一類都收。 */
export const useCloudChange = (kind, id, reload) => {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const listener = (data) => {
      if ([].concat(kind).includes(data.kind) && (id == null || sameId(data.id, id))) latest.current(data);
    };
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, [kind, id]);
};

/** 整個 APP 掛一次（GlobalContextProvider）。別的組織的通知不收：切換組織後舊的訂閱還會留在雲端一陣子。 */
export const useCloudChanges = (gStripe) => {
  const companyID = gStripe.customerInfo.companyID;
  const receive = useCallback(
    ({ data }) => {
      if (!data || (data.scope === 'organization' && !sameId(data.id, companyID))) return;
      inBackground(() => listeners.forEach((listener) => listener(data)));
    },
    [companyID]
  );
  useWebSocket(ACTION_TYPES.BIZ3_CHANGED, receive);
};
