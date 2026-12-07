import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/PageHeader';
import { groupCardSx, groupLabelSx } from '@/components/SettingsGroup';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { useFailureToast } from '@/hooks/useFailureToast';
import { hairline, ios } from '@/theme/appHomeStyle';
import { formatYen } from './price';

/** 平台营收（只有运营账号能看，云端把关）：官方商品的销售额、用户作品的抽成和两者合计。只算扩展市场里的交易，与 Biz 订阅无关。 */
export default function MarketRevenue() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { gMediaType } = useContext(GlobalStateContext);
  const { getRevenue } = useMarket();
  /* null：还没读到 */
  const [revenue, setRevenue] = useState(null);
  const [failed, setFailed] = useState(false);
  const abortRef = useRef(null);
  useFailureToast(failed, 'components/market/MarketRevenue', t('market.revenue.loadFailed'));

  const load = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(false);
    const res = await getRevenue(controller.signal);
    if (controller.signal.aborted) return;
    if (!res?.success) {
      setFailed(res?.message || true);
      return;
    }
    setRevenue(res.data);
  }, [getRevenue]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  return (
    <Box sx={{ minHeight: '100%', bgcolor: ios.background, pb: 4 }}>
      <PageHeader onBack={() => navigate(-1)} title={t('market.mine.revenue')} sx={{ bgcolor: ios.background }} />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {!revenue && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {revenue && (
          <>
            <Box sx={groupCardSx}>
              {[
                ['official', revenue.officialJpy],
                ['fee', revenue.feeJpy],
                ['total', revenue.officialJpy + revenue.feeJpy],
              ].map(([key, amount], index) => (
                <Box
                  key={key}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    minHeight: 52,
                    px: '16px',
                    py: '8px',
                    borderTop: index ? hairline : 0,
                  }}
                >
                  <Typography sx={{ fontSize: 17, color: ios.label }}>{t(`market.revenue.${key}`)}</Typography>
                  <Typography sx={{ fontSize: 17, color: ios.secondaryLabel }}>{formatYen(amount)}</Typography>
                </Box>
              ))}
            </Box>
            <Typography sx={{ ...groupLabelSx, mt: '6px' }}>{t('market.revenue.note')}</Typography>
          </>
        )}
      </Box>
    </Box>
  );
}
