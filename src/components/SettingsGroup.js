import { Box, GlobalStyles, ListItem, ListItemText, SvgIcon, Typography } from '@mui/material';
import { SvgArrow } from '@/assets/svg/svgLock';
import DisclosureChevron from './DisclosureChevron';
import { appTopBarHeight } from '@/services/appNavigation';
import { ios, hairline } from '@/theme/appHomeStyle';

// iOS-style switch: wide rounded track, white thumb, tint when on.
export const iosSwitchSx = {
  '& .MuiSwitch-root': { width: 51, height: 31, p: 0, mx: '4px', overflow: 'visible', flexShrink: 0 },
  '& .MuiSwitch-switchBase': {
    p: '2px',
    color: '#fff',
    '&.Mui-checked': { transform: 'translateX(20px)', color: '#fff' },
    '&.Mui-checked + .MuiSwitch-track': { bgcolor: ios.tint, opacity: 1 },
    '&.Mui-disabled': { color: '#fff' },
    '&.Mui-disabled + .MuiSwitch-track': { opacity: 0.5 },
  },
  '& .MuiSwitch-thumb': { width: 27, height: 27, boxShadow: '0 3px 8px rgba(0,0,0,0.15), 0 1px 1px rgba(0,0,0,0.16)' },
  '& .MuiSwitch-track': {
    borderRadius: '16px',
    bgcolor: ios.switchTrack,
    opacity: 1,
    transition: 'background-color 0.2s',
  },
};

// The existing ListItem / Divider rows drawn as iOS grouped rows inside a card.
export const groupedRowsSx = {
  ...iosSwitchSx,
  '& .MuiListItem-root, & .MuiListItemButton-root': { minHeight: 52 },
  '& .MuiListItemText-root': { my: '6px' },
  // A whole-pixel line height keeps rows (and the separators between them) on whole pixels.
  '& .MuiListItemText-primary': { fontSize: { xs: 17, md: 16 }, lineHeight: { xs: '26px', md: 1.5 }, color: ios.label },
  '& .MuiDivider-root': { m: 0, mt: '-1px', ml: '16px', height: '1px', borderBottom: hairline, opacity: 1 },
  // Rows end with their own divider; the card edge replaces the last one.
  '& > .MuiDivider-root:last-child, & > :last-child > .MuiDivider-root:last-child, & > :last-child > :last-child > .MuiDivider-root:last-child':
    { display: 'none' },
};

// Separators for cards whose rows carry no Divider of their own.
export const rowSeparatorSx = {
  '& > .MuiListItem-root': { position: 'relative' },
  '& > .MuiListItem-root:not(:last-child)::after': {
    content: '""',
    position: 'absolute',
    left: 16,
    right: 0,
    bottom: 0,
    height: '1px',
    borderBottom: hairline,
  },
};

// Bound-device and remote lists pad their rows themselves; in a card they span it with inset separators.
export const nestedListSx = {
  '& > .MuiBox-root > .MuiTypography-root': { px: '16px' },
  '& .MuiList-root > .MuiListItem-root': { px: '16px', minHeight: 52, position: 'relative' },
  '& .MuiList-root > .MuiListItem-root:not(:last-child)::after':
    rowSeparatorSx['& > .MuiListItem-root:not(:last-child)::after'],
  '& .MuiList-root > .MuiDivider-root': { display: 'none' },
};

// 一塊頁面底色：塗上它，裡面的 PageHeader 就跟著同色
export const surfaceSx = (color) => ({ bgcolor: color, '--page-surface': color });

export const groupedSurfaceSx = surfaceSx(ios.background);

// 設定頁內容的上下留白；底色由裝它的頁面或格子宣告
export const settingsPageSx = { pt: '16px', pb: '32px' };

// 把頁面裝進比視窗小的格子時，格子宣告：對裡面的頁面來說，一屏就是這個格子的高度，上方沒有頂欄，標題列貼齊格子的邊
export const pageHostSx = {
  '--page-viewport-height': '100%',
  '--page-header-offset': '0px',
  '--page-header-gutter': '0px',
};

// 固定成一屏的頁面：標題列不動，內容在自己的區塊裡捲
export const screenPageSx = {
  height: 'var(--page-viewport-height)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  overscrollBehavior: 'none',
  '--page-header-offset': '0px',
};

// 一屏高、整頁在自己裡面捲動的頁面：標題列黏在這個格子的頂端
export const scrollPageSx = {
  height: 'var(--page-viewport-height)',
  overflow: 'auto',
  '&:has(> header)': { scrollPaddingTop: `${appTopBarHeight}px` },
  '--page-header-offset': '0px',
};

// 這一頁在灰底上：整頁底色、瀏覽器頂欄和 PageHeader 的顏色，在這裡一起宣告
export const GroupedSurface = () => (
  <GlobalStyles
    styles={{
      body: { '--page-surface': ios.background, '--page-bar': ios.groupedBar },
    }}
  />
);

// A whole-pixel line height keeps what the label sits in (a card, a sheet) ending on a whole pixel, so its hairline stays sharp.
export const groupLabelSx = {
  px: '16px',
  fontSize: 13,
  lineHeight: '18px',
  color: ios.secondaryLabel,
  whiteSpace: 'pre-line',
};

export const disabledRowSx = { opacity: (theme) => theme.palette.action.disabledOpacity, pointerEvents: 'none' };

// The line a card shows when it has nothing to list ("まだありません"): centred, with room around it.
// Plain CSS values: a table's theme uses it as well as sx.
export const emptyNoteSx = { padding: '28px 16px', fontSize: 15, color: ios.secondaryLabel, textAlign: 'center' };

export const groupCardSx = { bgcolor: ios.card, borderRadius: ios.cardRadius, overflow: 'hidden' };

// One card of rows with an optional caption above and note below.
export default function SettingsGroup({ header, footer, children, sx, cardSx }) {
  return (
    <Box sx={{ mx: '16px', mb: '24px', ...sx }}>
      {header && (
        <Typography component="div" sx={{ ...groupLabelSx, pb: '6px' }}>
          {header}
        </Typography>
      )}
      <Box sx={{ ...groupCardSx, ...groupedRowsSx, ...cardSx }}>{children}</Box>
      {footer && (
        <Typography component="div" sx={{ ...groupLabelSx, pt: '8px' }}>
          {footer}
        </Typography>
      )}
    </Box>
  );
}

/* 分組裡「名稱 … 現在的值 ›」的一列：給了 onClick 才能點，也才畫行尾的箭頭。
 * 點了在原地展開的列給 open（現在是否展開），箭頭換成會轉的那個。
 * disabled：現在不能點（藍牙未連接），整列變淡，箭頭照畫。
 * 值最多佔 65% 寬、放不下就換行；不能換行的值（UUID）用 valueSx 自己定 */
export function SettingsRow({ label, value, valueSx, open, onClick, disabled, rowRef }) {
  return (
    <ListItem
      ref={rowRef}
      onClick={onClick}
      aria-disabled={disabled || undefined}
      sx={{ cursor: onClick ? 'pointer' : 'default', ...(disabled && disabledRowSx) }}
    >
      <ListItemText primary={label} sx={{ flex: 1, mr: 1 }} />
      <Typography
        component="div"
        sx={{ color: 'text.secondary', textAlign: 'right', overflowWrap: 'anywhere', maxWidth: '65%', ...valueSx }}
      >
        {value}
      </Typography>
      {onClick && (open === undefined ? <SvgIcon component={SvgArrow} /> : <DisclosureChevron open={open} />)}
    </ListItem>
  );
}
