import { useCallback, useEffect, useRef, useState } from 'react';

/* 本目录只依赖 React 与 MUI，不 import 宿主项目的模块：传输层、文案都由调用方传入，
   这样整个目录可以原样搬到别的页面或项目。用法见同目录 README.md。 */

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

const newId = () => {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    /* 非安全上下文没有 randomUUID，走下面的退路 */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/* 客户端自己产生的错误码；服务端的错误码原样透传（如 TEXT_TOO_LONG、INTERNAL_ERROR） */
export const CLIENT_ERRORS = { TIMEOUT: 'TIMEOUT', SEND_FAILED: 'SEND_FAILED' };

/**
 * 对话框的状态与收发逻辑（不含 UI）。
 *
 * - 一次只允许一条请求在途：等待回复期间 send 返回 false。
 * - 回复按 sessionId + requestId 对应；「新对话」换 sessionId，旧会话迟到的回复直接丢弃。
 * - 超时只结束等待、提示用户，不撤销请求：服务端可能已经执行了操作，所以同一会话里迟到的回复仍然显示出来。
 *
 * @param {object} options
 * @param {{ send: (req: object) => (void|Promise<void>), subscribe: (cb: (res: object) => void, sync: () => void) => () => void }} options.transport
 *   send 收到 { requestId, sessionId, text, timezone, lang }，失敗時拋錯或回傳 rejected Promise。
 *   subscribe 收到的 res 形如 { sessionId, requestId, op: 'reply' | 'error', data }，会话失效时可调用 sync；
 *   conversation 可选，仅通过 load() 和 save(id) 让宿主在换页后沿用对话编号；
 *   对不上当前会话与在途请求的（如对话记录 request 的回复）直接忽略。
 *   transport 对象应保持引用稳定（useMemo），否则每次渲染都会重新订阅。
 * @param {string} [options.lang]  介面語言
 * @param {number} [options.timeoutMs=60000]
 * @param {number} [options.maxLength=500]  与服务端的单条上限一致
 * @param {(data: object) => void} [options.onReply]  收到回复后调用（如刷新页面列表）
 */
export default function useAiAssistant({ transport, lang, timeoutMs = 60000, maxLength = 500, onReply }) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [pending, setPending] = useState(false);
  const sessionRef = useRef(null);
  if (!sessionRef.current) sessionRef.current = transport.conversation?.load() || newId();
  const inflightRef = useRef(null); // { requestId, timer }
  const lateRef = useRef(new Set()); // 本会话里已超时、仍可能迟到的 requestId
  const seqRef = useRef(0);
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const append = useCallback((message) => {
    seqRef.current += 1;
    const id = seqRef.current;
    setMessages((prev) => [...prev, { id, ...message }]);
  }, []);

  const finish = useCallback(() => {
    clearTimeout(inflightRef.current?.timer);
    inflightRef.current = null;
    setPending(false);
  }, []);

  // 只有主动新建或没有可恢复的对话时才写入编号。缓存页面不能覆盖同一标签页的新对话。
  const reset = useCallback(
    (sessionId) => {
      finish();
      lateRef.current.clear();
      setInput('');
      setMessages([]);
      sessionRef.current = sessionId || newId();
      if (!sessionId) transport.conversation?.save(sessionRef.current);
    },
    [finish, transport]
  );

  useEffect(() => {
    transport.conversation?.save(sessionRef.current);
  }, [transport]);

  useEffect(() => {
    const receive = (res) => {
      if (!res || res.sessionId !== sessionRef.current) return;
      const inflight = inflightRef.current?.requestId === res.requestId;
      const late = lateRef.current.has(res.requestId);
      if (!inflight && !late) return;
      // 登录成功可能同时列出订单，保留这轮编号，才能接着问「第二笔」。
      if (res.data?.reset) reset(res.op === 'reply' ? res.sessionId : null);
      else if (inflight) finish();
      lateRef.current.delete(res.requestId);
      if (res.op === 'reply') {
        append({ role: 'assistant', text: res.data?.text ?? '' });
        onReplyRef.current?.(res.data);
      } else {
        append({ role: 'error', code: res.data?.code || 'INTERNAL_ERROR', detail: res.data?.detail });
      }
    };
    return transport.subscribe(receive, () => reset(transport.conversation?.load()));
  }, [transport, append, finish, reset]);

  useEffect(() => () => clearTimeout(inflightRef.current?.timer), []);

  const send = useCallback(
    (text) => {
      const value = String(text ?? '').trim();
      if (!value || value.length > maxLength || inflightRef.current) return false;
      const requestId = newId();
      const sessionId = sessionRef.current;
      append({ role: 'user', text: value });
      setPending(true);
      const timer = setTimeout(() => {
        if (inflightRef.current?.requestId !== requestId) return;
        finish();
        lateRef.current.add(requestId);
        append({ role: 'error', code: CLIENT_ERRORS.TIMEOUT });
      }, timeoutMs);
      inflightRef.current = { requestId, timer };
      Promise.resolve()
        .then(() => transport.send({ requestId, sessionId, text: value, timezone: browserTimeZone(), lang }))
        .catch((error) => {
          if (inflightRef.current?.requestId !== requestId) return;
          finish();
          append({ role: 'error', code: CLIENT_ERRORS.SEND_FAILED, detail: error?.message });
        });
      return true;
    },
    [transport, lang, timeoutMs, maxLength, append, finish]
  );

  return { input, setInput, messages, pending, send, reset, maxLength };
}
