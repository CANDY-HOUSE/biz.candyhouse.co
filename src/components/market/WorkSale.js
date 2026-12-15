import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, ButtonBase, Switch, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetText, sheetCardSx } from '@/components/Sheet';
import { iosSwitchSx } from '@/components/SettingsGroup';
import { PATHS } from '@/routes/manifest';
import { useFailureToast, useOperationFailed } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import PriceSheet from './PriceSheet';
import { formatYen } from './price';

const LOG_SCOPE = 'components/market/WorkSale.seller';

const rowSx = {
  width: '100%',
  minHeight: 52,
  px: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 1,
};

/* 我的收款账户：{ canCharge 能不能收费, failed 没读到时的原因（不当成「还没开通」） } */
export const useSeller = (getSeller) => {
  const { t } = useTranslation();
  const [canCharge, setCanCharge] = useState(false);
  const [failed, setFailed] = useState(false);
  useFailureToast(failed, LOG_SCOPE, t('market.earnings.loadFailed'));

  useEffect(() => {
    const controller = new AbortController();
    getSeller(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setCanCharge(!!res?.data?.seller?.chargesEnabled);
      setFailed(res?.success ? false : failureReason(res));
    });
    return () => controller.abort();
  }, [getSeller]);

  return { canCharge, failed };
};

/**
 * 一件作品的「上架开关 + 定价」卡片，各类作品共用。type：商品类型；seller：useSeller 的结果；
 * free：收费不用开通收款（官方动画，收入归平台）。上架由页面去做（onShelf），定价在这里存好后告诉页面（onPriced）。
 */
export default function WorkSale({ work, type, seller, free = false, busy, setPrice, onShelf, onPriced }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const operationFailed = useOperationFailed();
  const [pricing, setPricing] = useState(false);
  const canPrice = free || seller.canCharge;

  return (
    <>
      <Box sx={sheetCardSx}>
        <Box sx={{ ...rowSx, ...iosSwitchSx }}>
          <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.works.shelf')}</Typography>
          <Switch
            checked={work.listed}
            disabled={busy}
            onChange={(event) => onShelf(event.target.checked)}
            inputProps={{ 'aria-label': t('market.works.shelf') }}
          />
        </Box>
        <ButtonBase
          onClick={() => {
            if (!free && seller.failed) operationFailed(LOG_SCOPE, seller.failed, t('market.earnings.loadFailed'));
            else setPricing(true);
          }}
          sx={{ ...rowSx, '&:active': { bgcolor: ios.pressed } }}
        >
          <Typography sx={{ fontSize: 17, color: ios.label }}>{t('market.price.label')}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', color: ios.secondaryLabel }}>
            <Typography sx={{ fontSize: 17 }}>{work.priceJpy ? formatYen(work.priceJpy) : t('market.free')}</Typography>
            <KeyboardArrowRightIcon sx={{ fontSize: 22, color: ios.tertiaryLabel }} />
          </Box>
        </ButtonBase>
      </Box>
      {pricing && canPrice && (
        <PriceSheet
          item={{ itemId: work.workId, priceJpy: work.priceJpy }}
          type={type}
          setPrice={setPrice}
          onClose={() => setPricing(false)}
          onSaved={(priceJpy) => {
            onPriced(priceJpy);
            setPricing(false);
          }}
        />
      )}
      {pricing && !canPrice && (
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
    </>
  );
}
