import { useCallback, useEffect, useRef } from 'react';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { ACTION_TYPES } from '@constants/messageConstants.js';
import { inBackground } from '@hooks/useCallbacks.js';

/* 雲端「資料變了、請重讀」通知的接收處。只剩這幾種還用它：companies（api/useStripeInfo）、schedules（api/useManageSchedule）、
   Face3 的四種（components/vision）。新功能不接這裡：內容固定的讀取用 hooks/useCallbacks 的 read（常駐讀取），
   資料變了雲端重跑原請求、把新回包直接推過來。
   訊息只有一種：action 'biz3Changed'，data 為 { kind, scope, id, payload }
   （hub3_report_op_result 的 publishChange）。scope 是 device / user / organization，id 是對應的那一個。
   這裡不帶資料內容：收到後由用到這類資料的地方自己重讀。
   用法：useCloudChange(kind, id, reload)。掛著的時候才收，所以只會重讀已經在用的資料。
   reload 裡發出的請求是背景請求，失敗不提示。 */
const listeners = new Set();
export const sameId = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

/** kind 這類資料變了就呼叫 reload(data)。
    id 給了只收那一個（裝置 UUID 等，不分大小寫），不給則這一類都收。 */
export const useCloudChange = (kind, id, reload) => {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const listener = (data) => {
      if (data.kind === kind && (id == null || sameId(data.id, id))) latest.current(data);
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
