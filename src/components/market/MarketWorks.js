import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, ButtonBase, CircularProgress, IconButton, Switch, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { Sheet, SheetAction, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { emptyNoteSx, groupLabelSx, iosSwitchSx } from '@/components/SettingsGroup';
import { pickText } from '@/components/vision/Face3UnlockClipSetting';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { useFailureToast } from '@/hooks/useFailureToast';
import { notifyOperationFailure, withFailureReason } from '@/services/operationFailure';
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
const DELETE_REFUSALS = { busy: 'market.works.deleteBusy', has_buyers: 'market.works.deleteSold' };

const rowSx = {
  width: '100%',
  minHeight: 52,
  px: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 1,
};

/** 我的作品：自己上传的欢迎动画。传上去后云端转成门铃能播的格式并做审核，通过的可以用到自己的门铃、上架到扩展市场。 */
export default function MarketWorks() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { gFace3, gMediaType, setSnackbarValue } = useContext(GlobalStateContext);
  const { listFace3Works, shelfFace3Work, deleteFace3Work } = gFace3;
  const { setPrice, getSeller } = useMarket();
  /* null：还没读到 */
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [canCharge, setCanCharge] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.works.loadFailed'));

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(false);
    const res = await listFace3Works(controller.signal);
    if (controller.signal.aborted) return;
    if (!res?.success || !Array.isArray(res.data?.items)) {
      setFailed(res?.message || true);
      return;
    }
    setList(res.data);
  }, [listFace3Works]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    getSeller(controller.signal).then((res) => {
      if (!controller.signal.aborted) setCanCharge(!!res?.data?.seller?.chargesEnabled);
    });
    return () => controller.abort();
  }, [getSeller]);

  const works = list?.items || [];
  const processing = works.some((work) => work.status === 'processing');
  useEffect(() => {
    if (!processing) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [processing, list, load]);

  const detail = works.find((work) => work.workId === detailId) || null;
  const nameOf = (work) => pickText(work.name, i18n.language);
  const priceOf = (work) => (work.priceJpy ? formatYen(work.priceJpy) : t('market.free'));
  const statusOf = (work) => {
    if (work.status === 'approved')
      return work.listed ? t('market.works.listedAt', { price: priceOf(work) }) : t('market.works.unlisted');
    return t(`market.works.status.${work.status}`);
  };
  const replace = (work) =>
    setList((prev) => ({ ...prev, items: prev.items.map((it) => (it.workId === work.workId ? work : it)) }));

  const shelf = async (listed) => {
    setBusy(true);
    const res = await shelfFace3Work(detail.workId, listed);
    setBusy(false);
    if (!res?.success) {
      notifyOperationFailure(
        setSnackbarValue,
        `${LOG_SCOPE}.shelf`,
        withFailureReason(t('market.works.shelfFailed'), res?.message)
      );
      return;
    }
    replace(res.data.work);
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteFace3Work(detail.workId);
    setBusy(false);
    setDeleting(false);
    if (!res?.success) {
      const refusal = DELETE_REFUSALS[res?.message];
      notifyOperationFailure(
        setSnackbarValue,
        `${LOG_SCOPE}.remove`,
        refusal ? t(refusal) : withFailureReason(t('market.works.deleteFailed'), res?.message)
      );
      return;
    }
    setList((prev) => ({ ...prev, items: prev.items.filter((it) => it.workId !== detail.workId) }));
    setDetailId(null);
  };

  const full = !!list && works.length >= list.max;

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
        {!list && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress size={24} />}
          </Box>
        )}
        {list && works.length === 0 && <Box sx={emptyNoteSx}>{t('market.works.empty')}</Box>}
        {list && (
          <>
            <Box sx={gridSx}>
              {works.map((work) => (
                <MarketItemCard
                  key={work.workId}
                  poster={work.poster}
                  name={nameOf(work)}
                  subtitle={statusOf(work)}
                  highlight={work.status === 'processing'}
                  onClick={() => setDetailId(work.workId)}
                />
              ))}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: 2 }}>
              {t('market.works.limits', { count: works.length, max: list.max, size: megabytes(list.uploadMaxBytes) })}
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
                <Box sx={{ ...rowSx, ...iosSwitchSx }}>
                  <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.works.shelf')}</Typography>
                  <Switch
                    checked={detail.listed}
                    disabled={busy}
                    onChange={(event) => shelf(event.target.checked)}
                    inputProps={{ 'aria-label': t('market.works.shelf') }}
                  />
                </Box>
                <ButtonBase onClick={() => setPricing(true)} sx={{ ...rowSx, '&:active': { bgcolor: ios.pressed } }}>
                  <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.price.label')}</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', color: ios.secondaryLabel }}>
                    <Typography sx={{ fontSize: 17 }}>{priceOf(detail)}</Typography>
                    <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel }} />
                  </Box>
                </ButtonBase>
              </Box>
              <SheetNote>{t('market.works.shelfNote')}</SheetNote>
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
            <SheetText>{t(FAIL_KEYS[detail.failCode] || 'market.works.fail.other')}</SheetText>
          )}
          {detail.status !== 'processing' && (
            <Box sx={sheetCardSx}>
              <ButtonBase
                onClick={() => setDeleting(true)}
                sx={{ ...rowSx, justifyContent: 'center', fontSize: 17, color: ios.red }}
              >
                {t('market.works.delete')}
              </ButtonBase>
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
      {detail && pricing && canCharge && (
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
      {detail && pricing && !canCharge && (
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
          onClose={() => setUploading(false)}
          onDone={() => {
            setUploading(false);
            load();
          }}
        />
      )}
    </Box>
  );
}
