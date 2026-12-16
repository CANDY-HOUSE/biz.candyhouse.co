import useAssistantControl from '@/hooks/useAssistantControl';
import { useState } from 'react';
import { Box, Divider, IconButton, ListItem, ListItemText, SvgIcon } from '@mui/material';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SvgArrow } from '@/assets/svg/svgLock';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { useBotScripts } from '@/hooks/useBotScripts';
import { useAppOnlyNotice } from '@/hooks/useBleSnapshot';
import DisclosureChevron from './DisclosureChevron';
import LockSettingWheel from './LockSettingWheel';
import { lockSettingsInteraction } from './lockSettingsInteraction';
import { PATHS } from '@/routes/manifest';
import { useSettingsNavigate } from '@/components/settingsSubPage';

/* 场记板表情占的宽度：按字号算，表情比一个字略宽，写死 20px 会压到后面的名称 */
const clapperSx = { width: '1.5em', flexShrink: 0 };

export default function AppBotSettings({ deviceUUID }) {
  const scriptRow = useAssistantControl('botScript');
  const bot = useBotScripts(deviceUUID, undefined, false, true);
  const appOnly = useAppOnlyNotice();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const operationFailed = useOperationFailed();
  const { t } = useTranslation();
  const navigate = useSettingsNavigate();
  const location = useLocation();
  const scriptName = (id) => bot.scripts.find((row) => row.id === id)?.name.replace(/^🎬\s*/, '');
  // The selected name sizes every row, so the centered heading and wheel share one icon/text origin.
  const scriptLabel = (id, showArrow = false) => (
    <Box
      component="span"
      sx={{
        display: 'block',
        position: 'relative',
        width: 'fit-content',
        maxWidth: '100%',
        mx: 'auto',
        pl: '22px',
        boxSizing: 'border-box',
        fontSize: 17,
        lineHeight: '30px',
        textAlign: 'left',
      }}
    >
      <Box
        component="span"
        aria-hidden="true"
        sx={{ display: 'flex', alignItems: 'center', gap: '2px', visibility: 'hidden' }}
      >
        <Box component="span" sx={clapperSx}>
          🎬
        </Box>
        <Box component="span" sx={{ overflow: 'hidden', whiteSpace: 'nowrap' }}>
          {scriptName(bot.selected)}
        </Box>
      </Box>
      {showArrow && (
        <Box
          component="span"
          sx={{ position: 'absolute', left: 0, top: 0, display: 'flex', alignItems: 'center', height: 30 }}
        >
          <DisclosureChevron open={open} />
        </Box>
      )}
      <Box
        component="span"
        sx={{
          position: 'absolute',
          left: 22,
          top: 0,
          right: showArrow ? 0 : 'auto',
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
        }}
      >
        <Box component="span" sx={clapperSx}>
          🎬
        </Box>
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {scriptName(id)}
        </Box>
      </Box>
    </Box>
  );
  return (
    <Box sx={lockSettingsInteraction}>
      {/* 标签按自己的字宽、不折行；中间的脚本名占剩下的地方，太长就截断 */}
      <ListItem
        ref={scriptRow}
        sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', columnGap: '12px' }}
      >
        <ListItemText primary={t('botSettings.script')} sx={{ whiteSpace: 'nowrap' }} />
        <Box
          component="button"
          onClick={() => (bot.readOnly ? appOnly() : setOpen(!open))}
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            mx: 'auto',
            p: 0,
            minWidth: 0,
            border: 0,
            bgcolor: 'transparent',
            color: 'text.secondary',
            font: 'inherit',
          }}
        >
          {scriptLabel(bot.selected, true)}
        </Box>
        <IconButton
          sx={{ justifySelf: 'end', mr: -1 }}
          disableRipple
          onClick={() =>
            navigate({
              pathname: PATHS.deviceSetting.botScript,
              search: `${location.search}&index=${bot.selected}`,
            })
          }
        >
          <SvgIcon component={SvgArrow} />
        </IconButton>
      </ListItem>
      {open && (
        <LockSettingWheel
          title={t('botSettings.script')}
          values={bot.scripts.map((row) => row.id)}
          value={bot.selected}
          label={(id) => (
            <Box component="span" sx={{ display: 'grid', gridTemplateColumns: '1fr minmax(0, 2fr) 1fr', px: 2 }}>
              <Box component="span" sx={{ gridColumn: 2, minWidth: 0 }}>
                {scriptLabel(id)}
              </Box>
            </Box>
          )}
          disabled={busy || !(bot.connected || bot.readOnly)}
          onChange={async (index) => {
            setBusy(true);
            try {
              await bot.select(index);
              setOpen(false);
            } catch (e) {
              operationFailed('components/AppBotSettings.select', e);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
    </Box>
  );
}
