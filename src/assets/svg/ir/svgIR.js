import ariIcon from './png_air.png';
import fanIcon from './png_fan.png';
import learnIcon from './png_learn.png';
import lightIcon from './png_light.png';
import tvIcon from './png_tv.png';

import React from 'react';
import { Box } from '@mui/material';
import { darkSx } from '@/theme/appHomeStyle';

const iconSx = (opacity, size) => ({ opacity, width: size, height: size, ...darkSx({ filter: 'invert(1)' }) });

export const SvgAir = ({ opacity = 1 }) => {
  return <Box component="img" src={ariIcon} alt="air icon" sx={iconSx(opacity, 32)} />;
};

export const SvgFan = ({ opacity = 1 }) => {
  return <Box component="img" src={fanIcon} alt="fan icon" sx={iconSx(opacity, 32)} />;
};
export const SvgLearn = ({ opacity = 1 }) => {
  return <Box component="img" src={learnIcon} alt="learn icon" sx={iconSx(opacity, 40)} />;
};
export const SvgLight = ({ opacity = 1 }) => {
  return <Box component="img" src={lightIcon} alt="light icon" sx={iconSx(opacity, 32)} />;
};
export const SvgTV = ({ opacity = 1 }) => {
  return <Box component="img" src={tvIcon} alt="tv icon" sx={iconSx(opacity, 34)} />;
};
