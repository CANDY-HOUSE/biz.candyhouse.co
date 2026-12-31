import { usePageBack } from '@/hooks/usePageBack';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { emptyNoteSx, groupCardSx, groupLabelSx } from '@/components/SettingsGroup';
import { pickText } from '@/utils/localText';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useIrWork from '@/api/useIrWork';
import useMarket from '@/api/useMarket';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { isAppShell, requestNative } from '@/services/appBridge';
import { failureReason } from '@/services/operationFailure';
import { hairline, ios } from '@/theme/appHomeStyle';
import { watchAllFace3Works } from './face3Works';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/MarketEarnings';
/* 云端只认这两个回跳地址；从别的地址（真机调试时的局域网地址）打开时回到正式站 */
const RETURN_ORIGINS = ['https://biz.candyhouse.co', 'http://localhost:3000'];

const ONBOARD_POLL_MS = 5000;

const stateOf = (seller) => {
  if (!seller) return 'none';
  if (seller.chargesEnabled) return seller.requirementsDue ? 'infoDue' : 'ready';
  return seller.detailsSubmitted ? 'reviewing' : 'incomplete';
};

const rowSx = { display: 'flex', alignItems: 'center', gap: '12px', minHeight: 52, px: '16px', py: '8px' };

/** 收益：把自己的作品卖给别人的收款账户（Stripe 托管开户）和卖出记录。买家付的钱直接进作者的收款账户，平台只收手续费。 */
export default function MarketEarnings() {
  const { t, i18n } = useTranslation();
  const back = usePageBack();
  const { gFace3, gMediaType, setSnackbarValue } = useContext(GlobalStateContext);
  const { listFace3Works, listFace3WorksOnce } = gFace3;
  const { listIrWorks } = useIrWork();
  const { getSeller, onboardSeller, listSales, refundSale } = useMarket();
  /* undefined：还没读到；null：还没开通 */
  const [seller, setSeller] = useState(undefined);
  /* null：还没读到 */
  const [sales, setSales] = useState(null);
  const [names, setNames] = useState({});
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [refundId, setRefundId] = useState(null);
  const [refunding, setRefunding] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, LOG_SCOPE, t('market.earnings.loadFailed'));
  const [namesFailed, setNamesFailed] = useState(false);
  useFailureToast(namesFailed, `${LOG_SCOPE}.works`, t('market.works.loadFailed'));
  const operationFailed = useOperationFailed();

  /* 收款帳戶和賣出記錄都讀到才顯示。賣出記錄、兩種作品是常駐讀取：這次的回包、之後資料變了雲端推來的回包都走同一個 callback */
  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setFailed(false);
    setNamesFailed(false);
    const fail = (res) =>
      setFailed((prev) => [prev, failureReason(res)].filter((reason) => typeof reason === 'string').join('; ') || true);
    const addNames = (works) =>
      setNames((prev) => ({ ...prev, ...Object.fromEntries(works.map((work) => [work.workId, work.name])) }));
    getSeller(signal).then((account) => {
      if (signal.aborted) return;
      if (account?.success) setSeller(account.data.seller);
      else fail(account);
    });
    listSales((sold) => (Array.isArray(sold?.data?.items) ? setSales(sold.data.items) : fail(sold)), signal);
    watchAllFace3Works(
      listFace3Works,
      listFace3WorksOnce,
      (face3) => (face3.works ? addNames(face3.works.items) : setNamesFailed(failureReason(face3.failure))),
      signal
    );
    listIrWorks((ir) => (ir?.success ? addNames(ir.data?.items || []) : setNamesFailed(failureReason(ir))), signal);
  }, [getSeller, listSales, listFace3Works, listFace3WorksOnce, listIrWorks]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  /* APP 里开户页盖在本页上面，关掉它时本页收不到通知：点过开通后隔几秒读一次状态，直到开通 */
  const state = stateOf(seller);
  const ready = state === 'ready';
  useEffect(() => {
    if (!awaiting || ready) return undefined;
    const timer = setInterval(async () => {
      const res = await getSeller();
      if (res?.success) setSeller(res.data.seller);
    }, ONBOARD_POLL_MS);
    return () => clearInterval(timer);
  }, [awaiting, ready, getSeller]);

  const onboard = async () => {
    setOpening(true);
    const origin = RETURN_ORIGINS.includes(window.location.origin) ? window.location.origin : RETURN_ORIGINS[0];
    const res = await onboardSeller(`${origin}${PATHS.marketEarnings}`);
    setOpening(false);
    if (!res?.success || !res.data?.url) {
      operationFailed(`${LOG_SCOPE}.onboard`, res, t('market.earnings.onboardFailed'));
      return;
    }
    if (isAppShell) {
      requestNative('openWebPage', { url: res.data.url })
        .then(() => setAwaiting(true))
        .catch((error) => operationFailed(`${LOG_SCOPE}.onboard`, error, t('market.earnings.onboardFailed')));
      return;
    }
    window.location.assign(res.data.url);
  };

  const refund = async () => {
    setRefunding(true);
    const res = await refundSale(refundId);
    setRefunding(false);
    if (!res?.success) {
      operationFailed(`${LOG_SCOPE}.refund`, res, t('market.earnings.refundFailed'));
      return;
    }
    setRefundId(null);
    setSales((prev) => prev.map((sale) => (sale.saleId === refundId ? { ...sale, status: 'refunded' } : sale)));
    setSnackbarValue({ open: true, msg: t('market.earnings.refundDone') });
  };

  const loaded = seller !== undefined && !!sales;
  const paid = (sales || []).filter((sale) => sale.status === 'paid');
  const gross = paid.reduce((sum, sale) => sum + sale.amountJpy, 0);
  const fee = paid.reduce((sum, sale) => sum + sale.feeJpy, 0);
  const dateOf = (ms) =>
    new Date(ms).toLocaleDateString(i18n.language, { year: 'numeric', month: 'numeric', day: 'numeric' });

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader onBack={back} title={t('market.mine.earnings')} />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {!loaded && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {loaded && (
          <>
            <Box sx={groupCardSx}>
              <Box sx={{ ...rowSx, justifyContent: 'space-between' }}>
                <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.earnings.account')}</Typography>
                <Typography sx={{ fontSize: 17, color: ios.secondaryLabel }}>
                  {t(`market.earnings.state.${state}`)}
                </Typography>
              </Box>
              {state !== 'ready' && (
                <ButtonBase
                  disabled={opening}
                  onClick={onboard}
                  sx={{
                    ...rowSx,
                    width: '100%',
                    justifyContent: 'center',
                    borderTop: hairline,
                    fontSize: 17,
                    color: 'primary.main',
                  }}
                >
                  {opening ? (
                    <CircularProgress size={18} />
                  ) : (
                    t(seller ? 'market.earnings.resume' : 'market.earnings.start')
                  )}
                </ButtonBase>
              )}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.earnings.accountNote')}</Typography>
            {state !== 'ready' && (
              <>
                <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.earnings.kycNote')}</Typography>
                <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.earnings.loginNote')}</Typography>
              </>
            )}

            <Box sx={{ ...groupCardSx, mt: 3 }}>
              {[
                ['gross', gross],
                ['fee', fee],
                ['net', gross - fee],
              ].map(([key, amount], index) => (
                <Box key={key} sx={{ ...rowSx, justifyContent: 'space-between', borderTop: index ? hairline : 0 }}>
                  <Typography sx={{ fontSize: 17, color: ios.label }}>{t(`market.earnings.${key}`)}</Typography>
                  <Typography sx={{ fontSize: 17, color: ios.secondaryLabel }}>{formatYen(amount)}</Typography>
                </Box>
              ))}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.earnings.netNote')}</Typography>
            <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.earnings.payoutNote')}</Typography>

            <Typography sx={{ ...groupLabelSx, mt: 3, mb: '6px' }}>{t('market.earnings.sales')}</Typography>
            <Box sx={groupCardSx}>
              {sales.length === 0 && <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
              {sales.map((sale, index) => (
                <ButtonBase
                  key={sale.saleId}
                  disabled={sale.status !== 'paid'}
                  onClick={() => setRefundId(sale.saleId)}
                  sx={{
                    ...rowSx,
                    width: '100%',
                    textAlign: 'left',
                    borderTop: index ? hairline : 0,
                    '&:active': { bgcolor: ios.pressed },
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: 16, color: ios.label }}>
                      {pickText(names[sale.workId], i18n.language) || t(`market.types.${sale.type}`)}
                    </Typography>
                    <Typography noWrap sx={{ fontSize: 13, color: ios.secondaryLabel }}>
                      {dateOf(sale.paidAt)}
                    </Typography>
                  </Box>
                  <Box sx={{ flexShrink: 0, textAlign: 'right' }}>
                    <Typography sx={{ fontSize: 16, color: ios.label }}>{formatYen(sale.amountJpy)}</Typography>
                    <Typography sx={{ fontSize: 13, color: ios.secondaryLabel }}>
                      {sale.status === 'refunded'
                        ? t('market.refunded')
                        : t('market.earnings.feeOf', { fee: formatYen(sale.feeJpy) })}
                    </Typography>
                  </Box>
                </ButtonBase>
              ))}
            </Box>
          </>
        )}
      </Box>
      <ActionMenu open={!!refundId} title={t('market.earnings.refundNote')} onClose={() => setRefundId(null)}>
        <ActionMenuItem danger busy={refunding} onClick={refund}>
          {t('market.earnings.refund')}
        </ActionMenuItem>
      </ActionMenu>
    </Box>
  );
}
