import { useState } from 'react';
import { Box, Chip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { CheckRow } from '@/components/biz/CheckTable';
import { Sheet, SheetField, SheetLabel, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { IR_TYPE_SELF_LEARNING } from '@/pages/personal/devices/wifi-module/ir/utils/remoteKeys';
import { IR_CATEGORIES, useManagedHub3s, workLang } from './irLibrary';

const NAME_MAX = 30;
const DESC_MAX = 80;
/* 云端这几种拒绝有专门的说法，其余的把原因附在后面 */
const REFUSALS = {
  no_permission: 'market.ir.install.noPermission',
  bad_remote: 'market.ir.publish.badRemote',
  no_keys: 'market.ir.publish.noKeys',
  unnamed_keys: 'market.ir.publish.unnamedKeys',
  key_no_data: 'market.ir.publish.keyNoData',
  too_many_keys: 'market.ir.publish.tooLarge',
  too_large: 'market.ir.publish.tooLarge',
  too_many_works: 'market.ir.publish.tooManyWorks',
  review_unavailable: 'market.ir.publish.reviewUnavailable',
};

/**
 * 发布一件红外作品：从自己管理的 Hub 3 上选一台自学习遥控器，云端把它此刻的按键存成作品。
 * 从扩展功能装来的遥控器不能再发布。名称、简介和按键名在发布时审核，没通过的不会留下。
 */
export default function IrWorkPublishSheet({ createIrWork, onClose, onDone }) {
  const { t, i18n } = useTranslation();
  const operationFailed = useOperationFailed();
  const hubs = useManagedHub3s();
  const learned = hubs.flatMap((hub) =>
    (hub.stateInfo?.remoteList || [])
      .filter((remote) => parseInt(remote.type, 10) === IR_TYPE_SELF_LEARNING)
      .map((remote) => ({ hub, remote }))
  );
  const remotes = learned.filter((entry) => !entry.remote.marketWorkId);
  const fromMarketNote = learned.length > remotes.length && <SheetNote>{t('market.ir.publish.marketNote')}</SheetNote>;
  const [picked, setPicked] = useState(remotes[0] || null);
  const [name, setName] = useState((remotes[0]?.remote.alias || '').slice(0, NAME_MAX));
  const [desc, setDesc] = useState('');
  /* null：还没选 */
  const [category, setCategory] = useState(null);
  const [busy, setBusy] = useState(false);

  const pick = (entry) => {
    setPicked(entry);
    setName((entry.remote.alias || '').slice(0, NAME_MAX));
  };

  const publish = async () => {
    setBusy(true);
    const res = await createIrWork({
      hub3DeviceId: picked.hub.deviceUUID,
      uuid: picked.remote.uuid,
      name: name.trim(),
      desc: desc.trim(),
      lang: workLang(i18n.language),
      category,
    });
    setBusy(false);
    if (!res?.success) {
      const reason = res?.data?.review?.reason;
      const rejected = reason ? t('market.works.rejectedReason', { reason }) : t('market.works.rejectedNote');
      operationFailed(
        'components/market/IrWorkPublishSheet',
        res,
        res?.message === 'rejected' ? rejected : t(REFUSALS[res?.message] || 'market.ir.publish.failed')
      );
      return;
    }
    onDone(res.data.work);
  };

  return (
    <Sheet
      open
      page
      title={t('market.ir.publish.title')}
      confirmLabel={t('market.ir.publish.confirm')}
      busy={busy}
      canConfirm={!!picked && !!name.trim() && category !== null}
      onClose={onClose}
      onConfirm={remotes.length ? publish : undefined}
    >
      {hubs.length === 0 && <SheetText>{t('market.ir.publish.noHub')}</SheetText>}
      {hubs.length > 0 && remotes.length === 0 && (
        <Box>
          <SheetText>{t('market.ir.publish.empty')}</SheetText>
          {fromMarketNote}
        </Box>
      )}
      {remotes.length > 0 && (
        <>
          <Box>
            <SheetLabel>{t('market.ir.publish.remote')}</SheetLabel>
            <Box role="radiogroup" sx={sheetCardSx}>
              {remotes.map((entry) => (
                <CheckRow
                  key={entry.remote.uuid}
                  single
                  disabled={busy}
                  on={entry.remote.uuid === picked?.remote.uuid}
                  onClick={() => pick(entry)}
                  title={entry.remote.alias || entry.remote.uuid}
                  note={entry.hub.deviceName}
                />
              ))}
            </Box>
            {fromMarketNote}
          </Box>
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
          <Box>
            <SheetLabel>{t('market.ir.category')}</SheetLabel>
            <Box sx={{ ...sheetCardSx, display: 'flex', flexWrap: 'wrap', gap: 1, p: '12px' }}>
              {IR_CATEGORIES.map(([value, label]) => (
                <Chip
                  key={value}
                  size="small"
                  label={t(label)}
                  disabled={busy}
                  color={category === value ? 'primary' : 'default'}
                  variant={category === value ? 'filled' : 'outlined'}
                  onClick={() => setCategory(value)}
                />
              ))}
            </Box>
            <SheetNote>{t('market.ir.publish.note')}</SheetNote>
          </Box>
        </>
      )}
    </Sheet>
  );
}
