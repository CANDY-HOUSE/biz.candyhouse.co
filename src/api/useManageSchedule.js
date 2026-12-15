import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { biz3utils } from '@/utils/biz3utils';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import useAccountScope from '../hooks/useAccountScope';
import { useCallbacks } from '../hooks/useCallbacks.js';

const EMPTY = { count: 0, Items: [] };

const useManageSchedule = (gStripe) => {
  const scope = useAccountScope(gStripe.customerInfo.subUUID);
  const { request, refuse, settleReply } = useCallbacks();
  const [list, setList] = useState(null);
  const session = useMemo(() => ({ scope, items: new Map(), pending: new Set(), changes: new Map() }), [scope]);

  // 离线期间其他设备可能取消了任务。保留当前画面，但重连后的首次查询可以替换上条连接的新增项。
  useEffect(() => {
    return WebSocketManager.onSocketLost(() => {
      session.latest = null;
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
      if (!session.scope?.current()) return;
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
      setList({ session, schedules: { count: Items.length, Items } });
    },
    [session]
  );

  const getScheduleList = useCallback(() => {
    if (!scope?.current()) return;
    session.latest = biz3utils.generateUUID();
    request({
      action: ACTION_TYPES.BIZ3_SCHEDULE,
      userId: scope.account,
      requestId: session.latest,
      op: 'getScheduleList',
    });
  }, [scope, session, request]);

  const cancelSchedule = useCallback(
    (scheduleId, cb) => {
      const message = {
        action: ACTION_TYPES.BIZ3_SCHEDULE,
        userId: scope?.account,
        requestId: biz3utils.generateUUID(),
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
        publish(reply.success && reply.data?.ok ? { removed: scheduleId } : undefined);
        cb?.(reply);
      });
    },
    [scope, session, request, refuse, publish]
  );

  const handleScheduleResponse = useCallback(
    (message) => {
      const isList = message.op === 'getScheduleList';
      if (isList) {
        const requestId = message.local ? message.request.requestId : message.requestId;
        if (!requestId || requestId !== session.latest) return;
        session.latest = null;
      }
      settleReply(message, `api/useManageSchedule.${message.op}`);
      if (!scope?.current() || !message.success) return;
      if (isList && Array.isArray(message.data)) {
        session.items = new Map(message.data.map((item) => [item.scheduleId, item]));
        publish();
      } else if (message.op === 'scheduleChanged') {
        publish(message.data);
      }
    },
    [scope, session, publish, settleReply]
  );

  useWebSocket(ACTION_TYPES.BIZ3_SCHEDULE, handleScheduleResponse);

  return { schedules: list?.session === session ? list.schedules : EMPTY, getScheduleList, cancelSchedule };
};

export default useManageSchedule;
