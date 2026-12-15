import { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CheckRow } from '@/components/biz/CheckTable';
import { Sheet, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { appEvent } from '@/services/appNavigation';
import { useManagedHub3s, workLang } from './irLibrary';

const REFUSALS = { no_permission: 'market.ir.install.noPermission', not_owned: 'market.ir.install.notOwned' };

/* 把一件红外作品装到自己管理的一台 Hub 3 上：云端在那台 Hub 下新建一台自学习遥控器，这里把它补进本地的遥控器列表 */
export default function IrInstallDialog({ workId, installIrWork, onClose }) {
  const { t, i18n } = useTranslation();
  const { gManageDevice, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const hubs = useManagedHub3s();
  const [deviceUUID, setDeviceUUID] = useState(hubs[0]?.deviceUUID || '');
  const [saving, setSaving] = useState(false);

  const install = async () => {
    setSaving(true);
    const res = await installIrWork(workId, deviceUUID, workLang(i18n.language));
    setSaving(false);
    if (!res?.success) {
      operationFailed(
        'components/market/IrInstallDialog.install',
        res,
        t(REFUSALS[res?.message] || 'market.ir.install.failed')
      );
      return;
    }
    const hub = hubs.find((device) => device.deviceUUID === deviceUUID);
    gManageDevice.updateDeviceState({
      deviceUUID,
      stateInfo: { remoteList: [res.data.remote, ...(hub.stateInfo?.remoteList || [])] },
    });
    appEvent('app-refresh');
    setSnackbarValue({ open: true, msg: t('market.ir.install.done', { hub: hub.deviceName }) });
    onClose();
  };

  return (
    <Sheet
      open
      title={t('market.ir.install.title')}
      confirmLabel={t('bizui.common.add')}
      busy={saving}
      canConfirm={!!deviceUUID}
      onClose={onClose}
      onConfirm={hubs.length ? install : undefined}
    >
      {hubs.length === 0 && <SheetText>{t('market.ir.install.empty')}</SheetText>}
      {hubs.length > 0 && (
        <>
          <Box role="radiogroup" sx={sheetCardSx}>
            {hubs.map((device) => (
              <CheckRow
                key={device.deviceUUID}
                single
                on={device.deviceUUID === deviceUUID}
                onClick={() => setDeviceUUID(device.deviceUUID)}
                title={device.deviceName || device.deviceUUID}
              />
            ))}
          </Box>
          <SheetNote>{t('market.ir.install.note')}</SheetNote>
        </>
      )}
    </Sheet>
  );
}
