import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { biz3utils } from '@/utils/biz3utils';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import useAccountScope from '../hooks/useAccountScope';
import { useCallbacks } from '../hooks/useCallbacks.js';
import { useCloudChange } from './useCloudChanges.js';

const EMPTY = { count: 0, Items: [] };

const useManageSchedule = (gStripe) => {
  const scope = useAccountScope(gStripe.customerInfo.subUUID);
  const { request, refuse, cancel, settleReply } = useCallbacks();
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
      items: new Map(),
      pending: new Set(),
      changes: new Map(),
      // 履歷：已結束的任務，新的在前。cursor 是下一頁的位置，沒有下一頁時為 null。
      // recent 是取消回覆帶回、索引還沒查到的幾筆：排在最前面，查到後交回 items。
      history: { items: [], recent: new Map(), cursor: null, loading: null },
    }),
    [scope, companyID, company]
  );

  // 离线期间其他设备可能取消了任务。保留当前画面，但重连后的首次查询可以替换上条连接的新增项。
  useEffect(() => {
    return WebSocketManager.onSocketLost(() => {
      for (const [id, item] of session.changes) {
        if (!item) continue;
        session.items.set(id, item);
        session.changes.delete(id);
      }
    });
  }, [session]);

  // 变更只覆盖自己的 UUID。null 表示已取消，迟到的新增、旧索引和重复通知都不能让它再出现。
  const publish = useCallback(
    ({ added, removed } = {}) => {
      if (session.scope && !session.scope.current()) return;
      const { changes, pending } = session;
      if (removed) changes.set(removed, null);
      if (added?.scheduleId && !changes.has(added.scheduleId)) changes.set(added.scheduleId, added);

      const visible = new Map(session.items);
      for (const [id, item] of changes) {
        if (!item) visible.delete(id);
        // 索引查到后就交回完整列表。一次性任务到点后若仍查不到，也不能一直补回。
        else if (visible.has(id) || (item.timingType !== 'recurring' && Date.parse(item.scheduledAtIso) <= Date.now()))
          changes.delete(id);
        else visible.set(id, item);
      }
      const Items = Array.from(visible.values(), (item) =>
        pending.has(item.scheduleId) ? { ...item, isCancelling: true } : item
      );
      session.schedules = { count: Items.length, Items };
      redraw({});
    },
    [session]
  );

  // 同一時間只有一筆查詢在途：期間再要求刷新就記下來，回包後重查。沒有被取代的舊請求，每個回包（含逾時、離線）都算數。
  // 沒有網路時當場按 offline 結算；連線中則排隊，30 秒內連不上按逾時結算。畫面不會一直轉圈。
  // 帳號還沒確認（scope 為 null）時照樣發：身份由伺服器取自連線，這裡只在帳號確認後才採用資料，確認不了就顯示失敗原因。
  const getScheduleList = useCallback(() => {
    if (scope && !scope.current()) return;
    if (session.loading) {
      // 還在排隊等連線的請求送出時讀到的就是最新資料，不必再查一次。
      if (!WebSocketManager.isQueued(session.loading)) session.again = true;
      return;
    }
    session.loading = {
      action: ACTION_TYPES.BIZ3_SCHEDULE,
      userId: scope?.account,
      requestId: biz3utils.generateUUID(),
      companyID: session.companyID,
      op: 'getScheduleList',
    };
    request(session.loading, (reply) => {
      session.loading = null;
      if (scope && !scope.current()) return;
      // 連線有回覆但帳號未確認（例如其他分頁已登出）：資料不能採用，以 no_user 收場。
      if (!scope && reply.success) reply = { success: false, code: 'no_user' };
      const loaded = reply.success && Array.isArray(reply.data);
      if (loaded) session.items = new Map(reply.data.map((item) => [item.scheduleId, item]));
      session.loaded ||= loaded;
      session.failed = loaded ? null : reply;
      publish();
      if (session.again) {
        session.again = false;
        getScheduleList();
      }
    });
    if (session.failed) publish();
  }, [scope, session, request, publish]);

  // 履歷一頁一頁讀：more 接著目前的清單往更早讀，否則從最新一頁重讀。同一時間只有一筆在途，期間要求重讀就記下來。
  // 失敗時保留已顯示的履歷，原因由 settleReply 提示。
  const getScheduleHistory = useCallback(
    (more) => {
      if (!scope?.current()) return;
      const { history } = session;
      if (history.loading) {
        if (!more) history.again = true;
        return;
      }
      if (more && !history.cursor) return;
      history.loading = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: scope.account,
        requestId: biz3utils.generateUUID(),
        companyID: session.companyID,
        op: 'getScheduleHistory',
        ...(more && { cursor: history.cursor }),
      };
      redraw({});
      request(history.loading, (reply) => {
        history.loading = null;
        if (!scope.current()) return;
        if (reply.success && Array.isArray(reply.data?.items)) {
          history.items = more ? [...history.items, ...reply.data.items] : reply.data.items;
          history.cursor = reply.data.cursor ?? null;
          for (const item of reply.data.items) history.recent.delete(item.scheduleId);
        }
        redraw({});
        if (history.again) {
          history.again = false;
          getScheduleHistory();
        }
      });
    },
    [scope, session, request]
  );

  // 換帳號後由新的 session 重查，舊查詢整筆撤銷：不送、不計時、不留 callback。
  useEffect(
    () => () => {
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
      if (session.pending.has(scheduleId) || session.changes.get(scheduleId) === null) return;
      session.pending.add(scheduleId);
      publish();
      request(message, (reply) => {
        session.pending.delete(scheduleId);
        if (!scope.current()) return;
        const cancelled = reply.success && reply.data?.ok;
        const { history } = session;
        if (cancelled && reply.data.closed && !history.items.some((item) => item.scheduleId === scheduleId))
          history.recent.set(scheduleId, reply.data.closed);
        publish(cancelled ? { removed: scheduleId } : undefined);
        // 伺服器說沒有這一筆：畫面上的清單是舊的，重查。
        if (reply.data?.reason === 'SCHEDULE_NOT_FOUND') getScheduleList();
        cb?.(reply);
      });
    },
    [scope, session, request, refuse, publish, getScheduleList]
  );

  // 客服的領収書・納品書檢索（components/cs/OrderDocumentSearch）：searchOrderDocuments、openOrderDocument。
  // 和定時任務同一條路由；伺服器只認連線上的客服身分，條件和篩選都在伺服器。
  const requestOrderDocuments = useCallback(
    (op, fields, cb) =>
      request({ action: ACTION_TYPES.BIZ3_SCHEDULE, requestId: biz3utils.generateUUID(), op, ...fields }, cb),
    [request]
  );

  const handleScheduleResponse = useCallback(
    (message) => {
      // 已結算（逾時）的查詢遲到的回包不再提示：畫面以在途那一筆為準。
      const listId = message.op === 'getScheduleList' && (message.local ? message.request : message).requestId;
      if (listId && listId !== session.loading?.requestId) return;
      settleReply(message, `api/useManageSchedule.${message.op}`);
    },
    [session, settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_SCHEDULE, handleScheduleResponse);

  // 雲端通知任務變了，payload 是 { added } 或 { removed }。清單沒讀過、也不在讀取中就不處理。
  useCloudChange('schedules', null, ({ payload }) => {
    if ((!session.loaded && !session.loading) || !scope?.current()) return;
    // 新增的任務是否屬於這間公司只有伺服器能判斷，公司空間收到就重查；沒帶內容的通知也重查。
    if (!payload || (session.company && payload.added)) getScheduleList();
    else publish(payload);
    // 在別處取消的任務進了履歷。
    if (payload?.removed) getScheduleHistory();
  });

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
