import React, { useContext, useEffect, useState } from 'react';
import { Typography, Stack, Box } from '@mui/material';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { ios, hoverSx } from '@/theme/appHomeStyle';
import { PATHS } from '@/routes/manifest';

const BizHomePage = () => {
  const { t } = useTranslation();
  const { gManageEmployee, gStripe, gManageDevice, gMediaType } = useContext(GlobalStateContext);

  const [memberCount, setMemberCount] = useState('');
  const [lockCount, setLockCount] = useState('');

  const noLimit = t('admin.home.unlimited');
  const statSx = {
    minWidth: 0,
    bgcolor: ios.card,
    borderRadius: ios.cardRadius,
    textAlign: 'left',
    color: ios.label,
    cursor: 'pointer',
    p: '18px 20px 14px',
    transition: 'background-color 0.2s ease',
    '& > p:first-of-type': { fontSize: 15, color: ios.secondaryLabel },
    '&:active': { bgcolor: ios.pressedCard },
    ...hoverSx({ bgcolor: ios.hover }),
  };
  const numberStyle = { fontSize: '48px', fontWeight: 600, lineHeight: 1.3 };
  const unitStyle = { fontSize: '17px', fontWeight: 'normal', color: ios.secondaryLabel, marginLeft: '2px' };

  useEffect(() => {
    if (gStripe.customerInfo.isRootUser) {
      setMemberCount(noLimit);
      setLockCount(noLimit);
    } else if (gStripe.quotas) {
      setMemberCount(t('admin.home.memberQuota', { value: gStripe.quotas?.memberCount ?? '-' }));
      setLockCount(t('admin.home.lockQuota', { value: gStripe.quotas?.lockCount ?? '-' }));
    }
  }, [gStripe.quotas, gStripe.customerInfo]);

  return (
    <>
      <Typography variant="h3" sx={{ m: '12px 32px 0', fontSize: 15, fontWeight: 400, color: ios.secondaryLabel }}>
        {t('index.WelcomeTo')}
      </Typography>

      <Stack direction="column" spacing={4} sx={{ p: '10px 16px 16px' }}>
        <Stack
          direction={gMediaType.isMobile ? 'column' : 'row'}
          spacing={0}
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}
        >
          <Box component={Link} to={PATHS.members.list} sx={statSx}>
            <Typography>{t('admin.home.userCount')}</Typography>
            <Typography style={numberStyle}>
              {gManageEmployee.employees?.count || 0}
              <span style={unitStyle}>{memberCount}</span>
            </Typography>
          </Box>
          <Box component={Link} to={PATHS.doors.list} sx={statSx}>
            <Typography>{t('admin.home.doorCount')}</Typography>
            <Typography style={numberStyle}>
              {gManageDevice.filteredSsmDevices?.length || 0}
              <span style={unitStyle}>{lockCount}</span>
            </Typography>
          </Box>
          <Box component={Link} to={PATHS.accessControl.index} sx={statSx}>
            <Typography>{t('admin.home.authDeviceCount')}</Typography>
            <Typography style={numberStyle}>
              {gManageDevice.filteredAccessControlDevices?.length || 0}
              <span style={unitStyle}>{t('admin.home.deviceUnit')}</span>
            </Typography>
          </Box>
        </Stack>
      </Stack>
    </>
  );
};

export default BizHomePage;
