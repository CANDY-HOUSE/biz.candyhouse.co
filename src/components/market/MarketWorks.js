import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, ButtonBase, Chip, CircularProgress, IconButton, Stack, Switch, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { Sheet, SheetAction, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { emptyNoteSx, groupLabelSx, iosSwitchSx } from '@/components/SettingsGroup';
import { pickText, sortByName } from '@/components/vision/Face3UnlockClipSetting';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { failureReason, withFailureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import ApplyToDoorbellDialog from './ApplyToDoorbellDialog';
import MarketItemCard, { gridSx } from './MarketItemCard';
import PriceSheet from './PriceSheet';
import WorkUploadSheet, { megabytes } from './WorkUploadSheet';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/MarketWorks';
const TYPE = 'face3Anim';
/* 有作品在转码 / 审核时隔这么久再问一次结果 */
const POLL_MS = 4000;
/* 处理失败的原因里有专门说法的几种，其余的只说「处理失败」 */
const FAIL_KEYS = {
  bad_source: 'market.works.fail.badSource',
  too_large: 'market.works.fail.tooLarge',
  review_unavailable: 'market.works.fail.reviewUnavailable',
  timeout: 'market.works.fail.timeout',
};
/* 替换画面失败：原来的画面还在，不用删；读不出、压不进的说法和新作品一样 */
const REPLACE_FAIL_KEYS = { bad_source: 'market.works.fail.badSource', too_large: 'market.works.fail.tooLarge' };
const DELETE_REFUSALS = { busy: 'market.works.deleteBusy', has_buyers: 'market.works.deleteSold' };
/* 运营多一个「官方」：官方动画也是作品，在这里上传、上下架、定价、替换 */
const SCOPES = { mine: 'market.works.mine', official: 'market.filter.official' };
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

const rowSx = {
  width: '100%',
  minHeight: 52,
  px: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 1,
};

/**
 * 我的作品：自己上传的欢迎动画。传上去后云端转成门铃能播的格式并做审核，通过的可以用到自己的门铃、上架到扩展市场。
 * 运营账号还能切到官方动画，管法相同；另外能替换画面，收费不用开通收款（收入归平台）。
 */
export default function MarketWorks() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { gFace3, gStripe, gMediaType } = useContext(GlobalStateContext);
  const { listFace3Works, shelfFace3Work, deleteFace3Work } = gFace3;
  const { setPrice, getSeller } = useMarket();
  /* null：还没读到 */
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [canCharge, setCanCharge] = useState(false);
  /* 收款账户没读到：不当成「还没开通」 */
  const [sellerFailed, setSellerFailed] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [scope, setScope] = useState('mine');
  const [state, setState] = useState('all');
  const [uploading, setUploading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.works.loadFailed'));
  useFailureToast(sellerFailed, `${LOG_SCOPE}.seller`, t('market.earnings.loadFailed'));
  const operationFailed = useOperationFailed();

  const official = scope === 'official';

  /* 云端一页最多 20 件，这里一页页取完再显示 */
  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(false);
    const items = [];
    let page;
    do {
      const res = await listFace3Works(controller.signal, { official, cursor: page?.nextCursor });
      if (controller.signal.aborted) return;
      if (!res?.success || !Array.isArray(res.data?.items)) {
        setFailed(failureReason(res));
        return;
      }
      page = res.data;
      items.push(...page.items);
    } while (page.nextCursor);
    setList({ ...page, items });
  }, [listFace3Works, official]);

  useEffect(() => {
    setList(null);
    setDetailId(null);
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    getSeller(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setCanCharge(!!res?.data?.seller?.chargesEnabled);
      setSellerFailed(res?.success ? false : failureReason(res));
    });
    return () => controller.abort();
  }, [getSeller]);

  const works = list?.items || [];
  const shown = sortByName(
    works.filter((work) => state === 'all' || stateOf(work) === state),
    i18n.language,
    (work) => work.workId === list.defaultVid
  );
  const processing = works.some((work) => stateOf(work) === 'processing');
  useEffect(() => {
    if (!processing) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [processing, list, load]);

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
    <Box sx={{ minHeight: '100%', bgcolor: ios.background, pb: 4 }}>
      <PageHeader
        onBack={() => navigate(-1)}
        title={t('market.mine.works')}
        sx={{ bgcolor: ios.background }}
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
              {isDefault && <SheetNote>{t('market.works.defaultNote')}</SheetNote>}
              {!isDefault && (
                <>
                  <Box sx={sheetCardSx}>
                    <Box sx={{ ...rowSx, ...iosSwitchSx }}>
                      <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.works.shelf')}</Typography>
                      <Switch
                        checked={detail.listed}
                        disabled={busy}
                        onChange={(event) => shelf(event.target.checked)}
                        inputProps={{ 'aria-label': t('market.works.shelf') }}
                      />
                    </Box>
                    <ButtonBase
                      onClick={() => {
                        if (!official && sellerFailed)
                          operationFailed(`${LOG_SCOPE}.seller`, sellerFailed, t('market.earnings.loadFailed'));
                        else setPricing(true);
                      }}
                      sx={{ ...rowSx, '&:active': { bgcolor: ios.pressed } }}
                    >
                      <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.price.label')}</Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', color: ios.secondaryLabel }}>
                        <Typography sx={{ fontSize: 17 }}>{priceOf(detail)}</Typography>
                        <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel }} />
                      </Box>
                    </ButtonBase>
                  </Box>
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
          {detail.status === 'rejected' && (
            <SheetText>
              {detail.review?.reason
                ? t('market.works.rejectedReason', { reason: detail.review.reason })
                : t('market.works.rejectedNote')}
            </SheetText>
          )}
          {detail.status === 'failed' && (
            <SheetText>
              {withFailureReason(t(FAIL_KEYS[detail.failCode] || 'market.works.fail.other'), detail.failCode)}
            </SheetText>
          )}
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
      {detail && applying && <ApplyToDoorbellDialog welcomeVid={detail.workId} onClose={() => setApplying(false)} />}
      {detail && pricing && (official || canCharge) && (
        <PriceSheet
          item={{ itemId: detail.workId, priceJpy: detail.priceJpy }}
          type={TYPE}
          setPrice={setPrice}
          onClose={() => setPricing(false)}
          onSaved={(priceJpy) => {
            replace({ ...detail, priceJpy });
            setPricing(false);
          }}
        />
      )}
      {detail && pricing && !official && !canCharge && (
        <Sheet
          open
          title={t('market.price.title')}
          confirmLabel={t('market.works.openEarnings')}
          onClose={() => setPricing(false)}
          onConfirm={() => navigate(PATHS.marketEarnings)}
        >
          <SheetText>{t('market.works.needSeller')}</SheetText>
        </Sheet>
      )}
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
