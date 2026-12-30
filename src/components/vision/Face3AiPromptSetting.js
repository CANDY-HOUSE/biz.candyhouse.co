import { useContext, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetAction, SheetField, SheetLabel, SheetNote, sheetCardSx } from '@/components/Sheet';
import { SettingsRow } from '../SettingsGroup';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';

// 每台門鈴只編輯主人的接待安排和偏好。舊版獨立開場白保留原欄位，不改寫接待原文。
const given = (text = '') => text.trim() !== '';

// 與 Face3_qr 一致，只計算非空白欄位的 JSON 位元組數。
const promptBytes = (instructions, greeting) => {
  const fields = {};
  if (given(instructions)) fields.instructions = instructions;
  if (given(greeting)) fields.greeting = greeting;
  return Object.keys(fields).length ? new TextEncoder().encode(JSON.stringify(fields)).length : 0;
};

const promptFields = ({ instructions, greeting = '', editVersion }) => ({ instructions, greeting, editVersion });

const validPrompt = (data) =>
  typeof data?.instructions === 'string' &&
  (data.greeting === undefined || typeof data.greeting === 'string') &&
  (data.canEdit === false || (typeof data.editVersion === 'string' && data.editVersion.length > 0));

const kb = (bytes) => (bytes / 1024).toFixed(1);

/**
 * @param {object} props
 * @param {string} props.deviceUUID
 */
export default function Face3AiPromptSetting({ deviceUUID }) {
  const { t } = useTranslation();
  const { gFace3, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { watchFace3, setFace3AiPrompt } = gFace3;

  const [current, setCurrent] = useState({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  // 沒讀到時再讀一次：換一個數，下面的常駐讀取重新掛一次。
  const [attempt, setAttempt] = useState(0);
  const shown = useRef(false);

  // 接待設定是常駐讀取：別處改了這台的接待設定，雲端把新的一份推過來。
  // 已讀到的不因為之後的一次失敗被沖掉，也不提示；讀到的內容不合格式照樣算失敗。
  useEffect(() => {
    shown.current = false;
    setCurrent({ status: 'loading' });
    return watchFace3('aiPromptGet', deviceUUID, undefined, (res) => {
      if (res?.success && validPrompt(res.data)) {
        const { canEdit, maxBytes } = res.data;
        shown.current = true;
        setCurrent({ status: 'ok', canEdit: !!canEdit, maxBytes, ...promptFields(res.data) });
      } else if (shown.current && !res?.success) {
        setCurrent((prev) => (prev.status === 'ok' ? prev : { status: 'error' }));
      } else {
        setCurrent({ status: 'error' });
        operationFailed('components/Face3AiPromptSetting.refresh', res?.success ? 'INVALID_AI_PROMPT' : res);
      }
    });
  }, [deviceUUID, watchFace3, operationFailed, attempt]);

  // 內容是雲端最新的那一份，打開不用再讀；上一次沒讀到才再讀一次。
  const openSheet = () => {
    setDraft(null);
    if (current.status === 'error') setAttempt((n) => n + 1);
    setOpen(true);
  };

  // 文字與版本來自同一份資料。編輯後的查詢不得替草稿換上新版本。
  const base = draft?.base ?? current;
  const { instructions = '', greeting = '' } = draft ?? base;
  const edit = (patch) => setDraft({ base, instructions, greeting, ...patch });
  const editable = !!base.canEdit && current.canEdit !== false && !saving;
  const { maxBytes } = base;
  const bytes = promptBytes(instructions, greeting);
  const fits = !maxBytes || bytes <= maxBytes;
  const canSave = editable && fits && (instructions !== base.instructions || greeting !== base.greeting);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    const res = await setFace3AiPrompt(deviceUUID, { instructions, greeting, editVersion: base.editVersion });
    setSaving(false);
    if (!res?.success || !validPrompt(res.data)) {
      const reason = { no_permission: 'noPermission', too_large: 'tooLarge' }[res?.message] || 'saveFailed';
      operationFailed(
        'components/Face3AiPromptSetting.save',
        res?.success ? 'INVALID_AI_PROMPT' : res,
        t(`face3.aiPrompt.${reason}`)
      );
      return;
    }
    setCurrent({ ...base, ...promptFields(res.data) });
    setSnackbarValue({ open: true, msg: t('face3.aiPrompt.saved') });
    setOpen(false);
  };

  const custom = given(current.instructions) || given(current.greeting);
  const rowValue =
    current.status === 'ok'
      ? t(custom ? 'face3.aiPrompt.custom' : 'face3.aiPrompt.empty')
      : current.status === 'error'
        ? t('face3.aiPrompt.unavailable')
        : '';

  const field = (label, value, onChange, minRows) => (
    <Box>
      <SheetLabel>{label}</SheetLabel>
      <Box sx={sheetCardSx}>
        <SheetField
          multiline
          minRows={minRows}
          maxRows={20}
          label={label}
          value={value}
          disabled={!editable}
          onChange={onChange}
        />
      </Box>
    </Box>
  );

  return (
    <>
      <SettingsRow
        label={t('face3.aiPrompt.title')}
        value={rowValue}
        onClick={current.canEdit === false ? undefined : openSheet}
      />

      <Sheet
        open={open}
        title={t('face3.aiPrompt.title')}
        busy={saving}
        canConfirm={canSave}
        maxWidth="md"
        page
        onClose={() => setOpen(false)}
        onConfirm={save}
      >
        {field(t('face3.aiPrompt.instructions'), instructions, (instructions) => edit({ instructions }), 8)}
        {given(base.greeting) && field(t('face3.aiPrompt.greeting'), greeting, (greeting) => edit({ greeting }), 1)}
        <SheetNote>{t('face3.aiPrompt.instructionsNote')}</SheetNote>
        <Box sx={sheetCardSx}>
          <SheetAction disabled={!editable || !bytes} onClick={() => edit({ instructions: '', greeting: '' })}>
            {t('face3.aiPrompt.clear')}
          </SheetAction>
        </Box>
        {maxBytes > 0 && (
          <SheetNote>
            {t(fits ? 'face3.aiPrompt.size' : 'face3.aiPrompt.sizeOver', { used: kb(bytes), max: kb(maxBytes) })}
          </SheetNote>
        )}
      </Sheet>
    </>
  );
}
