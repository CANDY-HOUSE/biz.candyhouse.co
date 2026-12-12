import React, { useContext, useState, useMemo, useCallback } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { gUtils } from '@/utils/gUtils';
import CheckTable from './biz/CheckTable';
import { Cmac } from '@/utils/Cmac';
import KeyLevelSelector from './biz/KeyLevelSelector';
import MobileDeviceUsers from './MobileDeviceUsers';
import { useTranslation } from 'react-i18next';
import { NameSheet } from './Sheet';
import MobileQRCodeDialog from './MobileQRCodeDialog';
import { biz3utils } from '@/utils/biz3utils';
import BlurOverlay from './BlurOverlay';
import { useSettingsSearchParams } from '@/components/settingsSubPage';
import { useOperationFailed } from '@/hooks/useFailureToast';

// Modal content lives in global state; read employees here so async results remain reactive.
function DeviceUserSelection({ users, ...props }) {
  const { gManageEmployee } = useContext(GlobalStateContext);
  const data = gManageEmployee.employees.Items.filter((item) => !users.some((user) => user.subUUID === item.subUUID));
  return <CheckTable {...props} data={data} />;
}

export default function DeviceUserList({ deviceUUID: propDeviceUUID, defaultManageMode = false }) {
  const { gManageGroup, gStripe, setCustomModalOpen, setModalContent, gManageEmployee, gManageDevice } =
    useContext(GlobalStateContext);
  const [users, setUsers] = useState([]);
  const [searchParams] = useSettingsSearchParams();
  const searchDeviceUUID = searchParams.get('deviceUUID');
  const deviceUUID = propDeviceUUID || searchDeviceUUID;
  const keyLevel = searchParams.get('keyLevel');
  const { t } = useTranslation();
  const operationFailed = useOperationFailed();
  const [qrDialog, setQrDialog] = useState({ open: false, url: '', user: null });
  const [hasMore, setHasMore] = useState(false);

  const getDeviceUser = (deviceUUID, limit) => {
    gManageGroup.getDeviceEmployeeKeys({ deviceUUID, limit }, (resp) => {
      if (!resp.success) return;
      setHasMore(resp.hasMore);
      let userList = resp.data.map((item) => {
        let data = t('bizui.deviceUser.alwaysAvailable');
        if (item.keyLevel === 2) {
          if (item.startAt && item.endAt) {
            data = gUtils.getStartTimeEndTime(item);
          }
        } else {
          data = '';
        }
        return { ...item, msgdata: data };
      });
      const currentUserIndex = userList.findIndex((user) => user.subUUID === gStripe.customerInfo.subUUID);
      if (currentUserIndex > -1) {
        const [currentUser] = userList.splice(currentUserIndex, 1);
        userList.unshift(currentUser);
      }
      setUsers(userList);
    });
  };

  const currentDevice = useMemo(() => {
    return (
      gManageDevice.companyDevices.find((device) => device.deviceUUID === deviceUUID) || gManageDevice.deviceStatus
    );
  }, [deviceUUID, gManageDevice.companyDevices, gManageDevice.deviceStatus]);

  // 通过机型来判断是否显示用户小部件，不再仅通过uuid（Hub3 pro UUID 格式与旧 Hub 3 不同）
  const deviceModel = currentDevice?.deviceModel || searchParams.get('deviceModel') || '';
  const showUserWidget = Boolean(deviceModel) && !gUtils.isWifiModel(deviceModel);

  const fetchCanSelectUsers = (isManageMode) => {
    if (isManageMode) {
      gManageEmployee.getEmployees();
      gManageDevice.getDeviceStatus(deviceUUID);
    }
    getDeviceUser(deviceUUID, isManageMode ? 0 : 5);
  };

  const chooseKeyLevel = (items) => {
    setModalContent(
      <KeyLevelSelector
        showOwnerOption={users.find((it) => it.subUUID === gStripe.customerInfo.subUUID)?.keyLevel === 0}
        onConfirm={(keyLevel, cb, validTime) => {
          const device = currentDevice;
          const param = { ...device };
          delete param['stateInfo'];
          const allItems = items.flatMap((user) => {
            return {
              ...param,
              rank: 0,
              ...user,
              keyLevel,
              ...validTime,
            };
          });
          gManageGroup.shareDeviceKeysToEmployees(allItems, (res) => {
            cb && cb();
            if (!res.success) return;
            setCustomModalOpen(false);
            getDeviceUser(deviceUUID);
          });
        }}
      />
    );
  };

  const onAddButtonClickHandler = () => {
    setCustomModalOpen(true);
    setModalContent(
      <DeviceUserSelection
        users={users}
        title={t('bizui.deviceUser.selectUsers')}
        member
        selectableRows={'multiple'}
        handleCheck={chooseKeyLevel}
      />
    );
  };

  const onRemoveUser = async (user) => {
    let data = {};
    if (user.guestKeyId?.length > 0) {
      const device = currentDevice;
      let randomTag;
      try {
        randomTag = await Cmac.cmacTime(device.secretKey);
      } catch (error) {
        operationFailed('components/DeviceUserList.onRemoveUser', error);
        return;
      }
      data = {
        guestKeyId: user.guestKeyId,
        randomTag,
        deviceUUID,
      };
    } else {
      data = {
        subUUID: user.subUUID,
        deviceUUID,
      };
    }
    gManageGroup.removeEmployeeDeviceKey(data, (res) => {
      res.success && getDeviceUser(deviceUUID);
    });
  };

  /* 改訪客鑰匙的名字：{ open, user, name, busy }。關掉只把 open 設回 false，內容留著陪彈窗淡出 */
  const [renaming, setRenaming] = useState({ open: false });
  const patchRenaming = (patch) => setRenaming((current) => ({ ...current, ...patch }));
  const saveGuestTag = () => {
    const { user, name } = renaming;
    patchRenaming({ busy: true });
    gManageGroup.updateGuestKeyTag({ deviceUUID, guestKeyId: user.guestKeyId, keyName: name }, (res) => {
      patchRenaming({ busy: false, open: !res.success });
      if (!res.success) return;
      setUsers((preState) =>
        preState.map((it) => (it.guestKeyId === user.guestKeyId ? { ...it, employeeName: name } : it))
      );
    });
  };

  const onShareGuestQRCode = useCallback(
    (selectedUser, isSecure = true) => {
      gManageGroup.generateQRToken(
        {
          deviceUUID,
          keyLevel: selectedUser.keyLevel,
          guestKeyId: selectedUser.guestKeyId,
          name: selectedUser.employeeName,
          ...(!isSecure && { isSecure: false }),
        },
        (res) => {
          if (!res.success) {
            console.error('Failed to generate QR token');
            return;
          }
          biz3utils.writeQrcode(res.data?.qrToken, (ins) => {
            const url = ins.toDataURL(10, 0);
            setQrDialog({ open: true, url, user: selectedUser });
          });
        }
      );
    },
    [gManageGroup, deviceUUID]
  );

  const handleShareGuestQRCode = useCallback(
    (selectedUser) => {
      onShareGuestQRCode(selectedUser, true);
    },
    [onShareGuestQRCode]
  );

  const handleQRCodeSecureChange = useCallback(
    (event) => {
      const isSecure = event.target.checked;
      setQrDialog((preState) => ({ ...preState, url: '' }));
      if (qrDialog.user) {
        onShareGuestQRCode(qrDialog.user, isSecure);
      }
    },
    [onShareGuestQRCode, qrDialog.user]
  );

  const disableInteraction = useMemo(() => {
    return parseInt(keyLevel) === 2;
  }, [keyLevel]);

  return (
    <BlurOverlay enabled={disableInteraction}>
      <MobileDeviceUsers
        showType={showUserWidget ? 'widget' : ''}
        gStrip={gStripe}
        users={users}
        fetchUserAndDevices={fetchCanSelectUsers}
        onAddClickHandler={onAddButtonClickHandler}
        onRemoveUser={onRemoveUser}
        onModifyGuestTag={(user) => setRenaming({ open: true, user, name: user.employeeName, busy: false })}
        onShareGuestQRCode={handleShareGuestQRCode}
        gManageEmployee={gManageEmployee}
        defaultManageMode={defaultManageMode}
        hasMore={hasMore}
      />
      <NameSheet
        open={renaming.open}
        title={t('pages.sesameAccessControlDevice.index.ModifyGuestKeyTag')}
        value={renaming.name ?? ''}
        busy={renaming.busy}
        canConfirm={!!renaming.name && renaming.name !== renaming.user?.employeeName}
        onChange={(name) => patchRenaming({ name })}
        onClose={() => patchRenaming({ open: false })}
        onConfirm={saveGuestTag}
      />
      <MobileQRCodeDialog
        open={qrDialog.open}
        qrCodeUrl={qrDialog.url}
        title={t('pages.sesameAccessControlDevice.index.AddDeviceKeyByScan')}
        subtitle={t('pages.sesameAccessControlDevice.index.AddDeviceKeyByScanHint')}
        userName={currentDevice?.deviceName}
        onEncryptChange={handleQRCodeSecureChange}
        onClose={() => {
          setQrDialog((preState) => ({ ...preState, open: false }));
          getDeviceUser(deviceUUID);
        }}
      />
    </BlurOverlay>
  );
}
