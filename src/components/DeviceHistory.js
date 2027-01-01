import ActionMenu, { ActionMenuItem } from './ActionMenu';
import React, { useCallback, useContext, useMemo, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CircularProgress, Backdrop, Box, IconButton } from '@mui/material';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import { gUtils } from '@/utils/gUtils';
import { biz3utils } from '@/utils/biz3utils';
import { Buffer } from 'buffer';
import { useNavigate, useSearchParams } from 'react-router-dom';
import MobileDeviceHistory from './MobileDeviceHistory';
import ExportMenu from './ExportMenu';
import BlurOverlay from './BlurOverlay';
import { isAppHome } from '@/services/deviceService';
import { useTranslation } from 'react-i18next';
import { hub3HistoryTargetLabel } from '@/utils/hub3HistoryTarget';
import { useDeviceHistory } from '@/hooks/useDeviceHistory';
import { useDevice } from '@/hooks/useDevice';
import HistoryAnalytics, { HistoryDayChip } from './HistoryAnalytics';
import { ios, toolButtonSx } from '@/theme/appHomeStyle';

export default function DeviceHistory({ deviceUUID, toolbar = false }) {
  const { i18n } = useTranslation();
  const [params] = useSearchParams();
  const id = deviceUUID || params.get('deviceUUID');
  // 歷史文字由伺服器產生，裝置或語言變更時連同分頁游標一起重讀。
  return (
    <HistoryRows key={`${id}:${i18n.language}`} deviceUUID={id} keyLevel={params.get('keyLevel')} toolbar={toolbar} />
  );
}

function HistoryRows({ deviceUUID, keyLevel, toolbar }) {
  const { gManageGroup, gManageDevice } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const targets = useMemo(() => (deviceUUID ? [{ deviceUUID }] : []), [deviceUUID]);
  // 分析（每天的操作次數）與清單換著看；點了分析的某一天，回到清單、從那一天往舊的看
  const [analytics, setAnalytics] = useState(false);
  const [day, setDay] = useState(null);
  const showDay = useCallback((picked) => {
    setDay(picked);
    setAnalytics(false);
  }, []);
  const closeAnalytics = useCallback(() => setAnalytics(false), []);
  // 分析裡按門那張圖的圖例：這一台的名稱
  const deviceName = useDevice(deviceUUID)?.deviceName;
  const deviceNames = useMemo(() => new Map([[deviceUUID, deviceName]]), [deviceUUID, deviceName]);
  const { items: deviceHistory, loaded, hasMore, loadMore, hide } = useDeviceHistory(targets, day?.to);
  // 只在第一頁還沒到時置中轉圈，往下接沿用清單頂端的觸發
  const isLoading = Boolean(deviceUUID) && !loaded;
  const [isDownloading, setIsDownloading] = useState(false);
  const noToolBar = isAppHome || !toolbar;
  const [menuState, setMenuState] = useState({ open: false, item: null });
  const { t } = useTranslation();

  const downloadDeviceHistory = async (isCsv) => {
    if (deviceHistory.length < 1 || isDownloading) {
      return;
    }
    let allHistory = [];
    let failed = false;
    setIsDownloading(true);
    const pageSize = 100;
    const fetchAllHistory = async (currentLastKey = null) => {
      return new Promise((resolve) => {
        gManageGroup.getDeviceHistory(
          [{ deviceUUID, lastKey: currentLastKey }],
          (resp) => {
            if (!resp.success) {
              failed = true;
              setIsDownloading(false);
              resolve();
              return;
            }
            const res = resp.data || [];
            allHistory = [...allHistory, ...res];
            if (res.length > 0 && res.length === pageSize) {
              const newLastKey = res[res.length - 1]?.timestamp;
              setTimeout(() => {
                fetchAllHistory(newLastKey).then(resolve);
              }, 100);
            } else {
              setIsDownloading(false);
              resolve();
            }
          },
          pageSize
        );
      });
    };
    await fetchAllHistory();
    if (failed) return;
    if (allHistory.length > 0) {
      // Hub3 Pro 多一列「操作对象」（继电器 1 / JEM-A 门锁 2 …）
      const device = gManageDevice.companyDevices.find(
        (d) => d.deviceUUID?.toUpperCase() === deviceUUID?.toUpperCase()
      );
      const rows = gUtils.isHub3Pro(device?.deviceModel)
        ? allHistory.map((h) => ({ ...h, target: hub3HistoryTargetLabel(h.parameter) }))
        : allHistory;
      gUtils.csvUtils.downloadLists(rows, 'history', isCsv);
    }
  };

  const disableInteraction = useMemo(() => {
    return parseInt(keyLevel) === 2;
  }, [keyLevel]);

  const handleItemLongPress = (item, event) => {
    event.preventDefault();
    setMenuState({ open: true, item });
  };

  const handleCloseMenu = () => {
    setMenuState({ open: false, item: null });
  };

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

  const handleItemDetails = useCallback(() => {
    if (!menuState.item) {
      handleCloseMenu();
      return;
    }
    const item = menuState.item;
    gManageGroup.makeInvisibleHistory({ deviceUUID: item.device_id, timestamp: item.timestamp }, (res) => {
      res.success && hide(item);
    });
    handleCloseMenu();
  }, [menuState]);

  // 上面一排按鈕（有工具列時多一顆匯出），下面是清單或分析。沒有工具列的版面（手機寬度、APP）清單是 inset 的樣子，按鈕跟著內縮
  const content = (
    <>
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box
          sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: '8px', ...(noToolBar && { px: '16px' }) }}
        >
          {!noToolBar && (
            <ExportMenu
              disabled={isDownloading}
              options={['CSV', 'Excel'].map((label) => ({
                label,
                onSelect: () => downloadDeviceHistory(label === 'CSV'),
              }))}
            />
          )}
          <IconButton
            aria-label={t('bizui.history.perDay')}
            aria-pressed={analytics}
            onClick={() => setAnalytics(!analytics)}
            sx={{ ...toolButtonSx, ...(analytics && { color: ios.tint }) }}
          >
            <BarChartRoundedIcon />
          </IconButton>
          {day && !analytics && <HistoryDayChip day={day} onClose={() => setDay(null)} />}
        </Box>
        {analytics ? (
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', mt: 1, display: 'flex', flexDirection: 'column' }}>
            <HistoryAnalytics
              targets={targets}
              deviceNames={deviceNames}
              onDayClick={showDay}
              onFailed={closeAnalytics}
            />
          </Box>
        ) : (
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', mt: 1 }}>
            <MobileDeviceHistory
              inset={noToolBar}
              histories={deviceHistory}
              loading={isLoading}
              hasMore={hasMore}
              onLoadMore={loadMore}
              onItemLongPress={handleItemLongPress}
              onItemClick={handleItemClick}
            />
          </Box>
        )}
      </Box>
      {!noToolBar && (
        <Backdrop
          sx={{
            color: '#fff',
            zIndex: (theme) => theme.zIndex.drawer + 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
          open={isDownloading}
        >
          <CircularProgress />
          <div>{t('csv.history.downloading')}</div>
        </Backdrop>
      )}
    </>
  );

  return (
    <>
      <BlurOverlay enabled={disableInteraction} style={{ height: 'var(--page-viewport-height)' }}>
        {content}
      </BlurOverlay>
      <ActionMenu open={menuState.open} onClose={handleCloseMenu}>
        <ActionMenuItem danger onClick={handleItemDetails}>
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
}
