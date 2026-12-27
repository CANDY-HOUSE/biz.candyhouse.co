import { usePageBack } from '@/hooks/usePageBack';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/PageHeader';
import { emptyNoteSx, groupCardSx } from '@/components/SettingsGroup';
import { pickText } from '@/components/vision/welcomeVidText';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useIrWork from '@/api/useIrWork';
import useMarket from '@/api/useMarket';
import { useFailureToast } from '@/hooks/useFailureToast';
import { failureReason } from '@/services/operationFailure';
import { hairline, ios } from '@/theme/appHomeStyle';
import irCover from '@/assets/market/ir-library.svg';
import ApplyToDoorbellDialog from './ApplyToDoorbellDialog';
import IrInstallDialog from './IrInstallDialog';
import { IR_WORK_TYPE } from './irLibrary';
import { formatYen } from './price';

/* 一次最多按 id 取这么多项（云端上限） */
const ITEMS_PER_REQUEST = 20;

/* 红外码库的商品没有各自的画面，共用一张图 */
const posterOf = (order, item) => (order.type === IR_WORK_TYPE ? irCover : item?.poster);

/** 購買記錄：在擴展市場裡付過錢的商品，新的在前。名稱和封面按商品 id 另取（形象問 Face3_qr，紅外碼庫問 Hub3WebSocketAPI_biz3IRRemote）。
 * 沒退款的點一條就能用（設到門鈴 / 添加到 Hub 3）：作者下架後貨架上找不到它，這裡是買家唯一的入口。 */
export default function MarketOrders() {
  const { t, i18n } = useTranslation();
  const back = usePageBack();
  const { gFace3, gMediaType } = useContext(GlobalStateContext);
  const { getFace3Items } = gFace3;
  const { getIrItems, installIrWork } = useIrWork();
  const { listOrders } = useMarket();
  /* null：还没读到 */
  const [orders, setOrders] = useState(null);
  const [failed, setFailed] = useState(false);
  const [goods, setGoods] = useState({});
  const [usingId, setUsingId] = useState(null);
  const abortRef = useRef(null);
  useFailureToast(failed, 'components/market/MarketOrders', t('market.orders.loadFailed'));
  const [goodsFailed, setGoodsFailed] = useState(false);
  useFailureToast(goodsFailed, 'components/market/MarketOrders.items', t('market.orders.loadFailed'));

  /* 購買記錄、紅外碼庫的商品是常駐讀取：這次的回包、之後資料變了雲端推來的回包都走同一個 callback。
     記錄變了，商品跟著重新取。 */
  const load = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setFailed(false);
    setGoodsFailed(false);
    const addGoods = (idField) => (found) => {
      if (!found?.success) setGoodsFailed(failureReason(found));
      const items = found?.data?.items || [];
      setGoods((prev) => ({ ...prev, ...Object.fromEntries(items.map((item) => [item[idField], item])) }));
    };
    listOrders(async (res) => {
      if (!res?.success || !Array.isArray(res.data?.items)) {
        setFailed(failureReason(res));
        return;
      }
      setOrders(res.data.items);
      const chunks = (type) => {
        const ids = res.data.items.filter((order) => order.type === type).map((order) => order.itemId);
        return Array.from({ length: Math.ceil(ids.length / ITEMS_PER_REQUEST) }, (_, index) =>
          ids.slice(index * ITEMS_PER_REQUEST, (index + 1) * ITEMS_PER_REQUEST)
        );
      };
      chunks(IR_WORK_TYPE).forEach((ids) => getIrItems(ids, addGoods('workId'), signal));
      for (const ids of chunks('face3Anim')) {
        const found = await getFace3Items(ids, signal);
        if (signal.aborted) return;
        addGoods('welcomeVid')(found);
      }
    }, signal);
  }, [listOrders, getFace3Items, getIrItems]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const using = orders?.find((order) => order.itemId === usingId);
  const dateOf = (ms) =>
    new Date(ms).toLocaleDateString(i18n.language, { year: 'numeric', month: 'numeric', day: 'numeric' });

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader onBack={back} title={t('market.mine.orders')} />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        {!orders && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            {failed ? <Button onClick={load}>{t('market.retry')}</Button> : <CircularProgress />}
          </Box>
        )}
        {orders && (
          <Box sx={groupCardSx}>
            {orders.length === 0 && <Box sx={emptyNoteSx}>{t('bizui.table.empty')}</Box>}
            {orders.map((order, index) => {
              const item = goods[order.itemId];
              const usable = !!item && order.status !== 'refunded';
              return (
                <ButtonBase
                  key={order.itemId}
                  component="div"
                  disabled={!usable}
                  onClick={() => setUsingId(order.itemId)}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    px: '16px',
                    py: '10px',
                    textAlign: 'left',
                    borderTop: index ? hairline : 0,
                    '&:active': { bgcolor: ios.pressedCard },
                  }}
                >
                  <Box
                    sx={{
                      width: 64,
                      flexShrink: 0,
                      aspectRatio: '4 / 3',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      bgcolor: '#2A2A2E',
                    }}
                  >
                    {posterOf(order, item) && (
                      <Box
                        component="img"
                        src={posterOf(order, item)}
                        alt=""
                        loading="lazy"
                        sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    )}
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: 16, color: ios.label }}>
                      {pickText(item?.name, i18n.language) || t(`market.types.${order.type}`)}
                    </Typography>
                    <Typography noWrap sx={{ fontSize: 13, color: ios.secondaryLabel }}>
                      {[dateOf(order.paidAt), item?.author].filter(Boolean).join(' · ')}
                    </Typography>
                  </Box>
                  <Box sx={{ flexShrink: 0, textAlign: 'right' }}>
                    <Typography sx={{ fontSize: 16, color: ios.label }}>{formatYen(order.amountJpy)}</Typography>
                    {order.status === 'refunded' && (
                      <Typography sx={{ fontSize: 13, color: ios.secondaryLabel }}>{t('market.refunded')}</Typography>
                    )}
                  </Box>
                  {usable && <KeyboardArrowRightIcon sx={{ flexShrink: 0, fontSize: 22, color: ios.tertiaryLabel }} />}
                </ButtonBase>
              );
            })}
          </Box>
        )}
      </Box>
      {using?.type === 'face3Anim' && (
        <ApplyToDoorbellDialog welcomeVid={using.itemId} onClose={() => setUsingId(null)} />
      )}
      {using?.type === IR_WORK_TYPE && (
        <IrInstallDialog workId={using.itemId} installIrWork={installIrWork} onClose={() => setUsingId(null)} />
      )}
    </Box>
  );
}
