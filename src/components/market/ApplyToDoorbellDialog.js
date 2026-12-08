import { useContext, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet, SheetText, sheetCardSx } from '@/components/Sheet';
import { useFace3Context } from '@/components/vision/face3Context';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';

/* 把一段欢迎动画设到自己的门铃上：走 Face3_qr 的 welcomeVidSet（同设备设置页），顺带把动画打开 */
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
        <Box sx={sheetCardSx}>
          {devices.map((device) => (
            <ButtonBase
              key={device.deviceUUID}
              aria-pressed={device.deviceUUID === deviceUUID}
              onClick={() => setDeviceUUID(device.deviceUUID)}
              sx={{
                width: '100%',
                minHeight: 52,
                px: '16px',
                justifyContent: 'space-between',
                gap: 1,
                '&:active': { bgcolor: ios.pressed },
              }}
            >
              <Typography noWrap sx={{ fontSize: 17, color: ios.label }}>
                {device.deviceName || device.deviceUUID}
              </Typography>
              {device.deviceUUID === deviceUUID && <CheckRoundedIcon sx={{ fontSize: 22, color: 'primary.main' }} />}
            </ButtonBase>
          ))}
        </Box>
      )}
    </Sheet>
  );
}
