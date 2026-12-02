import BackButton from '@/components/BackButton';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { Box, ListItem, ListItemText, Select, MenuItem } from '@mui/material';
import { ios } from '@/theme/appHomeStyle';
import MobileQRCodeDialog from './MobileQRCodeDialog';
import { biz3utils } from '@/utils/biz3utils';
import { useTranslation } from 'react-i18next';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';

const MobileDeviceShareQRCode = () => {
  const { gManageGroup, gStripe, gManageDevice } = useContext(GlobalStateContext);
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

  useEffect(() => {
    if (!deviceUUID) return;
    const device = gManageDevice.companyDevices.find((d) => d.deviceUUID === deviceUUID) || gManageDevice.deviceStatus;
    if (device) {
      setCurrentDeviceKey(device);
      return;
    }
    gManageDevice.getDeviceStatus(deviceUUID);
  }, [deviceUUID, gManageDevice.companyDevices, gManageDevice.deviceStatus]);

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

  const handleRoleChange = useCallback((event) => {
    setSelectedRole(event.target.value);
  }, []);

  const handleQRCodeSecureChange = useCallback((event) => {
    qrCodeURLs.current = {};
    setIsQRCodeSecure(event.target.checked);
  }, []);

  if (selectedRole === undefined) return null;
  return (
    <Box sx={{ width: '100%', minHeight: '100vh', bgcolor: ios.background }}>
      {!gStripe.isFromApp && (
        <Box sx={{ display: 'flex', alignItems: 'center', pt: 1, pl: 2 }}>
          <BackButton onClick={() => back()} disableRipple />
        </Box>
      )}
      <MobileQRCodeDialog
        qrCodeUrl={dataURL}
        userName={deviceName}
        fullScreen
        title={t('pages.sesameAccessControlDevice.index.AddDeviceKeyByScan')}
        onEncryptChange={handleQRCodeSecureChange}
      >
        {/* 分享哪一级的钥匙：只能选自己这一级和更低的 */}
        <ListItem>
          <ListItemText primary={t('deviceMember.permission')} />
          <Select
            variant="standard"
            disableUnderline
            value={selectedRole}
            onChange={handleRoleChange}
            sx={{ fontSize: 17, color: ios.secondaryLabel, '& .MuiSelect-select': { py: 0, textAlign: 'right' } }}
          >
            {roleOptions.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </Select>
        </ListItem>
      </MobileQRCodeDialog>
    </Box>
  );
};

export default MobileDeviceShareQRCode;
