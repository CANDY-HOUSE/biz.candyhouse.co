import ActionMenu, { ActionMenuItem } from './ActionMenu';
import { isScriptBotModel, saveBotScript } from '@/services/botScripts';
import { cloudCallback } from '@/services/cloudCallback';
import { deviceService, isAppHome } from '@/services/deviceService';
import { guestDevices, forgetGuestDevice } from '@/services/guestDevices';
import { rememberRemovedDevice } from '@/services/removedDevices';
import { ListItem, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useCallback, useContext, useState } from 'react';
import { DetailPanelContext } from './detailPanelContext';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { biz3utils } from '@/utils/biz3utils';
import { useNavigate } from 'react-router-dom';
import { ios } from '@/theme/appHomeStyle';
import SettingsGroup from './SettingsGroup';
import { useOperationFailed } from '@/hooks/useFailureToast';

const MobileRemoveDevice = ({ deviceUUID, subUUID, deviceName, showHint = true, named = false }) => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [removeLoading, setRemoveLoading] = useState(false);
  const navigate = useNavigate();
  const panel = useContext(DetailPanelContext);

  const requestRefresh = useCallback(() => {
    if (isAppHome) {
      biz3utils.triggerBridge({ action: 'requestRefreshApp' });
      navigate({ pathname: '/', search: '?appHome=1&fromType=app' }, { replace: true });
      return;
    }
    if (
      biz3utils.triggerBridge({
        action: 'requestRefreshApp',
      })
    ) {
      biz3utils.triggerBridge({
        action: 'requestDestroySelf',
      });
    } else if (panel) {
      panel.onRemoved(deviceUUID);
    } else {
      navigate(-1);
    }
  }, [navigate, panel, deviceUUID]);

  return (
    <>
      <SettingsGroup footer={showHint && t('pages.sesameAccessControlDevice.index.DropKeyDesc', { deviceName })}>
        <ListItem
          onClick={() => setDrawerOpen(true)}
          sx={{ justifyContent: 'center', cursor: 'pointer', '&:active': { bgcolor: ios.pressed } }}
        >
          <Typography sx={{ fontSize: 17, color: ios.red }}>
            {named ? t('lockExtras.deleteName', { deviceName }) : t('pages.ir.remote.delete')}
          </Typography>
        </ListItem>
      </SettingsGroup>
      <ActionMenu open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        <ActionMenuItem
          danger
          busy={removeLoading}
          onClick={() => {
            setRemoveLoading(true);
            const target = gManageDevice.companyDevices.find(
              (item) => item.deviceUUID?.toUpperCase() === deviceUUID.toUpperCase()
            );
            const remove = () =>
              gManageDevice.removeSesameDevices(
                [
                  {
                    deviceUUID,
                    subUUID,
                  },
                ],
                async (res) => {
                  try {
                    if (!res.success) return;
                    if (isAppHome) {
                      await deviceService.request('dropDevice', { deviceUUID });
                      // Removing does not reset the device; let the registration page show it greyed out
                      if (target?.keyLevel === 0) rememberRemovedDevice(deviceUUID);
                      deviceService
                        .request('pushInfo')
                        .then(({ data }) =>
                          cloudCallback((cb) =>
                            gManageDevice.switchDeviceNotify(
                              { pushToken: data.pushToken, deviceUUID, enablePush: false },
                              cb
                            )
                          )
                        )
                        .catch(() => {});
                      guestDevices()
                        .filter(
                          (item) =>
                            item.deviceUUID.toUpperCase() === deviceUUID.toUpperCase() && item.subUUID === subUUID
                        )
                        .forEach(forgetGuestDevice);
                    }
                    requestRefresh();
                  } catch (e) {
                    operationFailed('components/MobileRemoveDevice.remove', e);
                  } finally {
                    setRemoveLoading(false);
                    setDrawerOpen(false);
                  }
                },
                true
              );
            if (isAppHome && isScriptBotModel(target?.deviceModel)) {
              saveBotScript(deviceUUID, { deleteAll: true })
                .then(remove)
                .catch((e) => {
                  setRemoveLoading(false);
                  operationFailed('components/MobileRemoveDevice.MobileRemoveDevice', e);
                });
            } else remove();
          }}
        >
          {t('bizui.common.confirm')}
        </ActionMenuItem>
      </ActionMenu>
    </>
  );
};
export default MobileRemoveDevice;
