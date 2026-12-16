import useAssistantControl from '@/hooks/useAssistantControl';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import { useEffect, useState } from 'react';
import { Box, Divider, ListItem, ListItemText, Switch, Typography, SvgIcon } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isAppHome } from '@/services/deviceService';
import { isAppShell, onNativeEvent, requestNative, notifyNative } from '@/services/appBridge';
import { appHostSupports } from '@/services/appSession';
import { SvgArrow } from '@/assets/svg/svgLock';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import { PATHS } from '@/routes/manifest';
import SettingsGroup from './SettingsGroup';
import { useOperationFailed } from '@/hooks/useFailureToast';

// Per-phone preferences of a device inside the APP shell: NFC tag, notification widget, auto unlock.
// Nothing outside the shell. (BLE transmit power is a device setting: see BleTxPowerSetting.)
export default function LockSettingsExtras({ deviceUUID, autoUnlock = true, showPreferences = true }) {
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const navigate = useNavigate();
  const location = useLocation();
  const [preferences, setPreferences] = useState({});
  const [reset, setReset] = useState(false);
  const nativePreferences = isAppHome && isAppShell && showPreferences;
  const nfc = nativePreferences && appHostSupports('nfc');
  const widget = nativePreferences && appHostSupports('widget');
  const error = (e) => operationFailed('components/LockSettingsExtras.error', e);
  const request = async (operation, extra = {}) => {
    const { data } = await requestNative('devicePreferences', { deviceUUID, operation, ...extra });
    if (data) setPreferences(data);
    return data;
  };
  const [writingWidget, setWritingWidget] = useState(false);
  const writeWidget = async (value) => {
    setWritingWidget(true);
    try {
      const result = await request('widget', { value });
      if (result?.widget !== value) throw new Error('WIDGET_NOT_CONFIRMED');
    } finally {
      setWritingWidget(false);
    }
  };
  const nfcRow = useAssistantControl('nfc');
  const autoUnlockRow = useAssistantControl('autoUnlock');
  const widgetRow = useAssistantControl(
    'widget',
    deviceUUID,
    preferences.widget,
    widget && !writingWidget && typeof preferences.widget === 'boolean' ? writeWidget : null
  );
  useEffect(() => {
    if (!nativePreferences) return;
    request(nfc ? 'watchNfc' : 'read').catch(error);
    const off = onNativeEvent(({ type, data }) => {
      if (type === 'devicePreferences') setPreferences(data);
      if (type === 'resume') request('read').catch(error);
    });
    return () => {
      off();
      if (nfc) notifyNative('devicePreferences', { deviceUUID, operation: 'stopNfc' });
    };
  }, [deviceUUID, nativePreferences, nfc]);
  const divider = <Divider variant="middle" sx={{ opacity: 0.4 }} />;
  if (!nativePreferences) return null;
  return (
    <Box sx={lockSettingsInteraction}>
      {/* As before, these show only after scrolling past a long gap below the main settings. */}
      <Box sx={{ height: 500 }} />
      <SettingsGroup sx={{ mb: 0 }}>
        {nfc && (
          <>
            <ListItem ref={nfcRow} onClick={() => preferences.nfc && setReset(true)}>
              <ListItemText primary="NFC" sx={{ flex: '0 0 auto', mr: 2 }} />
              <Typography
                sx={{
                  ml: 'auto',
                  color: 'title.other',
                  fontSize: 14,
                  textAlign: 'right',
                  overflowWrap: 'anywhere',
                }}
              >
                {preferences.nfc || t('lockExtras.nfcHint')}
              </Typography>
            </ListItem>
            {divider}
          </>
        )}
        {widget && (
          <>
            <ListItem ref={widgetRow} onClick={() => requestNative('notificationSettings').catch(error)}>
              <ListItemText
                primary={t('lockExtras.widget')}
                secondary={
                  preferences.notificationsEnabled === false
                    ? t('lockExtras.notificationHint')
                    : t('lockExtras.notificationGranted')
                }
                secondaryTypographyProps={{
                  sx: {
                    fontSize: 11,
                    color: preferences.notificationsEnabled === false ? 'error.main' : 'text.secondary',
                  },
                }}
              />
              <Switch
                disableRipple
                checked={!!preferences.widget}
                disabled={writingWidget}
                onClick={(event) => event.stopPropagation()}
                onChange={(_, value) => writeWidget(value).catch(error)}
              />
            </ListItem>
            {divider}
          </>
        )}
        {autoUnlock && (
          <>
            <ListItem
              ref={autoUnlockRow}
              onClick={() => navigate({ pathname: PATHS.deviceSetting.autoUnlock, search: location.search })}
            >
              <ListItemText primary={t('lockExtras.autoUnlock')} />
              <Typography sx={{ color: 'title.other' }}>
                {preferences.autoUnlock ? t('lockExtras.on') : t('lockSettings.off')}
              </Typography>
              <SvgIcon component={SvgArrow} />
            </ListItem>
            {divider}
          </>
        )}
      </SettingsGroup>
      <Box sx={{ height: 48 }} />
      <ActionMenu open={reset} onClose={() => setReset(false)}>
        <ActionMenuItem
          danger
          onClick={() =>
            request('clearNfc')
              .then(() => setReset(false))
              .catch(error)
          }
        >
          {t('lockExtras.nfcReset')}
        </ActionMenuItem>
      </ActionMenu>
    </Box>
  );
}
