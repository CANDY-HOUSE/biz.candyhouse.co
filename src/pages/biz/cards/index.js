import React, { useState, useContext, useEffect, useRef, useMemo } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import CheckTable from '@/components/biz/CheckTable';
import AddIcCard from '@/components/biz/device/AddIcCard';
import DataTable from '@/components/biz/device/DataTable';
import { DataTableColumns } from '@/components/biz/device/DataTableColumns';
import { biz3utils } from '@/utils/biz3utils';
import { gConfig } from '@constants/gConfig';
import { useTranslation } from 'react-i18next';
import { createSearchParams, useNavigate } from 'react-router-dom';
import useOperateIoT from '@hooks/useOperateIoT';
import { Buffer } from 'buffer';
import { registerIotCallback, unregisterIotCallback } from '@hooks/useIotCallbackRegistry';
import useNfcCardUploader from '@/hooks/TouchProDataBufferUploader/useNfcCardUploader';
import AddSheet from '@/components/biz/device/AddSheet';
import { sesameTouchProAuthType } from '@constants/sesameTouchProAuthType';
import { PATHS } from '@/routes/manifest';
import { gUtils } from '@/utils/gUtils';
import useSearch from '@/hooks/useSearch';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { cloudCallback } from '@/services/cloudCallback';

