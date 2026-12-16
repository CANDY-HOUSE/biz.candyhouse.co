import { useState } from 'react';
import { Box, ButtonBase } from '@mui/material';
import { useTranslation } from 'react-i18next';
import EditMark from './EditMark';
import { NameSheet } from './Sheet';
import useAssistantControl from '@/hooks/useAssistantControl';
import useDisplayedValue from '@/hooks/useDisplayedValue';

/* 页面上一段可以改的文字：文字后面跟一支小铅笔，点一下弹出只有一行的弹窗来改。全项目「点了就改」的文字都用它。
 * onSave(新值, 完成回调(是否成功))：不传就只是显示文字、不能改。成功后先显示新值，等外面的数据跟上；
 *   失败时弹窗不关、文字不变，失败的提示由调用的地方自己发（notifyOperationFailure）。
 * title：弹窗标题，不传就是「编辑」。allowEmpty：能不能清空（默认不能，空着时保存不动作）。
 * style：文字的字号、粗细、颜色等。placeHolder：没有值时显示的淡色文字，也是输入框的提示 */
export default function EditableText({
  style = null,
  initialValue = '',
  placeHolder = '',
  title,
  allowEmpty = false,
  onSave,
  assistantTarget,
  deviceUUID,
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useDisplayedValue(initialValue || '', deviceUUID);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = (next, done) => {
    setBusy(true);
    onSave(next, (ok, error) => {
      setBusy(false);
      if (ok) {
        setShown(next);
        setOpen(false);
      }
      done?.(ok, error);
    });
  };
  const ref = useAssistantControl(
    assistantTarget,
    deviceUUID,
    shown,
    !busy && !open && onSave
      ? (next) =>
          new Promise((resolve, reject) =>
            submit(next, (ok, error) => (ok ? resolve() : reject(error || new Error('NAME_UPDATE_FAILED'))))
          )
      : null
  );

  /* 文字本身：外面给了不换行就按不换行截断，否则长了自动折行 */
  const text = (
    <Box
      component="span"
      sx={{
        minWidth: 0,
        ...(style?.whiteSpace === 'nowrap'
          ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
          : { overflowWrap: 'anywhere' }),
      }}
    >
      {shown || placeHolder}
    </Box>
  );
  const textSx = { ...style, ...(!shown && { color: 'text.disabled' }) };
  if (!onSave) {
    return (
      <Box component="span" sx={{ display: 'inline-flex', maxWidth: '100%', ...textSx }}>
        {text}
      </Box>
    );
  }

  const save = () => {
    const next = value.trim();
    if (busy || (!next && !allowEmpty)) return;
    if (next === shown) {
      setOpen(false);
      return;
    }
    submit(next);
  };

  return (
    <>
      <ButtonBase
        ref={ref}
        onClick={() => {
          setValue(shown);
          setBusy(false);
          setOpen(true);
        }}
        aria-label={title || t('bizui.common.edit')}
        sx={{
          maxWidth: '100%',
          justifyContent: 'flex-start',
          textAlign: 'left',
          borderRadius: '6px',
          font: 'inherit',
          color: 'text.primary',
          ...textSx,
          overflow: 'visible',
          '&:active': { opacity: 0.4 },
        }}
      >
        {text}
        <EditMark />
      </ButtonBase>
      <NameSheet
        open={open}
        title={title || t('bizui.common.edit')}
        value={value}
        onChange={setValue}
        placeholder={placeHolder}
        busy={busy}
        onClose={() => setOpen(false)}
        onConfirm={save}
      />
    </>
  );
}
