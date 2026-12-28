import { useMemo, useState, useEffect } from 'react';
import { actionReply, wordOutcome } from '@/components/ai-assistant/useAiAssistant';
import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage } from '@hooks/useWebSocket.ts';
import WebSocketManager, { WS_STATUS } from '@/websocket/WebSocketManager.ts';
import { takeAssistantLink } from '@/services/assistantHandoff';
import { reportFailure } from '@/services/operationFailure';
import { biz3utils } from '@/utils/biz3utils';
import useAccountScope from './useAccountScope';
import useAssistantActions from './useAssistantActions';
import useAiAssistantContent from './useAiAssistantContent';

/* 对话记录只是读一次库，等不了太久；超时只算这次没取到，可以重试 */
const REQUEST_TIMEOUT_MS = 15000;

const requestError = (code, detail) => Object.assign(new Error(code), { code, detail });

const send = (scope, message) => {
  if (!scope.current()) throw requestError('UNAUTHORIZED');
  return sendMessage({ action: ACTION_TYPES.BIZ3_AI_CHAT, ...message }, false);
};

// 查詢依 requestId 配對。回前景時先讓連線完成探測或重連，等候和收件共用一次逾時。
const request = (scope, params, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return resolve();
    const requestId = params.requestId ?? biz3utils.generateUUID();
    let timer = null;
    let stopWaiting;
    const done = () => {
      stopWaiting?.();
      clearTimeout(timer);
      WebSocketManager.unsubscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
      signal?.removeEventListener('abort', cancel);
    };
    function cancel() {
      done();
      resolve();
    }
    function handler(message) {
      if (message?.requestId !== requestId) return;
      if (params.sessionId && message.sessionId !== params.sessionId) return;
      done();
      if (!scope.current()) reject(requestError('UNAUTHORIZED'));
      else if (message.op === 'error')
        reject(requestError(message.data?.code || 'INTERNAL_ERROR', message.data?.detail));
      else resolve(message.data);
    }
    WebSocketManager.subscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      done();
      reject(requestError('TIMEOUT'));
    }, REQUEST_TIMEOUT_MS);
    const dispatch = async () => {
      stopWaiting?.();
      try {
        await send(scope, { ...params, requestId });
      } catch (error) {
        done();
        reject(requestError('SEND_FAILED', error?.message));
      }
    };
    if (WebSocketManager.getStatus() === WS_STATUS.CONNECTING) {
      stopWaiting = WebSocketManager.onStatusChange((status) => {
        if (status !== WS_STATUS.CONNECTING) dispatch();
      });
    } else dispatch();
  });

// 畫面回報的結果交給後端的模型寫成一句。唯讀，不觸發工具或寫入。
const outcome = (scope, params) => request(scope, { ...params, op: 'outcome' }).then((data) => data?.text);

/**
 * AI 指令对话框（@/components/ai-assistant）在 Biz3 里的接入：经 WebSocket 路由 biz3AiChat 收发，
 * 附带浏览器时区（定时任务按它换算时间）与界面语言（回复语言判不出时用它），文案取自 i18n。
 * 对话记录（Biz 网页、官网与绑定的 LINE / X）也走同一路由，按 op 区分。
 *
 * 身份由服务端从 WebSocket 登录连接取得，这里不传 userId。
 * 不排队：未连接时直接报发送失败，免得重连后才执行一条用户已经以为失败了的指令。
 *
 * @returns {{ transport: object, labels: object, links: object[] } | null}  账号一致时展开给 <AiAssistant />
 */
export default function useBizAiAssistant(account, code) {
  const content = useAiAssistantContent();
  const { lang } = content.labels;
  const scope = useAccountScope(account);
  const [imported, setImported] = useState();
  const initialConversation = scope && imported?.scope === scope ? imported : undefined;
  const store = initialConversation?.store || 'jp';
  const prepareUi = useAssistantActions(scope, store);
  useEffect(() => {
    if (!code || !scope) return;
    // 一次性交接碼在「已連線而且頁面看得見」時兌換；兩個條件各自變動時都重新判斷，哪一個後成立都兌換得到。
    const redeem = async () => {
      if (document.hidden || WebSocketManager.getStatus() !== WS_STATUS.CONNECTED) return;
      if (!scope.current() || !takeAssistantLink(code)) return;
      const sessionId = biz3utils.generateUUID();
      const { ui, apply, isCurrent, feedback } = prepareUi(undefined, sessionId);
      const word = (fact, language) =>
        wordOutcome({ outcome: (params) => outcome(scope, params) }, { sessionId, lang: language || lang }, fact);
      try {
        const data = await request(scope, { op: 'handoff', sessionId, code, devices: ui.devices });
        if (!isCurrent()) return;
        // 只接續導覽及提議。確認必須來自客人在新畫面上的下一句話。
        const { target, deviceName, itemName, value } = data.uiAction;
        // 沒有接到原本的提問時只導覽。不能讓空白面板承接看不到的提議。
        const messages = [...data.messages];
        const last = messages.at(-1);
        const hasQuestion = last?.role === 'assistant' && last.text?.trim();
        const result = await apply(
          { target, deviceName, itemName, value: hasQuestion ? value : null, handoff: true },
          isCurrent
        );
        if (!isCurrent()) return;
        const { outcome: fact, followUp, failed } = actionReply(result, feedback);
        const row = fact && (await word(fact, data.replyLanguage));
        if (!isCurrent()) return;
        if ((failed || fact) && messages.at(-1)?.role === 'assistant') messages.pop();
        if (row) messages.push(row);
        // 沒有寫成句子的結果不能成為可確認的提議。
        const next = (row ? row.role === 'assistant' : hasQuestion) ? followUp : feedback;
        setImported({ scope, sessionId, store: data.store, messages, followUp: next });
      } catch (error) {
        if (!isCurrent()) return;
        // 拒絕的連結沒有建立新對話，保留目前的訊息、草稿和客服收件位置。
        const row = error.code === 'HANDOFF_INVALID' && (await word({ code: 'expired' }));
        if (!isCurrent()) return;
        reportFailure(
          'assistant.handoff',
          [error.code || error.message, error.detail].filter(Boolean).join(' '),
          row?.text
        );
      }
    };
    document.addEventListener('visibilitychange', redeem);
    const stopStatus = WebSocketManager.onStatusChange(redeem);
    return () => {
      document.removeEventListener('visibilitychange', redeem);
      stopStatus();
    };
  }, [code, scope, prepareUi, lang]);

  const transport = useMemo(
    () => ({
      prepareUi,
      async send(req, startSupport) {
        await send(scope, req);
        startSupport?.();
      },
      subscribe: (callback) => {
        const handler = (message) => scope.current() && callback(message);
        WebSocketManager.subscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
        return () => WebSocketManager.unsubscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
      },
      request: (params) => request(scope, params),
      outcome: (params) => outcome(scope, params),
      support: (params, signal) => request(scope, { ...params, op: 'support' }, signal),
    }),
    [scope, prepareUi]
  );

  return scope ? { transport, initialConversation, ...content } : null;
}
