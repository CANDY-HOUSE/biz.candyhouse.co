import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetAction, SheetField, SheetLabel, SheetNote, sheetCardSx } from '@/components/Sheet';
import { SettingsRow } from '../SettingsGroup';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';

/**
 * Face3 設定頁「AI 管家」分組裡的「接待設定」一行（分組由 PeripheralDeviceSetting 給）：告訴 AI 管家具體怎麼做，
 * 也就是它接待訪客時用的提示詞（接待指令），每台門鈴一份；開場白也寫在裡面，
 * 會話服務讓模型按接待指令說第一句。數據從 Face3_qr 取（useFace3 的 getFace3AiPrompt / setFace3AiPrompt）；下次召喚 AI 時生效。
 * 留空用內置的；「填入默認內容」把內置文本放進輸入框，在它的基礎上改。
 * 接待指令能替換內置提示詞的哪幾層由會話服務的部署策略決定，這裡不區分，原樣保存。
 * 每次打開都重新取得接待設定。只有讀到可編輯版本時才接受儲存。
 */

const given = (text) => text.trim() !== '';

/* 与 Face3_qr 的判定相同：只算非空白的项，按 JSON 编码后的字节数（只存接待指令，开场白一项保存为空） */
const promptBytes = (instructions) =>
  given(instructions) ? new TextEncoder().encode(JSON.stringify({ instructions })).length : 0;

/**
 * 接待指令里以「Memo:」单独起头的一段是备忘：管理员在门口对 AI 管家说「请记住……」时记下的做法，每行一条
 * （Face3_qr 的 aiMemoSet 写入，会话服务 prompt.mjs 的 splitMemo 按同样的规则认它）。备忘永远是最后一段：
 * 这里往输入框里放别的内容（并入开场白、「填入默认内容」）时都放在它前面；要改、要删备忘，直接在输入框里改。
 * splitMemo 把文本拆成备忘段 memo（没有为空串）和其余各段 rest。
 */
const MEMO_HEADING = 'Memo:';
const splitMemo = (text) => {
  const paragraphs = text.split(/\n{2,}/);
  const at = paragraphs.map((paragraph) => paragraph.trim().split('\n')[0].trim() === MEMO_HEADING).lastIndexOf(true);
  return at < 0
    ? { rest: paragraphs, memo: '' }
    : { rest: paragraphs.filter((_, i) => i !== at), memo: paragraphs[at].trim() };
};

/* 内置文本里开场白单独成段、以它开头（会话服务 prompt.mjs 的 openingLine） */
const OPENING_LINE = /^Opening line:/;

/**
 * 云端单独存着开场白（Face3_qr 的 greeting 项，旧版设置页写入；旧版会话服务的默认内容也带这一项）时，
 * 把它作为一段并入接待指令显示，保存后开场白一项清空。接待指令除了备忘什么都没写时以内置文本为底：
 * 自定义文本会替换内置的身份设定，只写一句开场白会把它丢掉。
 * 底稿里有「Opening line:」开头的开场白段时用它替换那一段，不另加：两条开场白并存时模型会按内置的说。
 * 备忘段留在最后，开场白并在它前面。
 */
const mergeGreeting = (t, instructions, greeting, defaultText = '') => {
  if (!given(greeting || '')) return instructions;
  const line = t('face3.aiPrompt.legacyGreeting', { greeting: greeting.trim() });
  const { rest, memo } = splitMemo(instructions);
  const paragraphs = rest.some(given) ? rest : defaultText.split('\n\n');
  const at = paragraphs.findIndex((paragraph) => OPENING_LINE.test(paragraph.trim()));
  if (at >= 0) paragraphs[at] = line;
  else paragraphs.push(line);
  return [...paragraphs, memo].filter(given).join('\n\n');
};

const validPrompt = (data) =>
  typeof data?.instructions === 'string' &&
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
  const { getFace3AiPrompt, setFace3AiPrompt } = gFace3;

  const [current, setCurrent] = useState({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const getAbortRef = useRef(null);

  const refresh = useCallback(() => {
    getAbortRef.current?.abort();
    const controller = new AbortController();
    getAbortRef.current = controller;
    getFace3AiPrompt(deviceUUID, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res?.success && validPrompt(res.data)) {
        const { canEdit, instructions, greeting, editVersion, maxBytes, defaults } = res.data;
        const defaultText = defaults ? mergeGreeting(t, defaults.instructions, defaults.greeting) : null;
        const text = mergeGreeting(t, instructions, greeting, defaultText ?? '');
        setCurrent({ status: 'ok', canEdit: !!canEdit, text, editVersion, maxBytes, defaults: defaultText });
      } else {
        setCurrent({ status: 'error' });
        operationFailed('components/Face3AiPromptSetting.refresh', res?.success ? 'INVALID_AI_PROMPT' : res);
      }
    });
  }, [deviceUUID, getFace3AiPrompt, operationFailed, t]);

  useEffect(() => {
    refresh();
    return () => getAbortRef.current?.abort();
  }, [refresh]);

  const openSheet = () => {
    setDraft(null);
    setCurrent({ status: 'loading' });
    refresh();
    setOpen(true);
  };

  // 文字與版本來自同一份資料。編輯後的查詢不得替草稿換上新版本。
  const base = draft?.base ?? current;
  const text = draft?.text ?? base.text ?? '';
  const edit = (text) => setDraft({ base, text });
  const editable = !!base.canEdit && current.canEdit !== false && !saving;
  const { maxBytes } = base;
  const bytes = promptBytes(text);
  const fits = !maxBytes || bytes <= maxBytes;
  const canSave = editable && text !== base.text && fits;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    const res = await setFace3AiPrompt(deviceUUID, { instructions: text, greeting: '', editVersion: base.editVersion });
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
    getAbortRef.current?.abort();
    setCurrent({ ...base, text: res.data.instructions, editVersion: res.data.editVersion });
    setSnackbarValue({ open: true, msg: t('face3.aiPrompt.saved') });
    setOpen(false);
  };

  const custom = current.status === 'ok' && given(current.text);
  const rowValue =
    current.status === 'ok'
      ? t(custom ? 'face3.aiPrompt.custom' : 'face3.aiPrompt.default')
      : current.status === 'error'
        ? t('face3.aiPrompt.unavailable')
        : '';
  const { memo } = splitMemo(text);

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
        <Box>
          <SheetLabel>{t('face3.aiPrompt.instructions')}</SheetLabel>
          <Box sx={sheetCardSx}>
            <SheetField
              multiline
              minRows={8}
              maxRows={20}
              label={t('face3.aiPrompt.instructions')}
              placeholder={t('face3.aiPrompt.instructionsPlaceholder')}
              value={text}
              disabled={!editable}
              onChange={edit}
            />
          </Box>
          <SheetNote>{t('face3.aiPrompt.instructionsNote')}</SheetNote>
          {memo && <SheetNote>{t('face3.aiPrompt.memoNote')}</SheetNote>}
        </Box>
        <Box sx={sheetCardSx}>
          <SheetAction
            disabled={!editable || !base.defaults}
            onClick={() => edit([base.defaults, memo].filter(given).join('\n\n'))}
          >
            {t('face3.aiPrompt.fillDefaults')}
          </SheetAction>
          <SheetAction disabled={!editable || !given(text)} onClick={() => edit('')}>
            {t('face3.aiPrompt.useDefaults')}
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
