import { useMemo } from 'react';
import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage } from '@hooks/useWebSocket.ts';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { biz3utils } from '@/utils/biz3utils';
import useAccountScope from './useAccountScope';
import useAiAssistantContent from './useAiAssistantContent';

/* 对话记录只是读一次库，等不了太久；超时只算这次没取到，可以重试 */
const REQUEST_TIMEOUT_MS = 15000;

const requestError = (code, detail) => Object.assign(new Error(code), { code, detail });

const send = (scope, message) => {
  if (!scope.current()) throw requestError('UNAUTHORIZED');
  return sendMessage({ action: ACTION_TYPES.BIZ3_AI_CHAT, ...message }, false);
};

// 歷史與真人訊息共用唯讀請求，依 requestId 配對，逾時就取消訂閱。
const request = (scope, params, signal) =>
  new Promise((resolve, reject) => {
    const requestId = params.requestId ?? biz3utils.generateUUID();
    let timer = null;
    const done = () => {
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
      else if (message.op === 'error') reject(requestError(message.data?.code || 'INTERNAL_ERROR'));
      else resolve(message.data);
    }
    WebSocketManager.subscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      done();
      reject(requestError('TIMEOUT'));
    }, REQUEST_TIMEOUT_MS);
    Promise.resolve()
      .then(() => !signal?.aborted && send(scope, { ...params, requestId }))
      .catch((error) => {
        done();
        reject(requestError('SEND_FAILED', error?.message));
      });
  });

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
export default function useBizAiAssistant(account) {
  const content = useAiAssistantContent();
  const scope = useAccountScope(account);

  const transport = useMemo(
    () => ({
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
      support: (params, signal) => request(scope, { ...params, op: 'support' }, signal),
    }),
    [scope]
  );

  return scope ? { transport, ...content } : null;
}
