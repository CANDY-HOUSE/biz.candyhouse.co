import { usePageBack } from '@/hooks/usePageBack';
import { Box, Typography } from '@mui/material';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Fragment, useContext, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadingButton } from '@mui/lab';
import CheckTable from '@/components/biz/CheckTable';
import { SheetAction } from '@/components/Sheet';
import KeyLevelSelector, { GuestValidTime, useGuestValidTimeAllowed } from '@/components/biz/KeyLevelSelector';
import { useTranslation } from 'react-i18next';
import { PcPage, PcRow, PcSection, pcChoiceCardSx } from '@/components/PcGrouped';
import { ios } from '@/theme/appHomeStyle';
import { RoleLabel } from '@/utils/accessLabels';

const DeviceShare = () => {
  const { gManageGroup, gManageEmployee, gManageDevice, setCustomModalOpen, setModalContent } =
    useContext(GlobalStateContext);
  const [selectedDevices, setSelectedDevices] = useState([]);
  const back = usePageBack();
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [validTime, setValidTime] = useState(null);
  const validTimeAllowed = useGuestValidTimeAllowed();
  const [level, setLevel] = useState(1);
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const { t } = useTranslation();

  useEffect(() => {
    const didsString = searchParams.get('dids') || '';
    const dids = didsString.split(',').filter(Boolean);
    const devices = gManageDevice.companyDevices.filter((it) => dids.includes(it.deviceUUID));
    setSelectedDevices(devices);
  }, [gManageDevice.companyDevices]);

  const pickUsers = () => {
    setCustomModalOpen(true);
    setModalContent(
      <CheckTable
        title={t('manage.share.selectUsers')}
        member
        data={gManageEmployee.employees.Items}
        handleCheck={(users) => {
          setSelectedUsers(users);
          setCustomModalOpen(false);
        }}
      />
    );
  };

  const submitShare = (cb) => {
    const allItems = selectedUsers.flatMap((user) =>
      selectedDevices.map((device) => ({
        ...device,
        ...user,
        keyLevel: level,
        startTime: validTime?.startTime ?? '',
        endTime: validTime?.endTime ?? '',
      }))
    );
    gManageGroup.shareDeviceKeysToEmployees(allItems, cb);
  };

  return (
    <PcPage title={t('manage.share.issueKey')} onBack={back}>
      <PcSection title={t('manage.share.selectedDevices')}>
        {selectedDevices.map((device) => (
          <PcRow key={device.deviceUUID}>
            <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <Typography sx={{ fontSize: 16, color: ios.label }}>{device.deviceName}</Typography>
              <Typography sx={{ mt: '2px', fontSize: 13, color: ios.secondaryLabel }}>{device.deviceUUID}</Typography>
            </Box>
            <Typography sx={{ flexShrink: 0, fontSize: 15, color: ios.secondaryLabel }}>
              {device.keyLevel === 0
                ? t('contacts.ownerKey')
                : device.keyLevel === 1
                  ? t('contacts.managerKey')
                  : t('contacts.guestKey')}
            </Typography>
          </PcRow>
        ))}
      </PcSection>
      <PcSection title={t('manage.share.selectedUsers')}>
        {selectedUsers.map((user) => (
          <PcRow key={user.subUUID}>
            <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <Typography sx={{ fontSize: 16, color: ios.label }}>{user.employeeName}</Typography>
              <Typography sx={{ mt: '2px', fontSize: 13, color: ios.secondaryLabel }}>{user.employeeEmail}</Typography>
            </Box>
            <Typography sx={{ flexShrink: 0, fontSize: 15, color: ios.secondaryLabel }}>
              {user.tag?.map((tag, i) => (
                <Fragment key={tag}>
                  {i > 0 && ' / '}
                  <RoleLabel tag={tag} />
                </Fragment>
              ))}
            </Typography>
          </PcRow>
        ))}
        <SheetAction onClick={pickUsers}>{t('manage.share.selectUsers')}</SheetAction>
      </PcSection>
      <PcSection title={t('contacts.keyPermission')} cardSx={{ px: '20px', py: '12px' }}>
        <KeyLevelSelector onConfirm={setLevel} />
      </PcSection>
      {level > 1 && validTimeAllowed && (
        <PcSection title={t('manage.share.setValidTime')} cardSx={pcChoiceCardSx}>
          <GuestValidTime value={validTime} onChange={setValidTime} />
        </PcSection>
      )}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <LoadingButton
          disableElevation
          loading={loading}
          sx={{ minWidth: 140, height: 40, borderRadius: '10px', fontSize: 15, fontWeight: 600, color: 'white' }}
          variant="contained"
          disabled={selectedUsers.length === 0}
          onClick={() => {
            setLoading(true);
            submitShare((res) => {
              setLoading(false);
              if (res.success) back();
            });
          }}
        >
          {t('manage.share.issueKey')}
        </LoadingButton>
      </Box>
    </PcPage>
  );
};

export default DeviceShare;
