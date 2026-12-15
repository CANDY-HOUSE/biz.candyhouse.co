import { useState } from 'react';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetField, SheetNote, sheetCardSx } from '@/components/Sheet';
import { pickText } from '@/components/vision/welcomeVidText';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { workLang } from './irLibrary';

const NAME_MAX = 30;
const DESC_MAX = 80;
const REFUSALS = { review_unavailable: 'market.works.edit.reviewUnavailable' };

/**
 * 改一件作品的名称和简介，各类作品共用。云端重新审核文字并补成四种语言，没通过的不改动。
 * 填的是当前界面语言的文字。save：({ name, desc, lang }) → 回包；改好的作品（回包的 data.work）交给 onSaved。
 */
export default function WorkTextSheet({ work, save, onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const operationFailed = useOperationFailed();
  const [name, setName] = useState(pickText(work.name, i18n.language).slice(0, NAME_MAX));
  const [desc, setDesc] = useState(pickText(work.desc, i18n.language).slice(0, DESC_MAX));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const res = await save({ name: name.trim(), desc: desc.trim(), lang: workLang(i18n.language) });
    setBusy(false);
    if (!res?.success) {
      const reason = res?.data?.review?.reason;
      const rejected = reason ? t('market.works.rejectedReason', { reason }) : t('market.works.rejectedNote');
      operationFailed(
        'components/market/WorkTextSheet',
        res,
        res?.message === 'rejected' ? rejected : t(REFUSALS[res?.message] || 'market.works.edit.failed')
      );
      return;
    }
    onSaved(res.data.work);
  };

  return (
    <Sheet
      open
      title={t('market.works.edit.action')}
      busy={busy}
      canConfirm={!!name.trim()}
      onClose={onClose}
      onConfirm={submit}
    >
      <Box>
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
        <SheetNote>{t('market.works.edit.note')}</SheetNote>
      </Box>
    </Sheet>
  );
}
