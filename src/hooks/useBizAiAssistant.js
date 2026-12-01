import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTION_TYPES } from '@constants/messageConstants';
import { sendMessage } from '@hooks/useWebSocket.ts';
import WebSocketManager from '@/websocket/WebSocketManager.ts';

/* 每种能力范围（scope，由服务端定义）的引导语与输入框示例；加 scope 时在这里和 i18n 里各加一项 */
const SCOPE_TEXT_KEYS = {
  schedule: {
    intro: 'aiAssistant.schedule.intro',
    examples: 'aiAssistant.schedule.examples',
    placeholder: 'aiAssistant.schedule.placeholder',
  },
};

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

/**
 * AI 指令对话框（@/components/ai-assistant）在 Biz3 里的接入：经 WebSocket 路由 biz3AiChat 收发，
 * 附带浏览器时区（定时任务按它换算时间）与界面语言（回复语言判不出时用它），文案取自 i18n。
 *
 * 身份由服务端从 WebSocket 登录连接取得，这里不传 userId。
 * 不排队：未连接时直接报发送失败，免得重连后才执行一条用户已经以为失败了的指令。
 *
 * @param {string} scope
 * @returns {{ transport: object, scope: string, labels: object }}  直接展开给 <AiAssistant />
 */
export default function useBizAiAssistant(scope) {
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
    }),
    []
  );

  const scopeKeys = SCOPE_TEXT_KEYS[scope];
  const labels = {
    open: t('aiAssistant.open'),
    title: t('aiAssistant.title'),
    newChat: t('aiAssistant.newChat'),
    close: t('aiAssistant.close'),
    send: t('aiAssistant.send'),
    thinking: t('aiAssistant.thinking'),
    intro: scopeKeys ? t(scopeKeys.intro) : '',
    /* 一行一句的示例，点了填进输入框 */
    examples: scopeKeys ? t(scopeKeys.examples).split('\n') : [],
    placeholder: scopeKeys ? t(scopeKeys.placeholder) : '',
    errors: {
      TIMEOUT: t('aiAssistant.errors.TIMEOUT'),
      SEND_FAILED: t('aiAssistant.errors.SEND_FAILED'),
      TEXT_TOO_LONG: t('aiAssistant.errors.TEXT_TOO_LONG'),
      UNAUTHORIZED: t('aiAssistant.errors.UNAUTHORIZED'),
      INVALID_REQUEST: t('aiAssistant.errors.INVALID_REQUEST'),
      INTERNAL_ERROR: t('aiAssistant.errors.INTERNAL_ERROR'),
    },
  };

  return { transport, scope, labels };
}
