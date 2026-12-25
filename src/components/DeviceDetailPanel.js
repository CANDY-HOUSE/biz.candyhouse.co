import { useContext, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, Typography } from '@mui/material';
import Segmented from '@/components/Segmented';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { deviceModelDisplayName } from '@/constants/sesameDeviceModel';
import { ios, hairline } from '@/theme/appHomeStyle';
import { gConfig } from '@constants/gConfig';
import { gUtils } from '@/utils/gUtils';
import { deviceDetailFor } from '@/services/deviceDetail';
import { deviceDetailPath } from '@/hooks/useNavigateUtils';
import Hub3Connected from './Hub3Connected';
import { groupedSurfaceSx, pageHostSx, settingsPageSx, surfaceSx } from './SettingsGroup';
import SettingsSubPageHost from './SettingsSubPageHost';
import BackButton from './BackButton';
import DeviceHistory from './DeviceHistory';
import DeviceUserList from './DeviceUserList';
import DeviceSetting from './DeviceSetting';
import MobileBatteryChart from './MobileBatteryChart';
import MobileWifiModule from './MobileWifiModule';
import CredentialSummary from './biz/device/CredentialSummary';
import Face3DevicePanel from './vision/Face3DevicePanel';
import { PATHS } from '@/routes/manifest';

const tabLabels = {
  history: (t) => t('pages.sesameAccessControlDevice.index.history', '履歴'),
  users: (t) => t('deviceMember.user'),
  settings: (t) => t('navigator.Settings'),
  battery: (t) => t('pages.sesameAccessControlDevice.index.Battery'),
  connected: (t) => t('pages.sesameAccessControlDevice.index.connectedIRDevices'),
  face3: (t) => t('navigator.Vision'),
  credentials: (t) => t('deviceDetail.credentials'),
};

// The same sections the device's own page shows on PC, in the same order.
const sectionsFor = (model, keyLevel) => {
  const path = deviceDetailPath({ deviceModel: model, keyLevel });
  if (path === PATHS.hub.index) {
    if (model === 'wm_2') return ['settings'];
    if (model === gConfig.sesameDeviceModel.hub3_pro) return ['users', 'history', 'connected', 'settings', 'battery'];
    return ['users', 'connected', 'settings', 'battery'];
  }
  if (path !== PATHS.accessControl.region) return ['users', 'history', 'settings', 'battery'];
  if (model === gConfig.sesameDeviceModel.sesame_face_3) return ['face3', 'users', 'settings', 'battery'];
  if (gUtils.isOPSModel(model)) return ['users', 'history', 'settings', 'battery'];
  if (gUtils.isSesameAccessControlDevice(model)) return ['users', 'settings', 'battery', 'credentials'];
  return ['users', 'settings', 'battery'];
};

// The device page's sections side by side with the list; like the page, they read the device from the query.
// onBack: shown as a full page rather than beside the list.
export default function DeviceDetailPanel({ onBack }) {
  const { t } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const did = searchParams.get('deviceUUID') || '';
  const device =
    gManageDevice.companyDevices.find((item) => item.deviceUUID?.toUpperCase() === did.toUpperCase()) || {};
  const model = device.deviceModel || searchParams.get('deviceModel') || '';
  const keyLevel = device.keyLevel ?? searchParams.get('keyLevel');
  const sections = sectionsFor(model, keyLevel);
  const { key, state } = useLocation();
  const [selection, setSelection] = useState(null);
  const picked = state?.deviceTab && selection?.key !== key ? state.deviceTab : selection?.tab;
  const tab = sections.includes(picked) ? picked : sections[0];

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        ...surfaceSx(ios.card),
        borderRadius: ios.cardRadius,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ flexShrink: 0, px: { xs: '16px', sm: '28px' }, pt: '22px', pb: '16px' }}>
        {onBack && <BackButton onClick={onBack} sx={{ ml: '-12px', mb: '4px', justifyContent: 'flex-start' }} />}
        <Typography
          sx={{
            fontSize: 28,
            fontWeight: 700,
            lineHeight: '36px',
            color: ios.label,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {device.deviceName || searchParams.get('deviceName')}
        </Typography>
        <Typography sx={{ mt: '2px', fontSize: 15, color: ios.secondaryLabel }}>
          {deviceModelDisplayName(model)}
        </Typography>
        {sections.length > 1 && (
          <Segmented
            fill
            value={tab}
            options={sections.map((key) => ({ value: key, label: tabLabels[key](t) }))}
            onChange={(tab) => setSelection({ key, tab })}
            sx={{ mt: '18px' }}
          />
        )}
      </Box>
      <PanelBody key={did} did={did} device={device} model={model} keyLevel={keyLevel} tab={tab} />
    </Box>
  );
}

// Keeps visited sections mounted, so switching back does not reload them.
const PanelBody = ({ did, device, model, keyLevel, tab }) => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const [searchParams] = useSearchParams();
  const [visited, setVisited] = useState([tab]);
  if (!visited.includes(tab)) setVisited([...visited, tab]);
  const hub = model === 'wm_2' || deviceDetailPath({ deviceModel: model, keyLevel }) === PATHS.hub.index;
  const pane = (key, children, sx) =>
    visited.includes(key) && (
      /* Each tab scrolls inside the panel only: reaching its end must not start scrolling the device list behind it. */
      <Box
        sx={{
          display: tab === key ? 'block' : 'none',
          height: '100%',
          overflow: 'auto',
          overscrollBehavior: 'contain',
          ...pageHostSx,
          ...sx,
        }}
      >
        {children}
      </Box>
    );

  return (
    <Box sx={{ flex: 1, minHeight: 0, borderTop: hairline }}>
      {pane('history', <DeviceHistory deviceUUID={did} toolbar />, { px: '12px' })}
      {pane('users', <DeviceUserList deviceUUID={did} defaultManageMode />)}
      {pane(
        'settings',
        <SettingsSubPageHost>
          {hub ? <MobileWifiModule showBack={false} active={tab === 'settings'} /> : <DeviceSetting showBack={false} />}
        </SettingsSubPageHost>,
        groupedSurfaceSx
      )}
      {pane('battery', <MobileBatteryChart deviceUUID={did} />)}
      {pane(
        'connected',
        <SettingsSubPageHost>
          <Box sx={settingsPageSx}>
            <Hub3Connected
              device={deviceDetailFor(did, gManageDevice.deviceStatus, gManageDevice.companyDevices)}
              did={did}
            />
          </Box>
        </SettingsSubPageHost>,
        groupedSurfaceSx
      )}
      {pane(
        'face3',
        <Face3DevicePanel
          fill
          deviceUUID={did}
          deviceName={device.deviceName || searchParams.get('deviceName')}
          keyLevel={keyLevel}
        />,
        /* Keep the scrollbar's space reserved: the picture's height follows its width (16:9), so a scrollbar that
           appears would narrow it, shorten the content and disappear again, flickering back and forth. */
        { scrollbarGutter: 'stable' }
      )}
      {pane(
        'credentials',
        <SettingsSubPageHost>
          <CredentialSummary device={device} did={did} />
        </SettingsSubPageHost>
      )}
    </Box>
  );
};
