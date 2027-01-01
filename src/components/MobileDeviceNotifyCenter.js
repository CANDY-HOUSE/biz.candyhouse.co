import { useSearchParams } from 'react-router-dom';
import useAssistantControl from '@/hooks/useAssistantControl';
import { cloudCallback } from '@/services/cloudCallback';
import { requestNative } from '@/services/appBridge';
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Box, Divider, List, ListItem, ListItemText, Switch, Typography } from '@mui/material';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useTranslation } from 'react-i18next';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { DeferredLoading, FailureRetry } from './deferredComponent';
import { ios } from '@/theme/appHomeStyle';
import SettingsGroup, { settingsPageSx } from './SettingsGroup';

const MobileDeviceNotifyCenter = () => {
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  const [params] = useSearchParams();
  const did = params.get('deviceUUID');
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const [pushToken, setPushToken] = useState(null);
  useEffect(() => {
    requestNative('pushInfo')
      .then(({ data }) => setPushToken(data.pushToken))
      .catch((error) => {
        setLoading(false);
        operationFailed('components/MobileDeviceNotifyCenter.pushInfo', error);
      });
  }, []);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  // 讀取失敗的回包（留著給畫面顯示原因）與重試的次數
  const [failed, setFailed] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!pushToken) return;
    let active = true;
    setLoading(true);
    setFailed(null);
    setDevices([]);
    gManageDevice.getDevicesNotifyStatus({ pushToken }, (res) => {
      if (!active) return;
      setLoading(false);
      if (res.success) setDevices(res.data);
      else setFailed(res);
    });
    return () => {
      active = false;
    };
  }, [pushToken, gStripe.customerInfo.companyID, attempt]);

  const handleEnablePush = async (device, enablePush) => {
    const replace = (from, to) => setDevices((list) => list.map((item) => (item === from ? to : item)));
    const pending = { ...device, writing: true };
    replace(device, pending);
    try {
      await cloudCallback((reply) =>
        gManageDevice.switchDeviceNotify({ pushToken, deviceUUID: device.deviceUUID, enablePush }, reply)
      );
      replace(pending, { ...device, enablePush });
    } catch (error) {
      replace(pending, device);
      throw error;
    }
  };
  const selected = devices.find((item) => item.deviceUUID.toUpperCase() === did?.toUpperCase());
  const row = useAssistantControl(
    selected ? 'deviceNotifications' : null,
    did,
    selected?.enablePush,
    pushToken && selected && !loading && !selected.writing ? (value) => handleEnablePush(selected, value) : null
  );

  const handleOpenSystemNotificationSettings = useCallback(() => {
    requestNative('notificationSettings').catch((error) =>
      operationFailed('components/MobileDeviceNotifyCenter.notificationSettings', error)
    );
  }, [operationFailed]);

  return (
    <Box sx={{ width: '100%', ...settingsPageSx }}>
      {devices.length > 0 ? (
        <SettingsGroup
          header={
            <Typography
              onClick={handleOpenSystemNotificationSettings}
              sx={{ fontSize: 15, color: ios.tint, cursor: 'pointer' }}
            >
              {t('pages.sesameAccessControlDevice.index.NotifyCenterHint')}
            </Typography>
          }
        >
          <List disablePadding>
            {devices.map((device, index) => (
              <React.Fragment key={device.deviceUUID}>
                <ListItem ref={device === selected ? row : undefined}>
                  <ListItemText primary={device.deviceName} sx={{ flex: 1 }} />
                  <Switch
                    edge="end"
                    checked={device.enablePush}
                    disabled={!!device.writing}
                    onChange={(event) =>
                      handleEnablePush(device, event.target.checked).catch((error) =>
                        operationFailed('components/MobileDeviceNotifyCenter.handleEnablePush', error)
                      )
                    }
                  />
                </ListItem>
                {index < devices.length - 1 && <Divider light variant="middle" />}
              </React.Fragment>
            ))}
          </List>
        </SettingsGroup>
      ) : failed ? (
        <FailureRetry error={failed} onRetry={() => setAttempt(attempt + 1)} />
      ) : loading ? (
        <DeferredLoading />
      ) : null}
    </Box>
  );
};

export default MobileDeviceNotifyCenter;
