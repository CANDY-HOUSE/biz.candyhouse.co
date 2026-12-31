import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, Chip, CircularProgress, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet, SheetAction, SheetNote, sheetCardSx } from '@/components/Sheet';
import { sortByName } from '@/components/vision/welcomeVidText';
import { pickText } from '@/utils/localText';
import { useFailureToast } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import MarketItemCard, { gridSx } from './MarketItemCard';
import PurchaseDialog from './PurchaseDialog';
import PriceSheet from './PriceSheet';
import ApplyToDoorbellDialog from './ApplyToDoorbellDialog';
import ChargeFilter, { ALL_CHARGES, matchesCharge } from './ChargeFilter';
import { formatYen } from './price';

const TYPE = 'face3Anim';
const PAGE_SIZE = 20;

/* Face3 AI 管家的形象：識別成功後門鈴屏幕播放的那段。免費的和買了的可以直接設到自己的門鈴上 */
export default function Face3AnimShelf({ market }) {
  const { t, i18n } = useTranslation();
  const { gFace3, gStripe, setSnackbarValue } = useContext(GlobalStateContext);
  const { listFace3Shop, listFace3ShopMore } = gFace3;
  const { createOrder, confirmOrder, setPrice } = market;
  /* null：还没读到 */
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useFailureToast(failed, 'components/market/Face3AnimShelf', t('face3.unlockClip.loadFailed'));
  const [charge, setCharge] = useState(ALL_CHARGES);
  const [defaultVid, setDefaultVid] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [buying, setBuying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [pricing, setPricing] = useState(false);
  const abortRef = useRef(null);

  /* 平台上架的和使用者上架的在雲端是兩個貨架（source 不帶 / community），一頁最多 20 件：各自一頁頁取完，合成一個清單再篩選、排序。
     每個貨架的第一頁是常駐讀取：這次的回包、之後貨架變了雲端推來的回包都走這裡，後面各頁跟著它重新取。
     取到一半又來了新的第一頁：前一輪作廢（latest 記著最新的一輪）。兩個貨架都讀到才顯示 */
  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setItems(null);
    setFailed(false);
    const shelves = {};
    const readShelf = (name, source) => {
      let latest;
      listFace3Shop(
        source,
        PAGE_SIZE,
        async (first) => {
          latest = first;
          const all = [];
          for (let res = first; ; res = await listFace3ShopMore(source, res.data.nextCursor, PAGE_SIZE, signal)) {
            if (signal.aborted || latest !== first) return;
            if (!res?.success || !Array.isArray(res.data?.items)) {
              setFailed(failureReason(res));
              return;
            }
            /* 翻頁途中有動畫被撤掉時，伺服端會從頭再給一遍：按 id 去重 */
            const seen = new Set(all.map((item) => item.welcomeVid));
            all.push(...res.data.items.filter((item) => !seen.has(item.welcomeVid)));
            if (!res.data.nextCursor) break;
          }
          shelves[name] = all;
          if (!source) setDefaultVid(first.data.defaultVid);
          if (shelves.official && shelves.community) setItems([...shelves.official, ...shelves.community]);
        },
        signal
      );
    };
    readShelf('official');
    readShelf('community', 'community');
  }, [listFace3Shop, listFace3ShopMore]);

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
    return item.mine ? t('market.works.mine') : item.author;
  };
  const shown = sortByName(
    (items || []).filter((item) => matchesCharge(item, charge)),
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
      <ChargeFilter value={charge} onChange={setCharge} sx={{ mb: 2 }} />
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
          {gStripe.customerInfo?.isCS && detail.official && detail.welcomeVid !== defaultVid && (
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
