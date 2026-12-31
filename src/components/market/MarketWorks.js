import { usePageBack } from '@/hooks/usePageBack';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, IconButton, Stack, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import Segmented from '@/components/Segmented';
import { Sheet, SheetAction, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { emptyNoteSx, groupLabelSx } from '@/components/SettingsGroup';
import { sortByName } from '@/components/vision/welcomeVidText';
import { pickText } from '@/utils/localText';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { failureReason, withFailureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import ApplyToDoorbellDialog from './ApplyToDoorbellDialog';
import IrWorks from './IrWorks';
import MarketItemCard, { gridSx } from './MarketItemCard';
import WorkSale, { useSeller } from './WorkSale';
import WorkTextSheet from './WorkTextSheet';
import WorkUploadSheet, { megabytes } from './WorkUploadSheet';
import { WORK_POLL_MS, listAllFace3Works, watchAllFace3Works, workProblemText } from './face3Works';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/MarketWorks';
const TYPE = 'face3Anim';
/* 替换画面失败：原来的画面还在，不用删；读不出、压不进的说法和新作品一样 */
const REPLACE_FAIL_KEYS = { bad_source: 'market.works.fail.badSource', too_large: 'market.works.fail.tooLarge' };
const DELETE_REFUSALS = { busy: 'market.works.deleteBusy', has_buyers: 'market.works.deleteSold' };
/* 运营多一个「官方」：官方动画也是作品，在这里上传、上下架、定价、替换 */
const SCOPES = { mine: 'market.works.mine', official: 'market.platform' };
/* 再按状态筛一道；没传完、没通过审核、处理失败的只在「全部」里 */
const STATES = {
  all: 'market.filter.all',
  listed: 'market.works.listed',
  unlisted: 'market.works.unlisted',
  processing: 'market.works.status.processing',
};
const stateOf = (work) => {
  if (work.status === 'processing' || work.replacing === 'processing') return 'processing';
  if (work.status !== 'approved') return null;
  return work.listed ? 'listed' : 'unlisted';
};

/**
 * 我的作品：自己上傳的形象。傳上去後雲端轉成門鈴能播的格式並做審核，通過的可以用到自己的門鈴、上架到擴展市場。
 * 運營賬號還能切到官方動畫，管法相同；另外能替換畫面，收費不用開通收款（收入歸平台）。
 */
function Face3Works({ typeSwitch }) {
  const { t, i18n } = useTranslation();
  const back = usePageBack();
  const { gFace3, gStripe, gMediaType } = useContext(GlobalStateContext);
  const { listFace3Works, listFace3WorksOnce, editFace3Work, shelfFace3Work, deleteFace3Work } = gFace3;
  const { setPrice, getSeller } = useMarket();
  /* null：还没读到 */
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const seller = useSeller(getSeller);
  const [detailId, setDetailId] = useState(null);
  const [scope, setScope] = useState('mine');
  const [state, setState] = useState('all');
  const [uploading, setUploading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.works.loadFailed'));
  const operationFailed = useOperationFailed();

  const official = scope === 'official';

  /* 作品是常駐讀取：這次的回包、之後作品變了（審核完了、別的畫面改了）雲端推來的回包都走同一個 callback */
  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(false);
    watchAllFace3Works(
      listFace3Works,
      listFace3WorksOnce,
      (loaded) => (loaded.works ? setList(loaded.works) : setFailed(failureReason(loaded.failure))),
      controller.signal,
      official
    );
  }, [listFace3Works, listFace3WorksOnce, official]);

  useEffect(() => {
    setList(null);
    setDetailId(null);
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const works = list?.items || [];
  const shown = sortByName(
    works.filter((work) => state === 'all' || stateOf(work) === state),
    i18n.language,
    (work) => work.workId === list.defaultVid
  );
  const processing = works.some((work) => stateOf(work) === 'processing');
  /* 處理中的作品逾時算失敗，是雲端照時間算的，資料表沒有變更、等不到推送：有處理中的就隔一會兒問一次。
     用只問一次的那種：常駐讀取留著不動（重發一次常駐讀取，雲端就要把同一筆訂閱重寫一次） */
  useEffect(() => {
    if (!processing) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const loaded = await listAllFace3Works(listFace3WorksOnce, controller.signal, official);
      if (controller.signal.aborted) return;
      if (loaded.works) setList(loaded.works);
      else setFailed(failureReason(loaded.failure));
    }, WORK_POLL_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [processing, list, listFace3WorksOnce, official]);

  const detail = works.find((work) => work.workId === detailId) || null;
  const nameOf = (work) => pickText(work.name, i18n.language);
  const priceOf = (work) => (work.priceJpy ? formatYen(work.priceJpy) : t('market.free'));
  const statusOf = (work) => {
    if (work.replacing === 'processing') return t('market.works.status.processing');
    if (work.status === 'approved')
      return work.listed ? t('market.works.listedAt', { price: priceOf(work) }) : t('market.works.unlisted');
    return t(`market.works.status.${work.status}`);
  };
  /* 默认那段是门铃内置的：不能下架、定价、替换、删除 */
  const isDefault = !!detail && detail.workId === list.defaultVid;
  const busyReplacing = detail?.replacing === 'processing';
  const replace = (work) =>
    setList((prev) => ({ ...prev, items: prev.items.map((it) => (it.workId === work.workId ? work : it)) }));

  const shelf = async (listed) => {
    setBusy(true);
    const res = await shelfFace3Work(detail.workId, listed);
    setBusy(false);
    if (!res?.success) {
      operationFailed(`${LOG_SCOPE}.shelf`, res, t('market.works.shelfFailed'));
      return;
    }
    replace(res.data.work);
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteFace3Work(detail.workId);
    setBusy(false);
    if (!res?.success) {
      operationFailed(`${LOG_SCOPE}.remove`, res, t(DELETE_REFUSALS[res?.message] || 'market.works.deleteFailed'));
      return;
    }
    setDeleting(false);
    setList((prev) => ({ ...prev, items: prev.items.filter((it) => it.workId !== detail.workId) }));
    setDetailId(null);
  };

  const full = !!list && list.max != null && works.length >= list.max;

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader
        onBack={back}
        title={t('market.mine.works')}
        action={
          <IconButton
            aria-label={t('market.upload.title')}
            disabled={!list || full}
            onClick={() => setUploading(true)}
            disableRipple
          >
            <AddRoundedIcon sx={{ color: !list || full ? ios.tertiaryLabel : ios.tint }} />
          </IconButton>
        }
      />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {typeSwitch}
        {!!gStripe.customerInfo?.isCS && (
          <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
            {Object.keys(SCOPES).map((key) => (
              <Chip
                key={key}
                label={t(SCOPES[key])}
                color={scope === key ? 'primary' : 'default'}
                variant={scope === key ? 'filled' : 'outlined'}
                onClick={() => setScope(key)}
              />
            ))}
          </Stack>
        )}
        {!list && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {list && works.length === 0 && <Box sx={emptyNoteSx}>{t('market.works.empty')}</Box>}
        {list && works.length > 0 && (
          <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
            {Object.keys(STATES).map((key) => (
              <Chip
                key={key}
                size="small"
                label={t(STATES[key])}
                color={state === key ? 'primary' : 'default'}
                variant={state === key ? 'filled' : 'outlined'}
                onClick={() => setState(key)}
              />
            ))}
          </Stack>
        )}
        {list && works.length > 0 && shown.length === 0 && <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
        {list && (
          <>
            <Box sx={gridSx}>
              {shown.map((work) => (
                <MarketItemCard
                  key={work.workId}
                  poster={work.poster}
                  name={nameOf(work)}
                  subtitle={statusOf(work)}
                  highlight={stateOf(work) === 'processing'}
                  onClick={() => setDetailId(work.workId)}
                />
              ))}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: 2 }}>
              {t(list.max == null ? 'market.works.limitsOfficial' : 'market.works.limits', {
                count: works.length,
                max: list.max,
                size: megabytes(list.uploadMaxBytes),
              })}
            </Typography>
          </>
        )}
      </Box>

      {detail && (
        <Sheet open title={nameOf(detail)} maxWidth="sm" busy={busy} onClose={() => setDetailId(null)}>
          {detail.status === 'approved' && (
            <>
              <Box
                component="video"
                key={detail.workId}
                src={detail.preview}
                poster={detail.poster || undefined}
                controls
                playsInline
                preload="metadata"
                sx={{
                  display: 'block',
                  width: '100%',
                  aspectRatio: '4 / 3',
                  borderRadius: ios.cardRadius,
                  bgcolor: '#000',
                }}
              />
              {pickText(detail.desc, i18n.language) && <SheetText>{pickText(detail.desc, i18n.language)}</SheetText>}
              <Box sx={sheetCardSx}>
                <SheetAction onClick={() => setApplying(true)}>{t('market.apply.action')}</SheetAction>
              </Box>
              <Box sx={sheetCardSx}>
                <SheetAction onClick={() => setEditing(true)}>{t('market.works.edit.action')}</SheetAction>
              </Box>
              {isDefault && <SheetNote>{t('market.works.defaultNote')}</SheetNote>}
              {!isDefault && (
                <>
                  <WorkSale
                    work={detail}
                    type={TYPE}
                    seller={seller}
                    free={official}
                    busy={busy}
                    setPrice={setPrice}
                    onShelf={shelf}
                    onPriced={(priceJpy) => replace({ ...detail, priceJpy })}
                  />
                  <SheetNote>{t(official ? 'market.works.shelfNoteOfficial' : 'market.works.shelfNote')}</SheetNote>
                </>
              )}
              {official && !isDefault && !busyReplacing && (
                <Box sx={sheetCardSx}>
                  <SheetAction onClick={() => setReplacing(true)}>{t('market.works.replace')}</SheetAction>
                </Box>
              )}
              {busyReplacing && <SheetNote>{t('market.works.replacingNote')}</SheetNote>}
              {detail.replacing === 'failed' && (
                <SheetNote>
                  {withFailureReason(
                    t(REPLACE_FAIL_KEYS[detail.replaceFailCode] || 'market.works.replaceFailedNote'),
                    detail.replaceFailCode
                  )}
                </SheetNote>
              )}
            </>
          )}
          {detail.status === 'processing' && <SheetText>{t('market.works.processingNote')}</SheetText>}
          {['rejected', 'failed'].includes(detail.status) && <SheetText>{workProblemText(t, detail)}</SheetText>}
          {detail.status !== 'processing' && !isDefault && !busyReplacing && (
            <Box sx={sheetCardSx}>
              <SheetAction danger onClick={() => setDeleting(true)}>
                {t('market.works.delete')}
              </SheetAction>
            </Box>
          )}
        </Sheet>
      )}
      <ActionMenu open={!!detail && deleting} title={t('market.works.deleteNote')} onClose={() => setDeleting(false)}>
        <ActionMenuItem danger busy={busy} onClick={remove}>
          {t('market.works.delete')}
        </ActionMenuItem>
      </ActionMenu>
      {detail && editing && (
        <WorkTextSheet
          work={detail}
          save={(fields) => editFace3Work(detail.workId, fields)}
          onClose={() => setEditing(false)}
          onSaved={(work) => {
            replace(work);
            setEditing(false);
          }}
        />
      )}
      {detail && applying && <ApplyToDoorbellDialog welcomeVid={detail.workId} onClose={() => setApplying(false)} />}
      {uploading && (
        <WorkUploadSheet
          maxBytes={list.uploadMaxBytes}
          official={official}
          onClose={() => setUploading(false)}
          onDone={() => {
            setUploading(false);
            load();
          }}
        />
      )}
      {detail && replacing && (
        <WorkUploadSheet
          maxBytes={list.uploadMaxBytes}
          replaceId={detail.workId}
          onClose={() => setReplacing(false)}
          onDone={() => {
            setReplacing(false);
            load();
          }}
        />
      )}
    </Box>
  );
}

const TYPES = { face3Anim: Face3Works, irLibrary: IrWorks };

/** 我的作品：按作品类型分开看，各类自己一页（形象、红外码库），页面标题下面切换 */
export default function MarketWorks() {
  const { t } = useTranslation();
  const [type, setType] = useState('face3Anim');
  const Works = TYPES[type];
  return (
    <Works
      typeSwitch={
        <Segmented
          large
          value={type}
          options={Object.keys(TYPES).map((key) => ({ value: key, label: t(`market.types.${key}`) }))}
          onChange={setType}
          sx={{ mb: 2 }}
        />
      }
    />
  );
}
