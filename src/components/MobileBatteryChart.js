import ActionMenu, { ActionMenuItem } from './ActionMenu';
import PageHeader from '@/components/PageHeader';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Typography, Switch, List, ListItem, ListItemText } from '@mui/material';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallbacks } from '@/hooks/useCallbacks';
import { useDevice } from '@/hooks/useDevice';
import deferredComponent, { Reading } from './deferredComponent';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import { gConfig } from '@constants/gConfig';
import { formatDateTime, formatNumericDate } from '@/utils/dateTime';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';
import { isAppHome } from '@/services/deviceService';

const MobileBatteryTrendChart = deferredComponent(() => import('./MobileBatteryTrendChart'));

const MobileBatteryChart = ({ deviceUUID: userDeviceUUID }) => {
  const { gManageDevice, gMediaType } = useContext(GlobalStateContext);
  const [chartData, setChartData] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  // 第一頁最後收到的回包：還沒答是 null，失敗的留著給畫面顯示原因
  const [firstReply, setFirstReply] = useState(null);
  const [isRechargeableBattery, setIsRechargeableBattery] = useState(false);
  const [menuState, setMenuState] = useState({ open: false, selectedPoint: null });
  const [searchParams] = useSettingsSearchParams();
  const deviceUUID = searchParams.get('deviceUUID') || userDeviceUUID;
  const back = useSettingsBack();
  const { t } = useTranslation();
  const isSettingPush = Boolean(searchParams.get('setting')) === true;
  const { write, once, settleReply } = useCallbacks();

  const device = useDevice(deviceUUID) || gManageDevice.deviceStatus;

  // 通过机型来判断是否是 WiFi 模块，不再仅通过 UUID 前缀判断。
  const deviceModel = device?.deviceModel || searchParams.get('deviceModel') || '';
  const isWifiModule = gUtils.isWifiModel(deviceModel);
  // WiFi 模块和 Face3 不显示「3.7V 可充电电池」开关。
  const showRechargeableSwitch = !isWifiModule && deviceModel !== gConfig.sesameDeviceModel.sesame_face_3;

  const getBatteryRecordCallback = useCallback((message) => {
    if (message.action !== ACTION_TYPES.BIZ3_GET_BATTERY_RECORD) return;
    settleReply(message, `components/MobileBatteryChart.${message.op}`);
    if (!message.success) return;
    if (message.op === 'batch-get') {
      const processedData = (message.data.records || []).map((item) => ({
        time: formatDateTime(item.ts * 1000),
        date: formatNumericDate(item.ts * 1000),
        timestamp: item.ts,
        light: item.light / 1000,
        heavy: item.heavy > -1 ? item.heavy / 1000 : undefined,
        lightPercentage: item.lightPercentage,
        heavyPercentage: item.heavyPercentage,
      }));
      setLastKey(message.data.lastEvaluatedKey);
      setChartData((prevData) => [...processedData, ...prevData]);
    }
  }, []);

  useWebSocket(ACTION_TYPES.BIZ3_GET_BATTERY_RECORD, getBatteryRecordCallback);

  const getBatteryRecord = async (lastKey = null, onFailed) => {
    const msgData = {
      action: ACTION_TYPES.BIZ3_GET_BATTERY_RECORD,
      deviceUUID,
      lastEvaluatedKey: lastKey,
      pageSize: isAppHome ? 50 : 100,
      op: 'batch-get',
    };
    if (!lastKey) setFirstReply(null);
    // 只問一次：電量記錄在 battery_voltage_record，這張表寫入量太大、雲端沒有接變更觀察者，新記錄進來雲端無從重跑
    // （雲端對這條路由的讀取不留訂閱）；往左翻的舊頁本來也只要當下這一次的結果
    once(msgData, (reply) => {
      if (!lastKey) setFirstReply(reply);
      if (!reply.success) onFailed?.();
    });
  };

  const makeInvisibleRecord = ({ deviceUUID, timestamp_second }) => {
    if (isWifiModule) return;
    const msgData = {
      action: ACTION_TYPES.BIZ3_GET_BATTERY_RECORD,
      deviceUUID,
      timestamp_second,
      op: 'makeInvisible',
    };
    write(msgData, (reply) => {
      if (reply.success) setChartData((prevData) => prevData.filter((item) => item.timestamp !== timestamp_second));
    });
  };

  // 机种未知时等 deviceModel 到位再初始化，用 ref 保证只初始化一次。
  const chartInitedRef = useRef(false);
  useEffect(() => {
    if (chartInitedRef.current || !deviceModel) {
      return;
    }
    chartInitedRef.current = true;
    if (isWifiModule) {
      setChartData([
        { time: '', timestamp: 1, light: 5, heavy: 5, lightPercentage: 100, heavyPercentage: 100 },
        { time: '', timestamp: 2, light: 5, heavy: 5, lightPercentage: 100, heavyPercentage: 100 },
      ]);
    } else {
      getBatteryRecord();
    }
  }, [deviceModel, isWifiModule]);

  const handleSwitchChange = (event) => {
    const newValue = event.target.checked;
    setIsRechargeableBattery(newValue);
    gManageDevice.switchRechargebleBattery({ deviceUUID, isRechargeBattery: newValue }, (res) => {
      if (!res.success) {
        setIsRechargeableBattery(!newValue);
      } else {
        gManageDevice.getCompanyDevices();
        setChartData([]);
        getBatteryRecord();
      }
    });
  };

  useEffect(() => {
    gManageDevice.getDeviceStatus(deviceUUID);
  }, [deviceUUID]);

  useEffect(() => {
    if (device) {
      setIsRechargeableBattery(device.stateInfo?.isRechargeBattery);
    }
  }, [device]);

  const handleCloseMenu = () => {
    setMenuState({ open: false, selectedPoint: null });
  };

  const handleDeleteRecord = () => {
    if (menuState.selectedPoint) {
      const { timestamp } = menuState.selectedPoint;
      makeInvisibleRecord({ deviceUUID, timestamp_second: timestamp });
    }
    handleCloseMenu();
  };

  const chart = (
    <MobileBatteryTrendChart
      showDeleteButton={gMediaType.isMobile}
      chartData={chartData}
      lastKey={lastKey}
      onLoadMore={(onFailed) => {
        lastKey && getBatteryRecord(lastKey, onFailed);
      }}
      height={isAppHome ? 300 : 400}
      onDeleteItemPress={({ payload }) => {
        setMenuState({ open: true, selectedPoint: payload });
      }}
      isMenuOpen={menuState.open}
      enablePressDeleteTrigger={!gMediaType.isMobile && !isAppHome}
    />
  );

  return (
    <>
      {!isAppHome && isSettingPush && <PageHeader onBack={back} />}
      <Box sx={{ p: '16px' }}>
        {/* 圖框一直在：讀取中、雲端說沒有記錄都畫空的圖框，版面不跳；第一頁失敗而且沒有記錄才換成 FailureRetry */}
        <Reading
          failed={firstReply?.success === false && firstReply}
          loaded
          onRetry={() => getBatteryRecord()}
          empty={chart}
        >
          {chartData.length > 0 && chart}
        </Reading>
        {showRechargeableSwitch && (
          <List disablePadding>
            <ListItem disablePadding>
              <ListItemText
                primary={
                  <Typography sx={{ fontSize: 14 }}>
                    {t('pages.sesameAccessControlDevice.index.RechargeableBattery')}
                  </Typography>
                }
                secondary={
                  !gUtils.isSupportRechargeableBattery(device?.deviceModel) && (
                    <Typography sx={{ fontSize: 10, color: 'error.main' }}>
                      {t('pages.sesameAccessControlDevice.index.RechargeableBatteryNotice')}
                    </Typography>
                  )
                }
              />
              <Switch checked={isRechargeableBattery} onChange={handleSwitchChange} />
            </ListItem>
          </List>
        )}
      </Box>
      <ActionMenu open={menuState.open} onClose={handleCloseMenu}>
        <ActionMenuItem danger onClick={handleDeleteRecord}>
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default MobileBatteryChart;
