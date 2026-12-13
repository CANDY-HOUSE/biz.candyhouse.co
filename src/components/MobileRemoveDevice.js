import { requestNative } from '@/services/appBridge';
import ActionMenu, { ActionMenuItem } from './ActionMenu';
import { isScriptBotModel, saveBotScript } from '@/services/botScripts';
import { cloudCallback } from '@/services/cloudCallback';
import { isAppHome } from '@/services/deviceService';
import { guestDevices, forgetGuestDevice } from '@/services/guestDevices';
import { rememberRemovedDevice } from '@/services/removedDevices';
import { useTranslation } from 'react-i18next';
import { useContext, useState } from 'react';
import { DetailPanelContext } from './detailPanelContext';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { appEvent, currentAppTab } from '@/services/appNavigation';
import { usePageBack } from '@/hooks/usePageBack';
import { useNavigate } from 'react-router-dom';
import { SheetAction } from './Sheet';
import SettingsGroup from './SettingsGroup';
import { useOperationFailed } from '@/hooks/useFailureToast';

const MobileRemoveDevice = ({ deviceUUID, subUUID, deviceName, showHint = true, named = false }) => {
  const { gManageDevice } = useContext(GlobalStateContext);
  const back = usePageBack();
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [removeLoading, setRemoveLoading] = useState(false);
  const navigate = useNavigate();
  const panel = useContext(DetailPanelContext);

  // 移除後離開這一頁：APP 回目前分頁，桌面面板收起這台，其餘退一頁
  const leave = () => {
    appEvent('app-refresh');
    if (isAppHome) navigate(currentAppTab(), { replace: true });
    else if (panel) panel.onRemoved(deviceUUID);
    else back();
  };

  return (
    <>
      <SettingsGroup footer={showHint && t('pages.sesameAccessControlDevice.index.DropKeyDesc', { deviceName })}>
        <SheetAction danger onClick={() => setDrawerOpen(true)}>
          {named ? t('lockExtras.deleteName', { deviceName }) : t('pages.ir.remote.delete')}
        </SheetAction>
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
                      await requestNative('dropDevice', { deviceUUID });
                      // Removing does not reset the device; let the registration page show it greyed out
                      if (target?.keyLevel === 0) rememberRemovedDevice(deviceUUID);
                      requestNative('pushInfo')
                        .then(({ data }) =>
                          cloudCallback((cb) =>
                            gManageDevice.switchDeviceNotify(
                              { pushToken: data.pushToken, deviceUUID, enablePush: false },
                              cb
                            )
                          )
                        )
                        .catch((e) => operationFailed('components/MobileRemoveDevice.pushOff', e));
                      guestDevices()
                        .filter(
                          (item) =>
                            item.deviceUUID.toUpperCase() === deviceUUID.toUpperCase() && item.subUUID === subUUID
                        )
                        .forEach(forgetGuestDevice);
                    }
                    leave();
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