export default function Cards() {
  const addIcCardRef = useRef(null); // 创建 ref
  const addSheetRef = useRef(null);
  const { t } = useTranslation(); // i18n
  const { gManageDevice, gManageAuthData, setCustomModalOpen, setModalContent, gManageEmployee, gMediaType } =
    useContext(GlobalStateContext);
  const navigate = useNavigate();
  const [chooseOpen, setChooseOpen] = useState(false);
  const [touchList, setTouchList] = useState([]);
  const [refreshTb, setRefreshTb] = useState(0x111);
  const [tbSelect, setTbSelect] = useState([]);
  const ref = useRef(null);
  const [recentAddedCards, setRecentAddedCards] = useState([]);
  const { sendCmd } = useOperateIoT();
  const { uploadCardBatch, uploadState } = useNfcCardUploader(sendCmd);
  const operationFailed = useOperationFailed();

  useEffect(() => {
    if (gManageDevice.filteredAccessControlDevices.length > 0) {
      gManageAuthData.fetchNfcCards();
    }
  }, [gManageDevice.filteredAccessControlDevices.length]);

  const cardModeSetCallback = async (deviceUUID, data) => {
    console.log('cardModeSetCallback', deviceUUID, data, data.op, data.status);
    // 调用 AddIcCard 的 setReadCardContent 方法
    if (data.op === gConfig.cmdCode.SSM_OS3_CARD_MODE_SET) {
      console.log(`设备 ${deviceUUID} 卡片模式设置成功`);
      addIcCardRef.current?.setReadCardContent(data.status);
    }
  };
  registerIotCallback(gConfig.cmdCode.SSM_OS3_CARD_MODE_SET, cardModeSetCallback);
  const handleCheck = async (devices, cb) => {
    try {
      for (const card of tbSelect) {
        for (const device of devices) {
          console.log(`处理: 设备 ${device.deviceUUID} 的卡片 ${card.cardID}`);
          // 准备发送数据
          const payload = biz3utils.buildPayloadCardAdd({ cardID: card.cardID });
          let cmd = {
            topic: `stp${device.deviceUUID}cmd`,
            payload: Buffer.from(payload).toString('base64'),
            op: gConfig.cmdCode.SSM_OS3_CARD_ADD,
          };
          const cardInfo = await gManageAuthData.waitCardChange(device.deviceUUID, card.cardID, () => sendCmd(cmd));
          const param = {
            cardID: cardInfo.cardID,
            name: card.name || '',
            cardNameUUID: cardInfo.nameUUID || '',
            timestamp: new Date().getTime(),
            cardType: cardInfo.cardType || '',
            stpDeviceUUID: device.deviceUUID,
          };
          await cloudCallback((done) => gManageAuthData.updateCardName(param, done));
          console.log(`成功添加卡片: ${card.cardID} 到设备: ${device.deviceUUID}`);
          // 延迟处理下一项，给设备一些恢复时间
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    } catch (error) {
      operationFailed('pages/biz/cards.link', error);
      cb && cb();
      return;
    }
    console.log('所有卡片处理完成');
    setTbSelect([]);
    cb && cb();
    setCustomModalOpen(false);
    setRefreshTb((prev) => prev + 1);
  };

  const uniqueCards = useMemo(() => {
    const uniqueCardsMap = new Map();
    gManageAuthData.nfcCards.forEach((item) => {
      const existingCard = uniqueCardsMap.get(item.cardID);
      if (!existingCard) {
        uniqueCardsMap.set(item.cardID, item);
      } else {
        if (item.timestamp < existingCard.timestamp) {
          uniqueCardsMap.set(item.cardID, item);
        }
      }
    });
    return Array.from(uniqueCardsMap.values());
  }, [gManageAuthData.nfcCards]);
  const { rows: tbData, setQuery } = useSearch(uniqueCards, (item) => [
    item.name,
    gManageEmployee.findEmployeeById(item.subUUID)?.employeeName,
    item.cardID,
    biz3utils.formatCardID(item.cardID),
  ]);

  const handleOpenModalCsv = (call) => {
    setModalContent(
      <CheckTable
        title={t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice')}
        selectableRows={'multiple'}
        data={canChoosedAcDevices}
        handleCheck={(devices) => {
          setCustomModalOpen(false);
          if (call) call(devices);
        }}
        isWifi={true}
      />
    );
    setCustomModalOpen(true);
  };

  const handleOpenModalChoose = (call) => {
    setModalContent(
      <CheckTable
        loadingAble
        title={t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice')}
        selectableRows={'multiple'}
        data={canChoosedAcDevices}
        handleCheck={(devices, cb) => {
          call && call(devices, cb);
        }}
        isWifi={true}
      />
    );
    setCustomModalOpen(true);
  };

  const canChoosedAcDevices = useMemo(() => {
    return gManageDevice.filteredAccessControlDevices.filter((item) => item.stateInfo?.wifiState !== false);
  }, [gManageDevice.filteredAccessControlDevices]);

  const bindOpenModalChoose = (_items) => {
    setModalContent(
      <CheckTable
        loadingAble
        title={t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice')}
        selectableRows={'multiple'}
        data={canChoosedAcDevices}
        handleCheck={handleCheck}
        isWifi={true}
      />
    );
    setCustomModalOpen(true);
  };

  const handleDeleteData = async (cards) => {
    handleOpenModalChoose(async (devices, cb) => {
      try {
        for (const device of devices) {
          await gManageAuthData.sendDelCardsCmd(device.deviceUUID, cards);
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      } catch (error) {
        operationFailed('pages/biz/cards.delete', error);
        cb && cb(false);
        return;
      }
      cb && cb(true);
      setCustomModalOpen(false);
    });
  };

  const handleCSVData = async (data) => {
    console.log('csv数据', data);
    let list = [];
    let isError = false;
    gUtils.csvUtils.normalizeCsvRows(data, gUtils.csvUtils.importFields.cards).forEach((item) => {
      if (item.id || item.ID || item.cardID) {
        let obj = {
          cardID: item.id || item.ID || item.cardID,
          nameUUID: item.cardName || item.name || '',
          cardType: item.cardType || '02',
        };
        if (item.user) {
          let member = gManageEmployee.employees.Items.find((it) => it.subUUID === item.user);
          if (member) {
            obj.memberID = member.subUUID;
          }
        }
        if (obj.cardID) {
          list.push(obj);
        }
      } else {
        isError = true;
      }
    });
    if (isError || list.length === 0) {
      operationFailed('pages/biz/cards.csv', undefined, t('csv.cards.invalid'));
      return;
    }
    handleOpenModalCsv(async (devices) => {
      try {
        for (const device of devices) {
          console.log(`开始处理设备: ${device.deviceUUID}`);
          const firmwareDataList = biz3utils.buildNameUUIDMappedDataList(list);
          const uploadedData = await uploadCardBatch({
            deviceUUID: device.deviceUUID,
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
          console.log(`设备 ${device.deviceUUID} 处理完成`);
          addSheetRef.current?.handleClose();
        }
        console.log('所有设备处理完毕');
      } catch (error) {
        operationFailed('pages/biz/cards.csv', error);
      }
    });
  };

  const processedCardOperations = new Set();
  const cardChangeCallback = async (deviceUUID, data) => {
    console.log('cardChangeCallback', deviceUUID, data);
    if (touchList.length < 1) {
      return;
    }
    if (!data || typeof data !== 'object' || !data.c) {
      return;
    }
    const cardInfo = biz3utils.parseHexStrToCardInfo(data.c);
    const cardID = cardInfo.cardID;
    const deviceSet = new Set(touchList.map((d) => d.deviceUUID));
    const sortedDevices = Array.from(deviceSet).sort().join('_');
    const operationId = `${cardID}_${sortedDevices}`;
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
    const needAddedDevices = touchList.filter((item) => item.deviceUUID !== deviceUUID);
    try {
      for (const item of needAddedDevices) {
        const payload = biz3utils.buildPayloadCardAdd({ cardID });
        let base64 = Buffer.from(payload).toString('base64');
        let cmd = {
          topic: `stp${item.deviceUUID}cmd`,
          payload: base64,
          op: gConfig.cmdCode.SSM_OS3_CARD_ADD,
        };
        await sendCmd(cmd);
      }
    } catch (error) {
      operationFailed('pages/biz/cards.addToReaders', error);
    }
  };

  const recentlyAddedCards = useMemo(() => {
    if (recentAddedCards.length < 1) {
      return [];
    }
    return tbData.filter((item) => recentAddedCards.includes(item.cardID));
  }, [recentAddedCards, tbData]);

  useEffect(() => {
    return () => {
      processedCardOperations.clear();
    };
  }, []);

  const handleCarSetInputMode = async (isInput) => {
    try {
      for (const item of touchList) {
        await sendCmd(
          biz3utils.buildPayloadModeSet({ uuid: item.deviceUUID, type: sesameTouchProAuthType.card, insertOn: isInput })
        );
      }
    } catch (error) {
      operationFailed('pages/biz/cards.modeSet', error);
      if (isInput) return;
    }
    setRecentAddedCards([]);
    processedCardOperations.clear();
    if (isInput) {
      registerIotCallback(gConfig.cmdCode.SSM_OS3_CARD_CHANGE, cardChangeCallback);
    } else {
      unregisterIotCallback(gConfig.cmdCode.SSM_OS3_CARD_CHANGE);
    }
  };

  const addIcCardComponent = useMemo(
    () => (
      <AddIcCard
        ref={addIcCardRef} // 传递 ref
        isShowCsv={!gMediaType.isMobile}
        csvLoading={uploadState !== 'Idle'}
        mdatas={recentlyAddedCards}
        setTouchList={setTouchList}
        touchList={touchList}
        setCsvData={(data) => {
          handleCSVData(data);
        }}
        chooseOpenHold={chooseOpen}
        setChooseOpenHold={setChooseOpen}
        goSet={async (isChoose) => {
          handleCarSetInputMode(isChoose);
        }}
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
    [gMediaType.isMobile, uploadState, recentlyAddedCards, touchList, chooseOpen]
  );

  return (
    <AddSheet
      ref={addSheetRef}
      maxWidth="sm"
      popupComponent={addIcCardComponent}
      onClose={() => {
        handleCarSetInputMode(false);
        setTouchList([]);
      }}
    >
      <DataTable
        wholePage
        data={tbData}
        loading={!gManageAuthData.cardsLoaded}
        callBind={bindOpenModalChoose}
        refreshTb={refreshTb}
        columns={DataTableColumns.cardColumns({
          isMobile: gMediaType.isMobile,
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
            search: createSearchParams({ did: tbData[index].cardID }).toString(),
          });
        }}
        callDelData={(items) => {
          handleDeleteData(items);
        }}
        callSelects={(lists) => {
          setTbSelect(lists);
        }}
        callSearch={setQuery}
        searchPlaceholder={t('search.cards')}
      />
    </AddSheet>
  );
}
