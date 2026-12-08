import ActionMenu, { ActionMenuItem } from './ActionMenu';
import BackButton from '@/components/BackButton';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Card, Typography, Switch, List, ListItem, ListItemText } from '@mui/material';
import { ACTION_TYPES } from '@constants/messageConstants';
import { useWebSocket } from '@hooks/useWebSocket.ts';
import { useCallbacks } from '@/hooks/useCallbacks';
import MobileBatteryTrendChart from './MobileBatteryTrendChart';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { biz3utils } from '@/utils/biz3utils';
import { gUtils } from '@/utils/gUtils';
import { gConfig } from '@constants/gConfig';
import { formatDateTime, formatNumericDate } from '@/utils/dateTime';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';

const MobileBatteryChart = ({ deviceUUID: userDeviceUUID }) => {
  const { gManageDevice, gMediaType } = useContext(GlobalStateContext);
  const [chartData, setChartData] = useState([]);
  const [lastKey, setLastKey] = useState(null);
  const [isRechargeableBattery, setIsRechargeableBattery] = useState(false);
  const [menuState, setMenuState] = useState({ open: false, selectedPoint: null });
  const [searchParams] = useSettingsSearchParams();
  const deviceUUID = searchParams.get('deviceUUID') || userDeviceUUID;
  const isFromApp = searchParams.get('fromType') === 'app';
  const back = useSettingsBack();
  const { t } = useTranslation();
  const isSettingPush = Boolean(searchParams.get('setting')) === true;
  const { request, settleReply } = useCallbacks();

  const device = useMemo(() => {
    return gManageDevice.companyDevices.find((d) => d.deviceUUID === deviceUUID) || gManageDevice.deviceStatus;
  }, [gManageDevice.companyDevices, gManageDevice.deviceStatus, deviceUUID]);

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
      pageSize: isFromApp ? 50 : 100,
      op: 'batch-get',
    };
    request(msgData, (reply) => {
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
    request(msgData, (reply) => {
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
        // App 刷新首页
        if (
          !biz3utils.triggerBridge({
            action: 'requestRefreshApp',
          })
        ) {
          gManageDevice.getCompanyDevices();
          console.log('not in app');
        }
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

  return (
    <>
      {!isFromApp && isSettingPush && (
        <Box sx={{ display: 'flex', alignItems: 'center', pt: 1, pl: 2 }}>
          <BackButton onClick={() => back()} disableRipple />
        </Box>
      )}
      <Card>
        <MobileBatteryTrendChart
          showDeleteButton={gMediaType.isMobile}
          chartData={chartData}
          lastKey={lastKey}
          onLoadMore={(onFailed) => {
            lastKey && getBatteryRecord(lastKey, onFailed);
          }}
          height={isFromApp ? 300 : 400}
          onDeleteItemPress={({ payload }) => {
            setMenuState({ open: true, selectedPoint: payload });
          }}
          isMenuOpen={menuState.open}
          enablePressDeleteTrigger={!gMediaType.isMobile && !isFromApp}
        />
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
      </Card>
      <ActionMenu open={menuState.open} onClose={handleCloseMenu}>
        <ActionMenuItem danger onClick={handleDeleteRecord}>
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};

export default MobileBatteryChart;
