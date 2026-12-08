import PageHeader from '@/components/PageHeader';
import { useRemotePageFrame } from '../hooks/useRemotePageFrame.js';
import React, { useState, useEffect, useContext } from 'react';
import { Card, CardContent, Box, Typography, List, ListItem, CircularProgress } from '@mui/material';
import { useSettingsBack, useSettingsLocationState, useSettingsSearchParams } from '@/components/settingsSubPage';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { useRemoteCtrl } from '@/api/useRemoteCtrl.js';
import irMatchImage from '@/assets/svg/ir/png_ir_match.png';
import { useTranslation } from 'react-i18next';
import { illustrationSx } from '@/theme/appHomeStyle';

import RemoteFooter from '../components/RemoteFooter.js';
import StatusBar from '@/components/StatusBar';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
const RemoteMatch = () => {
  const back = useSettingsBack();
  const locationState = useSettingsLocationState();
  const [searchParams] = useSettingsSearchParams();
  const { gAuth, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const { getIRMode, setIRMode, subscribeIRMode, subscribeIRData, unsubscribeIRMode, unsubscribeIRData, matchRemote } =
    useRemoteCtrl(gAuth, gStripe, setSnackbarValue);

  // 状态管理
  const [matchedRemotes, setMatchedRemotes] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isConnected, setIsConnected] = useState(true);
  const [isLearningMode, setIsLearningMode] = useState(false);
  const [matchFailed, setMatchFailed] = useState(false);

  // 从路由参数获取数据
  const hub3DeviceId = searchParams.get('hub3DeviceId');
  const [params] = useState(() => {
    try {
      return {
        remote: JSON.parse(searchParams.get('remote') || '{}'),
        matchedRemotes: JSON.parse(searchParams.get('matchedRemotes') || '[]'),
      };
    } catch (error) {
      return { remote: {}, matchedRemotes: [], failed: failureReason(error) };
    }
  });
  const remote = params.remote;

  const existingResults = locationState.searchResults || [];
  const { t } = useTranslation();
  const { showBack, goBack, frameSx, scrollSx, contentSx } = useRemotePageFrame();
  const operationFailed = useOperationFailed();
  useFailureToast(
    params.failed,
    'pages/personal/devices/wifi-module/ir/remote-match/index.params',
    t('pages.ir.remote.invalidRemoteParam')
  );

  // 常量定义
  const IR_MODE = {
    CONTROL: 0,
    REGISTER: 1,
  };

  useEffect(() => {
    setMatchedRemotes(params.matchedRemotes);
  }, []);

  // 获取设备类型显示名称
  const getDeviceTypeName = () => {
    const irTypeNum = parseInt(remote.type);
    const typeNames = {
      0x8000: t('pages.ir.list.fan'),
      0xe000: t('pages.ir.list.light'),
      0x2000: t('pages.ir.list.tv'),
      0xc000: t('pages.ir.list.airConditioner'),
    };
    return typeNames[irTypeNum];
  };

  // 设置IR模式
  const setMode = (mode) => {
    console.log('set IR mode', mode);
    setIRMode(hub3DeviceId, mode, (response) => {
      if (!response.success) {
        console.error('set IR mode failed:', response.message);
        operationFailed(
          'pages/personal/devices/wifi-module/ir/remote-match/index.setMode',
          response,
          t('pages.ir.remote.setIRModeFail')
        );
      }
    });
  };

  // 订阅IR模式变化
  const subscribeIRModeChanges = () => {
    subscribeIRMode(hub3DeviceId, (response) => {
      console.log('received IR mode change notification:', response);
      if (response.success) {
        try {
          let mode = response.data.data.ir_mode;
          console.log('received IR mode:', mode);
          if (isLearningMode && mode !== IR_MODE.REGISTER) {
            setTimeout(() => {
              if (isLearningMode && mode !== IR_MODE.REGISTER) {
                setMode(IR_MODE.REGISTER);
              }
            }, 500);
          }
        } catch (error) {
          console.error('parse IR mode data failed:', error);
        }
      } else {
        console.error('subscribe IR mode failed:', response.message);
        setIsConnected(false);
      }
    });

    // 获取当前IR模式
    getIRMode(hub3DeviceId, (response) => {
      console.info('get current IR mode response:', response);
      if (response.success) {
        try {
          let mode;
          if (response.data && typeof response.data === 'object') {
            mode = response.data.ir_mode || response.data.mode;
          } else if (typeof response.data === 'number') {
            mode = response.data;
          }

          if (mode !== undefined) {
            console.log('current IR mode:', mode);

            // 如果不是注册模式，设置为注册模式
            if (mode !== IR_MODE.REGISTER) {
              setMode(IR_MODE.REGISTER);
            }
          }
        } catch (error) {
          console.error('parse IR mode data failed:', error);
        }
      } else {
        console.error('get IR mode failed:', response.message);
      }
    });
  };

  // 订阅学习数据
  const subscribeIRDataChanges = () => {
    subscribeIRData(hub3DeviceId, (response) => {
      if (response.success) {
        console.log('received learning data, size:', response.data.data ? response.data.data.length : 0);
        if (matchedRemotes.length === 0) {
          setIsSearching(true);
        }
        if (!response.data.data || response.data.data.length <= 50) {
          console.log('learning data is empty, continue waiting...');
          setTimeout(() => {
            setIsLearningMode(true);
            setMode(IR_MODE.REGISTER);
          }, 500);
          return;
        }
        setIsLearningMode(false);
        setMode(IR_MODE.CONTROL);
        // 调用匹配API
        matchRemote(response.data.data, parseInt(remote.type), remote.model, (matchResponse) => {
          setIsLearningMode(true);
          setMode(IR_MODE.REGISTER);
          setMatchFailed(!matchResponse.success);
          if (matchResponse.success) {
            console.log('match successful:', matchResponse);
            const matchedList = parseMatchResults(matchResponse.data.matches, parseInt(remote.type));
            // const matchedList = matchResponse.data.matches
            if (matchedList.length === 0) {
              console.log('no match results found');
            } else {
              console.log('match results list:', matchedList);
              setMatchedRemotes(matchedList);
            }
            setIsSearching(false);
          } else {
            console.error('match failed:', matchResponse.message);
            setIsSearching(false);
            console.log('match failed, continue auto matching');
          }
        });
      } else {
        console.error('subscribe learning data failed:', response.message);
        setIsConnected(false);
        setIsLearningMode(true);
        setMode(IR_MODE.REGISTER);
      }
    });
  };

  // 解析匹配结果
  const parseMatchResults = (data, type) => {
    try {
      if (data) {
        return data.map((item) => {
          const controlType = item.controlType || {};
          const model = controlType.model || '';
          const alias = controlType.alias || '';
          const direction = controlType.direction || '';
          const brandCode = item.companyCode || -1;
          const bestMatchPercentage = item.bestMatchPercentage || 0;
          const matchPercent = `${bestMatchPercentage.toFixed(2)}%`;

          const irRemote = {
            model,
            alias,
            uuid: undefined,
            state: null,
            timestamp: Date.now(),
            type,
            code: brandCode,
            keys: null,
            direction,
          };

          return {
            irRemote,
            matchPercent,
          };
        });
      }
      return [];
    } catch (error) {
      console.error('parse match results failed:', error);
      operationFailed('pages/personal/devices/wifi-module/ir/remote-match/index.parseMatchResults', error);
      return [];
    }
  };

  // 开始自动匹配
  const startAutoMatch = () => {
    console.log('start auto match');
    setIsLearningMode(true);
    setIsConnected(true);
    subscribeIRModeChanges();
    subscribeIRDataChanges();
    setMode(IR_MODE.REGISTER);
  };

  // 停止自动匹配
  const stopAutoMatch = () => {
    console.log('stop auto match');
    setIsLearningMode(false);
    unsubscribeIRData(hub3DeviceId);
    unsubscribeIRMode(hub3DeviceId);
    setMode(IR_MODE.CONTROL);
  };

  const handleRemoteSelect = (selectedRemote) => {
    console.log('selectedRemote:', selectedRemote);

    const matchData = {
      selectedRemote: selectedRemote,
      matchedRemotes: matchedRemotes,
      fromAutoMatch: true,
      timestamp: Date.now(),
    };
    sessionStorage.setItem('autoMatchResult', JSON.stringify(matchData));
    back();
  };

  // 组件挂载时开始自动匹配
  useEffect(() => {
    if (hub3DeviceId && remote.type && remote.model) {
      // 如果有已存在的搜索结果，直接显示
      if (existingResults.length > 0) {
        setMatchedRemotes(existingResults);
      }
      setIsSearching(true);
      startAutoMatch();
    }

    // 组件卸载时停止自动匹配
    return () => {
      console.log('component unmount, stop auto match');
      stopAutoMatch();
    };
  }, []);

  return (
    <Card
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        ...frameSx,
      }}
    >
      <PageHeader onBack={showBack ? goBack : undefined} title={remote.model} />
      {!isConnected && <StatusBar text={t('pages.ir.remote.networkError')} top={0} />}

      <CardContent
        sx={{
          ...contentSx,
          flex: 1,
          pt: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          minHeight: 0,
          pb: '0 !important',
        }}
      >
        <Box sx={{ flexShrink: 0 }}>
          <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
            <Box
              component="img"
              src={irMatchImage}
              alt=""
              sx={{
                width: '100%',
                height: 150,
                maxWidth: 300,
                objectFit: 'contain',
                ...illustrationSx,
              }}
            />
          </Box>

          <Typography variant="body1" sx={{ mb: 2, px: 1 }}>
            {t('pages.ir.remote.matchInstruction')}
          </Typography>
        </Box>

        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {isSearching && matchedRemotes.length === 0 && (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                flex: 1,
                gap: 2,
              }}
            >
              <CircularProgress />
              <Typography variant="body2" color="text.secondary">
                {t('pages.ir.remote.matchingRemote', { type: getDeviceTypeName() })}
              </Typography>
            </Box>
          )}

          {matchedRemotes.length > 0 && (
            <Box
              sx={{
                flex: 1,
                overflowY: 'auto',
                minHeight: 0,
                ...scrollSx,
              }}
            >
              <List sx={{ padding: 0 }}>
                {matchedRemotes.map((item, index) => (
                  <ListItem
                    key={index}
                    sx={{
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      minHeight: 56,
                      px: 2,
                      py: 1.5,
                      borderBottom: index < matchedRemotes.length - 1 ? '1px solid' : 'none',
                      borderColor: 'divider',
                      '&:hover': {
                        backgroundColor: 'action.hover',
                      },
                    }}
                    onClick={() => handleRemoteSelect(item)}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        width: '100%',
                      }}
                    >
                      <Typography
                        variant="body1"
                        sx={{
                          fontWeight: 'medium',
                          flex: 1,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          mr: 2,
                          lineHeight: 1.5,
                        }}
                      >
                        {item.irRemote.alias || item.irRemote.model}
                      </Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{
                          flexShrink: 0,
                          lineHeight: 1.5,
                        }}
                      >
                        {item.matchPercent}
                      </Typography>
                    </Box>
                  </ListItem>
                ))}
              </List>
            </Box>
          )}

          {!isSearching && !matchFailed && matchedRemotes.length === 0 && (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                flex: 1,
                gap: 2,
              }}
            >
              <Typography variant="body2" color="text.secondary">
                {t('pages.ir.remote.noMatchResults', { type: getDeviceTypeName() })}
              </Typography>
            </Box>
          )}
        </Box>
      </CardContent>
      <RemoteFooter source="HXD" />
    </Card>
  );
};

export default RemoteMatch;
