import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, ButtonBase, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import InsightsRoundedIcon from '@mui/icons-material/InsightsRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import VideoLibraryRoundedIcon from '@mui/icons-material/VideoLibraryRounded';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/PageHeader';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { hairline, ios } from '@/theme/appHomeStyle';
import Face3AnimShelf from './Face3AnimShelf';

/* 商品类型。Shelf 为空的还没开卖，先占位。每类商品的货架自己取目录，购买都走 useMarket */
const TYPES = [
  { key: 'face3Anim', Shelf: Face3AnimShelf },
  { key: 'irLibrary', Shelf: null },
  { key: 'faceAlgo', Shelf: null },
];

/* 标题下面一排「我的」几页；csOnly 的只有运营账号看得到 */
const MINE_PAGES = [
  { key: 'works', path: PATHS.marketWorks, Icon: VideoLibraryRoundedIcon },
  { key: 'orders', path: PATHS.marketOrders, Icon: ReceiptLongRoundedIcon },
  { key: 'earnings', path: PATHS.marketEarnings, Icon: PaymentsRoundedIcon },
  { key: 'revenue', path: PATHS.marketRevenue, Icon: InsightsRoundedIcon, csOnly: true },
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

const segmentedSx = {
  p: '2px',
  bgcolor: ios.fill,
  borderRadius: '9px',
  '& .MuiToggleButton-root': {
    px: '14px',
    py: '6px',
    border: 0,
    borderRadius: '7px !important',
    fontSize: 13,
    lineHeight: '18px',
    textTransform: 'none',
    whiteSpace: 'nowrap',
    color: ios.label,
    '&:hover': { bgcolor: 'transparent' },
    '&.Mui-selected, &.Mui-selected:hover': {
      bgcolor: ios.segment,
      fontWeight: 600,
      boxShadow: '0 3px 8px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)',
    },
  },
};

/** 扩展市场：给设备添加内容的地方。现在卖 Face3 欢迎动画（官方的和用户自己做了上架的），红外码库、识别算法等类型预留。只对已登录的账号开放。 */
export default function Market() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { gMediaType, gStripe } = useContext(GlobalStateContext);
  const market = useMarket();
  const [type, setType] = useState(TYPES[0].key);
  const { Shelf } = TYPES.find((entry) => entry.key === type);
  const minePages = MINE_PAGES.filter((page) => !page.csOnly || gStripe.customerInfo?.isCS);

  return (
    <Box sx={{ minHeight: '100%', bgcolor: ios.background, pb: 4 }}>
      <PageHeader onBack={() => navigate(-1)} title={t('market.title')} sx={{ bgcolor: ios.background }} />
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
        <Box sx={{ mb: 2, overflowX: 'auto' }}>
          <ToggleButtonGroup exclusive value={type} onChange={(_, next) => next && setType(next)} sx={segmentedSx}>
            {TYPES.map(({ key }) => (
              <ToggleButton key={key} value={key} disableRipple>
                {t(`market.types.${key}`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Box>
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
