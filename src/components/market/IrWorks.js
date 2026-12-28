import { usePageBack } from '@/hooks/usePageBack';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, IconButton, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { Sheet, SheetAction, SheetLabel, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';
import { sortByName } from '@/components/vision/welcomeVidText';
import { pickText } from '@/utils/localText';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useIrWork from '@/api/useIrWork';
import useMarket from '@/api/useMarket';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import irCover from '@/assets/market/ir-library.svg';
import IrInstallDialog from './IrInstallDialog';
import IrWorkPublishSheet from './IrWorkPublishSheet';
import MarketItemCard, { gridSx } from './MarketItemCard';
import WorkSale, { useSeller } from './WorkSale';
import WorkTextSheet from './WorkTextSheet';
import { IR_WORK_TYPE, irSummary } from './irLibrary';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/IrWorks';

/**
 * 我的作品里的红外码库：自己用 Hub 3 的自学习做出来、发布成作品的遥控器。
 * 发布时就审核完了，所以列出来的都能用：装到自己的 Hub 3 上、上架到扩展功能、定价。
 */
export default function IrWorks({ typeSwitch }) {
  const { t, i18n } = useTranslation();
  const back = usePageBack();
  const { gMediaType, setSnackbarValue } = useContext(GlobalStateContext);
  const { createIrWork, listIrWorks, editIrWork, deleteIrWork, shelfIrWork, installIrWork } = useIrWork();
  const { setPrice, getSeller } = useMarket();
  const seller = useSeller(getSeller);
  /* null：还没读到 */
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.works.loadFailed'));
  const operationFailed = useOperationFailed();

  /* 常驻读取：这次的回包、之后作品变了云端推来的回包都走这里 */
  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(false);
    listIrWorks((res) => {
      if (!res?.success || !Array.isArray(res.data?.items)) {
        setFailed(failureReason(res));
        return;
      }
      setList(res.data);
    }, controller.signal);
  }, [listIrWorks]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const works = sortByName(list?.items || [], i18n.language);
  const detail = works.find((work) => work.workId === detailId) || null;
  const nameOf = (work) => pickText(work.name, i18n.language);
  const statusOf = (work) =>
    work.listed
      ? t('market.works.listedAt', { price: work.priceJpy ? formatYen(work.priceJpy) : t('market.free') })
      : t('market.works.unlisted');
  const replace = (work) =>
    setList((prev) => ({ ...prev, items: prev.items.map((it) => (it.workId === work.workId ? work : it)) }));

  const shelf = async (listed) => {
    setBusy(true);
    const res = await shelfIrWork(detail.workId, listed);
    setBusy(false);
    if (!res?.success) {
      operationFailed(`${LOG_SCOPE}.shelf`, res, t('market.works.shelfFailed'));
      return;
    }
    replace(res.data.work);
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteIrWork(detail.workId);
    setBusy(false);
    if (!res?.success) {
      operationFailed(
        `${LOG_SCOPE}.remove`,
        res,
        t(res?.message === 'has_buyers' ? 'market.works.deleteSold' : 'market.works.deleteFailed')
      );
      return;
    }
    setDeleting(false);
    setList((prev) => ({ ...prev, items: prev.items.filter((it) => it.workId !== detail.workId) }));
    setDetailId(null);
  };

  const full = !!list && works.length >= list.max;

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader
        onBack={back}
        title={t('market.mine.works')}
        action={
          <IconButton
            aria-label={t('market.ir.publish.title')}
            disabled={!list || full}
            onClick={() => setPublishing(true)}
            disableRipple
          >
            <AddRoundedIcon sx={{ color: !list || full ? ios.tertiaryLabel : ios.tint }} />
          </IconButton>
        }
      />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {typeSwitch}
        {!list && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {list && works.length === 0 && <Box sx={emptyNoteSx}>{t('market.ir.works.empty')}</Box>}
        <Box sx={gridSx}>
          {works.map((work) => (
            <MarketItemCard
              key={work.workId}
              poster={irCover}
              name={nameOf(work)}
              subtitle={statusOf(work)}
              onClick={() => setDetailId(work.workId)}
            />
          ))}
        </Box>
        {list && (
          <Typography sx={{ ...groupLabelSx, mt: 2 }}>
            {t('market.ir.works.limits', { count: works.length, max: list.max })}
          </Typography>
        )}
      </Box>

      {detail && (
        <Sheet open title={nameOf(detail)} maxWidth="sm" busy={busy} onClose={() => setDetailId(null)}>
          <SheetText>{pickText(detail.desc, i18n.language) || irSummary(t, detail)}</SheetText>
          <Box>
            <SheetLabel>{t('market.ir.keys')}</SheetLabel>
            <Box sx={{ ...sheetCardSx, display: 'flex', flexWrap: 'wrap', gap: 1, p: '12px' }}>
              {detail.keys.map((key, index) => (
                <Chip key={index} size="small" variant="outlined" label={key} sx={{ maxWidth: '100%' }} />
              ))}
            </Box>
            <SheetNote>{t('market.ir.works.snapshotNote')}</SheetNote>
          </Box>
          <Box sx={sheetCardSx}>
            <SheetAction onClick={() => setInstalling(true)}>{t('market.ir.install.action')}</SheetAction>
          </Box>
          <Box sx={sheetCardSx}>
            <SheetAction onClick={() => setEditing(true)}>{t('market.works.edit.action')}</SheetAction>
          </Box>
          <Box>
            <WorkSale
              work={detail}
              type={IR_WORK_TYPE}
              seller={seller}
              busy={busy}
              setPrice={setPrice}
              onShelf={shelf}
              onPriced={(priceJpy) => replace({ ...detail, priceJpy })}
            />
            <SheetNote>{t('market.ir.works.shelfNote')}</SheetNote>
          </Box>
          <Box sx={sheetCardSx}>
            <SheetAction danger onClick={() => setDeleting(true)}>
              {t('market.works.delete')}
            </SheetAction>
          </Box>
        </Sheet>
      )}
      <ActionMenu
        open={!!detail && deleting}
        title={t('market.ir.works.deleteNote')}
        onClose={() => setDeleting(false)}
      >
        <ActionMenuItem danger busy={busy} onClick={remove}>
          {t('market.works.delete')}
        </ActionMenuItem>
      </ActionMenu>
      {detail && editing && (
        <WorkTextSheet
          work={detail}
          save={(fields) => editIrWork(detail.workId, fields)}
          onClose={() => setEditing(false)}
          onSaved={(work) => {
            replace(work);
            setEditing(false);
          }}
        />
      )}
      {detail && installing && (
        <IrInstallDialog workId={detail.workId} installIrWork={installIrWork} onClose={() => setInstalling(false)} />
      )}
      {publishing && (
        <IrWorkPublishSheet
          createIrWork={createIrWork}
          onClose={() => setPublishing(false)}
          onDone={(work) => {
            setPublishing(false);
            setList((prev) => ({ ...prev, items: [work, ...prev.items] }));
            setSnackbarValue({ open: true, msg: t('market.ir.publish.done') });
          }}
        />
      )}
    </Box>
  );
}
