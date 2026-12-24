import { checkProduct } from './assistantHandoff';
import { post as identity } from './identityApi';

// 分頁只記錄氣泡的對話與最後回覆編號，不保留正文或登入憑證。
const sessionOf = (position) => position?.split('.', 1)[0] ?? null;
function readSaved(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function readConversation(conversationKey) {
  const position = readSaved(conversationKey);
  return position && /^[A-Za-z0-9_-]{8,80}(?:\.[A-Za-z0-9_-]{8,80})?$/.test(position) ? position : null;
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
  const { contextTag, expiresAt, signedIn } = value || {};
  return typeof contextTag === 'string' &&
    /^[a-f0-9]{64}$/.test(contextTag) &&
    Number.isSafeInteger(expiresAt) &&
    expiresAt * 1000 > Date.now()
    ? { contextTag, expiresAt, ...(signedIn === true && { signedIn }) }
    : null;
}

// 網站已登入時取得一次性票據，讓聊天沿用同一個登入。沒登入或查不到就照常以訪客身分對話。
async function siteLogin() {
  try {
    return (await identity('/link', { storefront: true })).ticket;
  } catch (error) {
    console.warn('[storefront] site sign-in skipped', error);
  }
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
    const detail = typeof data?.detail === 'string' && data.detail ? data.detail : `HTTP ${response.status}`;
    if (!response.ok) {
      const code = data?.code || 'INTERNAL_ERROR';
      if (response.status === 408 || response.status >= 500) return { code, detail, uncertain: true };
      return { code, detail, reset: code === 'CHAT_SESSION_CHANGED' };
    }
    if (message.op === 'support' || message.op === 'outcome') return data;
    const context = activeContext(data);
    if (message.op === 'open' && context) return { context, messages: data.messages };
    const support = typeof data?.support?.cursor === 'string' ? data.support : null;
    if (context && typeof data.text === 'string' && (data.text.trim() || support)) {
      return {
        text: data.text,
        ...(typeof data.code === 'string' && {
          code: data.code,
          detail: data.detail,
          uncertain: data.uncertain === true,
        }),
        ...(typeof data.notices === 'string' && { notices: data.notices }),
        ...(typeof data.replyLanguage === 'string' && { replyLanguage: data.replyLanguage }),
        context,
        reset: data.reset === true,
        ...(support && { support }),
        ...(message.ui && data.uiAction && { uiAction: data.uiAction }),
      };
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

export default function storefrontTransport(store = 'jp', origin, remote) {
  const conversationKey = store === 'jp' ? 'storefront.conversationId' : 'storefront.global.conversationId';
  const supportKey = conversationKey + '.support';
  const resumeKey = conversationKey + '.resume';
  const params = new URLSearchParams(origin && window.location.hash.slice(1));
  const pages = (params.get('pages') || '').split(',').filter((target) => /^shop[A-Z][a-zA-Z0-9]*$/.test(target));
  const handoff = params.get('handoff');
  const sesameApp = params.get('sesameApp') === '1';
  let connecting;
  let resumed;
  let minimized = false;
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

  const readTag = () => activeContext(JSON.parse(window.localStorage.getItem(contextKey)))?.contextTag;
  const currentPosition = () => displayed === readConversation(conversationKey);

  function replaceConversation(sessionId) {
    resumed = undefined;
    displayed = saveConversation(conversationKey, sessionId);
    saveConversation(supportKey, null);
    saveConversation(resumeKey, null);
  }

  function matches(snapshot) {
    if (!snapshot?.contextTag || !displayed || snapshot.position !== displayed || !currentPosition()) return false;
    try {
      return snapshot.contextTag === readTag();
    } catch {
      return false;
    }
  }

  function savedPosition() {
    try {
      return JSON.parse(readSaved(resumeKey));
    } catch {
      return null;
    }
  }

  // 對話跟著分頁和登入狀態走。無論客人或氣泡換頁，都只保存讀取位置與面板狀態。
  function remember(hasHistory = true) {
    if (!displayed || !context || !currentPosition()) return;
    const snapshot = { position: displayed, contextTag: context.contextTag, minimized };
    if (hasHistory) saveConversation(resumeKey, JSON.stringify(snapshot));
    return snapshot;
  }

  const visible = (messages) =>
    messages
      .filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.text === 'string' && m.text.trim())
      .map(({ role, text }) => ({ role, text }));

  async function enterShop() {
    // 交接成功才替換對話，等待時保留原收件地址。
    const sessionId = crypto.randomUUID();
    const attempt = saveConversation(resumeKey, JSON.stringify({ attempt: sessionId }));
    const current = () => currentPosition() && readSaved(resumeKey) === attempt;
    const fail = (code, detail, text) => {
      if (!current()) return;
      if (code === 'CHAT_SESSION_CHANGED') replaceConversation(null);
      else saveConversation(resumeKey, null);
      // 未成功的交接不能沿用原本的私人對話，也不能重用可能已由伺服器兌換的編號。
      resumed = {
        error: { role: 'error', code, detail, text: text ?? '' },
        draft: displayed && crypto.randomUUID(),
      };
    };
    try {
      if (!attempt) return fail('INTERNAL_ERROR', 'sessionStorage unavailable');
      if (!/^[a-f0-9]{64}$/.test(handoff)) return fail('HANDOFF_INVALID');
      const contextTag = readTag();
      const open = async () => {
        if (!current()) return;
        if (contextTag !== readTag()) return fail('CHAT_SESSION_CHANGED');
        const opened = await post({
          op: 'open',
          sessionId,
          requestId: crypto.randomUUID(),
          store,
          handoff,
          contextTag,
        });
        if (!current()) return;
        if (contextTag !== readTag()) return fail('CHAT_SESSION_CHANGED');
        if (opened.reset) rejectedTag = contextTag;
        // 連結遭拒的事實交給模型寫成一句。寫不出句子時只顯示原始錯誤。
        if (opened.code === 'HANDOFF_INVALID' && contextTag) {
          const worded = await post({
            op: 'outcome',
            sessionId,
            requestId: crypto.randomUUID(),
            store,
            outcome: { code: 'expired' },
            contextTag,
          });
          if (typeof worded?.text === 'string' && worded.text.trim())
            return fail(opened.code, opened.detail, worded.text);
        }
        if (opened.code) return fail(opened.code, opened.detail);
        if (!opened.context || !Array.isArray(opened.messages)) return fail('INTERNAL_ERROR', 'INVALID_HANDOFF_REPLY');
        if (contextTag && contextTag !== opened.context.contextTag) return fail('CHAT_SESSION_CHANGED');
        replaceConversation(sessionId);
        storage = window.localStorage;
        track(opened.context);
        publish(context);
        const messages = visible(opened.messages);
        resumed = { snapshot: remember(messages.length > 0), messages };
      };
      if (navigator.locks?.request) await navigator.locks.request('storefront.chat', open);
      else await open();
    } catch (error) {
      fail('INTERNAL_ERROR', `${error.name}: ${error.message}`);
    }
  }

  async function connect() {
    if (!currentPosition()) return;
    if (handoff) return enterShop();
    const snapshot = savedPosition();
    if (!snapshot) return;
    if (!matches(snapshot)) return saveConversation(resumeKey, null);
    minimized = snapshot.minimized === true;
    if (minimized) {
      resumed = { snapshot, restore: (signal) => readHistory(snapshot, signal) };
      return;
    }
    const messages = await readHistory(snapshot);
    if (messages?.length) resumed = { snapshot, messages };
  }

  async function readHistory(snapshot, signal) {
    const saved = readSaved(resumeKey);
    if (!matches(snapshot) || !matches(savedPosition())) return;
    const sessionId = sessionOf(displayed);
    const { contextTag } = snapshot;
    // 只讀取伺服器已確認身分的可見文字，不重播指令、工具或導覽。
    const cursor = transport.conversation.loadSupport(contextTag) ?? '';
    const opened = await post(
      {
        op: 'open',
        resume: true,
        cursor,
        sessionId,
        requestId: 'resume-' + Date.now().toString(36),
        store,
        contextTag,
      },
      signal
    );
    if (signal?.aborted || !matches(snapshot) || readSaved(resumeKey) !== saved) return;
    if (opened.reset) {
      rejectedTag = contextTag;
      replaceConversation(null);
      refresh();
    } else if (opened.context?.contextTag === contextTag && Array.isArray(opened.messages)) {
      const messages = visible(opened.messages);
      if (!messages.length) saveConversation(resumeKey, null);
      return messages;
    } else {
      // 讀取失敗不代表先前的操作失敗。保留對話與游標，只顯示本次讀取的原因。
      return [{ role: 'error', text: '', code: opened.code || 'INVALID_RESUME_REPLY', detail: opened.detail }];
    }
  }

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
    if (changed) resumed = undefined;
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
    connect: () => (connecting ??= connect()),
    prepareUi() {
      if (!pages.length) return;
      return {
        ui: { pages, ...(remote && { remote }), ...(sesameApp && { sesameApp }) },
        apply({ target, itemName, handle, variantId, handoff: code }) {
          if (remote && target === 'biz' && typeof code === 'string' && /^[a-f0-9]{64}$/.test(code)) {
            if (refresh() || !activeContext(context)) throw new Error('CHAT_SESSION_CHANGED');
            if (sesameApp) {
              window.parent.postMessage({ type: 'biz-chat:navigate', target, handoff: code }, origin);
              return;
            }
            return { href: 'https://biz.candyhouse.co/assistant#' + code };
          }
          if (!pages.includes(target)) throw new Error('INVALID_PAGE');
          if (refresh() || !activeContext(context)) throw new Error('CHAT_SESSION_CHANGED');
          const action = { type: 'biz-chat:navigate', target };
          if (target === 'shopSearch' && typeof itemName === 'string') action.itemName = itemName;
          if (target === 'shopProduct') {
            // 商品代號只佔一段路徑。規格編號全程保留字串，避免大型整數失真。
            checkProduct(handle, variantId);
            action.handle = handle;
            if (variantId) action.variantId = variantId;
          }
          window.parent.postMessage(action, origin);
        },
      };
    },
    conversation: {
      load: () => (currentPosition() && resumed?.draft) || sessionOf(readConversation(conversationKey)),
      resume(sessionId) {
        if (resumed?.error && currentPosition()) return { messages: [resumed.error] };
        if (sessionId === sessionOf(displayed) && matches(resumed?.snapshot))
          return resumed.restore ? { restore: resumed.restore } : { messages: resumed.messages };
      },
      setOpen(open) {
        if (minimized === !open) return;
        minimized = !open;
        if (matches(savedPosition())) remember();
      },
      save(sessionId) {
        // 舊頁掛載時不得將另一頁已更新的位置覆寫成只有對話編號。
        if (sessionId === sessionOf(displayed) || sessionId === resumed?.draft || !currentPosition()) return;
        // 換對話時，舊頁仍在取得訪客標記的請求不得再送出正文。
        if (!context) revision++;
        replaceConversation(sessionId);
      },
      // 切換商品後可補讀真人回覆。只保存已讀位置，且必須與本頁最後一輪及登入標記一致。
      loadSupport(contextTag = context?.contextTag) {
        if (resumed?.draft || !displayed || !contextTag) return;
        try {
          const saved = JSON.parse(readSaved(supportKey));
          if (saved?.position === displayed && saved.contextTag === contextTag) return saved.cursor;
        } catch {
          // 無法讀取時從下一輪開始接收。
        }
      },
      saveSupport(cursor) {
        if (resumed?.draft || !displayed || !context) return;
        if (cursor === null) saveConversation(supportKey, null);
        else
          saveConversation(supportKey, JSON.stringify({ position: displayed, contextTag: context.contextTag, cursor }));
      },
    },
    async support({ sessionId, requestId, cursor }, signal) {
      // 讀取不佔聊天鎖，也不能寫入登入狀態。若期間換頁、換人或完成另一輪，保留原游標重查。
      if (refresh() || resumed?.draft || !activeContext(context) || (displayed && sessionOf(displayed) !== sessionId))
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
    // 畫面回報的結果交給模型寫成一句。唯讀，不佔聊天鎖，也不更新登入標記。
    async outcome({ sessionId, requestId, lang, outcome }) {
      if (!activeContext(context)) throw Object.assign(new Error('SEND_FAILED'), { code: 'SEND_FAILED' });
      const data = await post({
        op: 'outcome',
        sessionId,
        requestId,
        store,
        lang,
        outcome,
        contextTag: context.contextTag,
      });
      if (data?.code) throw Object.assign(new Error(data.code), data);
      return data?.text;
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
    async send({ requestId, sessionId, text, timezone, lang, ui }, startSupport) {
      const reply = (data) => receive?.({ sessionId, requestId, op: data.code ? 'error' : 'reply', data });
      const busy = () => reply({ code: 'CHAT_BUSY' });
      // 新对话或界面超时只结束等待，上一轮 HTTP 仍可能在途。没有 Web Locks 时本页也要互斥。
      if (pendingRevision !== undefined) return busy();
      pendingRevision = revision;
      const submit = async () => {
        if (refresh() || pendingRevision !== revision) return;
        if (resumed?.draft && sessionId !== resumed.draft) return reply({ code: 'CHAT_SESSION_CHANGED' });
        const login = context?.signedIn ? undefined : await siteLogin();
        if (refresh() || pendingRevision !== revision) return;
        // 首輪先取得訪客身分。即使聊天回包遺失，客服仍能在同一對話回覆。
        if (!context || login) {
          const opened = await post({ op: 'open', sessionId, requestId: `open-${requestId}`, store, login });
          if (refresh() || pendingRevision !== revision) return;
          if (!opened.context) return reply(opened);
          track(opened.context);
          publish(context);
          if (savedPosition()) remember();
          pendingRevision = revision;
        }
        // 失敗頁只有在客人主動發言時才啟用新對話，掛載與重試讀取都不影響舊頁收件。
        if (resumed?.draft) replaceConversation(sessionId);
        const before = context;
        startSupport?.();
        const {
          context: next,
          reset,
          ...data
        } = await post({ text, sessionId, requestId, store, timezone, lang, ui, contextTag: before.contextTag });
        if (refresh() || pendingRevision !== revision) return;
        // 只更新原對話，另一個商品頁面可能已經切換對話。
        if (next && sessionOf(displayed) === sessionId)
          displayed = saveConversation(conversationKey, `${sessionId}.${requestId}`);
        if (next || reset) {
          track(next || null);
          if (reset || before.contextTag !== context?.contextTag || before.expiresAt !== context?.expiresAt)
            publish(context);
        }
        if (reset || before.contextTag !== context?.contextTag) {
          data.reset = true;
          saveConversation(resumeKey, null);
        } else if (next && sessionOf(displayed) === sessionId) remember();
        // 聊天登出後會換成新對話，不能再等氣泡執行導覽。直接請店面登出同一個帳號。
        if (data.reset && data.uiAction?.target === 'shopLogout') {
          window.parent.postMessage({ type: 'biz-chat:navigate', target: 'shopLogout' }, origin);
          delete data.uiAction;
        }
        // 聊天登入後用一次性票據讓網站登入同一個帳號，再請店面重新整理。失敗時只有聊天登入。
        const ticket = data.reset && data.uiAction?.target === 'shopLogin' && data.uiAction.ticket;
        if (ticket) delete data.uiAction;
        reply(data);
        if (!ticket) return;
        try {
          const { id } = await identity('/link', { chat: ticket });
          if (!id) return;
          remember();
          window.parent.postMessage({ type: 'biz-chat:navigate', target: 'shopLogin' }, origin);
        } catch (error) {
          console.warn('[storefront] sign-in skipped', error);
        }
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
