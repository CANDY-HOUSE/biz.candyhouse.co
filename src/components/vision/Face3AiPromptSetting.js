import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, ListItem, ListItemText, SvgIcon, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetAction, SheetField, SheetLabel, SheetNote, sheetCardSx } from '@/components/Sheet';
import { SvgArrow } from '@/assets/svg/svgLock';
import SettingsGroup, { rowSeparatorSx } from '../SettingsGroup';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { failureMessage, notifyOperationFailure } from '@/services/operationFailure';
import { useOperationFailed } from '@/hooks/useFailureToast';

/**
 * Face3 设置页的「门口 AI」分组：门口 AI 接待访客时用的提示词（接待指令）和召唤后的第一句（开场白），每台门铃一份。
 * 数据从 Face3_qr 取（useFace3 的 getFace3AiPrompt / setFace3AiPrompt）；下次召唤 AI 时生效。
 * 留空的项用内置的；「填入默认内容」把内置文本放进输入框，在它的基础上改。
 * 接待指令能替换内置提示词的哪几层由会话服务的部署策略决定，这里不区分，原样保存。
 * 查不到时行上显示「未获取」，仍可点开（点开时再查一次）；能否保存由云端按钥匙级别判定。
 */

const EMPTY = { instructions: '', greeting: '' };
const given = (text) => text.trim() !== '';

/* 与 Face3_qr 的判定相同：只算非空白的项，按 JSON 编码后的字节数 */
const promptBytes = ({ instructions, greeting }) => {
  const prompt = Object.fromEntries(Object.entries({ instructions, greeting }).filter(([, text]) => given(text)));
  return Object.keys(prompt).length ? new TextEncoder().encode(JSON.stringify(prompt)).length : 0;
};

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

  /* 保存着的设置：status 为 loading / ok / error；ok 时带 canEdit、instructions、greeting、maxBytes、defaults */
  const [current, setCurrent] = useState({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const getAbortRef = useRef(null);
  /* 弹窗里改过没有：没改过时，晚到的查询结果可以填进输入框 */
  const draftTouchedRef = useRef(false);

  const refresh = useCallback(() => {
    getAbortRef.current?.abort();
    const controller = new AbortController();
    getAbortRef.current = controller;
    getFace3AiPrompt(deviceUUID, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res?.success && typeof res.data?.instructions === 'string') {
        const { canEdit, instructions, greeting, maxBytes, defaults } = res.data;
        setCurrent({ status: 'ok', canEdit: !!canEdit, instructions, greeting, maxBytes, defaults: defaults || null });
        if (!draftTouchedRef.current) setDraft({ instructions, greeting });
      } else {
        setCurrent((prev) => (prev.status === 'ok' ? prev : { status: 'error' }));
        if (!res?.success) operationFailed('components/Face3AiPromptSetting.refresh', res);
      }
    });
  }, [deviceUUID, getFace3AiPrompt, operationFailed]);

  useEffect(() => {
    setCurrent({ status: 'loading' });
    refresh();
    return () => getAbortRef.current?.abort();
  }, [refresh]);

  const edit = (patch) => {
    draftTouchedRef.current = true;
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const openSheet = () => {
    draftTouchedRef.current = false;
    setDraft(current.status === 'ok' ? { instructions: current.instructions, greeting: current.greeting } : EMPTY);
    /* 之前没查到：点开时再查一次 */
    if (current.status !== 'ok') refresh();
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    const res = await setFace3AiPrompt(deviceUUID, draft);
    setSaving(false);
    if (!res?.success) {
      const reason = { no_permission: 'noPermission', too_large: 'tooLarge' }[res?.message] || 'saveFailed';
      notifyOperationFailure(
        setSnackbarValue,
        'components/Face3AiPromptSetting.save',
        failureMessage(t, res, t(`face3.aiPrompt.${reason}`))
      );
      return;
    }
    setCurrent((prev) => ({
      ...prev,
      status: 'ok',
      /* 没查到过却保存成功了，说明有修改权限 */
      canEdit: prev.status === 'ok' ? prev.canEdit : true,
      instructions: res.data?.instructions ?? draft.instructions,
      greeting: res.data?.greeting ?? draft.greeting,
    }));
    setSnackbarValue({ open: true, msg: t('face3.aiPrompt.saved') });
    setOpen(false);
  };

  /* 查到了且没有权限才不让点；还没查到时先放行，保存时由云端判定 */
  const editable = current.status !== 'ok' || current.canEdit;
  const custom = current.status === 'ok' && (given(current.instructions) || given(current.greeting));
  const rowValue =
    current.status === 'ok'
      ? t(custom ? 'face3.aiPrompt.custom' : 'face3.aiPrompt.default')
      : current.status === 'error'
        ? t('face3.aiPrompt.unavailable')
        : '';
  const maxBytes = current.maxBytes;
  const bytes = promptBytes(draft);
  const fits = !maxBytes || bytes <= maxBytes;
  const changed =
    current.status !== 'ok' || draft.instructions !== current.instructions || draft.greeting !== current.greeting;
  const empty = !given(draft.instructions) && !given(draft.greeting);

  return (
    <>
      <SettingsGroup header={t('face3.aiPrompt.group')} footer={t('face3.aiPrompt.hint')} cardSx={rowSeparatorSx}>
        <ListItem
          onClick={editable ? openSheet : undefined}
          sx={{ cursor: editable ? 'pointer' : 'default', minHeight: 53 }}
        >
          <ListItemText primary={t('face3.aiPrompt.title')} sx={{ flex: 1, mr: 1 }} />
          <Typography component="div" sx={{ color: 'text.secondary', textAlign: 'right' }}>
            {rowValue}
          </Typography>
          {editable && <SvgIcon component={SvgArrow} />}
        </ListItem>
      </SettingsGroup>

      <Sheet
        open={open}
        title={t('face3.aiPrompt.title')}
        busy={saving}
        canConfirm={changed && fits}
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
              value={draft.instructions}
              disabled={saving}
              onChange={(instructions) => edit({ instructions })}
            />
          </Box>
          <SheetNote>{t('face3.aiPrompt.instructionsNote')}</SheetNote>
        </Box>
        <Box>
          <SheetLabel>{t('face3.aiPrompt.greeting')}</SheetLabel>
          <Box sx={sheetCardSx}>
            <SheetField
              multiline
              minRows={2}
              maxRows={6}
              label={t('face3.aiPrompt.greeting')}
              placeholder={t('face3.aiPrompt.greetingPlaceholder')}
              value={draft.greeting}
              disabled={saving}
              onChange={(greeting) => edit({ greeting })}
            />
          </Box>
          <SheetNote>{t('face3.aiPrompt.greetingNote')}</SheetNote>
        </Box>
        <Box sx={sheetCardSx}>
          <SheetAction disabled={saving || !current.defaults} onClick={() => edit(current.defaults)}>
            {t('face3.aiPrompt.fillDefaults')}
          </SheetAction>
          <SheetAction disabled={saving || empty} onClick={() => edit(EMPTY)}>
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
