import React, { useCallback, useContext, useMemo, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useTranslation } from 'react-i18next';
import { Box, IconButton, useMediaQuery } from '@mui/material';
import OpenInFullRoundedIcon from '@mui/icons-material/OpenInFullRounded';
import CloseFullscreenRoundedIcon from '@mui/icons-material/CloseFullscreenRounded';
import { PcPage, PcSection } from '@/components/PcGrouped';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { Reading } from '@/components/deferredComponent';
import { useNavigate } from 'react-router-dom';
import { biz3utils } from '@/utils/biz3utils';
import { Buffer } from 'buffer';
import CmDropdownSelect from '@components/biz/device/CmDropdownSelect';
import MobileDeviceHistory from '@components/MobileDeviceHistory';
import HistoryAnalytics, { HistoryAnalyticsButton, HistoryDayChip } from '@components/HistoryAnalytics';
import { useDeviceHistory } from '@/hooks/useDeviceHistory';
import { ios } from '@/theme/appHomeStyle';

export default function HistoryList() {
  const { i18n } = useTranslation();
  const { gManageDevice } = useContext(GlobalStateContext);
  const devices = gManageDevice.filteredSsmDevices || [];
  const [selection, selectDevice] = useState('0');
  const selectedDeviceId = devices.some((device) => device.deviceUUID === selection) ? selection : '0';
  // 分析放大成整頁（清單不顯示）；每次進來都沒放大。放在這一層：換裝置時（下面整個重來）留在同一個畫面
  const [enlarged, setEnlarged] = useState(false);
  return (
    <HistoryPage
      key={`${selectedDeviceId}:${i18n.language}:${devices.length}`}
      devices={devices}
      selectedDeviceId={selectedDeviceId}
      selectDevice={selectDevice}
      enlarged={enlarged}
      setEnlarged={setEnlarged}
    />
  );
}

