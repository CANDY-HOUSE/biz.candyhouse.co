import { Box, Typography } from '@mui/material';
import BackButton from '@/components/BackButton';
import { ios, hoverSx, hairline } from '@/theme/appHomeStyle';

// Browser pages on the grouped background: a large title, then labelled white cards of rows.
export function PcPage({ title, onBack, action, children, sx }) {
  return (
    <Box sx={{ px: '16px', pt: '8px', pb: '32px', ...sx }}>
      {(title || onBack) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', px: '4px', mb: '20px', minHeight: 40 }}>
          {onBack && <BackButton onClick={onBack} sx={{ ml: '-8px' }} />}
          <Typography
            sx={{ minWidth: 0, mr: '12px', fontSize: 28, fontWeight: 700, lineHeight: '36px', color: ios.label }}
          >
            {title}
          </Typography>
          {action}
        </Box>
      )}
      {children}
    </Box>
  );
}

/* 卡片里横排放选择控件（分段选择、日期）：放不下时换行，日历弹层不被裁掉 */
export const pcChoiceCardSx = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '12px 24px',
  px: '20px',
  py: '12px',
  overflow: 'visible',
};

export function PcSection({ title, action, footer, children, sx, cardSx }) {
  return (
    <Box sx={{ mb: '28px', ...sx }}>
      {(title || action) && (
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 28, px: '20px', pb: '6px' }}>
          <Typography sx={{ flex: 1, fontSize: 13, fontWeight: 500, color: ios.secondaryLabel }}>{title}</Typography>
          {action}
        </Box>
      )}
      <Box sx={{ bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden', ...cardSx }}>{children}</Box>
      {footer && (
        <Typography sx={{ px: '20px', pt: '8px', fontSize: 13, color: ios.secondaryLabel }}>{footer}</Typography>
      )}
    </Box>
  );
}

const separatorSx = {
  '&:not(:last-child)::after': {
    content: '""',
    position: 'absolute',
    left: 20,
    right: 0,
    bottom: 0,
    height: '1px',
    borderBottom: hairline,
  },
};

export const pcFieldSx = {
  '& .MuiFilledInput-root': {
    borderRadius: '10px',
    bgcolor: ios.fill,
    '&:hover, &.Mui-focused': { bgcolor: ios.fill },
    '&::before, &::after': { display: 'none' },
  },
};

// One row of a card: label on the left, value or controls on the right. Where they do not fit side by side (a phone),
// the controls move under the label and wrap among themselves; text breaks between words, inside one only when a
// single word (a key, a URL) is wider than the row.
export function PcRow({ label, value, children, onClick, sx }) {
  return (
    <Box
      onClick={onClick}
      sx={{
        position: 'relative',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: '16px',
        rowGap: '4px',
        minHeight: 52,
        px: '20px',
        py: '8px',
        ...separatorSx,
        ...(onClick && {
          cursor: 'pointer',
          '&:active': { bgcolor: ios.pressed },
          ...hoverSx({ bgcolor: ios.pressed }),
        }),
        ...sx,
      }}
    >
      {label !== undefined && (
        <Typography
          component="div"
          sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', fontSize: 16, color: ios.label }}
        >
          {label}
        </Typography>
      )}
      <Box
        sx={{
          flex: '1 1 auto',
          minWidth: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: label !== undefined ? 'flex-end' : 'flex-start',
          gap: '8px',
          fontSize: 16,
          color: ios.secondaryLabel,
          textAlign: label !== undefined ? 'right' : 'left',
          overflowWrap: 'anywhere',
        }}
      >
        {value}
        {children}
      </Box>
    </Box>
  );
}
