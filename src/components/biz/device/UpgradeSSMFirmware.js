import PageHeader from '@/components/PageHeader';
import SettingsGroup, { settingsHeaderSx, settingsPageSx } from '@/components/SettingsGroup';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import UpgradeFirmware from './UpgradeFirmware';
import { useContext, useMemo } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';

const UpgradeSSMFirmware = () => {
  const { gStripe, gManageDevice } = useContext(GlobalStateContext);
  const { t } = useTranslation();
  const back = useSettingsBack();
  const [searchParams] = useSettingsSearchParams();
  const ssmUUID = searchParams.get('ssmUUID');
  const hub3UUID = searchParams.get('deviceUUID');

  const device = useMemo(() => {
    const companyDevice = gManageDevice.companyDevices.find((d) => d.deviceUUID === ssmUUID);
    if (companyDevice) return companyDevice;
    const sesameDevices = gManageDevice.deviceStatus?.stateInfo?.sesameDevices ?? [];
    return sesameDevices.find((d) => d.deviceUUID === ssmUUID) || {};
  }, [ssmUUID, gManageDevice.companyDevices, gManageDevice.deviceStatus]);

  return (
    <Box sx={{ minHeight: '100%', bgcolor: settingsPageSx.bgcolor }}>
      {!gStripe.isFromApp && <PageHeader sx={settingsHeaderSx} onBack={back} title={device?.deviceName} />}
      <Box sx={settingsPageSx}>
        <SettingsGroup
          header={t('pages.sesameAccessControlDevice.index.UpgradeHint', { hub: 'Hub3', sesame: device?.deviceName })}
        >
          <UpgradeFirmware device={device} Hub3DeviceUUID={hub3UUID} />
        </SettingsGroup>
      </Box>
    </Box>
  );
};

export default UpgradeSSMFirmware;
