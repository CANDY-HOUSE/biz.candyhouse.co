import { Chip, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';

const CHARGES = { all: 'market.filter.all', free: 'market.free', paid: 'market.filter.paid' };

export const ALL_CHARGES = 'all';

/* 买了的收费商品仍算收费 */
export const matchesCharge = (item, charge) =>
  charge === ALL_CHARGES || charge === (item.priceJpy > 0 ? 'paid' : 'free');

/* 货架上按价格筛的一行：全部 / 免费 / 收费，各类商品共用 */
export default function ChargeFilter({ value, onChange, sx }) {
  const { t } = useTranslation();
  return (
    <Stack direction="row" spacing={1} sx={sx}>
      {Object.keys(CHARGES).map((key) => (
        <Chip
          key={key}
          label={t(CHARGES[key])}
          color={value === key ? 'primary' : 'default'}
          variant={value === key ? 'filled' : 'outlined'}
          onClick={() => onChange(key)}
        />
      ))}
    </Stack>
  );
}
