import { useLayoutEffect, useRef } from 'react';
import { Box, ButtonBase, ListItem, Stack, Typography } from '@mui/material';
import { ios, hoverSx } from '@/theme/appHomeStyle';
import {
  cardTrailingPad,
  cardTextTop,
  cardMinHeight,
  cardStatusRowHeight,
  cardNameGap,
  cardNameLineHeight,
  cardTextHeight,
} from './deviceCardLayout';

// 裝置卡片的外觀：裝置清單、裝置地圖（SesameDeviceList）和客服的世界地圖畫的是同一張。這裡只管長相，不操作裝置。

const nameSize = 20;
const nameMinSize = 12;

// Shrinks a long name to stay on one line; it measures against the row, whose width the font never changes.
const FitName = ({ children }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const fit = () => {
      el.style.fontSize = `${nameSize}px`;
      if (el.scrollWidth <= el.clientWidth) return;
      let size = Math.max(nameMinSize, Math.floor((nameSize * el.clientWidth * 2) / el.scrollWidth) / 2);
      el.style.fontSize = `${size}px`;
      while (el.scrollWidth > el.clientWidth && size > nameMinSize) {
        size -= 0.5;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children]);
  return (
    <Typography
      ref={ref}
      sx={{
        flex: '1 1 0',
        minWidth: 0,
        fontSize: nameSize,
        fontWeight: 600,
        lineHeight: `${cardNameLineHeight}px`,
        color: ios.label,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {children}
    </Typography>
  );
};

export const deviceCardSx = {
  mb: '12px',
  bgcolor: ios.card,
  borderRadius: ios.cardRadius,
  overflow: 'hidden',
  position: 'relative',
  // 卡片裡的上下層只在卡片裡算，不會蓋到別張卡片
  isolation: 'isolate',
};

/** 名稱下方的一行小字 */
export const DeviceCardNote = ({ sx, children }) => (
  <Typography sx={{ display: 'block', fontSize: 13, lineHeight: '18px', color: ios.tertiaryLabel, ...sx }}>
    {children}
  </Typography>
);

/**
 * 卡片的主要一列：最上面是狀態列，下面是粗體的裝置名稱。其餘屬性交給 ListItem。
 * @param {React.ReactNode} [nameTrailing] 和名稱同一行、靠右的內容
 * @param {React.ReactNode} [notes] 名稱下方的 DeviceCardNote
 * @param {React.ReactNode} [trailing] 右欄（操作按鈕）
 * @param {boolean} [hasFooter] 卡片下方還有 DeviceCardFooter
 */
export const DeviceCardRow = ({ rowRef, status, name, nameTrailing, notes, trailing, hasFooter, sx, ...row }) => (
  <ListItem
    ref={rowRef}
    {...row}
    sx={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      // 沒有展開列時，名稱下方的留白仍屬於這一列：整張卡片才都能點、能拖
      ...(!hasFooter && { minHeight: cardMinHeight }),
      pl: '20px',
      pr: `${cardTrailingPad}px`,
      pt: `${cardTextTop}px`,
      pb: 0,
      ...sx,
    }}
  >
    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
      <Stack direction="row" spacing="10px" alignItems="center" sx={{ minHeight: cardStatusRowHeight }}>
        {status}
      </Stack>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          minWidth: 0,
          height: cardNameLineHeight,
          mt: `${cardNameGap}px`,
        }}
      >
        <FitName>{name}</FitName>
        {nameTrailing}
      </Box>
      {notes}
    </Box>
    {trailing}
  </ListItem>
);

/**
 * 右欄的圓鈕（VIotSwitch）：不參與高度，只對文字置中；按鈕比文字高的部分上下等量伸出去，伸到展開列上面時點到的是按鈕。
 * @param {number} endInset 排尾補多少（deviceCardLayout 的 cardSwitchRow）
 */
export const DeviceCardSwitch = ({ endInset, ...box }) => (
  <Box
    {...box}
    sx={{
      position: 'relative',
      zIndex: 1,
      display: 'flex',
      alignItems: 'center',
      flexShrink: 0,
      height: cardTextHeight,
      mr: `${endInset}px`,
    }}
  />
);

/** 卡片最下面可以點的一列（腳本、遙控器） */
export const DeviceCardFooter = ({ sx, ...button }) => (
  <ButtonBase
    {...button}
    sx={{
      width: '100%',
      justifyContent: 'flex-start',
      pt: '6px',
      pb: '16px',
      gap: '2px',
      pl: '20px',
      pr: '16px',
      fontSize: 16,
      fontWeight: 500,
      color: ios.label,
      transition: 'background-color 0.2s ease, color 0.25s ease',
      '&:active': { bgcolor: ios.pressed },
      ...hoverSx({ bgcolor: ios.pressed }),
      ...sx,
    }}
  />
);
