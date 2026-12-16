import { Box, Typography } from '@mui/material';
import LockSettingsSlider from './LockSettingsSlider';

// One slider row inside a settings card: name, slider, current value as text.
// Every slider setting uses it (radar distance, BLE transmit power, Hub LED, speaker volume).
// Explanations do not go in the card: pass them as the footer of the SettingsGroup around it,
// like every other note on the settings pages.
// label: the setting's name (also the slider's accessible name); valueText: what it is set to.
// Everything else goes to the slider.
export default function SliderSetting({ label, valueText, rowRef, ...slider }) {
  return (
    <Box ref={rowRef} sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 2, minHeight: 56 }}>
      <Typography sx={{ flexShrink: 0, color: 'text.primary', whiteSpace: 'nowrap' }}>{label}</Typography>
      {/* The thumb overhangs the track by half its width; the margins keep it off the name and the value. */}
      <LockSettingsSlider sx={{ flex: 1, minWidth: 0, mx: 1.5 }} aria-label={label} {...slider} />
      <Typography sx={{ flexShrink: 0, color: 'text.secondary', whiteSpace: 'nowrap' }}>{valueText}</Typography>
    </Box>
  );
}
