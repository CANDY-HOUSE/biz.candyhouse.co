import { useContext } from 'react';
import { SettingsSubPageContext, useSettingsBack } from '@/components/settingsSubPage';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';

/**
 * 红外各页（品类列表、遥控器列表、遥控页、自动匹配页、自学习页）的页面外框：返回键和整页定位。
 *
 * @param {function} [beforeBack] 点返回键时、离开页面前先执行（如清掉搜索缓存）
 */
export const useRemotePageFrame = (beforeBack) => {
  const back = useSettingsBack();
  // opened inside the PC detail panel's column: fill the column, not the window
  const embedded = !!useContext(SettingsSubPageContext)?.page;
  const { gMediaType } = useContext(GlobalStateContext);
  const showBack = isAppHome || !gMediaType.isMobile;
  const goBack = () => {
    beforeBack?.();
    if (isAppHome) window.dispatchEvent(new CustomEvent('app-back'));
    else back();
  };
  const frameSx = isAppHome
    ? { position: 'fixed', inset: 0, height: 'auto', overflow: 'hidden', overscrollBehavior: 'none', p: 0 }
    : { overflowX: 'hidden', p: 0, ...(embedded && { height: '100%', boxShadow: 'none' }) };
  /* 列表页左右留白：与设置页的分组卡片一致 */
  const contentSx = { px: '16px' };
  const scrollSx = { overflowX: 'hidden', overscrollBehaviorX: 'none', touchAction: 'pan-y' };
  return { showBack, goBack, frameSx, scrollSx, contentSx };
};
