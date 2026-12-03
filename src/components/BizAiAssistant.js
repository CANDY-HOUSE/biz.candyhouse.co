import { useContext, useEffect, useState } from 'react';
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
 * - 页面滚到底时让开：按钮浮在内容之上，停在底部会一直挡住最后几行右侧的控件。
 */
const useScrolledToEnd = (pathname) => {
  const [atEnd, setAtEnd] = useState(false);
  useEffect(() => {
    setAtEnd(false);
    const onScroll = ({ target }) => {
      const box = target === document ? document.scrollingElement : target;
      if (box.closest('.MuiModal-root') || box.clientHeight < window.innerHeight / 2) return;
      if (box.scrollHeight - box.clientHeight < 1) return;
      setAtEnd(box.scrollTop + box.clientHeight >= box.scrollHeight - 8);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [pathname]);
  return atEnd;
};

export default function BizAiAssistant() {
  const { gStripe } = useContext(GlobalStateContext);
  const { pathname } = useLocation();
  const aiAssistant = useBizAiAssistant();
  const atEnd = useScrolledToEnd(pathname);

  if (!gStripe.customerInfo?.companyID || isGuestAppSession() || gStripe.customerInfo.isAnonymous === true) return null;

  const hidden = pathname === PATHS.login || (!isAppHome && gStripe.isPending) || !!routeOf(pathname)?.noAiAssistant;
  const bottom = isAppHome && appTabPaths.includes(pathname) ? `${appTabBarHeight + 16}px` : '88px';

  return (
    <AiAssistant
      {...aiAssistant}
      hidden={hidden}
      fabSx={{
        bottom: `calc(${bottom} + env(safe-area-inset-bottom))`,
        transition: 'opacity 0.2s ease, background-color 0.25s ease, box-shadow 0.25s ease',
        ...(atEnd && { opacity: 0, pointerEvents: 'none' }),
      }}
    />
  );
}
