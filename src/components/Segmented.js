import { Box, ButtonBase } from '@mui/material';
import { ios } from '@/theme/appHomeStyle';

/* iOS 的分段选择：几项里选一项，选中的那段浮起。全项目只有这一个，不用 Radio / ToggleButtonGroup 另画。
 * options: [{ value, label }]，label 可以是图标（这时给 ariaLabel）；fill：各段平分整行（页签），不给时按内容宽 */
export default function Segmented({ value, options, onChange, fill = false, sx }) {
  return (
    <Box
      role="radiogroup"
      sx={{
        display: fill ? 'flex' : 'inline-flex',
        maxWidth: '100%',
        p: '2px',
        bgcolor: ios.fill,
        borderRadius: '9px',
        ...sx,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <ButtonBase
            key={option.value}
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            onClick={() => selected || onChange(option.value)}
            sx={{
              /* 放不下一行时各段一起收窄、段里的字折行，不撑出卡片 */
              flex: fill ? 1 : '0 1 auto',
              minWidth: 40,
              minHeight: 32,
              px: '10px',
              py: '4px',
              borderRadius: '7px',
              fontSize: 14,
              lineHeight: '18px',
              fontWeight: selected ? 600 : 500,
              color: ios.label,
              bgcolor: selected ? ios.segment : 'transparent',
              boxShadow: selected ? '0 3px 8px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)' : 'none',
              transition: 'background-color 0.2s ease, box-shadow 0.2s ease',
            }}
          >
            {option.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
