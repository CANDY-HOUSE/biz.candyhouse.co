import { useContext, useRef, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet, SheetField, SheetNote, sheetCardSx } from '@/components/Sheet';
import { textLang } from '@/components/vision/welcomeVidText';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';

const LOG_SCOPE = 'components/market/WorkUploadSheet';
const NAME_MAX = 30;
const DESC_MAX = 80;
/* 云端认的四种语言；界面是别的语言时名称按英文记 */
const LANGS = ['ja', 'en', 'zh-CN', 'zh-TW'];
/* 云端这几种拒绝有专门的说法，其余的把原因附在后面 */
const REFUSALS = { too_many_uploads: 'market.upload.tooManyUploads', too_large: 'market.upload.tooLarge' };
const NOTE_KEYS = { create: 'market.upload.note', replace: 'market.upload.replaceNote' };

export const megabytes = (bytes) => `${Math.round(bytes / 1024 / 1024)}MB`;

/**
 * 上传一件作品：登记拿到上传地址 → 把文件用表单传到 S3 → 告诉云端开始转码和审核。
 * S3 那边没有开跨域，表单用 no-cors 发，看不到它的回应：传没传上以云端提交时查到的为准。
 * official：运营上传官方动画。replaceId：换这件官方动画的画面，名称和简介不变，不用再填。
 */
export default function WorkUploadSheet({ maxBytes, official, replaceId, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const { gFace3, setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const size = megabytes(maxBytes);
  const tooLarge = !!file && file.size > maxBytes;

  const fail = (error) => {
    setBusy(false);
    const refusal = REFUSALS[error?.message];
    operationFailed(LOG_SCOPE, error, refusal ? t(refusal, { size }) : t('market.upload.failed'));
  };

  const upload = async () => {
    setBusy(true);
    const lang = textLang(i18n.language);
    const created = replaceId
      ? await gFace3.replaceFace3Work(replaceId, file.size)
      : await gFace3.createFace3Work({
          name: name.trim(),
          desc: desc.trim(),
          lang: LANGS.includes(lang) ? lang : 'en',
          size: file.size,
          ...(official ? { official: true } : {}),
        });
    if (!created?.success) {
      fail(created);
      return;
    }
    const { work, upload: target } = created.data;
    const form = new FormData();
    Object.entries(target.fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', file);
    let sendError = null;
    const sent = await fetch(target.url, { method: 'POST', mode: 'no-cors', body: form }).catch((error) => {
      sendError = error;
      return null;
    });
    const submitted = sent ? await gFace3.submitFace3Work(work.workId) : null;
    if (!submitted?.success) {
      if (!replaceId) gFace3.deleteFace3Work(work.workId);
      fail(sent ? submitted : sendError);
      return;
    }
    setSnackbarValue({ open: true, msg: t('market.upload.started') });
    onDone(work.workId);
  };

  return (
    <Sheet
      open
      title={t(replaceId ? 'market.works.replace' : 'market.upload.title')}
      confirmLabel={t('market.upload.confirm')}
      busy={busy}
      canConfirm={!!file && !tooLarge && (!!replaceId || !!name.trim())}
      onClose={onClose}
      onConfirm={upload}
    >
      <input
        ref={input}
        type="file"
        accept="video/*,image/*"
        hidden
        onChange={(event) => setFile(event.target.files[0] || null)}
      />
      <Box sx={sheetCardSx}>
        <ButtonBase
          disabled={busy}
          onClick={() => input.current.click()}
          sx={{ width: '100%', minHeight: 52, px: '16px', justifyContent: 'space-between', gap: 1 }}
        >
          <Typography noWrap sx={{ fontSize: 17, color: file ? ios.label : 'primary.main' }}>
            {file ? file.name : t('market.upload.pick')}
          </Typography>
          {file && (
            <Typography sx={{ flexShrink: 0, fontSize: 15, color: ios.secondaryLabel }}>
              {`${(file.size / 1024 / 1024).toFixed(1)}MB`}
            </Typography>
          )}
        </ButtonBase>
      </Box>
      <SheetNote>
        {t(tooLarge ? 'market.upload.tooLarge' : NOTE_KEYS[replaceId ? 'replace' : 'create'], { size })}
      </SheetNote>
      {!replaceId && (
        <Box sx={sheetCardSx}>
          <SheetField
            label={t('market.upload.name')}
            placeholder={t('market.upload.name')}
            value={name}
            disabled={busy}
            maxLength={NAME_MAX}
            onChange={setName}
          />
          <SheetField
            label={t('market.upload.desc')}
            placeholder={t('market.upload.desc')}
            value={desc}
            disabled={busy}
            maxLength={DESC_MAX}
            onChange={setDesc}
          />
        </Box>
      )}
    </Sheet>
  );
}
