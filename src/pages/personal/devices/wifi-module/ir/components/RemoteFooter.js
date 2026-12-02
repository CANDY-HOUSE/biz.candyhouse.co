import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';

/**
 * 遥控页底部固定的一条：还没保存的遥控器给一个「控制不了？自动匹配」的文字按钮，最下面一行小字写这台遥控器的来源。
 * 各品类的遥控页、空调页、自动匹配页共用。
 *
 * @param {string}   source       来源那一行小字（如 "HXD 1 by one 1"）
 * @param {string}   [matchLabel] 文字按钮的文案；不给就不显示按钮
 * @param {function} [onMatch]    点文字按钮
 */
const RemoteFooter = ({ source, matchLabel, onMatch }) => (
  <Box
    sx={{
      flexShrink: 0,
      width: '100%',
      boxSizing: 'border-box',
      px: 2,
      pt: 1,
      pb: 'max(12px, env(safe-area-inset-bottom))',
      bgcolor: 'background.paper',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '4px',
    }}
  >
    {matchLabel && (
      <ButtonBase
        onClick={onMatch}
        sx={{ px: 2, py: 1, borderRadius: '10px', fontSize: 15, color: 'primary.main', textAlign: 'center' }}
      >
        {matchLabel}
      </ButtonBase>
    )}
    <Typography sx={{ fontSize: 11, color: 'text.secondary', textAlign: 'center' }}>{source}</Typography>
  </Box>
);

export default RemoteFooter;
