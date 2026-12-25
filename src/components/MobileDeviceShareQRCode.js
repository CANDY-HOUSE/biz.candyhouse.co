import PageHeader from '@/components/PageHeader';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { Box, ListItem, ListItemText } from '@mui/material';
import Segmented from '@/components/Segmented';
import MobileQRCodeDialog from './MobileQRCodeDialog';
import { biz3utils } from '@/utils/biz3utils';
import { useTranslation } from 'react-i18next';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';
import { isAppHome } from '@/services/deviceService';
import { useDevice } from '@/hooks/useDevice';

const MobileDeviceShareQRCode = () => {
  const { gManageGroup, gManageDevice } = useContext(GlobalStateContext);
  const [searchParams] = useSettingsSearchParams();
  const deviceUUID = searchParams.get('deviceUUID');
  const deviceName = searchParams.get('deviceName');
  const [selectedRole, setSelectedRole] = useState();
  const { t } = useTranslation();
  const [dataURL, setDataURL] = useState(null);
  const [isQRCodeSecure, setIsQRCodeSecure] = useState(true);
  const qrCodeURLs = useRef({});
  const [roleOptions, setRoleOptions] = useState([]);
  const [currentDeviceKey, setCurrentDeviceKey] = useState({});
  const back = useSettingsBack();
  const listed = useDevice(deviceUUID);

  useEffect(() => {
    if (!deviceUUID) return;
    const device = listed || gManageDevice.deviceStatus;
    if (device) {
      setCurrentDeviceKey(device);
      return;
    }
    gManageDevice.getDeviceStatus(deviceUUID);
  }, [deviceUUID, listed, gManageDevice.deviceStatus]);

  useEffect(() => {
    if (!currentDeviceKey) {
      return;
    }
    setSelectedRole(currentDeviceKey.keyLevel);
    const allRoleOptions = [
      { value: 0, label: t('deviceMember.role.owner') },
      { value: 1, label: t('deviceMember.role.manager') },
      { value: 2, label: t('deviceMember.role.guest') },
    ];
    const availableOptions = allRoleOptions.filter((option) => option.value >= currentDeviceKey.keyLevel);
    setRoleOptions(availableOptions);
  }, [currentDeviceKey]);

  const generateQRCode = useCallback(
    async (cb) => {
      let qrCodeURL = '';
      switch (selectedRole) {
        case 0:
        case 1:
        case 2:
          try {
            qrCodeURL = await new Promise((resolve, reject) => {
              gManageGroup.generateQRToken(
                {
                  deviceUUID,
                  keyLevel: selectedRole,
                  ...(!isQRCodeSecure && { isSecure: false }),
                },
                (res) => {
                  if (!res.success) {
                    reject(new Error('Failed to generate QR token'));
                    return;
                  }
                  resolve(res.data?.qrToken);
                }
              );
            });
          } catch (error) {
            console.error('Error generating QR token:', error);
            return;
          }
          break;
        default:
          break;
      }
      cb && cb(qrCodeURL);
    },
    [selectedRole, currentDeviceKey, deviceUUID, isQRCodeSecure]
  );

  const writeQrcode = useCallback((qrCodeURL) => {
    biz3utils.writeQrcode(qrCodeURL, (ins) => {
      if (ins) {
        const url = ins.toDataURL(10, 0);
        setDataURL(url);
      }
    });
  }, []);

  useEffect(() => {
    if (selectedRole === null) {
      return;
    }
    setDataURL(null);
    const cachedURL = qrCodeURLs.current[selectedRole];
    if (cachedURL) {
      writeQrcode(cachedURL);
      return;
    }
    generateQRCode((qrCodeURL) => {
      if (qrCodeURL) {
        qrCodeURLs.current[selectedRole] = qrCodeURL;
      }
      writeQrcode(qrCodeURL);
    });
  }, [selectedRole, currentDeviceKey, isQRCodeSecure, generateQRCode, writeQrcode]);

  const handleQRCodeSecureChange = useCallback((event) => {
    qrCodeURLs.current = {};
    setIsQRCodeSecure(event.target.checked);
  }, []);

  if (selectedRole === undefined) return null;
  return (
    <Box>
      {!isAppHome && <PageHeader onBack={back} />}
      <MobileQRCodeDialog
        qrCodeUrl={dataURL}
        userName={deviceName}
        fullScreen
        title={t('pages.sesameAccessControlDevice.index.AddDeviceKeyByScan')}
        onEncryptChange={handleQRCodeSecureChange}
      >
        {/* 分享哪一級的鑰匙：只能選自己這一級和更低的 */}
        <ListItem sx={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}>
          <ListItemText primary={t('deviceMember.permission')} />
          <Segmented fill value={selectedRole} options={roleOptions} onChange={setSelectedRole} />
        </ListItem>
      </MobileQRCodeDialog>
    </Box>
  );
};

export default MobileDeviceShareQRCode;
