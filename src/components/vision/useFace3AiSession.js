import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import { biz3utils } from '@/utils/biz3utils';

/* 状态由云端推送（op:'aiSessionState'）：status 请求同时订阅该设备，之后阶段变化直接推过来。
   启动中、停止中超过这么久没有变化时补查一次，兜住云端写入成功但推送丢失的情况；冷启动出画约 25～30 秒。
   排队中不补查：排队最长 3 分钟，分到 AI 或超时结束都会推送。 */
const TRANSITION_RECHECK_MS = 45000;
const EMPTY = {};
const PHASE_RANK = { PREPARING: 0, STOPPING: 2, ENDED: 3 };
/* 会话因这些原因结束时提示：排队超时（AI 名额已满）、设备没有应答（AI 收不到门口画面） */
const NOTIFIED_END_REASONS = new Set(['no_capacity', 'BRIDGE_MEDIA_TIMEOUT']);

export const isFace3AiActive = (session) => Boolean(session && session.state !== 'ENDED');
/* 没有空闲的 AI 时会话先排队（state 仍为 PREPARING，reason 为 queued），分到 AI 后才开始启动 */
export const isFace3AiQueued = (session) => session?.state === 'PREPARING' && session.reason === 'queued';
const isTransitional = (session) =>
  (session?.state === 'PREPARING' && !isFace3AiQueued(session)) || session?.state === 'STOPPING';
const phaseRank = (session) => (isFace3AiQueued(session) ? -1 : (PHASE_RANK[session.state] ?? 1));
/** AI 已就绪可以对话（LISTENING / THINKING / REPLYING）：不是排队中、启动中、停止中，也没结束 */
export const isFace3AiReady = (session) =>
  isFace3AiActive(session) && session.state !== 'PREPARING' && session.state !== 'STOPPING';

/* 推送、status 回包、启停回包可能乱序到达，按同一规则合并：
   不同会话取 createdAt 较新的；同一会话阶段只进不退，同阶段取后到的。
   云端有过会话后 status 不会再回 null，所以已有会话时忽略 null。 */
const mergeSession = (before, after) => {
  if (!after) return before || after;
  if (!before) return after;
  if (before.sessionId !== after.sessionId) {
    return before.createdAt && after.createdAt && before.createdAt > after.createdAt ? before : after;
  }
  return phaseRank(after) < phaseRank(before) ? before : after;
};

