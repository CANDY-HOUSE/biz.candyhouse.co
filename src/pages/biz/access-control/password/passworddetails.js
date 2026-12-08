import React, { useCallback, useContext, useMemo } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import CheckTable from '@/components/biz/CheckTable';
import { wordConfig, wordLabel } from '@constants/wordConfig';
import { useTranslation } from 'react-i18next';
import { biz3utils } from '@/utils/biz3utils';
import useOperateIoT from '@hooks/useOperateIoT';
import CardInfoDisplay, { DetailGroup, DetailPage, DetailRow } from '@/components/biz/device/CardDeviceInfo';
import EditableText from '@/components/EditableText';
import { gConfig } from '@constants/gConfig';
import { Buffer } from 'buffer';
import { iotRequest } from '@hooks/useIotCallbackRegistry';
import { gUtils } from '@/utils/gUtils';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { cloudCallback } from '@/services/cloudCallback';

export default function PasswordDetails() {
  const { t } = useTranslation(); // i18n
  const back = useSettingsBack();
  const [searchParams, setSearchParams] = useSettingsSearchParams();
  const did = searchParams.get('did') || '';
  const uuid = searchParams.get('uuid') || '';
  const { gManageDevice, setCustomModalOpen, setModalContent, gManageAuthData } = useContext(GlobalStateContext);
  const { sendCmd } = useOperateIoT();
  const operationFailed = useOperationFailed();

  const passcodes = useMemo(() => {
    return gManageAuthData.findPasscodesByPasscodeID(did).sort((a, b) => a.timestamp - b.timestamp);
  }, [gManageAuthData.passcodes, did]);

  const passcodeDetail = useMemo(() => {
    return {
      [wordConfig.touchCertEquipment]: passcodes.map((it) => {
        return {
          title: gManageDevice.findTouchName(it.deviceID),
          value: it.name,
          rawData: it,
        };
      }),
    };
  }, [passcodes]);

  const handleOpenModal = () => {
    let value = gManageDevice.filteredAccessControlDevices.filter(
      (item) => gUtils.canPasswordControl(item.deviceModel) && !passcodes[0].uuids.some((it) => it === item.deviceUUID)
    );
    setModalContent(
      <CheckTable
        loadingAble
        title={t('pages.sesameAccessControlDevice.index.SelectAuthenticationDevice')}
        selectableRows={'multiple'}
        data={value}
        handleCheck={handleCheck}
        isWifi={true}
      />
    );
    setCustomModalOpen(true);
  };

  const handleCheck = async (items, cb) => {
    console.log('items', items);
    const { passwordID, name } = passcodes[0];
    try {
      const payload = biz3utils.buildPayloadPasscodeAdd({ password: passwordID });
      for (const item of items) {
        const passcodeInfo = await gManageAuthData.waitPasscodeChange(item.deviceUUID, passwordID, () =>
          sendCmd({
            topic: `stp${item.deviceUUID}cmd`,
            payload: Buffer.from(payload).toString('base64'),
            op: gConfig.cmdCode.SSM_OS3_PASSCODE_ADD,
          })
        );
        await cloudCallback((done) => updatePasscodeItem({ ...passcodeInfo, name }, done));
      }
    } catch (error) {
      operationFailed('pages/biz/access-control/password/passworddetails.link', error);
      cb && cb();
      return;
    }
    cb && cb();
    setCustomModalOpen(false);
  };

  const sendPasscodeDeleteToSesameTouchPro = async (passcode) => {
    let passcodeID = biz3utils.hexStringToUint8Array(passcode.passwordID);
    let payloadSize = 1 + passcodeID.length;
    let payloadU8A = new Uint8Array(payloadSize);
    payloadU8A[0] = gConfig.cmdCode.SSM_OS3_PASSCODE_DELETE;
    payloadU8A.set(passcodeID, 1);
    let payload = Buffer.from(payloadU8A).toString('base64');
    let cmd = {
      topic: `stp${passcode.deviceID}cmd`,
      payload,
      op: gConfig.cmdCode.SSM_OS3_PASSCODE_DELETE,
    };
    await sendCmd(cmd);
  };

  const sendPasscodeValueChangeToSesameTouchPro = useCallback(
    async (newPasscode, passwordItem) => {
      // code + old + new
      const newPasscodeIDBuff = biz3utils.hexStringToUint8Array(biz3utils.formatPasscodeID(newPasscode));
      const oldPasscodeIDBuff = biz3utils.hexStringToUint8Array(did);
      let payloadSize = 1 + 1 + oldPasscodeIDBuff.length + newPasscodeIDBuff.length;
      let payloadU8A = new Uint8Array(payloadSize);
      payloadU8A[0] = gConfig.cmdCode.STP_ITEM_CODE_PASSCODE_CHANGE_VALUE;
      payloadU8A[1] = oldPasscodeIDBuff.length;
      payloadU8A.set(oldPasscodeIDBuff, 2);
      payloadU8A.set(newPasscodeIDBuff, oldPasscodeIDBuff.length + 2);
      console.log('will send payload', payloadU8A);
      await sendCmd({
        topic: `stp${passwordItem.deviceID}cmd`,
        payload: Buffer.from(payloadU8A).toString('base64'),
        op: gConfig.cmdCode.STP_ITEM_CODE_PASSCODE_CHANGE_VALUE,
      });
    },
    [did]
  );

  const sendChangeCodeToSesameTouchPros = async (newVal, cb) => {
    const devicePasscodes = [...passcodes];
    let failure = null;
    for (const item of devicePasscodes) {
      try {
        await iotRequest(gConfig.cmdCode.SSM_OS3_PASSCODE_CHANGE, item.deviceID, () =>
          sendPasscodeValueChangeToSesameTouchPro(newVal, item)
        );
        console.log(`设备 ${item.deviceUUID} 的密码已成功更新`);
      } catch (error) {
        console.error(`设备 ${item.deviceUUID} 更新密码失败:`, error);
        failure = failure || error;
      }
    }
    // 开始刷新页面
    refreshPasswords(devicePasscodes, () => {
      if (failure) {
        operationFailed('pages/biz/access-control/password/passworddetails.changeValue', failure);
        cb && cb(false);
        return;
      }
      cb && cb(true);
      handleChangeDid(biz3utils.formatPasscodeID(newVal));
    });
  };

  const handleChangeDid = (newDid) => {
    const next = new URLSearchParams(searchParams);
    next.set('did', newDid);
    setSearchParams(next, { replace: true });
  };

  const refreshPasswords = async (devicePasscodes, cb) => {
    for (const item of devicePasscodes) {
      const device = gManageDevice.filteredAccessControlDevices.find((it) => it.deviceUUID === item.deviceID);
      if (!Boolean(device?.stateInfo?.wm2State)) {
        continue;
      }
      gManageAuthData.clearPasswords(item.deviceID, (res) => {
        if (!res.success) return;
        gManageAuthData
          .getAllPasscodes(item.deviceID)
          .catch((error) => operationFailed('pages/biz/access-control/password/passworddetails.refresh', error));
      });
      // [eddy todo] 将来以 服务端 SQS 队列
      await new Promise((resolve) => setTimeout(resolve, 6000));
    }
    cb && cb();
  };

  const updatePasscodeItem = (passcodeInfo, cb) => {
    const param = {
      keyBoardPassCode: passcodeInfo.passwordID,
      name: passcodeInfo.name || '',
      keyBoardPassCodeNameUUID: passcodeInfo.nameUUID || '',
      timestamp: new Date().getTime(),
      type: passcodeInfo.passwordType || '',
      stpDeviceUUID: uuid,
    };
    gManageAuthData.updatePasswordName(param, (resp) => {
      cb && cb(resp);
    });
  };

  return (
    <DetailPage title={wordLabel(t, wordConfig.touchPinNumber)} onBack={back}>
      <DetailGroup>
        <DetailRow label={wordLabel(t, wordConfig.touchPinNumber)}>
          <EditableText
            initialValue={biz3utils.convertHexPairsToDecimal(did)}
            onSave={(newValue, callback) => {
              const val = newValue.trim().replace(/\D/g, '');
              sendChangeCodeToSesameTouchPros(val, callback);
            }}
          />
        </DetailRow>
      </DetailGroup>
      <CardInfoDisplay
        data={passcodeDetail}
        onEdit={(label, newValue, index, callback) => {
          if (label === wordConfig.touchPinNumber) {
            return;
          }
          const cardItem = passcodes[index] || {};
          const param = {
            keyBoardPassCode: cardItem.passwordID,
            name: newValue,
            keyBoardPassCodeNameUUID: cardItem.nameUUID || '',
            timestamp: new Date().getTime(),
            type: cardItem.passwordType || '',
            stpDeviceUUID: cardItem.deviceID,
          };
          gManageAuthData.updatePasswordName(param, (resp) => callback(resp.success));
        }}
        onDelete={(label, index) => {
          sendPasscodeDeleteToSesameTouchPro(passcodes[index]).catch((error) =>
            operationFailed('pages/biz/access-control/password/passworddetails.delete', error)
          );
        }}
        onAdd={handleOpenModal}
      />
    </DetailPage>
  );
}
