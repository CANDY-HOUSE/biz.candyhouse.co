import { useContext } from 'react';
import { useLocation } from 'react-router-dom';
import AiAssistant from '@/components/ai-assistant';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import useBizAiAssistant from '@hooks/useBizAiAssistant';
import { PATHS, routeOf } from '@/routes/manifest';
import { appTabBarHeight, appTabPaths } from '@/services/appNavigation';
import { isGuestAppSession } from '@/services/appSession';
import { isAppHome } from '@/services/deviceService';

/**
 * 全局 AI 对话框（@/components/ai-assistant）。在 App.js 里挂在路由之外，切换页面、切换空间时都不卸载，对话不丢。
 *
 * - 有登录信息（companyID）才挂载；退出登录时登录信息被清空，组件随之卸载，对话不会带给下一个登录的人。
 * - 服务端拒绝匿名，访客与匿名会话不显示。isAnonymous 只有个人空间的登录信息里有，公司空间没有这个字段，
 *   所以只排除明确为 true 的。
 * - 登录页、切换空间的加载过程中、路由清单里标了 noAiAssistant 的页面（铺满整页、下方有自己控件）只是隐藏，对话保留。
 * - 叠在「+」按钮（右下角 16px、56px 高）的位置之上；APP Tab 页没有「+」，放在 Tab 栏之上。
 */
export default function BizAiAssistant() {
  const { gStripe } = useContext(GlobalStateContext);
  const { pathname } = useLocation();
  const aiAssistant = useBizAiAssistant();

  if (!gStripe.customerInfo?.companyID || isGuestAppSession() || gStripe.customerInfo.isAnonymous === true) return null;

  const hidden = pathname === PATHS.login || (!isAppHome && gStripe.isPending) || !!routeOf(pathname)?.noAiAssistant;
  const bottom = isAppHome && appTabPaths.includes(pathname) ? `${appTabBarHeight + 16}px` : '88px';

  return (
    <AiAssistant {...aiAssistant} hidden={hidden} fabSx={{ bottom: `calc(${bottom} + env(safe-area-inset-bottom))` }} />
  );
}
