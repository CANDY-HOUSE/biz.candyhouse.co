import { Box, ButtonBase, CircularProgress, Drawer } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { hairline, ios } from '@/theme/appHomeStyle';

const cardSx = { borderRadius: '14px', overflow: 'hidden', bgcolor: ios.elevated };
const rowSx = {
  width: '100%',
  minHeight: 56,
  px: '16px',
  gap: '8px',
  fontSize: 17,
  color: ios.label,
  '&:active': { bgcolor: ios.pressed },
  '&.Mui-disabled': { opacity: 0.4 },
};

/* 从底部滑出的操作菜单：上面一张卡片是标题（灰色小字，可没有）和几个操作，下面单独一张是「取消」。
 * 全项目「点一项、长按一项后选做什么」都用它，里面放 ActionMenuItem。要填东西或看说明用 Sheet */
export default function ActionMenu({ open, title, onClose, children }) {
  const { t } = useTranslation();
  return (
    <Drawer
      anchor="bottom"
      open={open}
      /* 正在滑出去的菜单不能再点：否则连点两下会把同一个操作触发两次。遮罩照样挡着，点击不会漏到后面的页面 */
      onClose={open ? onClose : undefined}
      /* 菜单画在页面最上层，但点击仍沿组件树冒泡：开在表格一行里的菜单，点它不该触发那一行的点击 */
      onClick={(event) => event.stopPropagation()}
      /* Drawer 默认比弹窗低一层：从 Sheet 里打开时会被弹窗盖住、点不到 */
      sx={{ zIndex: (theme) => theme.zIndex.modal }}
      PaperProps={{
        sx: {
          width: '100%',
          maxWidth: 480,
          mx: 'auto',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          px: '8px',
          pb: 'max(8px, env(safe-area-inset-bottom))',
          bgcolor: 'transparent',
          backgroundImage: 'none',
          boxShadow: 'none',
          pointerEvents: open ? undefined : 'none',
        },
      }}
    >
      <Box sx={{ ...cardSx, '& > * + *': { borderTop: hairline } }}>
        {title && (
          <Box
            sx={{
              px: '16px',
              py: '12px',
              textAlign: 'center',
              fontSize: 13,
              color: ios.secondaryLabel,
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-line',
            }}
          >
            {title}
          </Box>
        )}
        {children}
      </Box>
      <Box sx={cardSx}>
        <ButtonBase onClick={onClose} sx={{ ...rowSx, fontWeight: 600 }}>
          {t('bizui.common.cancel')}
        </ButtonBase>
      </Box>
    </Drawer>
  );
}

/* 菜单里的一项。danger：删除这类不能撤回的，红字。busy：正在做，转圈且不能再点 */
export function ActionMenuItem({ danger, busy, disabled, onClick, children }) {
  return (
    <ButtonBase
      disabled={disabled || busy}
      onClick={onClick}
      sx={{ ...rowSx, ...(danger && { color: ios.red }), ...(busy && { '&.Mui-disabled': { opacity: 1 } }) }}
    >
      {children}
      {busy && <CircularProgress size={16} color="inherit" />}
    </ButtonBase>
  );
}
