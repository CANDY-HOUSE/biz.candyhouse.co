import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage } from '@hooks/useWebSocket.ts';
import WebSocketManager from '@/websocket/WebSocketManager.ts';
import { biz3utils } from '@/utils/biz3utils';
import { URLs } from '@/constants/URLs';

/* 同一个助手在别处的入口：LINE、X 官方账号的私信 */
const links = [
  { platform: 'LINE', href: URLs.line },
  { platform: 'X', href: URLs.x },
];

/* 对话记录只是读一次库，等不了太久；超时只算这次没取到，可以重试 */
const REQUEST_TIMEOUT_MS = 15000;

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

const requestError = (code) => Object.assign(new Error(code), { code });

/* 对话记录的一次请求：按 requestId 等对应的回推（op 为 channels / history / error），超时或发不出去就 reject。
   参数原样发给服务端（history 的 key / all / cursor） */
const request = ({ op, ...params }) =>
  new Promise((resolve, reject) => {
    const requestId = biz3utils.generateUUID();
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      WebSocketManager.unsubscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
    };
    function handler(message) {
      if (message?.requestId !== requestId) return;
      done();
      if (message.op === 'error') reject(requestError(message.data?.code || 'INTERNAL_ERROR'));
      else resolve(message.data);
    }
    WebSocketManager.subscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
    timer = setTimeout(() => {
      done();
      reject(requestError('TIMEOUT'));
    }, REQUEST_TIMEOUT_MS);
    Promise.resolve()
      .then(() => sendMessage({ action: ACTION_TYPES.BIZ3_AI_CHAT, op, requestId, ...params }, false))
      .catch(() => {
        done();
        reject(requestError('SEND_FAILED'));
      });
  });

/**
 * AI 指令对话框（@/components/ai-assistant）在 Biz3 里的接入：经 WebSocket 路由 biz3AiChat 收发，
 * 附带浏览器时区（定时任务按它换算时间）与界面语言（回复语言判不出时用它），文案取自 i18n。
 * 对话记录（Biz 网页自己的与绑定的 LINE / X）也走同一路由，按 op 区分。
 *
 * 身份由服务端从 WebSocket 登录连接取得，这里不传 userId。
 * 不排队：未连接时直接报发送失败，免得重连后才执行一条用户已经以为失败了的指令。
 *
 * @returns {{ transport: object, labels: object, links: object[] }}  直接展开给 <AiAssistant />
 */
export default function useBizAiAssistant() {
  const { t, i18n } = useTranslation();
  const langRef = useRef(i18n.language);
  langRef.current = i18n.language;

  const transport = useMemo(
    () => ({
      send: (req) =>
        sendMessage(
          { action: ACTION_TYPES.BIZ3_AI_CHAT, ...req, timezone: browserTimeZone(), lang: langRef.current },
          false
        ),
      subscribe: (callback) => {
        const handler = (message) => callback(message);
        WebSocketManager.subscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
        return () => WebSocketManager.unsubscribe(ACTION_TYPES.BIZ3_AI_CHAT, handler);
      },
      request,
    }),
    []
  );

  const labels = {
    open: t('aiAssistant.open'),
    title: t('aiAssistant.title'),
    newChat: t('aiAssistant.newChat'),
    close: t('aiAssistant.close'),
    send: t('aiAssistant.send'),
    thinking: t('aiAssistant.thinking'),
    intro: t('aiAssistant.intro'),
    alsoOn: t('aiAssistant.alsoOn'),
    /* 一行一句的示例，点了填进输入框 */
    examples: t('aiAssistant.examples').split('\n'),
    placeholder: t('aiAssistant.placeholder'),
    history: t('aiAssistant.history.title'),
    back: t('aiAssistant.history.back'),
    loading: t('aiAssistant.history.loading'),
    loadFailed: t('aiAssistant.history.loadFailed'),
    retry: t('bizui.common.retry'),
    channelsEmpty: t('aiAssistant.history.channelsEmpty'),
    historyEmpty: t('aiAssistant.history.historyEmpty'),
    readOnly: t('aiAssistant.history.readOnly'),
    platforms: {
      BIZ: t('aiAssistant.history.platforms.BIZ'),
      LINE: 'LINE',
      X: 'X',
    },
    media: {
      image: t('aiAssistant.history.media.image'),
      video: t('aiAssistant.history.media.video'),
      play: t('aiAssistant.history.media.play'),
      download: t('aiAssistant.history.media.download'),
    },
    all: t('aiAssistant.history.all'),
    earlier: t('aiAssistant.history.earlier'),
    messageCount: (count) => t('aiAssistant.history.messageCount', { count }),
    /* 对话记录里的日期分隔：今年的不写年份 */
    formatDate: (iso) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleDateString(langRef.current, {
        ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      });
    },
    formatTime: (iso) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleString(langRef.current, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    },
    errors: {
      TIMEOUT: t('aiAssistant.errors.TIMEOUT'),
      SEND_FAILED: t('aiAssistant.errors.SEND_FAILED'),
      TEXT_TOO_LONG: t('aiAssistant.errors.TEXT_TOO_LONG'),
      UNAUTHORIZED: t('aiAssistant.errors.UNAUTHORIZED'),
      INVALID_REQUEST: t('aiAssistant.errors.INVALID_REQUEST'),
      INTERNAL_ERROR: t('aiAssistant.errors.INTERNAL_ERROR'),
    },
  };

  return { transport, labels, links };
}
