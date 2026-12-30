import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { isAppHome } from '@/services/deviceService';
import { credentialPrefix, peripheralCapabilities } from '@/services/peripheralSettings';
import { failureReason, logOperationFailure } from '@/services/operationFailure';

// The cloud rejects signed-out users and logs guests, so the APP only asks for signed-in owners and managers.
export function useCloudReadable(deviceUUID) {
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  const keyLevel = gManageDevice?.companyDevices.find(
    (item) => item.deviceUUID?.toUpperCase() === deviceUUID?.toUpperCase()
  )?.keyLevel;
  return !isAppHome || (!gStripe?.customerInfo?.isAnonymous && Number(keyLevel) < 2);
}

// Pass null to skip loading.
// 這裡不發請求：只說現在看的是哪一台（api/useManageDevice 的 watchBleSnapshot），讀取由那邊一處發，讀到的從 bleSnapshots 拿。
// 常駐讀取：App 上傳了新的設定，雲端把整份新的推過來，開著的畫面跟著變。
// 還沒讀到是 null；這台之前讀到過的，重讀期間照舊顯示。
export function useBleSnapshot(deviceUUID) {
  // The APP's offline device list renders before GlobalContextProvider is mounted.
  const { bleSnapshots, watchBleSnapshot } = useContext(GlobalStateContext).gManageDevice ?? {};
  const allowed = useCloudReadable(deviceUUID);
  const id = deviceUUID && allowed ? deviceUUID.toUpperCase() : null;
  useEffect(() => {
    if (id) watchBleSnapshot(id);
  }, [id, watchBleSnapshot]);
  return (id && bleSnapshots[id]) || null;
}

// Each kind is a number once loaded, null if the request failed.
// 常駐讀取（api/useManageAuthData 的 getCredentialCounts）：這個機種有的各種憑證一筆請求問完；
// 憑證在別處登記或刪除後，雲端把新的數量推過來。
export function useCredentialCounts(deviceUUID, model) {
  const { getCredentialCounts } = useContext(GlobalStateContext).gManageAuthData;
  const [counts, setCounts] = useState({});
  useEffect(() => {
    setCounts({});
    const kinds = peripheralCapabilities(model);
    if (!deviceUUID || !kinds.length) return;
    let active = true;
    const release = getCredentialCounts(deviceUUID, kinds, (reply) => {
      if (!active) return;
      if (!reply.success) logOperationFailure('hooks/useBleSnapshot.credentialCounts', failureReason(reply));
      setCounts(
        Object.fromEntries(
          kinds.map((kind) => [kind, reply.success ? reply.data.counts[credentialPrefix(kind)] : null])
        )
      );
    });
    return () => {
      active = false;
      release();
    };
  }, [deviceUUID, model, getCredentialCounts]);
  return counts;
}

export function useAppOnlyNotice() {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  return () => setSnackbarValue({ open: true, msg: t('lockSettings.useApp'), severity: 'info' });
}
