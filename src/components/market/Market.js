import { usePageBack } from '@/hooks/usePageBack';
import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, ButtonBase, Typography } from '@mui/material';
import Segmented from '@/components/Segmented';
import InsightsRoundedIcon from '@mui/icons-material/InsightsRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import VideoLibraryRoundedIcon from '@mui/icons-material/VideoLibraryRounded';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/PageHeader';
import { routeAllowed } from '@/routes/access';
import { PATHS, routeOf } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { hairline, ios } from '@/theme/appHomeStyle';
import Face3AnimShelf from './Face3AnimShelf';
import IrLibraryShelf from './IrLibraryShelf';

/* 商品类型。Shelf 为空的还没开卖，先占位。每类商品的货架自己取目录，购买都走 useMarket */
const TYPES = [
  { key: 'face3Anim', Shelf: Face3AnimShelf },
  { key: 'irLibrary', Shelf: IrLibraryShelf },
  { key: 'faceAlgo', Shelf: null },
];

/* 标题下面一排「我的」几页；只列出这个账号开得了的（由路由决定） */
const MINE_PAGES = [
  { key: 'works', path: PATHS.marketWorks, Icon: VideoLibraryRoundedIcon },
  { key: 'orders', path: PATHS.marketOrders, Icon: ReceiptLongRoundedIcon },
  { key: 'earnings', path: PATHS.marketEarnings, Icon: PaymentsRoundedIcon },
  { key: 'revenue', path: PATHS.marketRevenue, Icon: InsightsRoundedIcon },
];

const mineCardSx = {
  display: 'flex',
  maxWidth: 480,
  mb: 2,
  bgcolor: ios.card,
  borderRadius: ios.cardRadius,
  overflow: 'hidden',
};

const mineTileSx = {
  flex: 1,
  minWidth: 0,
  flexDirection: 'column',
  gap: '4px',
  py: '12px',
  transition: 'background-color 0.2s ease',
  '&:active': { bgcolor: ios.pressedCard },
  '&:not(:last-of-type)': { borderRight: hairline },
};

/** 擴展市場：給設備添加內容的地方。現在賣 Face3 AI 管家的形象（官方的和用戶自己做了上架的）和紅外碼庫（用戶用 Hub 3 自學習做了上架的遙控器），識別算法等類型預留。只對已登錄的賬號開放。 */
export default function Market() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = usePageBack();
  const { gMediaType, gStripe } = useContext(GlobalStateContext);
  const market = useMarket();
  const [type, setType] = useState(TYPES[0].key);
  const { Shelf } = TYPES.find((entry) => entry.key === type);
  const minePages = MINE_PAGES.filter((page) => routeAllowed(routeOf(page.path), gStripe.customerInfo));

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader onBack={back} title={t('market.title')} />
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
        <Box sx={mineCardSx}>
          {minePages.map(({ key, path, Icon }) => (
            <ButtonBase key={key} onClick={() => navigate(path)} sx={mineTileSx}>
              <Icon sx={{ fontSize: 24, color: ios.tint }} />
              <Typography noWrap sx={{ maxWidth: '100%', px: '4px', fontSize: 13, color: ios.label }}>
                {t(`market.mine.${key}`)}
              </Typography>
            </ButtonBase>
          ))}
        </Box>
        <Segmented
          large
          value={type}
          options={TYPES.map(({ key }) => ({ value: key, label: t(`market.types.${key}`) }))}
          onChange={setType}
          sx={{ mt: 1, mb: 2 }}
        />
        {Shelf ? (
          <Shelf market={market} />
        ) : (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 17, fontWeight: 600, color: ios.label }}>{t('market.comingSoon')}</Typography>
            <Typography sx={{ mt: 0.5, fontSize: 13, color: ios.secondaryLabel }}>
              {t(`market.typeDesc.${type}`)}
            </Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
}
