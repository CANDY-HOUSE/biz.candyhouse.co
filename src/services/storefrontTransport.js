// 标签页只保存 sessionId 或 sessionId.requestId。收到回复才推进位置，不保存正文或账号。
const sessionOf = (position) => position?.split('.', 1)[0] ?? null;
function readConversation(conversationKey) {
  try {
    const position = sessionStorage.getItem(conversationKey);
    return position && /^[A-Za-z0-9_-]{8,80}(?:\.[A-Za-z0-9_-]{8,80})?$/.test(position) ? position : null;
  } catch {
    return null;
  }
}

function saveConversation(conversationKey, position) {
  try {
    if (position === null) sessionStorage.removeItem(conversationKey);
    else sessionStorage.setItem(conversationKey, position);
    return position;
  } catch {
    // 写满时不要在下一页恢复已放弃的旧对话。
    try {
      sessionStorage.removeItem(conversationKey);
    } catch {
      // 浏览器禁用存储时仍可在本页对话。
    }
    return null;
  }
}

// 同源标签页共用登录 cookie。这里只同步不可用于登录的标记与截止时间。
const contextKey = 'storefront.context';
function activeContext(value) {
  const { contextTag, expiresAt } = value || {};
  return typeof contextTag === 'string' &&
    /^[a-f0-9]{64}$/.test(contextTag) &&
    Number.isSafeInteger(expiresAt) &&
    expiresAt * 1000 > Date.now()
    ? { contextTag, expiresAt }
    : null;
}

