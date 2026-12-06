import React, { useEffect, useState } from 'react';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { Box, useTheme } from '@mui/material';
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
  useEffect(() => {
    gStripe.getClientSecret((res) => {
      if (res.success) setClientSecret(res.data);
      else operationFailed(LOG_SCOPE, res.message);
    });
  }, []);

  useModalBar({
    title: t('admin.payment.addMethod'),
    canConfirm: Boolean(form),
    busy,
    page: true,
    onConfirm: async () => {
      setBusy(true);
      const { error, setupIntent } = await form.stripe.confirmSetup({
        elements: form.elements,
        redirect: 'if_required',
      });
      if (error || setupIntent.status !== 'succeeded') {
        setBusy(false);
        operationFailed(LOG_SCOPE, error || setupIntent.status);
        return;
      }
      gStripe.changeDefaultPay(setupIntent.payment_method, () => {
        setBusy(false);
        submit?.();
      });
    },
  });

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
        <CardForm onReady={setForm} />
      </Elements>
    </Box>
  );
};

/* Stripe 的表单画好了，才把它交给上面去提交 */
const CardForm = ({ onReady }) => {
  const stripe = useStripe();
  const elements = useElements();
  return <PaymentElement onReady={() => onReady({ stripe, elements })} />;
};
