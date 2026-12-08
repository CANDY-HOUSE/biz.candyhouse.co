import ActionMenu, { ActionMenuItem } from './ActionMenu';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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

export default function DeviceHistory({
  deviceUUID: propDeviceUUID,
  showToolBar = false,
  fullHeight = true,
  fill = false,
}) {
  const { gManageGroup, gManageDevice, gStripe } = useContext(GlobalStateContext);
  const navigate = useNavigate();
  const [deviceHistory, setDeviceHistory] = useState([]);
  const [timestamp, setTimestamp] = useState(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const loadingTimer = useRef(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [searchParams] = useSearchParams();
  const searchDeviceUUID = searchParams.get('deviceUUID');
  const keyLevel = searchParams.get('keyLevel');
  const deviceUUID = propDeviceUUID || searchDeviceUUID;
  const noToolBar = gStripe.isFromApp || !showToolBar;
  // 旧原生 APP 的 WebView 外壳自带加载转圈，不再叠加
  const showLoading = isLoading && !(gStripe.isFromApp && !isAppHome);
  const [menuState, setMenuState] = useState({ open: false, item: null });
  const { t } = useTranslation();

  const loadHistory = (lastKey = null, cb) => {
    // 只在首屏加载时居中转圈，加载更多沿用列表顶部的触发
    if (!lastKey) {
      setIsLoading(true);
      // 无网络时请求不会返回，15 秒后停止转圈
      clearTimeout(loadingTimer.current);
      loadingTimer.current = setTimeout(() => setIsLoading(false), 15000);
    }
    gManageGroup.getDeviceHistory([{ deviceUUID, lastKey }], (resp) => {
      if (!lastKey) {
        clearTimeout(loadingTimer.current);
        setIsLoading(false);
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
    setIsDownloading(true);
    const pageSize = 100;
    const fetchAllHistory = async (currentLastKey = null) => {
      return new Promise((resolve) => {
        gManageGroup.getDeviceHistory(
          [{ deviceUUID, lastKey: currentLastKey }],
          (resp) => {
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

  useEffect(() => () => clearTimeout(loadingTimer.current), []);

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
        const raw = resp?.data ?? {};
        const json = typeof raw === 'string' ? raw : JSON.stringify(raw);
        biz3utils.openEnvSnapshot(Buffer.from(json, 'utf8').toString('base64'), gStripe.isFromApp, navigate);
      });
    },
    [gManageGroup, gStripe.isFromApp, navigate]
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
      fullHeight={fullHeight}
      histories={deviceHistory}
      loading={showLoading}
      onLoadMore={(cb) => {
        loadHistory(timestamp, (lastKey) => {
          cb(lastKey);
        });
      }}
      onItemLongPress={handleItemLongPress}
      onItemClick={handleItemClick}
    />
  ) : (
    <>
      <Box sx={fill ? { height: '100%', display: 'flex', flexDirection: 'column' } : undefined}>
        <Box sx={fill ? { flexShrink: 0 } : { display: 'contents' }}>
          <ExportMenu
            disabled={isDownloading}
            options={['CSV', 'Excel'].map((label) => ({
              label,
              onSelect: () => downloadDeviceHistory(label === 'CSV'),
            }))}
          />
        </Box>
        <Box
          sx={{
            ...(fill ? { flex: 1, minHeight: 0 } : { height: '480px' }),
            overflow: 'auto',
            bgcolor: 'background.paper',
            mr: 0,
            mt: 1,
          }}
        >
          <MobileDeviceHistory
            fullHeight={false}
            histories={deviceHistory}
            loading={showLoading}
            onLoadMore={(cb) => {
              loadHistory(timestamp, (lastKey) => {
                cb(lastKey);
              });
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
      <BlurOverlay enabled={disableInteraction} style={fullHeight ? undefined : { height: '100%' }}>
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
