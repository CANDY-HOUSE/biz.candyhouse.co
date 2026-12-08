import React, { useEffect, useRef, useState } from 'react';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { Box, Button, useTheme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PageLoading } from '@/components/deferredComponent';
import { sheetCardSx, useModalBar } from '@/components/Sheet';
import { useOperationFailed } from '@/hooks/useFailureToast';
import { ios } from '@/theme/appHomeStyle';
import getStripe from '@/utils/stripe';

// Stripe would otherwise follow the browser language; it names Simplified Chinese 'zh'.
export const stripeLocales = { ja: 'ja', en: 'en', 'zh-CN': 'zh', 'zh-TW': 'zh-TW' };

// The one look of every Stripe form: follows the app's appearance, its tint and its rounded fields. Stripe draws in
// its own frame and cannot read the app's colors, so the dark field color (iOS secondary fill) is repeated here.
export const stripeAppearance = (theme) => {
  const dark = theme.palette.mode === 'dark';
  return {
    theme: dark ? 'night' : 'stripe',
    variables: { colorPrimary: ios.tint, borderRadius: '10px', ...(dark && { colorBackground: '#2C2C2E' }) },
  };
};

// Stripe names what went wrong in three fields; all of them go in front of its message as the reason.
export const stripeFailure = (error) => ({
  code: [error.type, error.code, error.decline_code].filter(Boolean).join(' '),
  message: error.message,
});

const LOG_SCOPE = 'components/biz/payment/CmPay';

/* 添加付款方式，放在全局弹窗里：标题和「保存」在弹窗顶栏，下面一张卡片里是 Stripe 的表单。
 * 表单比手机一屏长，所以手机上是整页面板（Sheet 的 page） */
export const CmPay = ({ gStripe, submit }) => {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const operationFailed = useOperationFailed();
  const [clientSecret, setClientSecret] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // The card Stripe has already saved: a retry only repeats making it the default.
  const added = useRef(null);
  const load = () => {
    setFailed(false);
    gStripe.getClientSecret((res) => {
      if (res.success) {
        setClientSecret(res.data);
        return;
      }
      setFailed(true);
      operationFailed(LOG_SCOPE, res);
    });
  };
  useEffect(load, []);

  useModalBar({
    title: t('admin.payment.addMethod'),
    canConfirm: Boolean(form),
    busy,
    page: true,
    onConfirm: async () => {
      setBusy(true);
      if (!added.current) {
        try {
          const { error, setupIntent } = await form.stripe.confirmSetup({
            elements: form.elements,
            redirect: 'if_required',
          });
          if (error || setupIntent.status !== 'succeeded') {
            setBusy(false);
            operationFailed(LOG_SCOPE, error ? stripeFailure(error) : setupIntent.status);
            return;
          }
          added.current = setupIntent.payment_method;
        } catch (error) {
          setBusy(false);
          operationFailed(LOG_SCOPE, error);
          return;
        }
      }
      gStripe.changeDefaultPay(added.current, (res) => {
        setBusy(false);
        if (!res.success) {
          gStripe.getCardList();
          operationFailed(`${LOG_SCOPE}.setDefault`, res, t('admin.payment.setDefaultFailed'));
          return;
        }
        submit?.();
      });
    },
  });

  if (!clientSecret && failed)
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <Button onClick={load}>{t('bizui.common.retry')}</Button>
      </Box>
    );
  if (!clientSecret) return <PageLoading />;
  return (
    <Box sx={{ ...sheetCardSx, p: '16px' }}>
      <Elements
        stripe={getStripe()}
        options={{
          clientSecret,
          appearance: stripeAppearance(theme),
          locale: stripeLocales[i18n.language] || 'auto',
        }}
      >
        <CardForm onReady={setForm} onLoadError={({ error }) => operationFailed(LOG_SCOPE, stripeFailure(error))} />
      </Elements>
    </Box>
  );
};

/* Stripe 的表单画好了，才把它交给上面去提交 */
const CardForm = ({ onReady, onLoadError }) => {
  const stripe = useStripe();
  const elements = useElements();
  return <PaymentElement onReady={() => onReady({ stripe, elements })} onLoadError={onLoadError} />;
};
