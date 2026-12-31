import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { biz3utils } from '@/utils/biz3utils';
import useAccountScope from '../hooks/useAccountScope';
import { useCallbacks } from '../hooks/useCallbacks.js';

const EMPTY = { count: 0, Items: [] };

const useManageSchedule = (gStripe) => {
  const scope = useAccountScope(gStripe.customerInfo.subUUID);
  const { write, once, read, refuse, cancel, settleReply } = useCallbacks();
  // 清單放在 session 上，這個 state 只用來重畫：遲到的舊 session 只寫得到自己那一份。
  const [, redraw] = useState(null);
  // 個人空間列出本人的任務，公司空間列出成員在公司設備上的任務：換空間就是換一份清單。
  const { companyID, isSesameApp } = gStripe.customerInfo;
  const company = !isSesameApp && Boolean(companyID);
  const session = useMemo(
    () => ({
      scope,
      companyID,
      company,
      items: [],
      pending: new Set(),
      // 伺服器確認已取消的任務。
      cancelled: new Set(),
      // 履歷：已結束的任務，新的在前。cursor 是下一頁的位置，沒有下一頁時為 null。
      // recent 是取消回覆帶回、索引還沒查到的幾筆：排在最前面，查到後交回 items。
      history: { items: [], recent: new Map(), cursor: null, loading: null },
      // 放掉常駐讀取（清單、履歷第一頁）。
      release: {},
    }),
    [scope, companyID, company]
  );

  // 畫面照雲端最後給的那一份清單顯示。已確認取消的不再出現：清單讀的索引可能還沒跟上，遲到的舊清單不能讓它回來。
  const publish = useCallback(() => {
    if (session.scope && !session.scope.current()) return;
    const Items = session.items
      .filter((item) => !session.cancelled.has(item.scheduleId))
      .map((item) => (session.pending.has(item.scheduleId) ? { ...item, isCancelling: true } : item));
    session.schedules = { count: Items.length, Items };
    redraw({});
  }, [session]);

  // 常駐讀取：之後任務變了（別處建立或取消、到點執行），雲端重跑這一筆，把整份新清單推給同一個 callback；換了連線由 useCallbacks 重送。
  // 請求的內容固定，不帶 requestId：同一個畫面再讀一次，雲端仍是同一條訂閱。
  // 沒有網路時當場按 offline 結算；連線中則排隊，30 秒內連不上按逾時結算。畫面不會一直轉圈。
  // 帳號還沒確認（scope 為 null）時照樣發：身份由伺服器取自連線，這裡只在帳號確認後才採用資料，確認不了就顯示失敗原因。
  const getScheduleList = useCallback(() => {
    if (scope && !scope.current()) return;
    const message = {
      action: ACTION_TYPES.BIZ3_SCHEDULE,
      userId: scope?.account,
      companyID: session.companyID,
      op: 'getScheduleList',
    };
    session.loading = message;
    session.release.list = read(message, (reply) => {
      if (!reply.liveRequest && session.loading === message) session.loading = null;
      if (scope && !scope.current()) return;
      // 連線有回覆但帳號未確認（例如其他分頁已登出）：資料不能採用，以 no_user 收場。
      if (!scope && reply.success) reply = { success: false, code: 'no_user' };
      const loaded = reply.success && Array.isArray(reply.data);
      if (loaded) session.items = reply.data;
      session.loaded ||= loaded;
      session.failed = loaded ? null : reply;
      publish();
    });
    if (session.failed) publish();
  }, [scope, session, read, publish]);

  // 履歷的第一頁也是常駐讀取：任務結束（取消、到點執行）時雲端推來新的第一頁，和重讀第一頁一樣換掉整份履歷。
  // more 接著目前的履歷往更早讀，只讀一次；同一時間只有一筆在途，第一頁換新之後它的位置已經不對，整筆撤銷。
  // 失敗時保留已顯示的履歷，原因由 settleReply 提示。
  const getScheduleHistory = useCallback(
    (more) => {
      if (!scope?.current()) return;
      const { history } = session;
      const message = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: scope.account,
        companyID: session.companyID,
        op: 'getScheduleHistory',
      };
      const show = (reply, older = []) => {
        if (!scope.current()) return;
        if (reply.success && Array.isArray(reply.data?.items)) {
          history.items = [...older, ...reply.data.items];
          history.cursor = reply.data.cursor ?? null;
          for (const item of reply.data.items) history.recent.delete(item.scheduleId);
        }
        redraw({});
      };
      if (!more) {
        session.release.history = read(message, (reply) => {
          if (reply.success && history.loading) cancel(history.loading);
          if (reply.success) history.loading = null;
          show(reply);
        });
        return;
      }
      if (history.loading || !history.cursor) return;
      history.loading = { ...message, requestId: biz3utils.generateUUID(), cursor: history.cursor };
      redraw({});
      // 只問一次：更早的履歷接在常駐的第一頁後面（帶 cursor 的雲端宣告了 once()）
      once(history.loading, (reply) => {
        history.loading = null;
        show(reply, history.items);
      });
    },
    [scope, session, once, read, cancel]
  );

  // 換帳號、換空間後由新的 session 重讀：舊的常駐讀取放掉，在途的請求整筆撤銷，不送、不計時、不留 callback。
  useEffect(
    () => () => {
      Object.values(session.release).forEach((release) => release());
      if (session.loading) cancel(session.loading);
      if (session.history.loading) cancel(session.history.loading);
    },
    [session, cancel]
  );

  const cancelSchedule = useCallback(
    (scheduleId, cb) => {
      const message = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: scope?.account,
        requestId: biz3utils.generateUUID(),
        companyID: session.companyID,
        scheduleId,
        op: 'cancelSchedule',
      };
      if (!scope?.current()) return refuse(message, cb, 'no_user');
      if (session.pending.has(scheduleId) || session.cancelled.has(scheduleId)) return;
      session.pending.add(scheduleId);
      publish();
      write(message, (reply) => {
        session.pending.delete(scheduleId);
        if (!scope.current()) return;
        const { history } = session;
        if (reply.success && reply.data?.ok) {
          session.cancelled.add(scheduleId);
          if (reply.data.closed && !history.items.some((item) => item.scheduleId === scheduleId))
            history.recent.set(scheduleId, reply.data.closed);
        }
        publish();
        // 伺服器說沒有這一筆：畫面上的清單是舊的，重查。
        if (reply.data?.reason === 'SCHEDULE_NOT_FOUND') getScheduleList();
        cb?.(reply);
      });
    },
    [scope, session, write, refuse, publish, getScheduleList]
  );

  // 客服的領収書・納品書一覽（components/cs/OrderDocumentSearch）：listOrderDocuments、openOrderDocument。
  // 和定時任務同一條路由；伺服器只認連線上的客服身分，比對和分頁都在伺服器。
  const requestOrderDocuments = useCallback(
    (op, fields, cb) =>
      // 只問一次：客服按下搜尋、點開單據才查，雲端對這兩個 op 宣告了 once()
      once({ action: ACTION_TYPES.BIZ3_SCHEDULE, requestId: biz3utils.generateUUID(), op, ...fields }, cb),
    [once]
  );

  const handleScheduleResponse = useCallback(
    (message) => settleReply(message, `api/useManageSchedule.${message.op}`),
    [settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_SCHEDULE, handleScheduleResponse);

  return {
    schedules: session.schedules ?? EMPTY,
    // 讀到過一次才知道「沒有任務」。還沒讀到、也不在重試中的失敗交給頁面原處顯示；讀到之後的刷新失敗只跳提示。
    schedulesLoaded: Boolean(session.loaded),
    schedulesFailed: session.loaded || session.loading ? null : (session.failed ?? null),
    company,
    scheduleHistory: {
      Items: [...Array.from(session.history.recent.values()).reverse(), ...session.history.items],
      more: Boolean(session.history.cursor),
      loading: Boolean(session.history.loading),
    },
    getScheduleList,
    getScheduleHistory,
    cancelSchedule,
    requestOrderDocuments,
  };
};

export default useManageSchedule;
