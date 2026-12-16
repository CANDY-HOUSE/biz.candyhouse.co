import { useLocation } from 'react-router-dom';
import { isAppHome } from '@/services/deviceService';
import { PATHS } from '@/routes/manifest';
import { useSettingsNavigate } from '@/components/settingsSubPage';

// 網頁版透過 Hub 管理卡片與密碼，App 則在同一個藍牙管理頁切換憑證種類。
export function credentialPath(kind) {
  if (!isAppHome && kind === 'card') return PATHS.accessControl.cards;
  if (!isAppHome && kind === 'passcode') return PATHS.accessControl.passwords;
  return PATHS.deviceSetting.credentials;
}

export function credentialPage({ kind, deviceUUID, deviceName, deviceModel }, currentSearch) {
  const pathname = credentialPath(kind);
  if (pathname !== PATHS.deviceSetting.credentials) {
    return { pathname, search: '', state: { title: deviceName || '', uuid: deviceUUID } };
  }
  const search = new URLSearchParams(currentSearch);
  search.set('deviceUUID', deviceUUID);
  search.set('kind', kind);
  search.set('deviceModel', deviceModel);
  return { pathname, search: search.toString() };
}

export function useOpenCredential() {
  const navigate = useSettingsNavigate();
  const location = useLocation();
  return (details) => {
    const { state, ...page } = credentialPage(details, location.search);
    navigate(page, { state });
  };
}
