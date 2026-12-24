import useAssistantControl from '@/hooks/useAssistantControl';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Box, Typography, Divider, List, ListItem, ListItemText, ListItemIcon } from '@mui/material';
import { MoreHoriz, Add as AddIcon } from '@mui/icons-material';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useTranslation } from 'react-i18next';
import { gConfig } from '@/constants/gConfig';
import { iotRequest } from '@/hooks/useIotCallbackRegistry';
import CheckTable from './biz/CheckTable';
import { gUtils } from '@/utils/gUtils';
import { useSettingsNavigate } from '@/components/settingsSubPage';
import { PATHS } from '@/routes/manifest';
import { useOperationFailed } from '@/hooks/useFailureToast';

const MobileBindDevice = ({ device: currentDevice, editable = true }) => {
  const { gIot, gManageDevice, setCustomModalOpen, setModalContent, customModalOpen } = useContext(GlobalStateContext);
  const bindRow = useAssistantControl(editable ? 'hubBind' : null);
  const upgradeList = useAssistantControl(editable ? 'hubUpgrade' : null);
  const operationFailed = useOperationFailed();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const { t } = useTranslation();
  const navigate = useSettingsNavigate();
  const singleLineTextSx = {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };

  const sourceDevices = useMemo(
    () => (gManageDevice.companyDevices.length > 0 ? gManageDevice.companyDevices : gManageDevice.userDevices),
    [gManageDevice.companyDevices, gManageDevice.userDevices]
  );

  const devices = useMemo(() => {
    const sesameDevices = currentDevice?.stateInfo?.sesameDevices ?? [];
    if (sesameDevices.length < 1) return [];
    if (typeof sesameDevices[0] === 'object') {
      return sesameDevices;
    }
    return sesameDevices.map(
      (deviceUUID) =>
        gManageDevice.companyDevices.find((it) => it.deviceUUID?.toUpperCase() === deviceUUID?.toUpperCase()) || {
          deviceUUID,
        }
    );
  }, [currentDevice, gManageDevice.companyDevices]);

  const canAddSesameDevice = useMemo(() => {
    return sourceDevices.filter((it) => {
      if (!gUtils.canWifiModuleControl(it.deviceModel) || parseInt(it.keyLevel) > 1) {
        return false;
      }
      if (devices.length < 1) {
        return true;
      }
      return !devices.some((d) => d.deviceUUID?.toUpperCase() === it.deviceUUID?.toUpperCase());
    });
  }, [devices, sourceDevices]);

  const onAddSesameButtonClickHandler = () => {
    setAddOpen(true);
    if (gManageDevice.userDevices.length < 1) {
      gManageDevice.getUserDevices();
    }
    setCustomModalOpen(true);
  };
  useEffect(() => {
    if (!customModalOpen && addOpen) setAddOpen(false);
  }, [customModalOpen, addOpen]);

  useEffect(() => {
    if (!addOpen) return;
    setModalContent(
      <CheckTable
        loadingAble
        title={t('contacts.selectDevices')}
        selectableRows={'single'}
        data={canAddSesameDevice}
        handleCheck={handleCheck}
      />
    );
  }, [addOpen, canAddSesameDevice]);

  // The Hub answers on its own UUID with the list it now holds; the answer carries no result code.
  const performSesameOperation = (cmdCode, deviceData, onSuccess) =>
    iotRequest(cmdCode, currentDevice.deviceUUID, () =>
      gIot.sendCommandToHub3WithConnectionId({
        device_id: currentDevice.deviceUUID,
        cmd: cmdCode,
        secretKey: currentDevice.secretKey,
        iotPayload: {
          sesameId: deviceData.deviceUUID,
          // 固件删除时只比对 UUID，不需要密钥
          ssmSecKa: cmdCode === gConfig.cmdCode.SSM3_ITEM_ADD_SESAME ? deviceData.secretKey : undefined,
          nickName: deviceData.deviceName,
          deviceModel: deviceData.deviceModel,
        },
      })
    )
      .then((data) => {
        console.log(`[${cmdCode}]`, currentDevice.deviceUUID, data);
        //调查 iot 时序，为何立即取状态不对应
        setTimeout(() => {
          gManageDevice.getDeviceStatus(currentDevice.deviceUUID);
        }, 3000);
        onSuccess && onSuccess(data);
      })
      .catch((error) => operationFailed('components/MobileBindDevice.performSesameOperation', error));

  const handleCheck = (selectedItems, cb) => {
    performSesameOperation(gConfig.cmdCode.SSM3_ITEM_ADD_SESAME, selectedItems[0], () =>
      setCustomModalOpen(false)
    ).finally(() => cb && cb());
  };

  const onDelSesameButtonClickHandler = (selectedItem) => {
    performSesameOperation(gConfig.cmdCode.SSM3_ITEM_REMOVE_SESAME, selectedItem);
  };

  const handleOSUpdateClick = (device) => {
    setDrawerOpen(false);
    const url = new URL(window.location.href);
    const searchParams = new URLSearchParams(url.search);
    searchParams.set('ssmUUID', device.deviceUUID);
    navigate(`${PATHS.hub.ssmUpgrade}?${searchParams.toString()}`);
  };

  return (
    <Box
      ref={upgradeList}
      sx={{
        width: '100%',
      }}
    >
      {!editable && devices?.length < 1 && (
        <Typography color="info.light" sx={{ py: 1 }}>
          {t('pages.sesameAccessControlDevice.index.NoResult')}
        </Typography>
      )}
      <List disablePadding>
        {devices.map((device, index) => (
          <React.Fragment key={`${device.deviceUUID}${index}`}>
            <ListItem
              sx={{ px: 0 }}
              onClick={() => {
                if (!editable) return;
                handleOSUpdateClick(device);
              }}
            >
              <ListItemText
                sx={{ minWidth: 0 }}
                primary={<Typography sx={singleLineTextSx}>{device.deviceName || device.deviceUUID}</Typography>}
              />
              {editable && (
                <ListItemIcon
                  sx={{ minWidth: 'auto' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDevice(device);
                    setDrawerOpen(true);
                  }}
                >
                  <MoreHoriz />
                </ListItemIcon>
              )}
            </ListItem>
          </React.Fragment>
        ))}
        {editable && (
          <>
            {devices?.length > 0 && <Divider sx={{ opacity: 0.4 }} />}
            <ListItem ref={bindRow} onClick={() => onAddSesameButtonClickHandler()} sx={{ px: 0 }}>
              <ListItemText
                sx={{ minWidth: 0 }}
                primary={
                  <Typography sx={singleLineTextSx}>{t('pages.sesameAccessControlDevice.index.AddSesame')}</Typography>
                }
              />
              <ListItemIcon sx={{ minWidth: 'auto' }}>
                <AddIcon />
              </ListItemIcon>
            </ListItem>
          </>
        )}
      </List>
      <ActionMenu
        open={drawerOpen}
        title={selectedDevice?.deviceName || selectedDevice?.deviceUUID}
        onClose={() => setDrawerOpen(false)}
      >
        <ActionMenuItem onClick={() => handleOSUpdateClick(selectedDevice)}>
          {t('pages.sesameAccessControlDevice.index.OSUpdate')}
        </ActionMenuItem>
        <ActionMenuItem
          danger
          onClick={() => {
            setDrawerOpen(false);
            onDelSesameButtonClickHandler(selectedDevice);
          }}
        >
          {t('pages.ir.remote.delete')}
        </ActionMenuItem>
      </ActionMenu>
    </Box>
  );
};
export default MobileBindDevice;
