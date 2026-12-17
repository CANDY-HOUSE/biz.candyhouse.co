import React, { useCallback, useContext, useEffect, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useTranslation } from 'react-i18next';
import { Box } from '@mui/material';
import { PcPage, PcSection } from '@/components/PcGrouped';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { DeferredLoading } from '@/components/deferredComponent';
import { useNavigate } from 'react-router-dom';
import { biz3utils } from '@/utils/biz3utils';
import { Buffer } from 'buffer';
import CmDropdownSelect from '@components/biz/device/CmDropdownSelect';
import MobileDeviceHistory from '@components/MobileDeviceHistory';

export default function HistoryList() {
  const { i18n } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const devices = gManageDevice.filteredSsmDevices || [];
  const [selection, selectDevice] = useState('0');
  const selectedDeviceId = devices.some((device) => device.deviceUUID === selection) ? selection : '0';
  return (
    <HistoryRows
      key={`${selectedDeviceId}:${i18n.language}:${devices.length}`}
      devices={devices}
      selectedDeviceId={selectedDeviceId}
      selectDevice={selectDevice}
    />
  );
}

const HistoryRows = ({ devices, selectedDeviceId, selectDevice }) => {
  const { gManageGroup, gManageDevice } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [deviceHistory, setDeviceHistory] = useState([]);
  const [lastKeys, setLastKeys] = useState(undefined);
  const [loaded, setLoaded] = useState(false); // the selected device's first page has arrived

  // 加载单个设备历史记录
  const loadHistory = useCallback(
    (deviceUUID, lastKey = null, cb) => {
      gManageGroup.getDeviceHistory([{ deviceUUID, lastKey }], (resp) => {
        setLoaded(true);
        if (!resp.success) {
          cb && cb(null, true);
          return;
        }
        const res = resp.data || [];
        res.map((item) => {
          const deviceName = devices.find((d) => d.deviceUUID === item.device_id)?.deviceName;
          item.deviceName = deviceName;
          return item;
        });
        setDeviceHistory((prev) => [...prev, ...res]);
        setLastKeys({ [deviceUUID]: res[res.length - 1]?.timestamp });
        cb && cb(res[res.length - 1]?.timestamp);
      });
    },
    [gManageGroup]
  );

  const loadAllDevicesHistory = (lastKeys = {}, cb) => {
    const deviceList = devices.map((device) => ({
      deviceId: device.deviceUUID,
      lastKey: lastKeys[device.deviceUUID] || null,
    }));
    gManageGroup.getDeviceHistory(deviceList, (result) => {
      setLoaded(true);
      if (!result.success) {
        cb && cb(false, true);
        return;
      }
      if (result.success && result.data) {
        const { items, deviceLastKeys, hasMore } = result.data || {};
        items.map((item) => {
          const deviceName = devices.find((d) => d.deviceUUID === item.device_id)?.deviceName;
          item.deviceName = deviceName;
          return item;
        });
        setDeviceHistory((prev) => [...prev, ...items]);
        setLastKeys(deviceLastKeys);
        cb && cb(hasMore);
      }
    });
  };

  useEffect(() => {
    if (!devices.length) return;
    if (selectedDeviceId === '0') loadAllDevicesHistory();
    else loadHistory(selectedDeviceId);
  }, [selectedDeviceId, devices.length]);

  const handleItemClick = useCallback(
    (item) => {
      gManageGroup.getHistoryEnv({ deviceUUID: item.device_id, timestamp: item.timestamp }, (resp) => {
        if (!resp.success) return;
        const raw = resp?.data ?? {};
        const json = typeof raw === 'string' ? raw : JSON.stringify(raw);
        biz3utils.openEnvSnapshot(Buffer.from(json, 'utf8').toString('base64'), navigate);
      });
    },
    [gManageGroup, navigate]
  );

  // The card fills the page only when it has rows to scroll. Until the first reply it holds the spinner, and with
  // nothing to list (no device to ask about, or no history) one line, as every empty card does.
  const fill = deviceHistory.length > 0;
  const reading = devices.length ? !loaded : !gManageDevice.devicesLoaded;

  return (
    <PcPage
      title={t('access.historys')}
      action={<CmDropdownSelect value={selectedDeviceId} callSelect={selectDevice} itemsSelect={devices} />}
      sx={fill && { height: 'var(--page-viewport-height)', display: 'flex', flexDirection: 'column', pb: '16px' }}
    >
      <PcSection
        sx={fill && { flex: 1, minHeight: 0, mb: 0, display: 'flex', flexDirection: 'column' }}
        cardSx={fill && { flex: 1, minHeight: 0 }}
      >
        {!fill ? (
          reading ? (
            <DeferredLoading />
          ) : (
            <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
          )
        ) : (
          <MobileDeviceHistory
            histories={deviceHistory}
            onLoadMore={(cb) => {
              if (selectedDeviceId === '0') {
                loadAllDevicesHistory(lastKeys, cb);
              } else {
                loadHistory(selectedDeviceId, lastKeys[selectedDeviceId], cb);
              }
            }}
            onItemClick={handleItemClick}
          />
        )}
      </PcSection>
    </PcPage>
  );
};
