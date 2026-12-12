import { forwardRef, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Box, CircularProgress, Typography, useTheme } from '@mui/material';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import getStripe from '@/utils/stripe';
import { Sheet, SheetNote, sheetCardSx } from '@/components/Sheet';
import { stripeAppearance, stripeFailure, stripeLocales } from '@/components/biz/payment/CmPay';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';
import { formatYen } from './price';

const SELLER = 'CANDY HOUSE';
const LOG_SCOPE = 'components/market/PurchaseDialog';
/* 不写的话 Stripe 按网络出口位置猜国家 */
const PAY_FORM_OPTIONS = { defaultValues: { billingDetails: { address: { country: 'JP' } } } };

/* Stripe 的付款表单。弹窗右上角的按钮在表单外面，付款动作经 ref 交出去 */
const PayForm = forwardRef(function PayForm({ onReady, onLoadError }, ref) {
  const stripe = useStripe();
  const elements = useElements();
  useImperativeHandle(ref, () => ({ pay: () => stripe.confirmPayment({ elements, redirect: 'if_required' }) }), [
    stripe,
    elements,
  ]);
  return <PaymentElement options={PAY_FORM_OPTIONS} onReady={onReady} onLoadError={onLoadError} />;
});

/**
 * 购买一件商品：下单拿到 clientSecret，在页面里用 Stripe Elements 付款（PC 和 APP 相同，不跳出页面），
 * 付完请云端确认，云端向 Stripe 查到已付才发放。
 */
export default function PurchaseDialog({ item, name, createOrder, confirmOrder, onClose, onPaid }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const operationFailed = useOperationFailed();
  const [order, setOrder] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  /* Stripe 已经收款、云端还没确认：再点只重试确认，不再付一次 */
  const [charged, setCharged] = useState(false);
  const formRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    createOrder(item.itemId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res?.data?.status === 'paid' || res?.message === 'already_owned') {
        onPaid();
        return;
      }
      if (res?.success && res.data.status === 'pending') {
        setOrder(res.data);
        return;
      }
      if (res?.success) setSnackbarValue({ open: true, msg: t('market.purchase.processing') });
      else operationFailed(LOG_SCOPE, res, t('market.purchase.failed'));
      onClose();
    });
    return () => controller.abort();
  }, [item.itemId]);

  const submit = async () => {
    setBusy(true);
    if (!charged) {
      let result;
      try {
        result = await formRef.current.pay();
      } catch (error) {
        setBusy(false);
        operationFailed(LOG_SCOPE, error, t('market.purchase.failed'));
        return;
      }
      if (result.error) {
        setBusy(false);
        operationFailed(LOG_SCOPE, stripeFailure(result.error), t('market.purchase.failed'));
        return;
      }
      setCharged(true);
    }
    const res = await confirmOrder(item.itemId);
    setBusy(false);
    if (res?.success && res.data.status === 'paid') {
      onPaid();
      return;
    }
    if (res?.success && res.data.status === 'processing') {
      setSnackbarValue({ open: true, msg: t('market.purchase.processing') });
      return;
    }
    operationFailed(LOG_SCOPE, res, t('market.purchase.unconfirmed'));
  };

  const rows = [
    [t('market.purchase.item'), name],
    [t('market.purchase.seller'), order?.stripeAccount ? order.seller || t('market.purchase.creator') : SELLER],
    [t('market.purchase.amount'), formatYen(order?.amountJpy ?? item.priceJpy)],
  ];

  return (
    <Sheet
      open
      title={t('market.purchase.title')}
      busy={busy}
      canConfirm={ready || charged}
      confirmLabel={
        charged ? t('market.purchase.retry') : t('market.purchase.pay', { price: formatYen(order?.amountJpy) })
      }
      page
      onClose={onClose}
      onConfirm={order ? submit : undefined}
    >
      <Box sx={sheetCardSx}>
        {rows.map(([label, value]) => (
          <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, px: '16px', py: '12px' }}>
            <Typography sx={{ color: ios.secondaryLabel, flexShrink: 0 }}>{label}</Typography>
            <Typography sx={{ color: ios.label, textAlign: 'right', wordBreak: 'break-word' }}>{value}</Typography>
          </Box>
        ))}
      </Box>
      {!order && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
          <CircularProgress />
        </Box>
      )}
      {order && !charged && (
        <Box sx={{ ...sheetCardSx, p: '16px' }}>
          <Elements
            stripe={getStripe(order.stripeAccount)}
            options={{
              clientSecret: order.clientSecret,
              appearance: stripeAppearance(theme),
              locale: stripeLocales[i18n.language] || 'auto',
            }}
          >
            <PayForm
              ref={formRef}
              onReady={() => setReady(true)}
              onLoadError={({ error }) => operationFailed(LOG_SCOPE, stripeFailure(error), t('market.purchase.failed'))}
            />
          </Elements>
        </Box>
      )}
      <SheetNote>{t(charged ? 'market.purchase.unconfirmed' : 'market.purchase.note')}</SheetNote>
    </Sheet>
  );
}
