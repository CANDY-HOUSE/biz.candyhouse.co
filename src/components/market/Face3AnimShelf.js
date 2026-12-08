import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet, SheetAction, SheetNote, sheetCardSx } from '@/components/Sheet';
import { pickText, sortByName } from '@/components/vision/Face3UnlockClipSetting';
import { useFailureToast } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import MarketItemCard, { gridSx } from './MarketItemCard';
import PurchaseDialog from './PurchaseDialog';
import PriceSheet from './PriceSheet';
import ApplyToDoorbellDialog from './ApplyToDoorbellDialog';
import { formatYen } from './price';

const TYPE = 'face3Anim';
/* official：上架中的官方动画；community：用户上架的作品；usable：这个账号能用的全部（免费的、买了的、自己做的） */
const FILTERS = ['official', 'community', 'usable'];
/* 再按价格筛一道：买了的收费动画仍算收费 */
const CHARGES = { all: 'market.filter.all', free: 'market.free', paid: 'market.filter.paid' };
const PAGE_SIZE = 20;

/* Face3 欢迎动画：识别成功后门铃屏幕播放的那段。免费的和买了的可以直接设到自己的门铃上 */
export default function Face3AnimShelf({ market }) {
  const { t, i18n } = useTranslation();
  const { gFace3, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const { listFace3Shop } = gFace3;
  const { createOrder, confirmOrder, setPrice } = market;
  /* null：还没读到 */
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useFailureToast(failed, 'components/market/Face3AnimShelf', t('face3.unlockClip.loadFailed'));
  const [filter, setFilter] = useState(FILTERS[0]);
  const [charge, setCharge] = useState('all');
  const [defaultVid, setDefaultVid] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [buying, setBuying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pricing, setPricing] = useState(false);
  const abortRef = useRef(null);
  const source = filter === 'official' ? undefined : filter;

  /* 云端一页最多 20 件，这里一页页取完再筛选、排序 */
  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setItems(null);
    setFailed(false);
    const all = [];
    let page;
    do {
      const res = await listFace3Shop({
        source,
        cursor: page?.nextCursor,
        limit: PAGE_SIZE,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!res?.success || !Array.isArray(res.data?.items)) {
        setFailed(failureReason(res));
        return;
      }
      page = res.data;
      /* 翻页途中有动画被撤掉时，服务端会从头再给一遍：按 id 去重 */
      const seen = new Set(all.map((item) => item.welcomeVid));
      all.push(...page.items.filter((item) => !seen.has(item.welcomeVid)));
    } while (page.nextCursor);
    setDefaultVid(page.defaultVid);
    setItems(all);
  }, [listFace3Shop, source]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const nameOf = (item) => pickText(item.name, i18n.language);
  /* 自己的作品在社区货架里算「我有」，但不是买来的：照样标价 */
  const priceText = (item) =>
    item.priceJpy ? (item.owned && !item.mine ? t('market.purchased') : formatYen(item.priceJpy)) : t('market.free');
  const tagOf = (item) => {
    if (item.welcomeVid === defaultVid) return t('face3.unlockClip.defaultTag');
    if (item.mine) return t('market.works.mine');
    return item.official ? t('market.filter.official') : item.author || t('market.filter.community');
  };
  const shown = sortByName(
    (items || []).filter((item) => charge === 'all' || charge === (item.priceJpy > 0 ? 'paid' : 'free')),
    i18n.language,
    (item) => item.welcomeVid === defaultVid
  );
  const detail = items?.find((item) => item.welcomeVid === detailId) || null;

  const purchased = () => {
    setItems((prev) => prev.map((item) => (item.welcomeVid === detailId ? { ...item, owned: true } : item)));
    setBuying(false);
    setSnackbarValue({ open: true, msg: t('market.purchase.done') });
  };

  /* 改价后「我有没有」按新价重算：免费的都有；原来免费、现在收费的先当没有，买过的话再点购买时云端会认 */
  const priced = (priceJpy) => {
    setItems((prev) =>
      prev.map((item) =>
        item.welcomeVid === detailId
          ? { ...item, priceJpy, owned: priceJpy === 0 || (item.priceJpy > 0 && item.owned) }
          : item
      )
    );
    setPricing(false);
  };

  return (
    <>
      <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
        {FILTERS.map((key) => (
          <Chip
            key={key}
            label={t(`market.filter.${key}`)}
            color={filter === key ? 'primary' : 'default'}
            variant={filter === key ? 'filled' : 'outlined'}
            onClick={() => setFilter(key)}
          />
        ))}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
        {Object.keys(CHARGES).map((key) => (
          <Chip
            key={key}
            size="small"
            label={t(CHARGES[key])}
            color={charge === key ? 'primary' : 'default'}
            variant={charge === key ? 'filled' : 'outlined'}
            onClick={() => setCharge(key)}
          />
        ))}
      </Stack>
      <Box sx={gridSx}>
        {shown.map((item) => (
          <MarketItemCard
            key={item.welcomeVid}
            poster={item.poster}
            name={nameOf(item)}
            tag={tagOf(item)}
            subtitle={priceText(item)}
            highlight={!item.owned}
            onClick={() => setDetailId(item.welcomeVid)}
          />
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 56 }}>
        {!items && !failed && <CircularProgress />}
        {failed && <Button onClick={load}>{t('face3.unlockClip.loadFailed')}</Button>}
        {items && shown.length === 0 && (
          <Typography sx={{ color: ios.secondaryLabel }}>{t('bizui.table.empty')}</Typography>
        )}
      </Box>

      {detail && (
        <Sheet open title={nameOf(detail)} maxWidth="sm" onClose={() => setDetailId(null)}>
          <Box
            component="video"
            key={detail.welcomeVid}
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
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: '4px' }}>
            <Typography sx={{ flex: 1, minWidth: 0, fontSize: 15, color: ios.label, wordBreak: 'break-word' }}>
              {pickText(detail.desc, i18n.language)}
            </Typography>
            <Chip size="small" color={detail.owned ? 'default' : 'primary'} label={priceText(detail)} />
          </Box>
          <Box sx={sheetCardSx}>
            {detail.owned ? (
              <SheetAction onClick={() => setApplying(true)}>{t('market.apply.action')}</SheetAction>
            ) : (
              <SheetAction onClick={() => setBuying(true)}>
                {t('market.buy', { price: formatYen(detail.priceJpy) })}
              </SheetAction>
            )}
          </Box>
          <SheetNote>{t(detail.priceJpy > 0 ? 'market.anim.hintPaid' : 'market.anim.hint')}</SheetNote>
          {/* 运营给官方动画定价。默认那段是固件内置的，不能收费；用户作品由作者自己定价 */}
          {gStripe.customerInfo?.isCS && filter === 'official' && detail.welcomeVid !== defaultVid && (
            <Box sx={sheetCardSx}>
              <ButtonBase
                onClick={() => setPricing(true)}
                sx={{
                  width: '100%',
                  minHeight: 52,
                  px: '16px',
                  justifyContent: 'space-between',
                  gap: 1,
                  '&:active': { bgcolor: ios.pressed },
                }}
              >
                <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.price.label')}</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', color: ios.secondaryLabel }}>
                  <Typography sx={{ fontSize: 17 }}>
                    {detail.priceJpy ? formatYen(detail.priceJpy) : t('market.free')}
                  </Typography>
                  <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel }} />
                </Box>
              </ButtonBase>
            </Box>
          )}
        </Sheet>
      )}
      {detail && buying && (
        <PurchaseDialog
          item={{ itemId: detail.welcomeVid, priceJpy: detail.priceJpy }}
          name={nameOf(detail)}
          createOrder={createOrder}
          confirmOrder={confirmOrder}
          onClose={() => setBuying(false)}
          onPaid={purchased}
        />
      )}
      {detail && pricing && (
        <PriceSheet
          item={{ itemId: detail.welcomeVid, priceJpy: detail.priceJpy }}
          type={TYPE}
          setPrice={setPrice}
          onClose={() => setPricing(false)}
          onSaved={priced}
        />
      )}
      {detail && applying && (
        <ApplyToDoorbellDialog welcomeVid={detail.welcomeVid} onClose={() => setApplying(false)} />
      )}
    </>
  );
}
