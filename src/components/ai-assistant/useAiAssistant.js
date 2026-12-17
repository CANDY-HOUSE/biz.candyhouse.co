import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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

// 同站與跨站共用同一筆回覆。宿主回報結果時取代導覽說明，純追問只綁定狀態。
export function actionReply(result, feedback) {
  return {
    outcome: result?.outcome,
    followUp: result?.followUp ? { ...feedback, ...result.followUp } : feedback,
    failed: feedback?.navigation?.status === 'failed',
  };
}

// 畫面與模型的錯誤分開保留。寫不出句子時只顯示代碼和事實，不套用聊天請求的錯誤提示。
const outcomeError = (outcome, error, failure) => ({
  role: 'error',
  text: '',
  code: failure?.code || 'INTERNAL_ERROR',
  detail: [
    error?.code,
    outcome.code,
    outcome.target,
    outcome.device,
    outcome.value,
    error?.detail,
    failure?.detail || (!failure?.code && failure?.message),
  ]
    .filter(Boolean)
    .join(' '),
});

// 畫面回報的結果交給模型寫成一句，不會拋錯。error 是畫面自己的錯誤碼，原樣附在句子後面。
export async function wordOutcome(transport, { sessionId, lang }, outcome, error) {
  try {
    const text = await transport.outcome?.({ sessionId, requestId: newId(), lang, outcome });
    if (typeof text === 'string' && text.trim())
      return error ? { role: 'error', text, code: error.code, detail: error.detail } : { role: 'assistant', text };
  } catch (failure) {
    return outcomeError(outcome, error, failure);
  }
  return outcomeError(outcome, error);
}

const ACTIVE_POLL_MS = 3000;

// 真人回覆獨立於一問一答。只在對話可見時讀取，同時最多一個請求。
function supportInbox(transport, append, inflight, interrupt, setFailure) {
  let current;
  let timer;
  let active = false;
  let pending;

  // 只取消收件，不中斷送出的聊天。新一輪不能被前一輪遲到的 closed 停掉。
  function stop() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }

  function close() {
    stop();
    current = null;
    setFailure(null);
    transport.conversation?.saveSupport?.(null);
  }

  function schedule(delay) {
    stop();
    if (active && current && !document.hidden) timer = setTimeout(read, delay);
  }

  async function read() {
    const inbox = current;
    if (!active || !inbox || pending || document.hidden) return;
    pending = new AbortController();
    const { signal } = pending;
    const { sessionId, cursor } = inbox;
    let delay = 15000;
    try {
      const page = await transport.support({ sessionId, cursor, requestId: newId() }, signal);
      if (signal.aborted || document.hidden || page === undefined) return;
      if (!page?.closed && (!Array.isArray(page?.messages) || typeof page.cursor !== 'string'))
        throw new Error('INVALID_SUPPORT_REPLY');
      setFailure(null);
      if (page.closed) {
        // 首輪可能還在建立收件地址。只在這筆聊天仍等待回覆時繼續查詢。
        if (!inbox.opening || inbox.opening !== inflight.current?.requestId) return close();
        delay = ACTIVE_POLL_MS;
        return;
      }
      if (page.paused) interrupt(true);
      for (const { id, text } of page.messages) {
        if (!id || typeof text !== 'string' || !text.trim() || inbox.seen.has(id)) continue;
        inbox.seen.add(id);
        inbox.opening = undefined;
        inbox.lastActivity = Date.now();
        interrupt(true);
        append({ role: 'assistant', text });
      }
      if (cursor !== page.cursor) transport.conversation?.saveSupport?.(page.cursor);
      inbox.cursor = page.cursor;
      if (page.hasMore && cursor !== page.cursor) delay = 0;
      else if (Date.now() - inbox.lastActivity < (page.paused ? 300000 : 60000)) delay = ACTIVE_POLL_MS;
    } catch (error) {
      // 唯讀查詢失敗，保留已讀位置稍後再查，絕不重送客人的指令。
      if (!signal.aborted) {
        const code = error?.code || error?.message || 'INVALID_SUPPORT_REPLY';
        const detail = ['support', error?.detail].filter(Boolean).join(' ');
        setFailure((previous) =>
          previous?.code === code && previous.detail === detail
            ? previous
            : { id: 'support', role: 'error', text: '', code, detail }
        );
      }
    } finally {
      if (!signal.aborted) {
        pending = null;
        schedule(delay);
      }
    }
  }

  return {
    get cursor() {
      return current?.cursor;
    },
    reset() {
      current = null;
      stop();
    },
    reject(requestId) {
      if (current?.opening === requestId) close();
    },
    start(sessionId, cursor, opening) {
      if (!transport.support || typeof cursor !== 'string') return;
      if (opening && (current || inflight.current?.requestId !== opening)) return;
      // 連續聊天時沿用已讀位置，不能跳過前一輪尚未收到的客服回覆。
      if (current?.sessionId !== sessionId) current = { sessionId, cursor, seen: new Set() };
      else if (current.opening && !current.cursor) current.cursor = cursor;
      current.opening = opening;
      current.lastActivity = Date.now();
      transport.conversation?.saveSupport?.(current.cursor);
      schedule(opening ? ACTIVE_POLL_MS : 0);
    },
    listen() {
      const wake = () => schedule(0);
      active = true;
      document.addEventListener('visibilitychange', wake);
      wake();
      return () => {
        active = false;
        stop();
        document.removeEventListener('visibilitychange', wake);
      };
    },
  };
}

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
 * @param {{ send: (req: object, startSupport: () => void) => (void|Promise<void>), subscribe: (cb: (res: object) => void, sync: () => void) => () => void }} options.transport
 *   send 收到 { requestId, sessionId, text, timezone, lang }，失敗時拋錯或回傳 rejected Promise。
 *   subscribe 收到的 res 形如 { sessionId, requestId, op: 'reply' | 'error', data }，会话失效时可调用 sync；
 *   conversation 可选，仅通过 load() 和 save(id) 让宿主在换页后沿用对话编号；
 *   outcome 可選，收到 { sessionId, requestId, lang, outcome } 後回傳模型為這個結果寫的一句，見 README；
 *   对不上当前会话与在途请求的（如对话记录 request 的回复）直接忽略。
 *   transport 对象应保持引用稳定（useMemo），否则每次渲染都会重新订阅。
 * @param {boolean} [options.active]  對話是否可見
 * @param {string} [options.lang]  介面語言
 * @param {number} [options.timeoutMs=60000]
 * @param {number} [options.maxLength=500]  与服务端的单条上限一致
 * @param {(data: object) => void} [options.onReply]  收到回复后调用（如刷新页面列表）
 */