/* 寬畫面：左邊清單、右邊分析並排，放大後只剩分析。窄畫面並排放不下：平常只有清單，放大才有分析（也才問次數）。 */
const HistoryPage = ({ devices, selectedDeviceId, selectDevice, enlarged, setEnlarged }) => {
  const { t } = useTranslation();
  // 兩欄並排要這麼寬：再窄，分析那一欄的長條細到看不清
  const roomy = useMediaQuery((theme) => theme.breakpoints.up('lg'));
  // 在分析長按某一天並確認了：清單從那一天的最後往舊的看；沒選是最新的
  const [day, setDay] = useState(null);
  const showDay = useCallback(
    (picked) => {
      setDay(picked);
      setEnlarged(false);
    },
    [setEnlarged]
  );
  // 選了一台就看那一台，否則看全部裝置
  const targets = useMemo(
    () =>
      selectedDeviceId === '0'
        ? devices.map((device) => ({ deviceId: device.deviceUUID }))
        : [{ deviceUUID: selectedDeviceId }],
    [selectedDeviceId, devices]
  );
  // devices 每次裝置狀態更新都是新陣列：名稱沒變就不重排整份清單
  const names = JSON.stringify(devices.map((device) => [device.deviceUUID, device.deviceName]));
  const nameOf = useMemo(() => new Map(JSON.parse(names)), [names]);
  // 分析問不到：這一塊不顯示，放大著的話縮回（不然畫面上什麼都沒有）；標題旁的按鈕可以再叫一次
  const [failed, setFailed] = useState(false);
  const hideAnalytics = useCallback(() => {
    setFailed(true);
    setEnlarged(false);
  }, [setEnlarged]);
  // 顯示分析：放大了，或清單旁邊放得下；沒有裝置就沒有可問的
  const analytics = targets.length > 0 && !failed && (enlarged || roomy);

  return (
    <PcPage
      title={t('access.historys')}
      action={
        <>
          <CmDropdownSelect value={selectedDeviceId} callSelect={selectDevice} itemsSelect={devices} />
          {/* 並排放不下時分析與清單換著看：這顆按鈕一直在（與單台裝置的履歷分頁是同一顆）。
              並排時問不到分析，也從這裡再叫一次 */}
          {targets.length > 0 && (!roomy || failed) && (
            <HistoryAnalyticsButton
              on={enlarged}
              onClick={() => {
                setFailed(false);
                setEnlarged(!enlarged);
              }}
            />
          )}
        </>
      }
      sx={{
        [enlarged ? 'minHeight' : 'height']: 'var(--page-viewport-height)',
        display: 'flex',
        flexDirection: 'column',
        pb: '16px',
      }}
    >
      {/* 兩欄各自在頁面高度裡捲；放大時沒有清單，頁面跟著圖長高、整頁捲。分析不顯示時清單佔滿整排 */}
      <Box sx={{ flex: 1, minHeight: enlarged ? 'auto' : 0, display: 'flex', gap: '16px' }}>
        {!enlarged && (
          <HistoryRows
            targets={targets}
            nameOf={nameOf}
            hasDevices={devices.length > 0}
            day={day}
            setDay={setDay}
            beside={analytics}
          />
        )}
        {/* 並排時，放大／縮回的按鈕在分析這一塊自己的右上角（放不下並排時用標題旁的那一顆）。並排時放不下圖的最小高度，這一欄自己捲 */}
        {analytics && (
          <PcSection
            title={t('bizui.history.analytics')}
            action={
              roomy && (
                <IconButton
                  aria-label={t('bizui.history.chart')}
                  aria-pressed={enlarged}
                  onClick={() => setEnlarged(!enlarged)}
                  sx={{ p: '4px', color: ios.secondaryLabel }}
                >
                  {enlarged ? (
                    <CloseFullscreenRoundedIcon sx={{ fontSize: 18 }} />
                  ) : (
                    <OpenInFullRoundedIcon sx={{ fontSize: 18 }} />
                  )}
                </IconButton>
              )
            }
            sx={{
              flex: '3 1 0',
              minWidth: 0,
              mb: 0,
              display: 'flex',
              flexDirection: 'column',
              ...(!enlarged && { minHeight: 0, overflowY: 'auto' }),
            }}
            cardSx={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column' }}
          >
            <HistoryAnalytics targets={targets} deviceNames={nameOf} onDayClick={showDay} onFailed={hideAnalytics} />
          </PcSection>
        )}
      </Box>
    </PcPage>
  );
};

// beside：旁邊並排著分析
const HistoryRows = ({ targets, nameOf, hasDevices, day, setDay, beside }) => {
  const { gManageGroup, gManageDevice } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const { t } = useTranslation();
  // loaded: the first page has arrived
  const { items, loaded, failed, retry, hasMore, loadMore, hide } = useDeviceHistory(targets, day?.to);
  const deviceHistory = useMemo(
    () => items.map((item) => ({ ...item, deviceName: nameOf.get(item.device_id) })),
    [items, nameOf]
  );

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
  const reading = hasDevices ? !loaded : !gManageDevice.devicesLoaded;

  return (
    <Box sx={{ flex: '2 1 0', minWidth: beside ? 360 : 0, display: 'flex', flexDirection: 'column' }}>
      {/* 這一排與 PcSection 的標題列同高：並排時就算沒選日期也留著，兩邊的卡片上緣對齊 */}
      {(day || beside) && (
        <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', minHeight: 28, pb: '6px', px: '4px' }}>
          {day && <HistoryDayChip day={day} onClose={() => setDay(null)} />}
        </Box>
      )}
      <PcSection
        sx={fill && { flex: 1, minHeight: 0, mb: 0, display: 'flex', flexDirection: 'column' }}
        cardSx={fill && { flex: 1, minHeight: 0 }}
      >
        <Reading
          failed={failed}
          loaded={!reading}
          onRetry={retry}
          empty={<Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
        >
          {fill && (
            <MobileDeviceHistory
              histories={deviceHistory}
              hasMore={hasMore}
              onLoadMore={loadMore}
              onHide={hide}
              onItemClick={handleItemClick}
            />
          )}
        </Reading>
      </PcSection>
    </Box>
  );
};
