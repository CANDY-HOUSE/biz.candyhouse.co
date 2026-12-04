import { useTranslation } from 'react-i18next';
import MobileBindDevice from './MobileBindDevice';
import MobileHub3RemoteList from './MobileHub3RemoteList';
import SettingsGroup, { nestedListSx } from './SettingsGroup';

// Locks bound to the Hub3 and its IR remotes: two settings groups, on the settings page and in the PC panel's tab.
export default function Hub3Connected({ device, did }) {
  const { t } = useTranslation();
  return (
    <>
      <SettingsGroup
        header={t('pages.sesameAccessControlDevice.index.BindDeviceToHub3Hint', { deviceName: 'Hub3' })}
        cardSx={nestedListSx}
      >
        <MobileBindDevice device={device} />
      </SettingsGroup>
      <SettingsGroup header={t('pages.sesameAccessControlDevice.index.BindIRToHub3Hint')} cardSx={nestedListSx}>
        <MobileHub3RemoteList deviceUUID={did} />
      </SettingsGroup>
    </>
  );
}
