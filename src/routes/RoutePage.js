import { useLocation } from 'react-router-dom';
import { entryValues } from './manifest';

// 同一路徑切換對象時，一起換掉舊資料、表單和未完成的回呼。切換頁籤或定位欄位則保留畫面。
export default function RoutePage({ route: { component: Page, entry }, account }) {
  const location = useLocation();
  if (!entry) return <Page />;
  const ids = entryValues(entry, location);
  return <Page key={JSON.stringify([account?.subUUID, account?.companyID, ...ids])} />;
}