async function post(message, signal) {
  // 允许迟到的回复，但断网挂起不能无限占用所有标签页共用的锁。中止等待不会重发请求。
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(abort, message.op ? 15000 : 120000);
  try {
    const response = await fetch('/storefront-chat', {
      signal: controller.signal,
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    const data = await response.json().catch(() => null);
    const detail = `HTTP ${response.status}`;
    if (!response.ok) {
      const code = data?.code || 'INTERNAL_ERROR';
      if (response.status === 408 || response.status >= 500) return { code, detail, uncertain: true };
      return { code, detail, reset: code === 'CHAT_SESSION_CHANGED' };
    }
    if (message.op === 'support') return data;
    const context = activeContext(data);
    if (message.op === 'open' && context) return { context };
    const support = typeof data?.support?.cursor === 'string' ? data.support : null;
    if (context && typeof data.text === 'string' && (data.text.trim() || support)) {
      return { text: data.text, context, reset: data.reset === true, ...(support && { support }) };
    }
    return { code: 'INTERNAL_ERROR', detail, uncertain: true };
  } catch (error) {
    // 結果不明時保留原收件地址，不能重送客人可能已經執行的指令。
    return { code: 'NETWORK_ERROR', detail: `${error.name}: ${error.message}`, uncertain: true };
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}

export default function storefrontTransport(store = 'jp') {
  const conversationKey = store === 'jp' ? 'storefront.conversationId' : 'storefront.global.conversationId';
  const supportKey = conversationKey + '.support';
  let receive;
  let sync;
  let timer;
  let context;
  let rejectedTag;
  let storage;
  let channel;
  let revision = 0;
  let pendingRevision;
  let displayed = readConversation(conversationKey);

  function track(next) {
    revision++;
    clearTimeout(timer);
    context = next;
    if (context) rejectedTag = undefined;
    if (context && receive) timer = setTimeout(refresh, context.expiresAt * 1000 - Date.now());
  }

  // 页面可能从浏览器缓存恢复，或在后台错过定时器和 storage 事件。收发前也核对一次。
  function refresh(event) {
    const signal = event?.type === 'message' ? event.data : null;
    // 在另一商品页继续同一对话后，旧页面的订单选项也会过时。
    const saved = readConversation(conversationKey);
    const changed = saved !== displayed || (event?.persisted && !saved);
    let next = context;
    try {
      if (storage) next = JSON.parse(storage.getItem(contextKey));
    } catch {
      storage = undefined;
    }
    // 广播只负责清空旧画面，不能提供登录状态。写入失败时，其他标签页也不能再读旧标记。
    if (signal && (!storage || !signal.synced)) {
      if (!changed && signal.contextTag && signal.contextTag === context?.contextTag) return false;
      storage = undefined;
      next = null;
    } else if (!storage && (event?.persisted || (!channel && event?.type === 'visibilitychange' && !document.hidden))) {
      next = null;
    } else {
      next = activeContext(next);
      if (next?.contextTag === rejectedTag) next = null;
      // 写满时删除空键不会触发 storage 事件，首轮仍可能有旧回复在路上。
      if (!changed && next?.contextTag === context?.contextTag && !(signal && !next && pendingRevision === revision))
        return false;
    }
    displayed = saved;
    track(next);
    sync?.();
    return true;
  }

  function publish(next) {
    let synced = Boolean(storage);
    try {
      if (next) storage?.setItem(contextKey, JSON.stringify(next));
      else storage?.removeItem(contextKey);
    } catch {
      // 写满时通常仍可删除旧值，让错过广播的缓存页面恢复后也能察觉变更。
      try {
        storage.removeItem(contextKey);
      } catch {
        synced = false;
      }
      storage = undefined;
    }
    channel?.postMessage({ synced, contextTag: next?.contextTag });
  }

  const transport = {
    conversation: {
      load: () => sessionOf(readConversation(conversationKey)),
      save(sessionId) {
        // 换页挂载相同对话时，不改写上一轮的请求编号。
        if (sessionId === sessionOf(displayed)) return;
        // 換對話時，舊頁仍在取得訪客標記的請求不得再送出正文。
        if (!context) revision++;
        displayed = saveConversation(conversationKey, sessionId);
      },
      // 切換商品後可補讀真人回覆。只保存已讀位置，且必須與本頁最後一輪及登入標記一致。
      loadSupport() {
        if (!displayed || !context) return;
        try {
          const saved = JSON.parse(sessionStorage.getItem(supportKey));
          if (saved?.position === displayed && saved.contextTag === context.contextTag) return saved.cursor;
        } catch {
          // 無法讀取時從下一輪開始接收。
        }
      },
      saveSupport(cursor) {
        if (!displayed || !context) return;
        if (cursor === null) saveConversation(supportKey, null);
        else
          saveConversation(supportKey, JSON.stringify({ position: displayed, contextTag: context.contextTag, cursor }));
      },
    },
    async support({ sessionId, requestId, cursor }, signal) {
      // 讀取不佔聊天鎖，也不能寫入登入狀態。若期間換頁、換人或完成另一輪，保留原游標重查。
      if (refresh() || !activeContext(context) || (displayed && sessionOf(displayed) !== sessionId))
        return { closed: true };
      const started = revision;
      const page = await post(
        { op: 'support', sessionId, requestId, cursor, store, contextTag: context.contextTag },
        signal
      );
      if (signal?.aborted) return;
      if (
        refresh() ||
        started !== revision ||
        !activeContext(context) ||
        (displayed && sessionOf(displayed) !== sessionId)
      )
        return;
      if (page?.code === 'CHAT_SESSION_CHANGED') {
        // 只讓本頁拒用過時標記。別頁可能正在登入，下次主動送出時再取得有效身分。
        if (pendingRevision !== undefined) return;
        transport.conversation.saveSupport(null);
        rejectedTag = context.contextTag;
        refresh();
        return { closed: true };
      }
      if (page?.code) throw Object.assign(new Error(page.code), page);
      return page;
    },
    subscribe(callback, syncConversation) {
      receive = callback;
      try {
        storage = window.localStorage;
      } catch {
        // 禁止存储时只在当前页面记住标记，服务端仍会核对每次请求。
      }
      try {
        channel = new window.BroadcastChannel(contextKey);
        channel.onmessage = refresh;
      } catch {
        // 两种跨页通知都不可用时，切回页面就清理。
      }
      if (!refresh()) track(context);
      sync = syncConversation;
      window.addEventListener('storage', refresh);
      window.addEventListener('pageshow', refresh);
      document.addEventListener('visibilitychange', refresh);
      return () => {
        window.removeEventListener('storage', refresh);
        window.removeEventListener('pageshow', refresh);
        document.removeEventListener('visibilitychange', refresh);
        channel?.close();
        channel = undefined;
        revision++;
        clearTimeout(timer);
        receive = undefined;
        sync = undefined;
      };
    },
    async send({ requestId, sessionId, text, timezone, lang }, startSupport) {
      const reply = (data) => receive?.({ sessionId, requestId, op: data.code ? 'error' : 'reply', data });
      const busy = () => reply({ code: 'CHAT_BUSY' });
      // 新对话或界面超时只结束等待，上一轮 HTTP 仍可能在途。没有 Web Locks 时本页也要互斥。
      if (pendingRevision !== undefined) return busy();
      pendingRevision = revision;
      const submit = async () => {
        if (refresh() || pendingRevision !== revision) return;
        // 首輪先取得訪客身分。即使聊天回包遺失，客服仍能在同一對話回覆。
        if (!context) {
          const opened = await post({ op: 'open', sessionId, requestId: `open-${requestId}`, store });
          if (refresh() || pendingRevision !== revision) return;
          if (!opened.context) return reply(opened);
          track(opened.context);
          publish(context);
          pendingRevision = revision;
        }
        const before = context;
        startSupport?.();
        const {
          context: next,
          reset,
          ...data
        } = await post({ text, sessionId, requestId, store, timezone, lang, contextTag: before.contextTag });
        if (refresh() || pendingRevision !== revision) return;
        // 只更新原對話，另一個商品頁面可能已經切換對話。
        if (next && sessionOf(displayed) === sessionId)
          displayed = saveConversation(conversationKey, `${sessionId}.${requestId}`);
        if (next || reset) {
          track(next || null);
          if (reset || before.contextTag !== context?.contextTag || before.expiresAt !== context?.expiresAt)
            publish(context);
        }
        if (reset || before.contextTag !== context?.contextTag) data.reset = true;
        reply(data);
      };
      // 同源标签页共用登录 cookie，首次发送也要互斥。忙时不排队，避免稍后才执行设备指令。
      try {
        if (!navigator.locks?.request) return await submit();
        return await navigator.locks.request('storefront.chat', { ifAvailable: true }, (lock) =>
          lock ? submit() : busy()
        );
      } finally {
        pendingRevision = undefined;
      }
    },
  };
  return transport;
}
