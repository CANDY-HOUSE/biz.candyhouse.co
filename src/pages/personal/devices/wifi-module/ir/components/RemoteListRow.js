import React from 'react';
import { Box, ListItem, Typography } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { ios } from '@/theme/appHomeStyle';
import { groupCardSx, rowSeparatorSx } from '@/components/SettingsGroup';

const ICON_SLOT = 32;
const ICON_GAP = 14;
const separator = '& > .MuiListItem-root:not(:last-child)::after';

/**
 * 红外各列表（品类列表、遥控器列表）里一组行外面的卡片：圆角、行间细线。
 * 行带图标时（withIcon）细线从文字处起，让出图标。给 <List disablePadding sx={remoteListCardSx()}> 用。
 */
export const remoteListCardSx = (withIcon = false) => ({
  ...groupCardSx,
  ...rowSeparatorSx,
  ...(withIcon && { [separator]: { ...rowSeparatorSx[separator], left: 16 + ICON_SLOT + ICON_GAP } }),
});

/**
 * 列表里的一行：可选图标、名称、可选的一行小字，行尾箭头；整行可点。
 *
 * @param {React.ReactNode} [icon]     行首图标（品类列表）
 * @param {string}          title      名称
 * @param {string}          [subtitle] 名称下面的小字（遥控器的来源）
 * @param {function}        onClick    点这一行
 */
const RemoteListRow = ({ icon, title, subtitle, onClick }) => (
  <ListItem
    onClick={onClick}
    sx={{
      minHeight: icon ? 56 : 52,
      px: '16px',
      py: '6px',
      gap: `${ICON_GAP}px`,
      cursor: 'pointer',
      '&:active': { bgcolor: ios.pressed },
    }}
  >
    {icon && <Box sx={{ width: ICON_SLOT, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>{icon}</Box>}
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography noWrap sx={{ fontSize: 17, lineHeight: '22px', color: ios.label }}>
        {title}
      </Typography>
      {subtitle && (
        <Typography noWrap sx={{ fontSize: 13, lineHeight: '18px', color: ios.secondaryLabel }}>
          {subtitle}
        </Typography>
      )}
    </Box>
    <KeyboardArrowRightIcon sx={{ flexShrink: 0, mr: '-6px', color: ios.tertiaryLabel }} />
  </ListItem>
);

export default RemoteListRow;
