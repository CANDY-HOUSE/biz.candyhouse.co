import React, { useState, useContext, useEffect, useRef, useMemo } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import CfpheaderCards from '@/components/biz/CfpHeaderCards';
import DataTable from '@/components/biz/device/DataTable';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { CfpMsg } from '@/components/biz/device/CfpMsg';
import { createSearchParams } from 'react-router-dom';
import { gConfig } from '@constants/gConfig';
import useOperateIoT from '@hooks/useOperateIoT';
import { registerIotCallback, unregisterIotCallback } from '@hooks/useIotCallbackRegistry';
import { biz3utils } from '@/utils/biz3utils';
import useNfcCardUploader from '@/hooks/TouchProDataBufferUploader/useNfcCardUploader';
import AddSheet from '@/components/biz/device/AddSheet';
import { sesameTouchProAuthType } from '@constants/sesameTouchProAuthType';
import { gUtils } from '@/utils/gUtils';
import { Backdrop, CircularProgress } from '@mui/material';
import useStpDeviceCardsExport from '@hooks/useStpDeviceCardsExport';
import { PATHS } from '@/routes/manifest';
import { useTranslation } from 'react-i18next';
import { useSettingsBack, useSettingsLocationState, useSettingsNavigate } from '@/components/settingsSubPage';
import useSearch from '@/hooks/useSearch';
import { credentialLabels } from '@/services/peripheralSettings';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { cloudCallback } from '@/services/cloudCallback';

