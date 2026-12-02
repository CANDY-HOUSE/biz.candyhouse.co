import React from 'react';
import { Box, Typography } from '@mui/material';
import { ios } from '@/theme/appHomeStyle';

/* 遥控器按键的圆角。按键网格（SortableKeyGrid）、「学习新按键」那一格（LearnKeyCell）和空调的功能块共用 */
export const KEY_RADIUS = '18px';

/**
 * 遥控器上的一颗按键：浅色圆角块 + 居中的名称，按下缩一点；发码中（busy）变淡。
 * 所有品类的遥控页、自学习页、空调页的「更多按键」都用这一个，样子完全一样。
 * 只管样子和点击；长按、拖拽排序由外面的 SortableKeyGrid 管。
 *
 * @param {string}   label   按键名称（最多两行，超出省略）
 * @param {boolean}  [busy]  正在发这颗键的码
 * @param {function} onClick 点击（发码）
 */
const KeyTile = ({ label, busy = false, onClick }) => (
  <Box
    role="button"
    onClick={onClick}
    sx={{
      height: '100%',
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      px: 1,
      borderRadius: KEY_RADIUS,
      bgcolor: ios.fill,
      color: 'text.primary',
      cursor: 'pointer',
      opacity: busy ? 0.4 : 1,
      transition: `opacity 0.2s, transform 0.2s ${ios.spring}`,
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
      WebkitTapHighlightColor: 'transparent',
      touchAction: 'manipulation',
      '&:active': { transform: 'scale(0.96)' },
    }}
  >
    <Typography
      sx={{
        fontSize: 15,
        fontWeight: 600,
        textAlign: 'center',
        lineHeight: 1.25,
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-line',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {label}
    </Typography>
  </Box>
);

export default KeyTile;
