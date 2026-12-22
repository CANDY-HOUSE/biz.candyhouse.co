import { Box, Divider, ListItemButton, ListItemText, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useAppLockSettings } from '@/hooks/useAppLockSettings';
import { lockSettingsInteraction } from './lockSettingsInteraction';

const modes = ['normal', 'circle', 'longPress'];

// Bot 1 only.
export default function AppBotMode({ deviceUUID }) {
  const { t } = useTranslation();
  const { settings, connected, busy, command } = useAppLockSettings(deviceUUID);
  const disabled = !connected || busy;
  return (
    <Box sx={lockSettingsInteraction}>
      <ListItemButton
        aria-disabled={disabled}
        onClick={() => {
          if (!disabled) command('botMode', modes[(modes.indexOf(settings.botMode) + 1) % modes.length]);
        }}
      >
        <ListItemText primary={t('botSettings.mode')} />
        <Typography sx={{ color: 'title.other' }}>
          {settings.botMode && t(`botSettings.modes.${settings.botMode}`)}
        </Typography>
      </ListItemButton>
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
    </Box>
  );
}
