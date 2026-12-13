import { usePageBack } from '@/hooks/usePageBack';
import { Box } from '@mui/material';
import CheckRounded from '@mui/icons-material/CheckRounded';
import { useContext, useState, useEffect } from 'react';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { CmDataPicker } from '@/components/biz/device/CmDataPicker';
import Segmented from '@/components/Segmented';
import { useSearchParams } from 'react-router-dom';
import { LoadingButton } from '@mui/lab';
import { useTranslation } from 'react-i18next';
import { PcPage, PcRow, PcSection, pcChoiceCardSx } from '@/components/PcGrouped';
import { emptyNoteSx } from '@/components/SettingsGroup';
import { ios } from '@/theme/appHomeStyle';

const GUEST = '2';
const TEMPORARY = '1';

const GroupShare = () => {
  const { gStripe, gManageGroup, gManageEmployee } = useContext(GlobalStateContext);
  const back = usePageBack();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  const [memberGroup, setMemberGroup] = useState('');
  const [keyLevel, setKeyLevel] = useState('');
  const [guestTime, setGuestTime] = useState('');
  const [time, setTime] = useState({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!gStripe.customerInfo.companyID) return;
    if (!gManageEmployee.employeeGroupsLoaded) gManageEmployee.getEmployeeGroups();
    if (!gManageGroup.deviceGroupsLoaded) gManageGroup.getDeviceGroups();
  }, [gStripe.customerInfo.companyID]);

  const gids = (searchParams.get('gids') || '').split(',').filter(Boolean);
  const deviceGroups = gManageGroup.deviceGroups.Items.filter((it) => gids.includes(it.gid));
  const memberGroups = gManageEmployee.employeeGroups || [];
  const isGuest = keyLevel === GUEST;
  const temporary = isGuest && guestTime === TEMPORARY;
  const ready = Boolean(memberGroup) && Boolean(keyLevel) && (!isGuest || Boolean(guestTime));

  const submitShare = () => {
    const members = memberGroups.find((item) => item.gid === memberGroup);
    const body = {
      keyLevel,
      members: members.uuids,
      devices: [...new Set(deviceGroups.flatMap((item) => item.uuids))],
      mid: members.gid,
      dids: deviceGroups.map((item) => item.gid),
      ...(isGuest && { startTime: temporary ? time.startTime : '', endTime: temporary ? time.endTime : '' }),
    };
    setLoading(true);
    gManageGroup.shareDeviceGroupKeysToEmployeeGroup(body, (res) => {
      setLoading(false);
      if (res.success) back();
    });
  };

  return (
    <PcPage title={t('manage.group.issueKey')} onBack={back}>
      <PcSection title={t('manage.share.selectedDevices')}>
        {deviceGroups.map((group) => (
          <PcRow key={group.gid} label={group.name} />
        ))}
      </PcSection>
      <PcSection title={t('manage.group.selectUserGroup')}>
        {gManageEmployee.employeeGroupsLoaded && memberGroups.length === 0 && (
          <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>
        )}
        {memberGroups.map((group) => (
          <PcRow key={group.gid} label={group.name} onClick={() => setMemberGroup(group.gid)}>
            {group.gid === memberGroup && <CheckRounded sx={{ fontSize: 22, color: ios.tint }} />}
          </PcRow>
        ))}
      </PcSection>
      <PcSection title={t('manage.group.selectKeyPermission')} cardSx={pcChoiceCardSx}>
        <Segmented
          value={keyLevel}
          options={[
            { value: '0', label: t('deviceMember.role.owner') },
            { value: '1', label: t('deviceMember.role.manager') },
            { value: GUEST, label: t('deviceMember.role.guest') },
          ]}
          onChange={setKeyLevel}
        />
      </PcSection>
      {isGuest && (
        <PcSection title={t('manage.group.setGuestValidTime')} cardSx={pcChoiceCardSx}>
          <Segmented
            value={guestTime}
            options={[
              { value: '0', label: t('contacts.alwaysAvailable') },
              { value: TEMPORARY, label: t('manage.share.temporary') },
            ]}
            onChange={setGuestTime}
          />
          {temporary && (
            <CmDataPicker
              callTime={(startTime, endTime) =>
                setTime({ startTime: Math.floor(startTime / 1000), endTime: Math.floor(endTime / 1000) })
              }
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
          disabled={!ready}
          onClick={submitShare}
        >
          {t('manage.group.issueKey')}
        </LoadingButton>
      </Box>
    </PcPage>
  );
};

export default GroupShare;
