import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { credentialTotal, loadBleSnapshot } from '@/services/bleSnapshot';
import { isAppHome } from '@/services/deviceService';
import { peripheralCapabilities } from '@/services/peripheralSettings';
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
export function useBleSnapshot(deviceUUID) {
  const [snapshot, setSnapshot] = useState(null);
  const allowed = useCloudReadable(deviceUUID);
  useEffect(() => {
    setSnapshot(null);
    if (!deviceUUID || !allowed) return;
    let active = true;
    loadBleSnapshot(deviceUUID)
      .then((data) => {
        if (active) setSnapshot(data || {});
      })
      .catch((error) => logOperationFailure('hooks/useBleSnapshot', failureReason(error)));
    return () => {
      active = false;
    };
  }, [deviceUUID, allowed]);
  return snapshot;
}

// Each kind is a number once loaded, null if the request failed.
export function useCredentialCounts(deviceUUID, model) {
  const [counts, setCounts] = useState({});
  useEffect(() => {
    setCounts({});
    if (!deviceUUID) return;
    let active = true;
    peripheralCapabilities(model).forEach((kind) =>
      credentialTotal(deviceUUID, kind)
        .then((total) => active && setCounts((previous) => ({ ...previous, [kind]: total })))
        .catch((error) => {
          logOperationFailure('hooks/useBleSnapshot.credentialCounts', failureReason(error));
          if (active) setCounts((previous) => ({ ...previous, [kind]: null }));
        })
    );
    return () => {
      active = false;
    };
  }, [deviceUUID, model]);
  return counts;
}

export function useAppOnlyNotice() {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  return () => setSnackbarValue({ open: true, msg: t('lockSettings.useApp'), severity: 'info' });
}
