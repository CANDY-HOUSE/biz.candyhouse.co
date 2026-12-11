import { ButtonBase, Popover } from '@mui/material';
import useAppLayer from '@/hooks/useAppLayer';
import { ios } from '@/theme/appHomeStyle';

/** 从页面的圆形「+」按钮下拉的菜单。items：{ label, icon, onClick }。 */
export default function AppPlusMenu({ anchorEl, open, onClose, items }) {
  useAppLayer(open, onClose);
  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      marginThreshold={16}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{
        // 碰到菜单外面就收起；拖动不会产生 MUI 等的那个 click。
        root: { slotProps: { backdrop: { invisible: true, onPointerDown: onClose } } },
        paper: {
          elevation: 0,
          sx: {
            mt: '8px',
            width: 250,
            borderRadius: '14px',
            bgcolor: ios.menu,
            backdropFilter: 'blur(30px) saturate(180%)',
            WebkitBackdropFilter: 'blur(30px) saturate(180%)',
            boxShadow: '0 12px 40px rgba(0,0,0,0.18)',
          },
        },
      }}
    >
      {items.map(({ label, icon, onClick }, index) => (
        <ButtonBase
          key={label}
          disableRipple
          onClick={() => {
            onClose();
            onClick();
          }}
          sx={{
            width: '100%',
            minHeight: 48,
            justifyContent: 'space-between',
            gap: '12px',
            px: '16px',
            color: ios.label,
            fontSize: 17,
            textAlign: 'left',
            boxShadow: index < items.length - 1 ? `inset 0 -0.5px 0 ${ios.separator}` : 'none',
            '&:active': { bgcolor: ios.pressed },
          }}
        >
          {label}
          {icon}
        </ButtonBase>
      ))}
    </Popover>
  );
}
