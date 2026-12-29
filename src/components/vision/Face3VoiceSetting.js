import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetAction, SheetField, SheetLabel, SheetNote, sheetCardSx } from '@/components/Sheet';
import { CheckRow } from '@/components/biz/CheckTable';
import { SettingsRow } from '../SettingsGroup';
import { GlobalStateContext } from '@/context/GlobalContextProvider';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { useCloudChange } from '@/api/useCloudChanges';
import { formatDateTime } from '@/utils/dateTime';
import { postUpload } from '@/utils/postUpload';
import { MAX_SECONDS, recordVoice } from './voiceRecording';

const LOG_SCOPE = 'components/vision/Face3VoiceSetting';
const TEXT_MAX = 200; /* 再长云端不收 */

/**
 * 录音的弹窗：照着念一段话 → 自己听一遍 → 传给云端，门铃从此用这个声音。
 * 念的话可以自己写，没写就念占位的那段。文字和录音一起存，合成声音时要用，两边要一字不差。
 */
function RecordSheet({ deviceUUID, onClose, onDone }) {
  const { t } = useTranslation();
  const { gFace3 } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [seconds, setSeconds] = useState(null); /* 正在录时是已录的秒数 */
  const [take, setTake] = useState(null); /* 录好的一段：{ file, problem } */
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const stop = useRef(null);
  const script = t('face3.voice.script');
  const recording = seconds !== null;

  useEffect(() => () => stop.current?.abort(), []);
  const url = useMemo(() => take && URL.createObjectURL(take.file), [take]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const record = async () => {
    setTake(null);
    stop.current = new AbortController();
    try {
      setTake(await recordVoice(stop.current.signal, setSeconds));
    } catch (error) {
      operationFailed(`${LOG_SCOPE}.record`, error);
    }
    setSeconds(null);
  };

  const save = async () => {
    setBusy(true);
    let res = await gFace3.uploadFace3Voice(deviceUUID);
    if (res?.success) {
      const { at, upload } = res.data;
      try {
        await postUpload(upload, take.file);
        res = await gFace3.finishFace3Voice(deviceUUID, { at, text: typed.trim() || script });
      } catch (error) {
        res = error;
      }
    }
    setBusy(false);
    if (res?.success) onDone(res.data);
    else
      operationFailed(
        `${LOG_SCOPE}.save`,
        res,
        res?.message === 'text_mismatch' ? t('face3.voice.mismatch') : undefined
      );
  };

  return (
    <Sheet
      open
      title={t('face3.voice.record')}
      confirmLabel={t('face3.voice.use')}
      busy={busy}
      canConfirm={!!take && !take.problem}
      onClose={onClose}
      onConfirm={save}
    >
      <Box>
        <SheetLabel>{t('face3.voice.readAloud')}</SheetLabel>
        <Box sx={sheetCardSx}>
          {/* 录音时照着念，所以用 readOnly：disabled 会把字变淡 */}
          <SheetField
            multiline
            label={t('face3.voice.readAloud')}
            placeholder={script}
            value={typed}
            maxLength={TEXT_MAX}
            readOnly={recording || busy}
            onChange={setTyped}
          />
        </Box>
        <SheetNote>{t('face3.voice.recordNote', { max: MAX_SECONDS })}</SheetNote>
      </Box>
      {url && <Box component="audio" controls src={url} sx={{ width: '100%' }} />}
      <Box>
        <Box sx={sheetCardSx}>
          <SheetAction danger={recording} disabled={busy} onClick={recording ? () => stop.current.abort() : record}>
            {recording ? t('face3.voice.stop', { seconds }) : t(take ? 'face3.voice.again' : 'face3.voice.start')}
          </SheetAction>
        </Box>
        <SheetNote>{take && t(`face3.voice.${take.problem ?? 'check'}`)}</SheetNote>
      </Box>
    </Sheet>
  );
}

/**
 * Face3 设置页「AI 管家」分组里的「音色」一行：门铃用什么声音说话。男声、女声是自带的，也可以录一段自己的声音。
 * 一台门铃一份，存在云端（Face3_qr 的 device/voice.mjs），下一次 AI 接待起生效。
 * @param {object} props
 * @param {string} props.deviceUUID
 */
export default function Face3VoiceSetting({ deviceUUID }) {
  const { t } = useTranslation();
  const { gFace3 } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const { getFace3Settings, setFace3Voice } = gFace3;

  /* status 为 loading / ok / error；ok 时带 voice（male / female / own）、voiceAt（录音的时刻，没有录音为 null）、canEdit */
  const [current, setCurrent] = useState({ status: 'loading' });
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const getAbortRef = useRef(null);

  /* quiet：云端通知引起的重读，失败时已读到的照旧显示，不提示 */
  const refresh = useCallback(
    (quiet) => {
      getAbortRef.current?.abort();
      const controller = new AbortController();
      getAbortRef.current = controller;
      getFace3Settings(deviceUUID, controller.signal).then((res) => {
        if (controller.signal.aborted) return;
        if (res?.success) {
          const { voice, voiceAt, canEdit } = res.data;
          setCurrent({ status: 'ok', voice, voiceAt, canEdit });
        } else {
          setCurrent((prev) => (prev.status === 'ok' ? prev : { status: 'error' }));
          if (!quiet) operationFailed(`${LOG_SCOPE}.refresh`, res);
        }
      });
    },
    [deviceUUID, getFace3Settings, operationFailed]
  );
  useCloudChange('face3Settings', deviceUUID, () => refresh(true));
  useEffect(() => {
    refresh();
    return () => getAbortRef.current?.abort();
  }, [refresh]);

  const saved = ({ voice, voiceAt }) => {
    getAbortRef.current?.abort();
    setCurrent({ status: 'ok', canEdit: true, voice, voiceAt });
  };
  const choose = async (value) => {
    setBusy(true);
    const res = await setFace3Voice(deviceUUID, value);
    setBusy(false);
    if (res?.success) saved(res.data);
    else operationFailed(`${LOG_SCOPE}.choose`, res);
  };

  const { status, voice, voiceAt, canEdit } = current;
  const option = (value, props) => (
    <CheckRow
      single
      on={voice === value}
      disabled={busy}
      title={t(`face3.voice.${value}`)}
      onClick={() => choose(value)}
      {...props}
    />
  );
  return (
    <>
      <SettingsRow
        label={t('face3.voice.title')}
        value={status === 'ok' ? t(`face3.voice.${voice}`) : status === 'error' ? t('face3.voice.unavailable') : ''}
        onClick={canEdit === false ? undefined : status === 'ok' ? () => setOpen(true) : () => refresh()}
      />
      <Sheet open={open} title={t('face3.voice.title')} busy={busy} onClose={() => setOpen(false)}>
        <Box role="radiogroup" sx={sheetCardSx}>
          {option('male')}
          {option('female')}
          {option(
            'own',
            voiceAt
              ? { note: t('face3.voice.recordedAt', { time: formatDateTime(voiceAt) }) }
              : { note: t('face3.voice.notRecorded'), onClick: () => setRecording(true) }
          )}
        </Box>
        {voiceAt && (
          <Box sx={sheetCardSx}>
            <SheetAction disabled={busy} onClick={() => setRecording(true)}>
              {t('face3.voice.again')}
            </SheetAction>
          </Box>
        )}
      </Sheet>
      {recording && (
        <RecordSheet
          deviceUUID={deviceUUID}
          onClose={() => setRecording(false)}
          onDone={(data) => {
            saved(data);
            setRecording(false);
          }}
        />
      )}
    </>
  );
}