export default function useAiAssistant({
  transport,
  resume,
  active = true,
  lang,
  timeoutMs = 60000,
  maxLength = 500,
  onReply,
}) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState(() =>
    (resume?.messages || []).map((message, index) => ({ ...message, id: index + 1 }))
  );
  const seqRef = useRef(messages.length);
  const [pending, setPending] = useState(false);
  const [restoring, setRestoring] = useState(Boolean(resume?.restore));
  const sessionRef = useRef(null);
  if (!sessionRef.current) sessionRef.current = resume?.sessionId || transport.conversation?.load() || newId();
  const inflightRef = useRef(null); // { requestId, timer }
  const lateRef = useRef(new Map()); // 對應原本那一輪的逾時訊息
  const [supportError, setSupportError] = useState(null);
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;
  const langRef = useRef(lang);
  langRef.current = lang;
  const visible = useRef(active);
  visible.current = active;
  const followUp = useRef(resume?.followUp);

  // 只有畫面上最後一則提問能承接下一句。客服插話、換對話或離開面板就取消。
  const interrupt = useCallback((staff = false) => {
    followUp.current = undefined;
    const turn = inflightRef.current;
    if (turn) {
      turn.apply = undefined;
      if (staff) turn.staff = true;
    }
  }, []);
  const append = useCallback((message, next) => {
    followUp.current = next;
    const id = ++seqRef.current;
    setMessages((previous) => [...previous, { id, ...message }]);
    return id;
  }, []);
  const inbox = useMemo(
    () => supportInbox(transport, append, inflightRef, interrupt, setSupportError),
    [transport, append, interrupt]
  );

  const finish = useCallback(() => {
    clearTimeout(inflightRef.current?.timer);
    inflightRef.current = null;
    setPending(false);
  }, []);

  // 只有主动新建或没有可恢复的对话时才写入编号。缓存页面不能覆盖同一标签页的新对话。
  const reset = useCallback(
    (sessionId) => {
      inbox.reset();
      setRestoring(false);
      setSupportError(null);
      finish();
      followUp.current = undefined;
      lateRef.current.clear();
      setInput('');
      setMessages([]);
      sessionRef.current = sessionId || newId();
      if (!sessionId) transport.conversation?.save(sessionRef.current);
    },
    [finish, transport, inbox]
  );

  useEffect(() => {
    transport.conversation?.save(sessionRef.current);
  }, [transport]);

  useEffect(() => {
    const receive = async (res) => {
      if (!res || res.sessionId !== sessionRef.current) return;
      const turn = inflightRef.current;
      const inflight = turn && turn.requestId === res.requestId;
      const late = lateRef.current.get(res.requestId);
      if ((!inflight && !late) || (inflight && turn.executing)) return;
      const { data, op } = res;
      const action = op === 'reply' && data?.uiAction;
      const error = op !== 'reply' && { role: 'error', code: data?.code || 'INTERNAL_ERROR', detail: data?.detail };
      if (!data?.support && !data?.uncertain) inbox.reject(res.requestId);
      // 過期的回覆只補在原本的逾時位置，不會發起新的操作或打斷後來的提議。
      if (late && !data?.reset) {
        lateRef.current.delete(res.requestId);
        if (late === seqRef.current) inbox.start(res.sessionId, data?.support?.cursor);
        const text = action ? data.notices : data?.text;
        const row = error || (text?.trim() && { role: 'assistant', text });
        const id = ++seqRef.current;
        setMessages((messages) =>
          messages.flatMap((message) => {
            if (message.id !== late) return message;
            const timeout = action ? { ...message, detail: 'UI_CANCELLED ' + action.target } : message;
            return row ? [timeout, { id, ...row }] : timeout;
          })
        );
        return;
      }
      // 登入後可能繼續追問訂單，保留本輪編號。重設、過期和重播都不能觸發介面操作。
      if (data?.reset) reset(op === 'reply' ? res.sessionId : null);
      else if (!action) finish();
      // 模型失敗時客服仍可能接手，收件位置和聊天結果分開處理。
      if (res.sessionId === sessionRef.current) inbox.start(res.sessionId, data?.support?.cursor);
      if (error) return append(error);
      const show = (text, next) => {
        if (inflight) turn.notices = undefined;
        if (typeof text === 'string' && text.trim()) append({ role: 'assistant', text }, next);
      };
      if (!action) {
        show(data?.text);
        return onReplyRef.current?.(data);
      }
      if (data.reset) {
        show(data.notices);
        return append({ role: 'error', code: 'UI_CANCELLED', detail: action.target });
      }
      // 操作與結果說明共用一次有期限的等待。失去執行權時仍顯示真實結果，但不發出過期的追問。
      const context = { sessionId: res.sessionId, lang: data.replyLanguage || action.replyLanguage || langRef.current };
      const current = () => turn === inflightRef.current;
      const activeTurn = () =>
        current() && !!turn.apply && visible.current && !document.hidden && turn.isCurrent?.() !== false;
      turn.executing = { code: 'unconfirmed', target: action.target };
      turn.notices = data.notices;
      turn.wait();
      const word = async (outcome, cause, next) => {
        turn.executing = outcome;
        turn.cause = cause;
        const row = await wordOutcome(transport, context, outcome, cause);
        if (!current()) return;
        const valid = activeTurn();
        if (outcome.code === 'confirm' && !valid && row.role === 'assistant') return cancelled();
        append(row, valid ? (row.role === 'assistant' ? next : turn.feedback) : undefined);
      };
      // 已失效的提議不能再請客人確認。客服接手時由客服繼續對話。
      const cancelled = () =>
        !turn.staff && word({ code: 'cancelled', target: action.target }, { code: 'UI_CANCELLED' });
      try {
        if (!activeTurn() || data.support?.paused || data.uncertain || !data.text) {
          show(data.notices);
          await cancelled();
          return;
        }
        // 寫入操作先顯示進度。導覽則等宿主核對並開頁後才顯示。
        const progress = action.apply || action.confirmed;
        if (progress) show(data.text);
        const result = await turn.apply(action, activeTurn);
        if (!current()) return;
        const { outcome, followUp: next, failed } = actionReply(result, turn.feedback);
        const valid = activeTurn();
        if (!progress) {
          if (!valid || failed || outcome) show(data.notices);
          else show(data.text, next);
        }
        if (valid && !failed) onReplyRef.current?.(data);
        if (valid && result?.href) append({ role: 'assistant', href: result.href, language: context.lang });
        else if (outcome?.code === 'confirm' && !valid) await cancelled();
        else if (outcome) await word(outcome, undefined, next);
      } catch (failure) {
        if (!current()) return;
        show(turn.notices);
        const detail = [failure?.code, failure?.detail || failure?.message || failure].filter(Boolean).join(' ');
        await word({ code: 'unconfirmed', target: action.target }, { code: 'UI_UNKNOWN', detail }, turn.feedback);
      } finally {
        if (current()) finish();
      }
    };
    const restore = () => inbox.start(sessionRef.current, transport.conversation?.loadSupport?.());
    const unsubscribe = transport.subscribe(receive, () => {
      reset(transport.conversation?.load());
      restore();
    });
    restore();
    return () => {
      inbox.reset();
      unsubscribe();
    };
  }, [transport, append, finish, reset, inbox]);

  useEffect(() => {
    transport.conversation?.setOpen?.(active);
    if (!active) return interrupt();
    if (!restoring) return inbox.listen();
    // 客人主動收起後，下一頁等重新打開才讀歷史。先接續已讀內容再查新的真人回覆。
    const controller = new AbortController();
    const current = sessionRef.current;
    resume.restore(controller.signal).then((history) => {
      if (controller.signal.aborted || current !== sessionRef.current) return;
      for (const row of history || []) append(row);
      setRestoring(false);
    });
    return () => controller.abort();
  }, [active, inbox, interrupt, append, resume, restoring, transport]);

  useEffect(
    () => () => {
      clearTimeout(inflightRef.current?.timer);
      inflightRef.current = null;
    },
    []
  );

  const send = useCallback(
    (text) => {
      const value = String(text ?? '').trim();
      if (!value || value.length > maxLength || inflightRef.current || restoring) return false;
      const requestId = newId();
      const sessionId = sessionRef.current;
      const actions = transport.prepareUi?.(followUp.current, requestId, value);
      append({ role: 'user', text: value });
      setPending(true);
      const turn = { requestId, apply: actions?.apply, feedback: actions?.feedback, isCurrent: actions?.isCurrent };
      inflightRef.current = turn;
      turn.wait = () => {
        clearTimeout(turn.timer);
        turn.timer = setTimeout(() => {
          if (turn !== inflightRef.current) return;
          finish();
          const timeout = { role: 'error', code: CLIENT_ERRORS.TIMEOUT };
          if (!turn.executing) lateRef.current.set(requestId, append(timeout));
          else {
            if (turn.notices) append({ role: 'assistant', text: turn.notices });
            append(outcomeError(turn.executing, turn.cause, timeout));
          }
        }, timeoutMs);
      };
      turn.wait();
      Promise.resolve()
        .then(() =>
          transport.send(
            {
              requestId,
              sessionId,
              text: value,
              timezone: browserTimeZone(),
              lang,
              ...(actions && { ui: inbox.cursor ? { ...actions.ui, cursor: inbox.cursor } : actions.ui }),
            },
            () => inbox.start(sessionId, '', requestId)
          )
        )
        .catch((error) => {
          if (inflightRef.current?.requestId !== requestId) return;
          inbox.reject(requestId);
          finish();
          append({ role: 'error', code: CLIENT_ERRORS.SEND_FAILED, detail: error?.message });
        });
      return true;
    },
    [transport, lang, timeoutMs, maxLength, append, finish, inbox, restoring]
  );

  const rows = useMemo(() => (supportError ? [...messages, supportError] : messages), [messages, supportError]);
  return { input, setInput, messages: rows, pending: pending || (active && restoring), send, reset, maxLength };
}
