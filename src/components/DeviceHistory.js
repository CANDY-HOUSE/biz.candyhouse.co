import ActionMenu, { ActionMenuItem } from './ActionMenu';
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CircularProgress, Backdrop, Box } from '@mui/material';
import { gUtils } from '@/utils/gUtils';
import { biz3utils } from '@/utils/biz3utils';
import { Buffer } from 'buffer';
import { useNavigate, useSearchParams } from 'react-router-dom';
import MobileDeviceHistory from './MobileDeviceHistory';
import ExportMenu from './ExportMenu';
import BlurOverlay from './BlurOverlay';
import { isAppHome } from '@/services/deviceService';
import { useTranslation } from 'react-i18next';
import { PATHS } from '@/routes/manifest';
import { hub3HistoryTargetLabel } from '@/utils/hub3HistoryTarget';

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
  const [deviceHistory, setDeviceHistory] = useState([]);
  const [timestamp, setTimestamp] = useState(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const noToolBar = isAppHome || !toolbar;
  const [menuState, setMenuState] = useState({ open: false, item: null });
  const { t } = useTranslation();

  const loadHistory = (lastKey = null, cb) => {
    // 只在首屏加载时居中转圈，加载更多沿用列表顶部的触发
    if (!lastKey) {
      setIsLoading(true);
    }
    gManageGroup.getDeviceHistory([{ deviceUUID, lastKey }], (resp) => {
      if (!lastKey) {
        setIsLoading(false);
      }
      if (!resp.success) {
        cb && cb(null, true);
        return;
      }
      const res = resp.data || [];
      setDeviceHistory((prev) => [...prev, ...res]);
      if (res.length > 0) {
        const newLastKey = res[res.length - 1]?.timestamp;
        setTimestamp(newLastKey);
        cb && cb(newLastKey);
      } else {
        cb && cb(null);
      }
    });
  };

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
      gUtils.csvUtils.downloadLists(rows, isCsv, undefined, PATHS.doors.item);
    }
  };

  useEffect(() => {
    if (deviceUUID) {
      loadHistory(null);
    }
  }, [deviceUUID]);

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
    const { device_id: deviceUUID, timestamp } = menuState.item;
    gManageGroup.makeInvisibleHistory({ deviceUUID, timestamp }, (res) => {
      res.success && setDeviceHistory((prev) => prev.filter((item) => item.timestamp !== menuState.item.timestamp));
    });
    handleCloseMenu();
  }, [menuState]);

  const content = noToolBar ? (
    <MobileDeviceHistory
      inset
      histories={deviceHistory}
      loading={isLoading}
      onLoadMore={(cb) => {
        loadHistory(timestamp, cb);
      }}
      onItemLongPress={handleItemLongPress}
      onItemClick={handleItemClick}
    />
  ) : (
    <>
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flexShrink: 0 }}>
          <ExportMenu
            disabled={isDownloading}
            options={['CSV', 'Excel'].map((label) => ({
              label,
              onSelect: () => downloadDeviceHistory(label === 'CSV'),
            }))}
          />
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', mt: 1 }}>
          <MobileDeviceHistory
            histories={deviceHistory}
            loading={isLoading}
            onLoadMore={(cb) => {
              loadHistory(timestamp, cb);
            }}
            onItemLongPress={handleItemLongPress}
            onItemClick={handleItemClick}
          />
        </Box>
      </Box>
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
