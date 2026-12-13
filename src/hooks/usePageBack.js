import { useNavigate } from 'react-router-dom';
import { isAppHome } from '@/services/deviceService';
import { appEvent } from '@/services/appNavigation';

// 頁面的返回：APP 內交給 AppHomeRuntime（先關最上層，再退一頁或回目前分頁），瀏覽器退一頁
export function usePageBack() {
  const navigate = useNavigate();
  return isAppHome ? () => appEvent('app-back') : () => navigate(-1);
}
