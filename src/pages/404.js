import * as React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { PATHS } from '@/routes/manifest';
import { useTranslation } from 'react-i18next';
import { ios } from '@/theme/appHomeStyle';
import { GroupedSurface, groupCardSx } from '@/components/SettingsGroup';
import { capsuleButtonSx } from '@/components/biz/device/tableSkin';

// A page that does not exist, or one the account may not open: one grouped card in the middle of the grouped background.
const NotFoundPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: 'var(--page-viewport-height)',
        p: '16px',
      }}
    >
      {/* 路由表裡查不到這一頁，Layout 不會替它宣告，所以自己宣告灰底 */}
      <GroupedSurface />
      <Box
        sx={{
          ...groupCardSx,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px',
          maxWidth: 360,
          p: '28px 24px',
        }}
      >
        <Typography sx={{ fontSize: 17, fontWeight: 600, color: ios.label, textAlign: 'center' }}>
          {t('admin.notFound.noPermission')}
        </Typography>
        <Button sx={capsuleButtonSx} onClick={() => navigate(PATHS.root)}>
          {t('admin.notFound.backHome')}
        </Button>
      </Box>
    </Box>
  );
};

export default NotFoundPage;
