import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, IconButton, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded';
import { useTranslation } from 'react-i18next';
import ActionMenu, { ActionMenuItem } from '@/components/ActionMenu';
import PageHeader from '@/components/PageHeader';
import { PATHS } from '@/routes/manifest';
import { GlobalStateContext } from '@context/GlobalContextProvider';
import useMarket from '@/api/useMarket';
import { ios } from '@/theme/appHomeStyle';
import Face3AnimShelf from './Face3AnimShelf';

/* 商品类型。Shelf 为空的还没开卖，先占位。每类商品的货架自己取目录，购买都走 useMarket */
const TYPES = [
  { key: 'face3Anim', Shelf: Face3AnimShelf },
  { key: 'irLibrary', Shelf: null },
  { key: 'faceAlgo', Shelf: null },
];

/* 右上角菜单里「我的」几页 */
const MINE_PAGES = [
  { key: 'works', path: PATHS.marketWorks },
  { key: 'orders', path: PATHS.marketOrders },
  { key: 'earnings', path: PATHS.marketEarnings },
];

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
  const { gMediaType } = useContext(GlobalStateContext);
  const market = useMarket();
  const [type, setType] = useState(TYPES[0].key);
  const [menuOpen, setMenuOpen] = useState(false);
  const { Shelf } = TYPES.find((entry) => entry.key === type);

  return (
    <Box sx={{ minHeight: '100%', bgcolor: ios.background, pb: 4 }}>
      <PageHeader
        onBack={() => navigate(-1)}
        title={t('market.title')}
        sx={{ bgcolor: ios.background }}
        action={
          <IconButton aria-label={t('market.mine.menu')} onClick={() => setMenuOpen(true)} disableRipple>
            <MoreHorizRoundedIcon sx={{ color: ios.tint }} />
          </IconButton>
        }
      />
      <ActionMenu open={menuOpen} onClose={() => setMenuOpen(false)}>
        {MINE_PAGES.map(({ key, path }) => (
          <ActionMenuItem key={key} onClick={() => navigate(path)}>
            {t(`market.mine.${key}`)}
          </ActionMenuItem>
        ))}
      </ActionMenu>
      <Box sx={{ px: gMediaType.isMobile ? 2 : 4, pt: 1 }}>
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
