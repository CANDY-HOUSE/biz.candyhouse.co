import PageHeader from '@/components/PageHeader';
import React, { useContext } from 'react';
import EditableText from './EditableText';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { Box, List, ListItem, ListItemText } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { appEvent } from '@/services/appNavigation';
import { useSettingsBack, useSettingsSearchParams } from '@/components/settingsSubPage';
import SettingsGroup from './SettingsGroup';

const MobileDeviceModifyName = () => {
  const { gManageDevice, gStripe } = useContext(GlobalStateContext);
  const [searchParams] = useSettingsSearchParams();
  const deviceUUID = searchParams.get('deviceUUID');
  const deviceName = searchParams.get('deviceName') || '';
  const { t } = useTranslation();
  const back = useSettingsBack();

  return (
    <Box>
      <PageHeader onBack={back} />
      <SettingsGroup header={t('deviceMember.modifyDeviceNameHint')} sx={{ pt: '16px' }}>
        <List disablePadding>
          <ListItem>
            <ListItemText primary={t('deviceMember.editName')} />
            <EditableText
              assistantTarget="deviceRename"
              deviceUUID={deviceUUID}
              key={deviceUUID}
              initialValue={deviceName}
              onSave={async (newValue, callback) => {
                if (!newValue || !callback) {
                  return;
                }
                gManageDevice.updateDeviceName(
                  {
                    subUUID: gStripe.customerInfo.subUUID,
                    deviceUUID: deviceUUID,
                    deviceName: newValue,
                  },
                  (res) => {
                    callback(res.success, res);
                    res.success && appEvent('app-refresh');
                  }
                );
              }}
            />
          </ListItem>
        </List>
      </SettingsGroup>
    </Box>
  );
};

export default MobileDeviceModifyName;
