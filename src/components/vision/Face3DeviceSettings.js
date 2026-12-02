import React, { useState } from 'react';
import { ListItem, ListItemText, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from 'react-i18next';
import SliderSetting from '../SliderSetting';
import { deviceService, isAppHome } from '@/services/deviceService';
import SettingsGroup from '../SettingsGroup';

/**
 * Face3 设置页的「感应与声音」：雷达侦查距离（设置页原有的那一项，由 radar 传入，说明由 radarNote 传入）、
 * PIR 灵敏度（低 / 中 / 高）、喇叭音量（0–100）。
 *
 * PIR 和喇叭音量目前只有界面，选了不下发：门铃固件还没有对应的设置接口（PIR 阈值写死在 6629 的
 * app_pir.h，喇叭音量写死在 T32 的 audio_out.c）。接口定了之后接上下发。
 * 默认值对应固件现状：PIR 阈值 32 →「中」，喇叭音量 80。
 */

const PIR_LEVELS = ['low', 'medium', 'high'];

export default function Face3DeviceSettings({ radar, radarNote }) {
  const { t } = useTranslation();
  const [pirLevel, setPirLevel] = useState('medium');
  const [volume, setVolume] = useState(80);

  /* 一项一张卡片，说明是卡片下面的注脚（设置页通用的样子）；分组标题只在第一张上面 */
  const title = t('face3.settings.group');
  return (
    <>
      {radar && (
        <SettingsGroup header={title} footer={radarNote} cardSx={{ overflow: 'visible' }}>
          {radar}
        </SettingsGroup>
      )}
      <SettingsGroup header={radar ? undefined : title} footer={t('face3.settings.pirHint')}>
        <ListItem sx={{ minHeight: 56, gap: 2 }}>
          <ListItemText primary={t('face3.settings.pirSensitivity')} />
          <ToggleButtonGroup
            exclusive
            size="small"
            value={pirLevel}
            onChange={(_, level) => level && setPirLevel(level)}
            aria-label={t('face3.settings.pirSensitivity')}
          >
            {PIR_LEVELS.map((level) => (
              <ToggleButton key={level} value={level} sx={{ px: 2 }}>
                {t(`face3.settings.level.${level}`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </ListItem>
      </SettingsGroup>
      <SettingsGroup cardSx={{ overflow: 'visible' }}>
        <SliderSetting
          label={t('face3.settings.speakerVolume')}
          valueText={volume}
          min={0}
          max={100}
          value={volume}
          onChange={(_, value) => {
            if (value !== volume && isAppHome) deviceService.notify('haptic');
            setVolume(value);
          }}
        />
      </SettingsGroup>
    </>
  );
}
