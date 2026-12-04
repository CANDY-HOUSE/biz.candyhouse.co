import { useContext, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import { Sheet, SheetField, SheetNote, sheetCardSx } from '@/components/Sheet';
import { notifyOperationFailure, withFailureReason } from '@/services/operationFailure';
import { ios } from '@/theme/appHomeStyle';
import { PRICE_MAX, PRICE_MIN, formatYen } from './price';

/* 给一件商品定价（0 = 免费）。官方商品只有运营账号看得到入口，用户作品由作者自己定；谁能改由云端把关 */
export default function PriceSheet({ item, type, setPrice, onClose, onSaved }) {
  const { t } = useTranslation();
  const { setSnackbarValue } = useContext(GlobalStateContext);
  const [text, setText] = useState(String(item.priceJpy));
  const [saving, setSaving] = useState(false);
  const priceJpy = text === '' ? NaN : Number(text);
  const valid = priceJpy === 0 || (priceJpy >= PRICE_MIN && priceJpy <= PRICE_MAX);
  const canSave = valid && priceJpy !== item.priceJpy;

  const save = async () => {
    setSaving(true);
    const res = await setPrice(item.itemId, type, priceJpy);
    setSaving(false);
    if (!res?.success) {
      notifyOperationFailure(
        setSnackbarValue,
        'components/market/PriceSheet.save',
        withFailureReason(t('market.price.failed'), res?.message)
      );
      return;
    }
    setSnackbarValue({ open: true, msg: t('market.price.saved') });
    onSaved(priceJpy);
  };

  return (
    <Sheet open title={t('market.price.title')} busy={saving} canConfirm={canSave} onClose={onClose} onConfirm={save}>
      <Box sx={sheetCardSx}>
        <SheetField
          label={t('market.price.title')}
          value={text}
          disabled={saving}
          maxLength={String(PRICE_MAX).length}
          inputProps={{ inputMode: 'numeric' }}
          startAdornment={<Typography sx={{ mr: '4px', fontSize: 17, color: ios.secondaryLabel }}>¥</Typography>}
          onChange={(value) => setText(value.replace(/\D/g, ''))}
          onEnter={() => canSave && save()}
        />
      </Box>
      <SheetNote>{t('market.price.note', { min: formatYen(PRICE_MIN), max: formatYen(PRICE_MAX) })}</SheetNote>
    </Sheet>
  );
}
