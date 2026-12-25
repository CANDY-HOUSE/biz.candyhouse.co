import { gUtils } from '@/utils/gUtils';
import { isAppHome } from '@/services/deviceService';
import { pageNames } from './manifest';

// 路由註冊和助理導覽共用同一份空間權限。
export function routeAllowed(route, customerInfo) {
  if (route.access === 'fixed') return true;
  if (route.access === 'app') return isAppHome;
  if (route.browserOnly && isAppHome) return false;
  if (!customerInfo?.access?.length) return false;
  if (route.staffOnly && !customerInfo.isCS) return false;
  if (route.access === 'always' || (route.appForced && isAppHome)) return true;
  if (route.companyOnly && customerInfo.isSesameApp) return false;
  return gUtils.isContainPage(customerInfo.access, pageNames[route.access], customerInfo.isSesameApp);
}
