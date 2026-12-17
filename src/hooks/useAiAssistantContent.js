import { useTranslation } from 'react-i18next';
import { URLs } from '@/constants/URLs';

/* 同一个助手在别处的入口：LINE、X 官方账号的私信 */
const links = [
  { platform: 'LINE', href: URLs.line },
  { platform: 'X', href: URLs.x },
];

export default function useAiAssistantContent() {
  const { t, i18n } = useTranslation();
  // 两个入口都可能在工具执行完毕后才报错。保留原错误码，统一提示先确认结果。
  const resultUnknown = t('aiAssistant.errors.CHAT_CONFLICT');
  const labels = {
    lang: i18n.language,
    continueBiz: (lng) => t('aiAssistant.action.continueBiz', { lng }),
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
    empty: t('bizui.table.empty'),
    readOnly: t('aiAssistant.history.readOnly'),
    platforms: {
      BIZ: t('aiAssistant.history.platforms.BIZ'),
      SHOPIFY: t('aiAssistant.history.platforms.SHOPIFY'),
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
      return date.toLocaleDateString(i18n.language, {
        ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      });
    },
    formatTime: (iso) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return '';
      return date.toLocaleString(i18n.language, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    },
    errors: {
      TIMEOUT: t('aiAssistant.errors.TIMEOUT'),
      SEND_FAILED: t('aiAssistant.errors.SEND_FAILED'),
      NETWORK_ERROR: t('appHome.networkError'),
      HANDOFF_INVALID: t('aiAssistant.errors.HANDOFF_INVALID'),
      CHAT_SESSION_CHANGED: t('aiAssistant.errors.CHAT_SESSION_CHANGED'),
      TEXT_TOO_LONG: t('aiAssistant.errors.TEXT_TOO_LONG'),
      UNAUTHORIZED: t('aiAssistant.errors.UNAUTHORIZED'),
      INVALID_REQUEST: t('aiAssistant.errors.INVALID_REQUEST'),
      CHAT_BUSY: t('aiAssistant.errors.CHAT_BUSY'),
      CHAT_UNAVAILABLE: resultUnknown,
      INTERNAL_ERROR: resultUnknown,
    },
  };

  return { labels, links };
}
