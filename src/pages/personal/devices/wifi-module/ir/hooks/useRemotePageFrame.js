import { useSettingsBack } from '@/components/settingsSubPage';
import { isAppHome } from '@/services/deviceService';
import { appEvent } from '@/services/appNavigation';

/* 紅外線各頁共用的內容留白：和設定頁的分組卡片一致 */
export const remoteContentSx = { px: '16px' };
export const remoteScrollSx = { overflowX: 'hidden', overscrollBehaviorX: 'none', touchAction: 'pan-y' };

/**
 * 紅外線各頁標題列的返回。
 * @param {function} [beforeBack] 離開頁面前先執行（例如清掉搜尋快取）
 */
export const useRemoteBack = (beforeBack) => {
  const back = useSettingsBack();
  return () => {
    beforeBack?.();
    if (isAppHome) appEvent('app-back');
    else back();
  };
};
