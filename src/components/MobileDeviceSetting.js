import useAssistantControl from '@/hooks/useAssistantControl';
import React, { useContext, useEffect, useState } from 'react';
import { Box, List, ListItem, ListItemText, ListItemIcon, Typography, SvgIcon, Divider } from '@mui/material';
import DeviceUserList from './DeviceUserList';
import { useSearchParams } from 'react-router-dom';
import { QrCode } from '@mui/icons-material';
import { SvgArrow } from '@/assets/svg/svgLock';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { PATHS } from '@/routes/manifest';
import SettingsGroup from './SettingsGroup';

const MobileDeviceSetting = () => {
  const { gStripe, gManageDevice } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const deviceUUID = searchParams.get('deviceUUID');
  const keyLevel = searchParams.get('keyLevel');
  const [deviceName, setDeviceName] = useState('');
  const { t } = useTranslation();
  const navigate = useSettingsNavigate();

  const shareRow = useAssistantControl('deviceShare');
  const handleOpenPage = (pathname) => {
    const url = new URL(window.location.href);
    url.searchParams.set('deviceName', deviceName);
    navigate({
      pathname,
      search: url.searchParams.toString(),
    });
  };

  useEffect(() => {
    if (!deviceUUID) return;
    const device =
      gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === deviceUUID.toUpperCase()) ||
      (gManageDevice.deviceStatus?.deviceUUID?.toUpperCase() === deviceUUID.toUpperCase()
        ? gManageDevice.deviceStatus
        : null);
    if (device?.deviceName) {
      setDeviceName(device.deviceName);
    } else {
      setDeviceName(searchParams.get('deviceName') || '');
      gManageDevice.getDeviceStatus(deviceUUID);
    }
  }, [deviceUUID, gManageDevice.deviceStatus, gManageDevice.companyDevices]);

  return (
    <Box sx={{ width: '100%' }}>
      {!gStripe.customerInfo.isAnonymous && parseInt(keyLevel) < 2 && (
        <SettingsGroup>
          <DeviceUserList deviceUUID={deviceUUID} />
        </SettingsGroup>
      )}
      <SettingsGroup>
        <List disablePadding>
          <ListItem onClick={() => handleOpenPage(PATHS.deviceSetting.rename)}>
            <ListItemText primary={t('deviceMember.editName')} />
            <Typography sx={{ color: 'title.other' }}>{deviceName}</Typography>
            <ListItemIcon sx={{ minWidth: 'auto' }}>
              <SvgIcon component={SvgArrow} />
            </ListItemIcon>
          </ListItem>
          {parseInt(keyLevel) < 2 && (
            <>
              <Divider variant="middle" sx={{ opacity: 0.4 }} />
              <ListItem ref={shareRow} onClick={() => handleOpenPage(PATHS.deviceSetting.share)}>
                <ListItemText primary={t('deviceMember.shareManagement')} />
                <ListItemIcon sx={{ minWidth: 'auto' }}>
                  <QrCode />
                  <SvgIcon component={SvgArrow} />
                </ListItemIcon>
              </ListItem>
            </>
          )}
          <>
            <Divider variant="middle" sx={{ opacity: 0.4 }} />
            <ListItem>
              <ListItemText primary={t('deviceMember.permission')} />
              <Typography sx={{ color: 'title.other' }}>
                {parseInt(keyLevel) === 0
                  ? t('deviceMember.role.owner')
                  : parseInt(keyLevel) === 1
                    ? t('deviceMember.role.manager')
                    : t('deviceMember.role.guest')}
              </Typography>
            </ListItem>
          </>
        </List>
      </SettingsGroup>
    </Box>
  );
};

export default MobileDeviceSetting;
