import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { emptyNoteSx, groupCardSx, groupLabelSx } from '@/components/SettingsGroup';
import { pickText } from '@/components/vision/Face3UnlockClipSetting';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { useFailureToast } from '@/hooks/useFailureToast';
import { notifyOperationFailure, withFailureReason } from '@/services/operationFailure';
import { hairline, ios } from '@/theme/appHomeStyle';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/MarketRevenue';

const rowSx = { display: 'flex', alignItems: 'center', gap: '12px', minHeight: 52, px: '16px', py: '8px' };

/* 云端按日本时间分月，明细的时间也按日本时间显示，和所在的月份对得上 */
const monthLabel = (month, language) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(language, { year: 'numeric', month: 'long', timeZone: 'UTC' });
const timeLabel = (ms, language) =>
  new Date(ms).toLocaleString(language, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tokyo',
  });

/**
 * 平台营收（只有运营账号能看，云端把关）：官方商品的销售额、用户作品的抽成和两者合计，累计和按月。
 * 点一个月（地址带 ?month=）看那个月的每一笔，官方商品的可以在这里退款（用户作品的由作者在收益页退）。
 * 只算扩展市场里的交易，与 Biz 订阅无关。
 */
export default function MarketRevenue() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const month = searchParams.get('month');
  const { gMediaType, setSnackbarValue } = useContext(GlobalStateContext);
  const { getRevenue, refundOfficialSale } = useMarket();
  /* null：还没读到。记下是哪个月的：换月份后、新的读到前，不拿上一份来画 */
  const [loaded, setLoaded] = useState(null);
  const revenue = loaded?.month === month ? loaded.data : null;
  const [failed, setFailed] = useState(false);
  const [refundItem, setRefundItem] = useState(null);
  const [refunding, setRefunding] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.revenue.loadFailed'));

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoaded(null);
    setFailed(false);
    const res = await getRevenue(month, controller.signal);
    if (controller.signal.aborted) return;
    if (!res?.success) {
      setFailed(res?.message || true);
      return;
    }
    setLoaded({ month, data: res.data });
  }, [getRevenue, month]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const refund = async () => {
    setRefunding(true);
    const res = await refundOfficialSale(refundItem.id, refundItem.buyerId, refundItem.itemId);
    setRefunding(false);
    setRefundItem(null);
    if (!res?.success) {
      notifyOperationFailure(
        setSnackbarValue,
        `${LOG_SCOPE}.refund`,
        withFailureReason(t('market.earnings.refundFailed'), res?.message)
      );
      return;
    }
    setSnackbarValue({ open: true, msg: t('market.earnings.refundDone') });
    load();
  };

  return (
    <Box sx={{ minHeight: '100%', bgcolor: ios.background, pb: 4 }}>
      <PageHeader
        onBack={() => navigate(-1)}
        title={month ? monthLabel(month, i18n.language) : t('market.mine.revenue')}
        sx={{ bgcolor: ios.background }}
      />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {!revenue && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {revenue && !month && (
          <>
            <Box sx={groupCardSx}>
              {[
                ['official', revenue.officialJpy],
                ['fee', revenue.feeJpy],
                ['total', revenue.officialJpy + revenue.feeJpy],
              ].map(([key, amount], index) => (
                <Box key={key} sx={{ ...rowSx, justifyContent: 'space-between', borderTop: index ? hairline : 0 }}>
                  <Typography sx={{ fontSize: 17, color: ios.label }}>{t(`market.revenue.${key}`)}</Typography>
                  <Typography sx={{ fontSize: 17, color: ios.secondaryLabel }}>{formatYen(amount)}</Typography>
                </Box>
              ))}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.revenue.note')}</Typography>

            <Typography sx={{ ...groupLabelSx, mt: 3, mb: '6px' }}>{t('market.revenue.monthly')}</Typography>
            <Box sx={groupCardSx}>
              {revenue.months.length === 0 && <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
              {revenue.months.map((entry, index) => (
                <ButtonBase
                  key={entry.month}
                  onClick={() => navigate(`${PATHS.marketRevenue}?month=${entry.month}`)}
                  sx={{
                    ...rowSx,
                    width: '100%',
                    textAlign: 'left',
                    borderTop: index ? hairline : 0,
                    '&:active': { bgcolor: ios.pressed },
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 16, color: ios.label }}>
                      {monthLabel(entry.month, i18n.language)}
                    </Typography>
                    <Typography sx={{ fontSize: 13, color: ios.secondaryLabel }}>
                      {t('market.revenue.official')} {formatYen(entry.officialJpy)}
                      {' · '}
                      {t('market.revenue.fee')} {formatYen(entry.feeJpy)}
                    </Typography>
                  </Box>
                  <Typography sx={{ flexShrink: 0, fontSize: 16, color: ios.label }}>
                    {formatYen(entry.officialJpy + entry.feeJpy)}
                  </Typography>
                  <KeyboardArrowRightIcon sx={{ flexShrink: 0, fontSize: 22, color: ios.tertiaryLabel }} />
                </ButtonBase>
              ))}
            </Box>
          </>
        )}
        {revenue && month && (
          <Box sx={groupCardSx}>
            {revenue.items.length === 0 && <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
            {revenue.items.map((item, index) => (
              <Box key={item.id} sx={{ ...rowSx, borderTop: index ? hairline : 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 16, color: ios.label }}>
                    {pickText(item.name, i18n.language) || t('market.types.face3Anim')}
                  </Typography>
                  <Typography sx={{ fontSize: 13, color: ios.secondaryLabel, wordBreak: 'break-word' }}>
                    {timeLabel(item.paidAt, i18n.language)}
                    {' · '}
                    {item.official ? t('market.filter.official') : item.seller || t('market.filter.community')}
                  </Typography>
                  {item.buyer && (
                    <Typography sx={{ fontSize: 13, color: ios.secondaryLabel, wordBreak: 'break-word' }}>
                      {t('market.revenue.buyer', { buyer: item.buyer })}
                    </Typography>
                  )}
                  <Typography sx={{ fontSize: 12, color: ios.secondaryLabel, wordBreak: 'break-all' }}>
                    {item.id}
                  </Typography>
                </Box>
                <Box sx={{ flexShrink: 0, textAlign: 'right' }}>
                  <Typography sx={{ fontSize: 16, color: ios.label }}>{formatYen(item.incomeJpy)}</Typography>
                  {item.official ? (
                    <ButtonBase
                      onClick={() => setRefundItem(item)}
                      sx={{ py: '2px', fontSize: 13, color: 'primary.main' }}
                    >
                      {t('market.earnings.refund')}
                    </ButtonBase>
                  ) : (
                    <Typography sx={{ fontSize: 13, color: ios.secondaryLabel }}>
                      {t('market.revenue.soldFor', { price: formatYen(item.amountJpy) })}
                    </Typography>
                  )}
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
      <ActionMenu open={!!refundItem} title={t('market.revenue.refundNote')} onClose={() => setRefundItem(null)}>
        <ActionMenuItem danger busy={refunding} onClick={refund}>
          {t('market.earnings.refund')}
        </ActionMenuItem>
      </ActionMenu>
    </Box>
  );
}
