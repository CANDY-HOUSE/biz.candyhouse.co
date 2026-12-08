import { Box, Typography } from '@mui/material';
import Segmented from '@/components/Segmented';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Fragment, useContext, useEffect, useState } from 'react';
import { CmDataPicker } from '@/components/biz/device/CmDataPicker';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LoadingButton } from '@mui/lab';
import CheckTable from '@/components/biz/CheckTable';
import { SheetAction } from '@/components/Sheet';
import KeyLevelSelector from '@/components/biz/KeyLevelSelector';
import { useTranslation } from 'react-i18next';
import { PcPage, PcRow, PcSection, pcChoiceCardSx } from '@/components/PcGrouped';
import { ios } from '@/theme/appHomeStyle';
import { RoleLabel } from '@/utils/accessLabels';

const DeviceShare = () => {
  const { gManageGroup, gManageEmployee, gManageDevice, setCustomModalOpen, setModalContent } =
    useContext(GlobalStateContext);
  const [selectedDevices, setSelectedDevices] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [startDate, setStartDate] = useState(+new Date());
  const [endDate, setEndDate] = useState(+new Date() + 1800000);
  const [temporary, setTemporary] = useState(false);
  const [level, setLevel] = useState(1);
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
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
        startTime: temporary ? Math.floor(startDate / 1000) : '',
        endTime: temporary ? Math.floor(endDate / 1000) : '',
      }))
    );
    gManageGroup.shareDeviceKeysToEmployees(allItems, cb);
  };

  return (
    <PcPage title={t('manage.share.issueKey')} onBack={() => window.history.back()}>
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
      {level > 1 && (
        <PcSection title={t('manage.share.setValidTime')} cardSx={pcChoiceCardSx}>
          <Segmented
            value={temporary}
            options={[
              { value: false, label: t('contacts.alwaysAvailable') },
              { value: true, label: t('manage.share.temporary') },
            ]}
            onChange={setTemporary}
          />
          {temporary && (
            <CmDataPicker
              callTime={(startTime, endTime) => {
                setStartDate(startTime);
                setEndDate(endTime);
              }}
            />
          )}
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
              if (res.success) navigate(-1);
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
