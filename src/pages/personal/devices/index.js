import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createSearchParams, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Box } from '@mui/material';
import DeviceDetailPanel from '@/components/DeviceDetailPanel';
import { DetailPanelContext } from '@/components/detailPanelContext';
import { SesameNavIcon } from '@/components/biz/layout/navIcons';
import MasterDetail, { useMasterDetail } from '@/components/MasterDetail';
import { biz3utils } from '@/utils/biz3utils';
import { gUtils } from '@/utils/gUtils';
import GenericDeviceListContainer from '@/components/biz/device/GenericDeviceListContainer';
import AddSheet from '@/components/biz/device/AddSheet';
import { DevicesEmpty } from '@/components/personal/SesameDeviceList';
import CheckTable from '@/components/biz/CheckTable';
import { SheetAction, SheetLabel, sheetCardSx } from '@/components/Sheet';
import { useNavigateUtils } from '@/hooks/useNavigateUtils';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { useTranslation } from 'react-i18next';
import { isAppHome } from '@/services/deviceService';

// all: the personal space's list of every device; doors / authenticators: the company space's two menus.
const categories = {
  all: { devices: (m) => m.companyDevices, sortable: true, share: true },
  doors: {
    devices: (m) => m.filteredSsmDevices,
    importable: (m) => m.canChoosedSsmDevices,
    share: true,
    download: true,
  },
  authenticators: {
    devices: (m) => m.filteredAccessControlDevices,
    importable: (m) => m.canChoosedAccessControlDevices,
    download: true,
  },
};