export default function VCards() {
  const cfpheaderCardsRef = useRef(null); // 根据刷卡机报告的 录入/验证 状态， 在子组件里 更新UI，
  const addSheetRef = useRef(null);
  const navigate = useSettingsNavigate();
  const back = useSettingsBack();
  const { t } = useTranslation();
  const state = useSettingsLocationState();
  const { gManageAuthData, gManageDevice, setCustomModalOpen, setModalContent, gManageEmployee, gMediaType } =
    useContext(GlobalStateContext);

  const ref = useRef(null);
  const [recentAddedCards, setRecentAddedCards] = useState([]);
  const { sendCmd } = useOperateIoT();

  const { uploadCardBatch, uploadState } = useNfcCardUploader(sendCmd);
  const { isExporting, exportCards } = useStpDeviceCardsExport();
  const operationFailed = useOperationFailed();

  useEffect(() => {
    if (gManageDevice.filteredAccessControlDevices.length > 0) {
      gManageAuthData.fetchNfcCards();
    }
  }, [gManageDevice.filteredAccessControlDevices.length]);

  const nfcCards = useMemo(() => {
    return gManageAuthData.nfcCards
      .filter((item) => item.deviceID === state.uuid)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [gManageAuthData.nfcCards]);
  const { rows: tableData, setQuery } = useSearch(nfcCards, (item) => [
    item.name,
    gManageEmployee.findEmployeeById(item.subUUID)?.employeeName,
    item.cardID,
    biz3utils.formatCardID(item.cardID),
  ]);

  useEffect(() => {
    if (!gManageAuthData.nfcCardFetchState.done) {
      return;
    }
    const device = gManageDevice.filteredAccessControlDevices.find((item) => item.deviceUUID === state.uuid);
    if (!device) {
      return;
    }
    if (device.stateInfo?.cards_num !== nfcCards.length) {
      refreshCards();
    }
  }, [gManageAuthData.nfcCardFetchState.done]);

  const showMessage = async (msg) => {
    setModalContent(
      <CfpMsg
        msg={msg}
        onClick={() => {
          setCustomModalOpen(false);
        }}
      />
    );
    setCustomModalOpen(true);
  };

  const showError = async () => {
    showMessage(t('csv.cards.invalid'));
  };

  // 导出该认证机器上曾经用过的全部卡片（数据来自 nfc_card 表，不是设备当前的卡片列表）
  const handleExportAllCards = async (format) => {
    try {
      const count = await exportCards(state.uuid, format);
      if (count === 0) {
        showMessage(t('csv.export.noUsedCards'));
      }
    } catch (error) {
      operationFailed('pages/biz/access-control/cards.exportAll', error, t('csv.export.fetchCardsFailed'));
    }
  };

  const cardModeSetCallback = async (deviceUUID, data) => {
    console.log('cardModeSetCallback', deviceUUID, data, data.op, data.status);
    // 调用 CfpheaderCards 的 setReadCardContent 方法
    if (data.op === gConfig.cmdCode.SSM_OS3_CARD_MODE_SET && data.stpUUID === state.uuid) {
      console.log(`设备 ${deviceUUID} 卡片模式设置成功`);
      cfpheaderCardsRef.current?.setReadCardContent(data.status);
    }
  };

  registerIotCallback(gConfig.cmdCode.SSM_OS3_CARD_MODE_SET, cardModeSetCallback);

  const sendDataToSesameTouchPro = async (list) => {
    console.log('[cards][sendDataToSesameTouchPro] list:', list);
    // 输入验证
    if (!Array.isArray(list) || list.length === 0) {
      console.warn('[cards][sendDataToSesameTouchPro] Invalid input: list must be a non-empty array');
      showError();
      return;
    }
    const firmwareDataList = biz3utils.buildNameUUIDMappedDataList(list);
    try {
      const uploadedData = await uploadCardBatch({
        deviceUUID: state.uuid,
        list: firmwareDataList,
      });
      const serverList = uploadedData.list.map((item) => ({
        ...item,
        nameUUID: biz3utils.insertUUIDIsolationCharacter(item.nameUUID.toLowerCase()),
      }));
      await cloudCallback((cb) =>
        gManageAuthData.postCards({
          deviceUUID: uploadedData.deviceUUID,
          list: serverList,
          cb,
        })
      );
    } catch (error) {
      operationFailed('pages/biz/access-control/cards.csv', error);
    }
  };

  const processedCardOperations = new Set();
  const cardChangeCallback = async (deviceUUID, data) => {
    console.log('cardChangeCallback', deviceUUID, data);
    if (!data || typeof data !== 'object' || !data.c) {
      return;
    }
    const { cardID } = biz3utils.parseHexStrToCardInfo(data.c);
    const operationId = `${cardID}`;
    if (processedCardOperations.has(operationId)) {
      console.log(`操作 ${operationId} 已处理，跳过`);
      return;
    }
    processedCardOperations.add(operationId);
    setRecentAddedCards((prevState) => {
      if (prevState.includes(cardID)) {
        return prevState;
      } else {
        return [...prevState, cardID];
      }
    });
  };

  const recentlyAddedCards = useMemo(() => {
    if (recentAddedCards.length < 1) {
      return [];
    }
    return tableData.filter((item) => recentAddedCards.includes(item.cardID));
  }, [recentAddedCards, tableData]);

  const refreshCards = () => {
    if (wifiStateTrue) {
      gManageAuthData.clearCards(state.uuid, (res) => {
        if (!res.success) return;
        gManageAuthData
          .getAllCards(state.uuid)
          .catch((error) => operationFailed('pages/biz/access-control/cards.refresh', error));
      });
    }
  };

  const wifiStateTrue = useMemo(() => {
    const device = gManageDevice.filteredAccessControlDevices.find((item) => item.deviceUUID === state.uuid);
    return Boolean(device?.stateInfo?.wm2State);
  }, [state.uuid, gManageDevice.filteredAccessControlDevices]);

  const handleCarSetInputMode = async (isChoose) => {
    try {
      await sendCmd(
        biz3utils.buildPayloadModeSet({ uuid: state.uuid, type: sesameTouchProAuthType.card, insertOn: isChoose })
      );
    } catch (error) {
      operationFailed('pages/biz/access-control/cards.modeSet', error);
      if (isChoose) return;
    }
    setRecentAddedCards([]);
    processedCardOperations.clear();
    if (isChoose) {
      registerIotCallback(gConfig.cmdCode.SSM_OS3_CARD_CHANGE, cardChangeCallback);
    } else {
      unregisterIotCallback(gConfig.cmdCode.SSM_OS3_CARD_CHANGE);
    }
  };

  const addIcCardComponent = useMemo(
    () => (
      <CfpheaderCards
        ref={cfpheaderCardsRef}
        isShowCsv={!gMediaType.isMobile}
        csvLoading={uploadState !== 'Idle'}
        csvData={async (data) => {
          console.log('csv添加数据', data);
          setCustomModalOpen(false);
          if (gManageDevice.getWifiState(state.uuid)) {
            let list = [];
            let isCardIDExist = true;
            gUtils.csvUtils.normalizeCsvRows(data, gUtils.csvUtils.importFields.cards).forEach((item) => {
              let data = {};
              if (item.id || item.ID || item.cardID) {
                data.cardID = item.id || item.ID || item.cardID;
                data.nameUUID = String(item.cardName || item.name || '');
                data.cardType = item.cardType || '02';
                if (item.user) {
                  let member = gManageEmployee.employees.Items.find((it) => it.subUUID === item.user);
                  if (member) {
                    data.memberID = member.subUUID;
                  }
                }
                list.push(data);
              } else {
                isCardIDExist = false;
              }
            });
            console.log('list', list);
            console.log('isCardIDExist', isCardIDExist);
            if (isCardIDExist === true) {
              await sendDataToSesameTouchPro(list);
            } else {
              console.log('当前数据', 'erro');
              showError();
            }
          }
        }}
        data={gUtils.authText.fontCfpCards}
        goSet={async (isChoose) => {
          handleCarSetInputMode(isChoose);
        }}
        mdatas={recentlyAddedCards}
        addCard={(d) => {
          const param = {
            cardID: d.cardID,
            name: d.name,
            cardNameUUID: d.nameUUID,
            ownerSubUUID: d.memberID,
            timestamp: new Date().getTime(),
            cardType: d.cardType || '',
            stpDeviceUUID: d.deviceID,
          };
          // Cfpupload 点「登録」时已把这一行拿掉：没存成就换一个新数组，让它把这一行放回来。
          const settle = (res) =>
            setRecentAddedCards((prevState) =>
              res.success ? prevState.filter((cardID) => cardID !== d.cardID) : [...prevState]
            );
          gManageAuthData.updateCardName(param, (res) => {
            if (!res.success) {
              settle(res);
              return;
            }
            gManageAuthData.updateCardOwner(param, settle);
          });
        }}
      />
    ),
    [
      gMediaType.isMobile,
      uploadState,
      state.uuid,
      gUtils.authText.fontCfpCards,
      recentlyAddedCards,
      gManageEmployee.employees.Items,
    ]
  );

  return (
    <>
      <AddSheet
        ref={addSheetRef}
        maxWidth="sm"
        popupComponent={addIcCardComponent}
        onClose={() => {
          handleCarSetInputMode(false);
        }}
      >
        <DataTable
          credentialExport={{ type: 'cards', onExportAll: handleExportAllCards, isExporting }}
          data={tableData}
          loading={!gManageAuthData.cardsLoaded}
          isBind={false}
          isBack={true}
          onBack={back}
          text={t(`accessCtl.auth.${credentialLabels.card}`)}
          columns={DataTableColumns.cardColumns({
            gManageEmployee: gManageEmployee,
            click: () => {},
            ref: ref,
            listDevices: gManageDevice.filteredAccessControlDevices,
          })}
          callAdd={() => {
            addSheetRef.current.handleOpen();
          }}
          callRowClick={(index) => {
            navigate({
              pathname: PATHS.cards.details,
              search: createSearchParams({ did: tableData[index].cardID }).toString(),
            });
          }}
          callDelData={(items) => {
            console.log('删除数据', items);
            gManageDevice.getWifiState(state.uuid) &&
              gManageAuthData
                .sendDelCardsCmd(state.uuid, items)
                .catch((error) => operationFailed('pages/biz/access-control/cards.delete', error));
          }}
          callSearch={setQuery}
          searchPlaceholder={t('search.cards')}
          callRefresh={
            wifiStateTrue
              ? (_e) => {
                  refreshCards();
                }
              : null
          }
        />
      </AddSheet>
      <Backdrop
        sx={{
          color: '#fff',
          zIndex: (theme) => theme.zIndex.drawer + 1,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
        open={isExporting}
      >
        <CircularProgress />
        <div>{t('csv.export.downloadingCards')}</div>
      </Backdrop>
    </>
  );
}
