import useAssistantControl from '@/hooks/useAssistantControl';
import React, { useState } from 'react';
import { Box, Divider, ListItem, ListItemText } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { requestNative } from '@/services/appBridge';
import { Sheet, SheetAction, sheetCardSx } from './Sheet';
import { useOperationFailed } from '@/hooks/useFailureToast';

const LOCK_MODELS = [
  'sesame_2',
  'sesame_4',
  'sesame_5',
  'sesame_5_pro',
  'sesame_5_us',
  'sesame_6',
  'sesame_6_pro',
  'sesame_6_pro_slidingdoor',
  'sesame_miwa',
];
const BOT_MODELS = ['ssmbot_1', 'bot_2', 'bot_3'];
const BIKE_MODELS = ['bike_1', 'bike_2', 'bike_3'];

// Operations the APP's Siri actions support for each model.
export const voiceShortcutOperations = (model) => {
  if (LOCK_MODELS.includes(model)) return ['toggle', 'lock', 'unlock'];
  if (BOT_MODELS.includes(model)) return ['toggle'];
  if (BIKE_MODELS.includes(model)) return ['unlock'];
  return [];
};

export default function AppVoiceShortcut({ deviceUUID, deviceModel }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const operationFailed = useOperationFailed();
  const row = useAssistantControl('voiceShortcut');
  const operations = voiceShortcutOperations(deviceModel);
  if (!operations.length) return null;

  const addToSiri = (operation) => {
    setOpen(false);
    requestNative('voiceShortcut', { deviceUUID, operation }).catch((error) =>
      operationFailed('components/AppVoiceShortcut', error)
    );
  };

  return (
    <>
      <ListItem ref={row} onClick={() => setOpen(true)}>
        <ListItemText primary={t('pages.sesameAccessControlDevice.index.SiriCustomPhrase')} />
      </ListItem>
      <Divider variant="middle" sx={{ opacity: 0.4 }} />
      <Sheet
        open={open}
        title={t('pages.sesameAccessControlDevice.index.SiriCustomPhrase')}
        onClose={() => setOpen(false)}
      >
        <Box sx={sheetCardSx}>
          {operations.map((operation) => (
            <SheetAction key={operation} onClick={() => addToSiri(operation)}>
              {t(`voiceShortcut.${operation}`)}
            </SheetAction>
          ))}
        </Box>
      </Sheet>
    </>
  );
}