export function useFace3AiSession({ accountId, panelDeviceId, liveDeviceId, request, onSessionState, wake, onError }) {
  const scope = useMemo(() => ({ pending: new Set(), startIds: new Map() }), [accountId]);
  const currentScope = useRef(null);
  currentScope.current = scope;
  const [view, setView] = useState(null);
  const sessions = view?.scope === scope ? view.sessions : EMPTY;
  const pending = view?.scope === scope ? view.pending : EMPTY;

  const update = useCallback(
    (deviceId, changes) => {
      if (currentScope.current !== scope) return;
      setView((previous) => {
        const current = previous?.scope === scope ? previous : { scope, sessions: EMPTY, pending: EMPTY };
        if ('session' in changes) {
          const before = current.sessions[deviceId];
          const after = mergeSession(before, changes.session);
          if (
            before === after ||
            (before &&
              after &&
              before.sessionId === after.sessionId &&
              before.state === after.state &&
              before.reason === after.reason)
          ) {
            return current;
          }
          return { ...current, sessions: { ...current.sessions, [deviceId]: after } };
        }
        return { ...current, pending: { ...current.pending, [deviceId]: changes.pending } };
      });
    },
    [scope]
  );

  useEffect(() => {
    const lifetime = new AbortController();
    scope.lifetime = lifetime;
    return () => lifetime.abort();
  }, [scope]);

  const devices = useMemo(
    () => [...new Set([panelDeviceId, liveDeviceId].filter(Boolean))],
    [panelDeviceId, liveDeviceId]
  );
  const watched = accountId && devices.length > 0;

  // 订阅：查一次 status（云端记下这条连接）。连接重建后 connectionId 会变，需要重新订阅。
  const subscribeRef = useRef(null);
  useEffect(() => {
    if (!watched) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const subscribe = (targets = devices) =>
      targets.forEach((deviceId) => {
        request(deviceId, 'status', {}, signal).then(
          (response) => {
            if (!signal.aborted && response.success) update(deviceId, { session: response.data.session });
          },
          () => {}
        );
      });
    subscribeRef.current = subscribe;
    subscribe();

    let lastStatus = null;
    const offStatus = WebSocketManager.onStatusChange((status) => {
      if (status === WS_STATUS.CONNECTED && lastStatus !== null && lastStatus !== WS_STATUS.CONNECTED) subscribe();
      lastStatus = status;
    });
    const offConnectionId = WebSocketManager.onConnectionIdChange(() => subscribe());
    const onVisible = () => {
      if (document.visibilityState === 'visible') subscribe();
    };
    document.addEventListener('visibilitychange', onVisible);
    const offPush = onSessionState(({ deviceId, session }) => {
      const target = devices.find((id) => id.toUpperCase() === deviceId.toUpperCase());
      if (target) update(target, { session });
    });
    return () => {
      controller.abort();
      offStatus();
      offConnectionId();
      document.removeEventListener('visibilitychange', onVisible);
      offPush();
      if (subscribeRef.current === subscribe) subscribeRef.current = null;
    };
  }, [devices, onSessionState, request, update, watched]);

  /* 只看本页亲眼看到的阶段变化（同一会话前后两次），打开页面时已经是这个状态的不处理：
     - 排队结束、分到 AI 开始启动：再唤醒一次设备。唤醒只在点开关时做过，排队几分钟后设备可能已不再应答，
       Bridge 连不上设备，AI 拿不到门口画面会以 BRIDGE_MEDIA_TIMEOUT 结束。
     - 以 NOTIFIED_END_REASONS 里的原因结束：提示一次。 */
  const previousSessions = useRef(EMPTY);
  useEffect(() => {
    const before = previousSessions.current;
    previousSessions.current = sessions;
    Object.entries(sessions).forEach(([deviceId, session]) => {
      const earlier = before[deviceId];
      if (!session || earlier?.sessionId !== session.sessionId) return;
      if (isFace3AiQueued(earlier) && session.state === 'PREPARING' && !isFace3AiQueued(session)) {
        const signal = scope.lifetime?.signal;
        if (!signal || signal.aborted) return;
        wake(deviceId, signal).then(
          (awakened) => {
            if (!awakened.success && !signal.aborted) onError(awakened.message);
          },
          (error) => {
            if (!signal.aborted) onError(error.message);
          }
        );
      } else if (session.state === 'ENDED' && earlier.state !== 'ENDED' && NOTIFIED_END_REASONS.has(session.reason)) {
        onError(session.reason);
      }
    });
  }, [onError, scope, sessions, wake]);

  // 过渡态补查：会话状态每变一次就重新计时，所以只在 45 秒内没有任何变化时才查。
  useEffect(() => {
    const stale = devices.filter((deviceId) => isTransitional(sessions[deviceId]));
    if (!watched || stale.length === 0) return undefined;
    const timer = setTimeout(() => subscribeRef.current?.(stale), TRANSITION_RECHECK_MS);
    return () => clearTimeout(timer);
  }, [devices, sessions, watched]);

  const toggle = useCallback(
    async (deviceId, prepareForStart) => {
      const signal = scope.lifetime?.signal;
      if (!accountId || !signal || signal.aborted || scope.pending.has(deviceId)) return;
      const cancelled = () => signal.aborted || currentScope.current !== scope;
      const expected = sessions[deviceId];
      scope.pending.add(deviceId);
      update(deviceId, { pending: true });
      let resume;
      try {
        const status = await request(deviceId, 'status', {}, signal);
        if (cancelled()) return;
        if (!status.success) {
          onError(status.message);
          return;
        }
        const current = status.data.session;
        update(deviceId, { session: current });

        let result;
        if (isFace3AiActive(current)) {
          scope.startIds.delete(deviceId);
          // A different session appeared after this switch was drawn. Reflect it and wait for a new click.
          if (current.sessionId !== expected?.sessionId || current.state === 'STOPPING') return;
          result = await request(deviceId, 'stop', { sessionId: current.sessionId }, signal);
        } else if (!isFace3AiActive(expected)) {
          resume = prepareForStart();
          const awakened = await wake(deviceId, signal);
          if (cancelled()) return;
          if (!awakened.success) {
            onError(awakened.message);
            return;
          }

          const requestId = scope.startIds.get(deviceId) || biz3utils.generateUUID();
          scope.startIds.set(deviceId, requestId);
          result = await request(deviceId, 'start', { requestId }, signal);
          // Keep the same idempotency key when the response was lost.
          if (result.code && result.code < 500) scope.startIds.delete(deviceId);
        }
        if (cancelled() || !result) return;
        if (result.success) update(deviceId, { session: result.data.session });
        else onError(result.message);
      } catch (error) {
        if (!cancelled()) onError(error.message);
      } finally {
        resume?.();
        scope.pending.delete(deviceId);
        update(deviceId, { pending: false });
      }
    },
    [accountId, onError, request, scope, sessions, update, wake]
  );

  /** 立即查一次这台的会话状态（同时订阅推送），结果按 mergeSession 并进 sessions；返回 status 的回包 */
  const refresh = useCallback(
    async (deviceId) => {
      const signal = scope.lifetime?.signal;
      if (!accountId || !signal || signal.aborted) return { success: false, message: 'not_authenticated' };
      const response = await request(deviceId, 'status', {}, signal);
      if (response.success && !signal.aborted) update(deviceId, { session: response.data.session });
      return response;
    },
    [accountId, request, scope, update]
  );

  return { sessions, pending, toggle, refresh };
}
