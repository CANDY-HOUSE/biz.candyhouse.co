import PageHeader from '@/components/PageHeader';
import React, { useCallback, useContext, useEffect, useMemo } from 'react';
import { Box, Divider, ListItem, ListItemText, SvgIcon } from '@mui/material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gConfig } from '@constants/gConfig';
import { PATHS } from '@/routes/manifest';
import { isAppHome } from '@/services/deviceService';
import { deviceDetailFor } from '@/services/deviceDetail';
import SettingsGroup, { settingsPageSx } from '@/components/SettingsGroup';
import Hub3ProNetworkSwitch from '@/components/Hub3ProNetworkSwitch';
import { SvgArrow } from '@/assets/svg/svgLock';

// Hub3 Pro「网络与维护」：网络掉线、接入方式，以及设备诊断、远程维护的入口
const Hub3ProOps = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { gManageDevice, gIot } = useContext(GlobalStateContext);
  const did = searchParams.get('deviceUUID') || '';
  const isFromApp = searchParams.get('fromType') === 'app';

  const currentDevice = useMemo(
    () => deviceDetailFor(did, gManageDevice.deviceStatus, gManageDevice.companyDevices),
    [did, gManageDevice.deviceStatus, gManageDevice.companyDevices]
  );

  useEffect(() => {
    if (did) gManageDevice.getDeviceStatus(did);
  }, [did, gManageDevice.getDeviceStatus]);

  const connectivity = useMemo(
    () => ({
      wifi: currentDevice.stateInfo?.wifiConnected ?? false,
      lte: currentDevice.stateInfo?.lteConnected ?? false,
      ethernet: currentDevice.stateInfo?.ethernetConnected ?? false,
    }),
    [currentDevice]
  );

  // 接入方式：下发后设备经 shadow 上报 net_switch_info.mode，页面据此确认
  const handleSetAccessMode = useCallback(
    (mode) => {
      gIot.sendCommandToHub3WithConnectionId({
        device_id: did,
        cmd: gConfig.cmdCode.HUB3_ITEM_CODE_ACCESS_MODE,
        secretKey: currentDevice.secretKey,
        iotPayload: { mode: gConfig.hub3AccessMode[mode] },
      });
    },
    [currentDevice, did, gIot]
  );

  const openSubPage = (pathname) => navigate({ pathname, search: searchParams.toString() });

  const entry = (pathname, title) => (
    <ListItem onClick={() => openSubPage(pathname)} sx={{ cursor: 'pointer' }}>
      <ListItemText primary={title} />
      <SvgIcon component={SvgArrow} />
    </ListItem>
  );

  return (
    <Box sx={{ width: '100%', minHeight: '100vh', ...settingsPageSx, pt: 0 }}>
      {(isAppHome || !isFromApp) && <PageHeader onBack={() => navigate(-1)} title={t('hub3ProOps.title')} />}
      <Box sx={{ pt: 1 }}>
        <SettingsGroup header={t('hub3ProOps.network')}>
          <Hub3ProNetworkSwitch
            info={currentDevice.stateInfo?.netSwitchInfo}
            connectivity={connectivity}
            onSetAccessMode={handleSetAccessMode}
          />
        </SettingsGroup>
        <SettingsGroup header={t('hub3ProOps.maintenance')}>
          {entry(PATHS.deviceSetting.hub3ProDiag, t('hub3ProDiag.title'))}
          <Divider variant="middle" sx={{ opacity: 0.4 }} />
          {entry(PATHS.deviceSetting.hub3ProMaint, t('hub3ProMaint.title'))}
        </SettingsGroup>
      </Box>
    </Box>
  );
};

export default Hub3ProOps;
