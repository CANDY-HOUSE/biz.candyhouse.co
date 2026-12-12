import { useContext, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CheckRow } from '@/components/biz/CheckTable';
import { Sheet, SheetText, sheetCardSx } from '@/components/Sheet';
import { useFace3Context } from '@/components/vision/face3Context';
import { useOperationFailed } from '@/hooks/useFailureToast';

/* 把一個形象設到自己的門鈴上：走 Face3_qr 的 welcomeVidSet（同設備設置頁），順帶把動畫打開 */
export default function ApplyToDoorbellDialog({ welcomeVid, onClose }) {
  const { t } = useTranslation();
  const { gFace3, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { devices } = useFace3Context();
  const [deviceUUID, setDeviceUUID] = useState(devices[0]?.deviceUUID || '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const res = await gFace3.setFace3WelcomeVid(deviceUUID, { welcomeVid, welcomeVidOff: false });
    setSaving(false);
    if (!res?.success) {
      operationFailed(
        'components/market/ApplyToDoorbellDialog.save',
        res,
        t(res?.message === 'no_permission' ? 'face3.unlockClip.noPermission' : 'face3.unlockClip.saveFailed')
      );
      return;
    }
    setSnackbarValue({ open: true, msg: t('face3.unlockClip.saved') });
    onClose();
  };

  return (
    <Sheet
      open
      title={t('market.apply.title')}
      busy={saving}
      canConfirm={!!deviceUUID}
      onClose={onClose}
      onConfirm={devices.length ? save : undefined}
    >
      {devices.length === 0 && <SheetText>{t('market.apply.empty')}</SheetText>}
      {devices.length > 0 && (
        <Box role="radiogroup" sx={sheetCardSx}>
          {devices.map((device) => (
            <CheckRow
              key={device.deviceUUID}
              single
              on={device.deviceUUID === deviceUUID}
              onClick={() => setDeviceUUID(device.deviceUUID)}
              title={device.deviceName || device.deviceUUID}
            />
          ))}
        </Box>
      )}
    </Sheet>
  );
}
