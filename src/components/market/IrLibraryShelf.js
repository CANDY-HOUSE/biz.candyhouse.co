import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useIrWork from '@/api/useIrWork';
import { Sheet, SheetAction, SheetLabel, SheetNote, SheetText, sheetCardSx } from '@/components/Sheet';
import { pickText, sortByName } from '@/components/vision/welcomeVidText';
import { useFailureToast } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { hairline, ios } from '@/theme/appHomeStyle';
import irCover from '@/assets/market/ir-library.svg';
import IrInstallDialog from './IrInstallDialog';
import MarketItemCard, { gridSx } from './MarketItemCard';
import PurchaseDialog from './PurchaseDialog';
import { IR_CATEGORIES, categoryKey } from './irLibrary';
import { formatYen } from './price';

/* shelf：上架中的全部；usable：这个账号能装的全部（免费的、买了的、自己做的） */
const FILTERS = { shelf: 'market.filter.community', usable: 'market.filter.usable' };
const PAGE_SIZE = 20;

/* 红外码库：别的用户用 Hub 3 的自学习做出来的遥控器。免费的和买了的可以装到自己管理的 Hub 3 上 */
export default function IrLibraryShelf({ market }) {
  const { t, i18n } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const { listIrShop, installIrWork } = useIrWork();
  const { createOrder, confirmOrder } = market;
  /* null：还没读到 */
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useFailureToast(failed, 'components/market/IrLibraryShelf', t('market.ir.loadFailed'));
  const [filter, setFilter] = useState('shelf');
  /* null：不按类别筛 */
  const [category, setCategory] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [buying, setBuying] = useState(false);
  const [installing, setInstalling] = useState(false);
  const abortRef = useRef(null);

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
      const res = await listIrShop(
        { source: filter === 'usable' ? filter : undefined, cursor: page?.nextCursor, limit: PAGE_SIZE },
        controller.signal
      );
      if (controller.signal.aborted) return;
      if (!res?.success || !Array.isArray(res.data?.items)) {
        setFailed(failureReason(res));
        return;
      }
      page = res.data;
      all.push(...page.items);
    } while (page.nextCursor);
    setItems(all);
  }, [listIrShop, filter]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const nameOf = (item) => pickText(item.name, i18n.language);
  /* 自己的作品算「我有」，但不是买来的：照样标价 */
  const priceText = (item) =>
    item.priceJpy ? (item.owned && !item.mine ? t('market.purchased') : formatYen(item.priceJpy)) : t('market.free');
  const categories = IR_CATEGORIES.filter(([value]) => items?.some((item) => item.category === value));
  const shown = sortByName(
    (items || []).filter((item) => category === null || item.category === category),
    i18n.language
  );
  const detail = items?.find((item) => item.workId === detailId) || null;

  const purchased = () => {
    setItems((prev) => prev.map((item) => (item.workId === detailId ? { ...item, owned: true } : item)));
    setBuying(false);
    setSnackbarValue({ open: true, msg: t('market.purchase.done') });
  };

  return (
    <>
      <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
        {Object.keys(FILTERS).map((key) => (
          <Chip
            key={key}
            label={t(FILTERS[key])}
            color={filter === key ? 'primary' : 'default'}
            variant={filter === key ? 'filled' : 'outlined'}
            onClick={() => setFilter(key)}
          />
        ))}
      </Stack>
      {categories.length > 1 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }}>
          {[[null, 'market.filter.all'], ...categories].map(([value, label]) => (
            <Chip
              key={label}
              size="small"
              label={t(label)}
              color={category === value ? 'primary' : 'default'}
              variant={category === value ? 'filled' : 'outlined'}
              onClick={() => setCategory(value)}
            />
          ))}
        </Box>
      )}
      <Box sx={gridSx}>
        {shown.map((item) => (
          <MarketItemCard
            key={item.workId}
            poster={irCover}
            name={nameOf(item)}
            tag={item.mine ? t('market.works.mine') : item.author || t('market.filter.community')}
            subtitle={priceText(item)}
            highlight={!item.owned}
            onClick={() => setDetailId(item.workId)}
          />
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 56 }}>
        {!items && !failed && <CircularProgress />}
        {failed && <Button onClick={load}>{t('market.retry')}</Button>}
        {items && shown.length === 0 && (
          <Typography sx={{ color: ios.secondaryLabel }}>{t('bizui.table.empty')}</Typography>
        )}
      </Box>

      {detail && (
        <Sheet open title={nameOf(detail)} maxWidth="sm" onClose={() => setDetailId(null)}>
          {pickText(detail.desc, i18n.language) && <SheetText>{pickText(detail.desc, i18n.language)}</SheetText>}
          <Box sx={sheetCardSx}>
            {[
              [t('market.ir.category'), t(categoryKey(detail.category))],
              [t('market.ir.author'), detail.mine ? t('market.works.mine') : detail.author],
              [t('market.price.label'), priceText(detail)],
            ].map(([label, value], index) => (
              <Box
                key={label}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 2,
                  px: '16px',
                  py: '12px',
                  borderTop: index ? hairline : 0,
                }}
              >
                <Typography sx={{ flexShrink: 0, color: ios.secondaryLabel }}>{label}</Typography>
                <Typography sx={{ color: ios.label, textAlign: 'right', wordBreak: 'break-word' }}>{value}</Typography>
              </Box>
            ))}
          </Box>
          <Box>
            <SheetLabel>{t('market.ir.keys')}</SheetLabel>
            <Box sx={{ ...sheetCardSx, display: 'flex', flexWrap: 'wrap', gap: 1, p: '12px' }}>
              {detail.keys.map((key, index) => (
                <Chip key={index} size="small" variant="outlined" label={key} sx={{ maxWidth: '100%' }} />
              ))}
            </Box>
          </Box>
          <Box>
            <Box sx={sheetCardSx}>
              {detail.owned ? (
                <SheetAction onClick={() => setInstalling(true)}>{t('market.ir.install.action')}</SheetAction>
              ) : (
                <SheetAction onClick={() => setBuying(true)}>
                  {t('market.buy', { price: formatYen(detail.priceJpy) })}
                </SheetAction>
              )}
            </Box>
            <SheetNote>{t(detail.priceJpy > 0 ? 'market.ir.hintPaid' : 'market.ir.hint')}</SheetNote>
          </Box>
        </Sheet>
      )}
      {detail && buying && (
        <PurchaseDialog
          item={{ itemId: detail.workId, priceJpy: detail.priceJpy }}
          name={nameOf(detail)}
          createOrder={createOrder}
          confirmOrder={confirmOrder}
          onClose={() => setBuying(false)}
          onPaid={purchased}
        />
      )}
      {detail && installing && (
        <IrInstallDialog workId={detail.workId} installIrWork={installIrWork} onClose={() => setInstalling(false)} />
      )}
    </>
  );
}