const Devices = ({ category = 'all' }) => {
  const location = useLocation();
  const config = categories[category];

  const { gManageDevice, gManageGroup, gIot, setModalContent, setCustomModalOpen } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const addSheetRef = useRef(null);
  const { navigateToDeviceDetail, navigateToDeviceShare } = useNavigateUtils();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const masterDetail = useMasterDetail();
  const selectedUUID = masterDetail ? searchParams.get('deviceUUID') : null;
  const ssmDevices = config.devices(gManageDevice);
  const [orderRollback, setOrderRollback] = useState(0);
  // A new array makes the list drop the order a row was dragged into.
  const listDevices = useMemo(() => [...ssmDevices], [ssmDevices, orderRollback]);

  const handleOpenModal = useCallback(() => {
    if (!config.importable) return;
    setModalContent(
      <CheckTable
        loadingAble
        title={t('manage.devices.selectToImport')}
        selectableRows={'multiple'}
        data={config.importable(gManageDevice)}
        handleCheck={handleCheck}
      />
    );
    setCustomModalOpen(true);
  }, [config, gManageDevice, setModalContent, setCustomModalOpen, t]);

  const handleCheck = useCallback(
    (is, cb) => {
      gManageDevice.addSesameDevicesToBiz3(is, (res) => {
        if (res.success) setCustomModalOpen(false);
        cb && cb(res);
      });
    },
    [gManageDevice, setCustomModalOpen]
  );

  const canSelectedDevices = useMemo(() => {
    return ssmDevices.filter((it) => parseInt(it.keyLevel) < 2);
  }, [ssmDevices]);

  const onChooseSesameClickHandler = (cb) => {
    setModalContent(
      <CheckTable
        title={t('contacts.selectDevices')}
        selectableRows={'multiple'}
        data={canSelectedDevices}
        handleCheck={(it) => {
          setCustomModalOpen(false);
          cb(it);
        }}
      />
    );
    setCustomModalOpen(true);
  };

  const addDeviceComp = useMemo(
    () => (
      <>
        <Box>
          <SheetLabel>{t('manage.devices.addNew')}</SheetLabel>
          <Box sx={sheetCardSx}>
            <SheetAction component="label">
              {t('contacts.addByQr')}
              <input
                type="file"
                hidden
                onChange={(e) => {
                  const fileInput = e.target;
                  const fail = (error) => {
                    addSheetRef.current.handleClose();
                    operationFailed('pages/personal/devices/index.readQrcodeUrl', error, t('contacts.qrReadFailed'));
                    fileInput.value = '';
                  };
                  // 1) 解码图片得到二维码 URL（qrToken）
                  biz3utils.readQrcodeUrl(e.target.files[0], (err, qrUrl) => {
                    if (!qrUrl) {
                      fail(err);
                      return;
                    }
                    // 2) 先去服务端换取真正的二维码内容（对齐 app 的 redeem 流程）
                    gManageGroup.redeemQRToken(qrUrl, (res) => {
                      addSheetRef.current.handleClose();
                      if (!res.success) {
                        operationFailed('pages/personal/devices/index.redeemQRToken', res, t('appHome.qrRedeemFailed'));
                        fileInput.value = '';
                        return;
                      }
                      const redeemedUrl = res?.success ? res?.data : null;
                      // 3) 从换取的内容解析设备信息
                      const qrKeyInfo = redeemedUrl ? biz3utils.parseDeviceKeyFromUrl(redeemedUrl) : null;
                      if (!qrKeyInfo) {
                        operationFailed(
                          'pages/personal/devices/index.parseDeviceKeyFromUrl',
                          undefined,
                          t('contacts.qrReadFailed')
                        );
                        fileInput.value = '';
                        return;
                      }
                      // Given a callback, a reply that never comes is reported as a failure.
                      gManageDevice.addSesameDevicesToBiz3([qrKeyInfo], () => {});
                      fileInput.value = '';
                    });
                  });
                }}
              />
            </SheetAction>
            {config.importable && (
              <SheetAction
                onClick={() => {
                  handleOpenModal();
                  addSheetRef.current.handleClose();
                }}
              >
                {t('pages.sesameAccessControlDevice.index.PersonallyRegisteredDevices')}
              </SheetAction>
            )}
          </Box>
        </Box>
        {config.share && (
          <Box>
            <SheetLabel>{t('manage.share.issueKey')}</SheetLabel>
            <Box sx={sheetCardSx}>
              <SheetAction
                onClick={() => {
                  addSheetRef.current.handleClose();
                  onChooseSesameClickHandler((selectedItems) => {
                    if (selectedItems.length < 1) return;
                    navigateToDeviceShare(selectedItems.map((item) => item.deviceUUID).join(','));
                  });
                }}
              >
                {t('contacts.selectDevices')}
              </SheetAction>
            </Box>
          </Box>
        )}
        {config.download && (
          <Box>
            <SheetLabel>{t('manage.devices.fileDownload')}</SheetLabel>
            <Box sx={sheetCardSx}>
              <SheetAction
                onClick={() => {
                  addSheetRef.current.handleClose();
                  gUtils.csvUtils.downloadLists(ssmDevices);
                }}
              >
                {t('manage.devices.csvDownload')}
              </SheetAction>
              <SheetAction
                onClick={() => {
                  addSheetRef.current.handleClose();
                  gUtils.csvUtils.downloadLists(ssmDevices, false);
                }}
              >
                {t('manage.devices.excelDownload')}
              </SheetAction>
            </Box>
          </Box>
        )}
      </>
    ),
    [
      config,
      operationFailed,
      gManageDevice,
      t,
      handleOpenModal,
      onChooseSesameClickHandler,
      navigateToDeviceShare,
      ssmDevices,
    ]
  );

  const handleDragEnd = useCallback(
    (newData, _, newIndex) => {
      if (!ssmDevices.some((device) => device.orderKey)) return;
      const moved = newData[newIndex];
      if (!moved) return;
      const prevKey = newData
        .slice(0, newIndex)
        .reverse()
        .find((device) => device.orderKey)?.orderKey;
      const nextKey = newData.slice(newIndex + 1).find((device) => device.orderKey)?.orderKey;
      gManageDevice.updateDeviceOrderKey(
        { subUUID: moved.subUUID, deviceUUID: moved.deviceUUID, prevKey, nextKey },
        (res) => {
          if (!res.success) setOrderRollback((count) => count + 1);
        },
        newData.map((device) => device.deviceUUID)
      );
    },
    [gManageDevice, ssmDevices]
  );

  // The selection replaces the list's history entry, so back leaves the list as before.
  const selectDevice = useCallback(
    (device, state) => {
      navigate(
        {
          pathname: location.pathname,
          search: device
            ? createSearchParams({
                deviceUUID: device.deviceUUID,
                keyLevel: device.keyLevel,
                deviceModel: device.deviceModel,
                deviceName: device.deviceName,
              }).toString()
            : '',
        },
        { replace: true, state }
      );
    },
    [navigate, location.pathname]
  );

  const handleItemClick = useCallback(
    (device) => {
      if (masterDetail) selectDevice(device);
      else navigateToDeviceDetail(device);
    },
    [masterDetail, selectDevice, navigateToDeviceDetail]
  );

  // Removed devices can linger in the list until it refreshes; never pick one of them.
  const removedUUIDs = useRef([]);
  const firstDevice = ssmDevices.find((device) => !removedUUIDs.current.includes(device.deviceUUID));
  useEffect(() => {
    if (masterDetail && !selectedUUID && firstDevice) selectDevice(firstDevice, { defaultFor: location.key });
  }, [masterDetail, selectedUUID, firstDevice?.deviceUUID]);

  const panel = useMemo(
    () => ({
      onRemoved: (deviceUUID) => {
        removedUUIDs.current.push(deviceUUID);
        selectDevice(null);
      },
    }),
    [selectDevice]
  );

  const canDrag = config.sortable && ssmDevices.some((device) => device.orderKey);
  const dragEndHandler = canDrag ? handleDragEnd : undefined;

  // The APP adds devices from its own screen, so the list has no add button there.
  const addSheet = isAppHome ? undefined : addDeviceComp;

  // No device to show, and no search box: a spinner until the list has been read, then the hint alone.
  if (!gManageDevice.companyDevices.length) {
    return (
      <AddSheet ref={addSheetRef} popupComponent={addSheet}>
        <DevicesEmpty
          loading={!gManageDevice.devicesLoaded}
          onAdd={addSheet && (() => addSheetRef.current.handleOpen())}
        />
      </AddSheet>
    );
  }

  const list = (
    <GenericDeviceListContainer
      ref={addSheetRef}
      dataSource={listDevices}
      onDragEnd={dragEndHandler}
      onItemClick={handleItemClick}
      popupComponent={addSheet}
      gIot={gIot}
      selectedUUID={selectedUUID}
    />
  );

  return (
    <>
      {masterDetail ? (
        <MasterDetail
          list={list}
          placeholder={<SesameNavIcon size={72} />}
          panel={
            selectedUUID && (
              <DetailPanelContext.Provider value={panel}>
                <DeviceDetailPanel />
              </DetailPanelContext.Provider>
            )
          }
        />
      ) : (
        list
      )}
    </>
  );
};

export default Devices;
