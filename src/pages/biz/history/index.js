import React, { useCallback, useContext, useMemo, useState } from 'react';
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
import { useDeviceHistory } from '@/hooks/useDeviceHistory';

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
  // 選了一台就看那一台，否則看全部裝置
  const targets = useMemo(
    () =>
      selectedDeviceId === '0'
        ? devices.map((device) => ({ deviceId: device.deviceUUID }))
        : [{ deviceUUID: selectedDeviceId }],
    [selectedDeviceId, devices]
  );
  // loaded: the first page has arrived
  const { items, loaded, hasMore, loadMore } = useDeviceHistory(targets);
  // devices 每次裝置狀態更新都是新陣列：名稱沒變就不重排整份清單
  const names = JSON.stringify(devices.map((device) => [device.deviceUUID, device.deviceName]));
  const deviceHistory = useMemo(() => {
    const nameOf = new Map(JSON.parse(names));
    return items.map((item) => ({ ...item, deviceName: nameOf.get(item.device_id) }));
  }, [items, names]);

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
            hasMore={hasMore}
            onLoadMore={loadMore}
            onItemClick={handleItemClick}
          />
        )}
      </PcSection>
    </PcPage>
  );
};
