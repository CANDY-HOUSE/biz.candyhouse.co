import React from 'react';
import { Box } from '@mui/material';
import ContactAdd from './ContactAdd';
import { useNavigate } from 'react-router-dom';
import { appEvent } from '@/services/appNavigation';
import { PATHS } from '@/routes/manifest';
import { settingsPageSx } from './SettingsGroup';

const MobileContactAdd = () => {
  const navigate = useNavigate();

  return (
    <Box
      sx={{
        minHeight: 'var(--page-viewport-height)',
        ...settingsPageSx,
        px: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <ContactAdd
        onAdded={(res) => {
          if (!res.success) {
            return;
          }
          // refresh
          const uid = res.data.Attributes.find((it) => it.Name === 'sub')?.Value;
          const email = res.data.Attributes.find((it) => it.Name === 'email')?.Value;
          const newSearchParams = new URLSearchParams(new URLSearchParams(window.location.search));
          newSearchParams.set('uid', uid);
          newSearchParams.set('email', email);
          navigate({ pathname: PATHS.members.item, search: newSearchParams.toString() });
          appEvent('app-refresh');
        }}
      />
    </Box>
  );
};

export default MobileContactAdd;
