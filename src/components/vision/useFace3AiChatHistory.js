import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { failureReason } from '@/services/operationFailure';

const PAGE_SIZE = 50;
/* 同一台重读（实时画面开关、AI 会话开始或结束）时先等一下，让最后几句落库 */
const RELOAD_DELAY_MS = 1500;
const ROLES = new Set(['owner', 'visitor', 'ai']);
const IDLE = Object.freeze({ deviceId: '', messages: [], next: null, status: 'idle', loadingEarlier: false });

/**
 * 云端的一条 → 文字代聊里的一条。编号与看实时时房间里收到的一致（主人 owner:<发送时的编号>、
 * 访客 visitor:<segment>、AI ai:<reply>），合并时据此去重。格式不对的丢掉。
 */
export function historyMessage(item) {
  const { id, sessionId, role, text, at, interrupted } = item || {};
  if (!ROLES.has(role) || typeof id !== 'string' || typeof text !== 'string' || !Number.isFinite(at)) return null;
  const message = { id: `${role}:${id}`, role, text, at, sessionId };
  if (role === 'owner') return { ...message, status: 'sent', reason: null };
  if (role === 'visitor') return { ...message, final: true };
  return { ...message, interrupted: Boolean(interrupted) };
}

const toMessages = (items) => (Array.isArray(items) ? items.map(historyMessage).filter(Boolean) : []);

/**
 * 文字代聊的历史：打开设备页时读最近一页（AI 会话里访客、AI、主人代说的对话，云端落库），
 * 往上翻时按 next 读更早的。reloadKey 变化时重读第一页并与已读到的更早消息拼起来（实时画面开关、AI 会话开始或结束）。
 *
 * @param {{ deviceId: string, list: Function, reloadKey?: string }} params deviceId 为空时不读；list 即 useFace3 的 listFace3AiChat
 * @returns {{ deviceId, messages, next, status: 'idle'|'loading'|'ready'|'failed', loadingEarlier, loadEarlier, retry }}
 */
export function useFace3AiChatHistory({ deviceId, list, reloadKey = '' }) {
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const shownDevice = useRef('');

  useEffect(() => {
    if (!deviceId || !list) {
      shownDevice.current = '';
      setState(IDLE);
      return undefined;
    }
    const changed = shownDevice.current !== deviceId;
    shownDevice.current = deviceId;
    if (changed) setState({ ...IDLE, deviceId, status: 'loading' });
    const controller = new AbortController();
    const read = async () => {
      const response = await list(deviceId, { limit: PAGE_SIZE, signal: controller.signal });
      if (controller.signal.aborted) return;
      setState((current) => {
        const base = current.deviceId === deviceId ? current : { ...IDLE, deviceId };
        if (!response?.success)
          return base.status === 'ready' ? base : { ...base, status: 'failed', reason: failureReason(response) };
        const page = toMessages(response.data?.messages);
        const next = response.data?.next ?? null;
        if (base.status !== 'ready' || !page.length) return { ...base, messages: page, next, status: 'ready' };
        /* 重读：保留已经往上翻到的、比这一页更早的那些 */
        const ids = new Set(page.map((message) => message.id));
        const older = base.messages.filter((message) => !ids.has(message.id) && message.at < page[0].at);
        return { ...base, messages: [...older, ...page], next: older.length ? base.next : next, status: 'ready' };
      });
    };
    /* 换了设备、上次读失败（点了重试）时立刻读 */
    const timer = setTimeout(read, changed || stateRef.current.status === 'failed' ? 0 : RELOAD_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [deviceId, list, reloadKey, attempt]);

  const loadEarlier = useCallback(async () => {
    const { deviceId: device, next, loadingEarlier } = stateRef.current;
    if (!device || !next || loadingEarlier || !list) return;
    setState((current) =>
      current.deviceId === device ? { ...current, loadingEarlier: true, earlierFailed: false } : current
    );
    const response = await list(device, { before: next, limit: PAGE_SIZE });
    setState((current) => {
      if (current.deviceId !== device) return current;
      if (!response?.success) return { ...current, loadingEarlier: false, earlierFailed: failureReason(response) };
      const ids = new Set(current.messages.map((message) => message.id));
      const older = toMessages(response.data?.messages).filter((message) => !ids.has(message.id));
      return {
        ...current,
        messages: [...older, ...current.messages],
        next: response.data?.next ?? null,
        loadingEarlier: false,
      };
    });
  }, [list]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return useMemo(() => ({ ...state, loadEarlier, retry }), [state, loadEarlier, retry]);
}
