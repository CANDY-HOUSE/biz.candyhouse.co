import { pendingAssistantLink, subscribeAssistantLink } from '@/services/assistantHandoff';
import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AiAssistant from '@/components/ai-assistant';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import useBizAiAssistant from '@hooks/useBizAiAssistant';
import { PATHS } from '@/routes/manifest';
import { isGuestAppSession } from '@/services/appSession';
import { isAppHome } from '@/services/deviceService';

/**
 * 全局 AI 对话框（@/components/ai-assistant）。在 App.js 里挂在路由之外，切换页面、切换空间时都不卸载，对话不丢。
 *
 * - 连接账号与登录资料一致才挂载。由账号区分整个面板，换人时连同草稿、只读历史和等待中的回复一起卸载。
 * - 服务端拒绝匿名，访客与匿名会话不显示。isAnonymous 只有个人空间的登录信息里有，公司空间没有这个字段，
 *   所以只排除明确为 true 的。
 * - 登录页、切换空间的加载过程中只是隐藏，对话保留。
 * - 按钮可以拖动（见 AiAssistant）：挡到页面上的东西时由用户自己挪开，所以这里不再按页面隐藏或让位。
 */
export default function BizAiAssistant() {
  const { gStripe, gManageDevice } = useContext(GlobalStateContext);
  const { pathname } = useLocation();
  const account = gStripe.customerInfo?.subUUID;
  const guest = isGuestAppSession() || gStripe.customerInfo?.isAnonymous === true;
  const eligible = gStripe.customerInfo?.companyID && !guest;
  const hidden = pathname === PATHS.login || (!isAppHome && gStripe.isPending);
  const code = useSyncExternalStore(subscribeAssistantLink, pendingAssistantLink);
  const navigate = useNavigate();
  const prompted = useRef();
  useEffect(() => {
    if (!code || !guest || !isAppHome || gStripe.isPending || prompted.current === code) return;
    prompted.current = code;
    if (pathname !== PATHS.login) navigate(PATHS.login);
  }, [code, guest, gStripe.isPending, pathname, navigate]);
  const ready = eligible && !hidden && !gStripe.isPending && gManageDevice.devicesLoaded;
  const aiAssistant = useBizAiAssistant(account, ready ? code : null);
  if (!eligible || !aiAssistant) return null;

  // Clear of the APP tab bar (and, by the same distance, of the top bars).
  return (
    <AiAssistant
      key={aiAssistant.initialConversation?.sessionId || account}
      {...aiAssistant}
      hidden={hidden}
      fabInset="calc(96px + env(safe-area-inset-bottom))"
    />
  );
}
